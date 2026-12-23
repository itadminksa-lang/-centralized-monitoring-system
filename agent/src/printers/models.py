"""Data models for local printer discovery and status monitoring.

Maintains strict separation between the foundational application printer model
(mapped to public.printers in Supabase) and Windows-specific internal discovery metadata.
"""

from dataclasses import dataclass, asdict, field
from enum import Enum
import re
from typing import Any, List, Optional


class PrinterStatus(str, Enum):
    """Normalized printer connectivity status.

    Strictly matches the Phase 1 database CHECK constraint:
    status IN ('connected', 'disconnected')
    """

    CONNECTED = "connected"
    DISCONNECTED = "disconnected"


# Known Vendor IDs (USB-IF registered hexadecimal identifiers)
KNOWN_USB_VIDS = {
    "1504": "BIXOLON",
    "0A5F": "ZEBRA",
    "03F0": "HP",
    "04B8": "EPSON",
}


def classify_printer_type(
    name: str,
    manufacturer: Optional[str] = None,
    model: Optional[str] = None,
    vid: Optional[str] = None,
) -> str:
    """Classify the printer manufacturer/brand based on verified hardware metadata.

    Target brands: BIXOLON, ZEBRA, HP, EPSON.
    Falls back to GENERIC if evidence is insufficient.
    """
    # 1. Direct USB Vendor ID check (highest reliability hardware signal)
    if vid:
        norm_vid = vid.upper().strip()
        if norm_vid in KNOWN_USB_VIDS:
            return KNOWN_USB_VIDS[norm_vid]

    combined = f"{name or ''} {manufacturer or ''} {model or ''}".upper()

    # 2. Manufacturer / Driver evidence
    if "BIXOLON" in combined or "SAMSUNG ELECTRO-MECHANICS" in combined:
        return "BIXOLON"
    if "SRP-" in combined or "SLP-" in combined or "XD3-" in combined or "XD5-" in combined:
        return "BIXOLON"

    if "ZEBRA" in combined or "ZEBRA TECHNOLOGIES" in combined:
        return "ZEBRA"
    if re.search(r"\b(?:ZD|ZT|GK|GX|LP|TLP|ZQ)[0-9]{3,4}[A-Za-z]?\b", combined):
        return "ZEBRA"

    if "HP" in combined or "HEWLETT-PACKARD" in combined or "HP INC" in combined:
        return "HP"
    if "LASERJET" in combined or "PAGEWIDE" in combined or "OFFICEJET" in combined or "DESKJET" in combined:
        return "HP"

    if "EPSON" in combined or "SEIKO EPSON" in combined:
        return "EPSON"
    if "TM-T" in combined or "TM-U" in combined:
        return "EPSON"

    return "GENERIC"


def extract_printer_model(
    name: str,
    driver: Optional[str] = None,
    pnp_name: Optional[str] = None,
) -> Optional[str]:
    """Attempt to extract the specific printer model number from available Windows metadata.

    Returns None if no specific model can be verified; avoids manufacturing fake model strings.
    """
    candidates = [driver or "", pnp_name or "", name or ""]

    # Model regex patterns for target hardware
    patterns = [
        # Bixolon: SRP-350III, SRP-350plus, SLP-TX400, XD3-40d, etc.
        r"\b((?:SRP|SLP|XD3|XD5|SPP)-[A-Za-z0-9]+)\b",
        # Zebra: ZD421, ZD420, ZT411, ZT230, GK420d, GX420d, LP2824, etc.
        r"\b((?:ZD|ZT|GK|GX|LP|TLP)[0-9]{3,4}[A-Za-z]?)\b",
        # HP: LaserJet Pro M404dn, LaserJet M110w, PageWide Pro 452, etc.
        r"\b((?:LaserJet|PageWide|OfficeJet|DeskJet)\s+(?:Pro\s+)?[A-Za-z0-9]+(?:\s+[A-Za-z0-9]+)?)\b",
        # Epson: TM-T20III, TM-T88VI, TM-U220, etc.
        r"\b((?:TM-T|TM-U|TM-m)[A-Za-z0-9]+)\b",
    ]

    for candidate in candidates:
        if not candidate:
            continue
        for pat in patterns:
            match = re.search(pat, candidate, re.IGNORECASE)
            if match:
                return match.group(1).strip()

    # Fallback: if driver name is distinct and not a generic class name, use driver
    if driver and not any(gen in driver.lower() for gen in ["generic", "text only", "print queue", "root print"]):
        return driver.strip()

    return None


@dataclass(frozen=True)
class PrinterDevice:
    """Foundational application-level representation of a monitored printer.

    Strictly maps to the public.printers and public.printer_status schema in Supabase.
    """

    name: str
    printer_type: str
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    device_identifier: Optional[str] = None
    status: PrinterStatus = PrinterStatus.DISCONNECTED
    is_active: bool = True
    connection_type: Optional[str] = None

    def __post_init__(self) -> None:
        """Validate printer device fields."""
        if not self.name or not self.name.strip():
            raise ValueError("PrinterDevice 'name' cannot be empty.")

        if not isinstance(self.status, PrinterStatus):
            try:
                norm_status = PrinterStatus(str(self.status).lower().strip())
                object.__setattr__(self, "status", norm_status)
            except ValueError as exc:
                raise ValueError(
                    f"Invalid PrinterStatus '{self.status}'. Must be 'connected' or 'disconnected'."
                ) from exc

        if not self.printer_type or not self.printer_type.strip():
            inferred_type = classify_printer_type(self.name, self.manufacturer, self.model)
            object.__setattr__(self, "printer_type", inferred_type)
        else:
            object.__setattr__(self, "printer_type", self.printer_type.strip().upper())

    def to_dict(self) -> dict:
        """Serialize printer state to dictionary."""
        data = asdict(self)
        data["status"] = self.status.value
        return data


@dataclass(frozen=True)
class WindowsPrinterMetadata:
    """Internal Windows-specific discovery and hardware diagnostics metadata.

    Preserves rich diagnostic context (WMI, Spooler flags, PnP VID/PID, correlation confidence)
    without polluting the application/database model.
    """

    printer_name: str
    driver_name: Optional[str] = None
    port_name: Optional[str] = None
    share_name: Optional[str] = None
    is_default: bool = False
    work_offline: bool = False
    raw_printer_status: int = 0
    raw_extended_status: int = 0
    raw_attributes: int = 0
    pnp_device_id: Optional[str] = None
    hardware_ids: List[str] = field(default_factory=list)
    usb_vid: Optional[str] = None
    usb_pid: Optional[str] = None
    usb_serial: Optional[str] = None
    discovery_source: str = "WMI_SPOOLER"
    correlation_confidence: str = "UNRESOLVED"
    correlated_pnp_name: Optional[str] = None
    topology: Optional[Any] = None
    connection_type: Optional[str] = None
    consumables: Optional[Any] = None

    def to_dict(self) -> dict:
        data = asdict(self)
        if self.topology and hasattr(self.topology, "to_dict"):
            data["topology"] = self.topology.to_dict()
        if self.consumables and hasattr(self.consumables, "to_dict"):
            data["consumables"] = self.consumables.to_dict()
        return data
