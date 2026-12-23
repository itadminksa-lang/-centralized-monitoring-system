"""Printer-to-PnP device correlation and stable device identifier generation.

Correlates high-level Windows Print Queues with underlying physical Plug-and-Play (PnP) entities
using deterministic evidence scoring without guessing or inventing matches.
"""

from dataclasses import dataclass
import hashlib
import logging
import re
from typing import Dict, List, Optional, Tuple

from .models import WindowsPrinterMetadata
from .pnp import ParsedHardwareId, parse_hardware_id, extract_best_hardware_identity

logger = logging.getLogger("printer_agent.printers.correlator")


@dataclass(frozen=True)
class PnpDeviceRecord:
    """Snapshot of a Windows Win32_PnPEntity device."""

    device_id: str
    name: str
    description: Optional[str] = None
    pnp_class: Optional[str] = None
    manufacturer: Optional[str] = None
    hardware_ids: List[str] = None
    present: bool = True
    status: str = "OK"
    config_error_code: int = 0
    location_information: Optional[str] = None
    location_paths: List[str] = None
    parent_device_id: Optional[str] = None
    service: Optional[str] = None
    compatible_ids: List[str] = None

    def __post_init__(self):
        if self.hardware_ids is None:
            object.__setattr__(self, "hardware_ids", [])
        if self.location_paths is None:
            object.__setattr__(self, "location_paths", [])
        if self.compatible_ids is None:
            object.__setattr__(self, "compatible_ids", [])


@dataclass(frozen=True)
class CorrelationResult:
    """Outcome of attempting to correlate a print queue with physical PnP hardware."""

    matched_pnp: Optional[PnpDeviceRecord]
    confidence: str  # "HIGH", "MEDIUM", "LOW", "UNRESOLVED"
    matched_reason: str
    hardware_info: ParsedHardwareId
    parent_usb_pnp: Optional[PnpDeviceRecord] = None


def normalize_token_string(text: Optional[str]) -> str:
    """Normalize text into an alphanumeric comparison string."""
    if not text:
        return ""
    return re.sub(r"[^A-Za-z0-9]", "", text).upper()


def generate_stable_device_identifier(
    printer_name: str,
    port_name: Optional[str] = None,
    driver_name: Optional[str] = None,
    pnp_device_id: Optional[str] = None,
    usb_vid: Optional[str] = None,
    usb_pid: Optional[str] = None,
    usb_serial: Optional[str] = None,
) -> str:
    """Generate a stable, deterministic hardware device identifier.

    Priority:
    1. USB Device Instance with Serial: USB:VID_{vid}:PID_{pid}:SER_{serial}
    2. Physical PnP Device ID: PNP:{clean_pnp_id}
    3. Port & Hardware Signature: PORT:{port}:VID_{vid}:PID_{pid}
    4. Spooler Port & Name: SPOOLER:PORT_{port}:NAME_{clean_name}
    5. Fallback deterministic hash based on static printer identity.
    """
    clean_name = normalize_token_string(printer_name)
    clean_port = normalize_token_string(port_name) or "VIRTUAL"

    # 1. USB with Serial Number (Most stable across physical reconnects)
    if usb_vid and usb_pid and usb_serial:
        return f"USB:VID_{usb_vid}:PID_{usb_pid}:SER_{usb_serial.upper()}"

    # 2. Complete PnP Device ID if available and specific
    if pnp_device_id and not pnp_device_id.startswith("SWD\\"):
        clean_pnp = pnp_device_id.replace(" ", "_").upper()
        return f"PNP:{clean_pnp}"

    # 3. USB VID/PID with Port
    if usb_vid and usb_pid:
        return f"USB:VID_{usb_vid}:PID_{usb_pid}:PORT_{clean_port}"

    # 4. Spooler Port & Normalized Queue Name
    if port_name and clean_port != "VIRTUAL":
        return f"SPOOLER:PORT_{clean_port}:NAME_{clean_name}"

    # 5. Deterministic fallback hash
    seed = f"{clean_name}:{clean_port}:{normalize_token_string(driver_name)}"
    hash_digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16].upper()
    return f"FALLBACK:{clean_name}:{hash_digest}"


class PrinterPnpCorrelator:
    """Correlates Windows Print Queues with underlying Win32_PnPEntity records."""

    def __init__(self, pnp_devices: Optional[List[PnpDeviceRecord]] = None):
        self.pnp_devices = pnp_devices or []

    def correlate(
        self,
        printer_name: str,
        port_name: Optional[str] = None,
        driver_name: Optional[str] = None,
    ) -> CorrelationResult:
        """Find the physical PnP entity corresponding to a given print queue.

        Uses conservative evidence scoring:
        - High Confidence: Direct USB port match in PnP DeviceID, or exact driver/model match in printer PnP entity.
        - Medium Confidence: Device name token match within the same manufacturer class.
        - Unresolved: Ambiguous or insufficient evidence.
        """
        if not self.pnp_devices:
            return CorrelationResult(
                matched_pnp=None,
                confidence="UNRESOLVED",
                matched_reason="No PnP entities available for correlation",
                hardware_info=ParsedHardwareId(raw_id=""),
            )

        norm_port = normalize_token_string(port_name)
        norm_driver = normalize_token_string(driver_name)
        norm_name = normalize_token_string(printer_name)

        best_match: Optional[PnpDeviceRecord] = None
        best_confidence: str = "UNRESOLVED"
        best_reason: str = ""
        best_score: int = 0

        for pnp in self.pnp_devices:
            norm_pnp_id = normalize_token_string(pnp.device_id)
            norm_pnp_name = normalize_token_string(pnp.name)

            score = 0
            reason = ""
            conf = "UNRESOLVED"

            # Rule 1: Port Name in PnP Instance ID (Highest weight)
            if norm_port and len(norm_port) >= 4 and norm_port in norm_pnp_id:
                score += 100
                conf = "HIGH"
                reason = f"Port '{port_name}' matched PnP DeviceID '{pnp.device_id}'"

            # Rule 2: Exact Driver/Model match in PnP Name
            if norm_driver and len(norm_driver) >= 5 and norm_driver == norm_pnp_name:
                score += 50
                if not reason:
                    conf = "HIGH"
                    reason = f"Driver name '{driver_name}' exactly matched PnP Name '{pnp.name}'"
            elif norm_driver and len(norm_driver) >= 6 and (norm_driver in norm_pnp_name or norm_pnp_name in norm_driver):
                score += 25
                if not reason:
                    conf = "MEDIUM"
                    reason = f"Driver token matched PnP device description '{pnp.name}'"

            # Rule 3: Printer Name match in PnP device name
            if norm_name and len(norm_name) >= 5 and norm_name == norm_pnp_name:
                score += 20
                if not reason:
                    conf = "MEDIUM"
                    reason = f"Printer queue name matched PnP device name '{pnp.name}'"

            if score > best_score:
                best_score = score
                best_match = pnp
                best_confidence = conf
                best_reason = reason

        if best_match and best_confidence in ("HIGH", "MEDIUM"):
            # Attempt to discover physical parent USB device entity
            parent_usb = self.find_parent_usb_device(best_match, norm_port)

            # Extract richest hardware ID from matched and parent PnP entities
            all_hw_ids = [best_match.device_id] + list(best_match.hardware_ids)
            if parent_usb:
                all_hw_ids = [parent_usb.device_id] + list(parent_usb.hardware_ids) + all_hw_ids

            best_hw = extract_best_hardware_identity(all_hw_ids)
            return CorrelationResult(
                matched_pnp=best_match,
                confidence=best_confidence,
                matched_reason=best_reason,
                hardware_info=best_hw,
                parent_usb_pnp=parent_usb,
            )

        # Unresolved
        return CorrelationResult(
            matched_pnp=None,
            confidence="UNRESOLVED",
            matched_reason="Insufficient correlation evidence",
            hardware_info=ParsedHardwareId(raw_id=""),
            parent_usb_pnp=None,
        )

    def find_parent_usb_device(
        self,
        matched_pnp: PnpDeviceRecord,
        norm_port: str = "",
    ) -> Optional[PnpDeviceRecord]:
        """Attempt to identify the underlying USB bus entity parent for a printer."""
        if not matched_pnp or not self.pnp_devices:
            return None

        # 1. Direct parent device ID reference
        if matched_pnp.parent_device_id:
            for pnp in self.pnp_devices:
                if pnp.device_id.upper() == matched_pnp.parent_device_id.upper():
                    return pnp

        # 2. If matched device is USBPRINT, search for the parent USB\ device
        pnp_id_upper = matched_pnp.device_id.upper()
        if pnp_id_upper.startswith("USBPRINT"):
            # Extract any VID/PID from matched device
            hw_all = [matched_pnp.device_id] + list(matched_pnp.hardware_ids)
            parsed = extract_best_hardware_identity(hw_all)

            usb_candidates = [p for p in self.pnp_devices if p.device_id.upper().startswith("USB\\")]

            # 2a. If VID and PID are known, verify match
            if parsed.has_vid_pid:
                for pnp in usb_candidates:
                    cand_id = pnp.device_id.upper()
                    if f"VID_{parsed.vid}" in cand_id and f"PID_{parsed.pid}" in cand_id:
                        # If serial known and present in candidate
                        if parsed.serial_number and parsed.serial_number.upper() in cand_id:
                            return pnp
                        # If port matches
                        if norm_port and norm_port in cand_id:
                            return pnp
                        return pnp

            # 2b. If port matches in candidate instance ID
            if norm_port:
                for pnp in usb_candidates:
                    if norm_port in pnp.device_id.upper():
                        return pnp

            # 2c. If candidate represents USB Printing Support and service or name matches
            for pnp in usb_candidates:
                if (pnp.service and pnp.service.lower() == "usbprint") or "PRINTING" in pnp.name.upper():
                    return pnp

            # 2d. If single USB candidate exists in devices
            if len(usb_candidates) == 1:
                return usb_candidates[0]

        return None
