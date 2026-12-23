"""Production HP Toner and Cartridge Monitoring Subsystem.

Provides authentic consumable tracking (toner/ink percentage, cartridge name,
part numbers, capacity levels) for Hewlett-Packard (HP) printers only.

Strictly adheres to the Project Core Verification Principles:
  - REAL DATA ONLY: Never estimates, guesses, simulates, or fabricates consumable levels.
  - If reliable information cannot be obtained: returns NOT_AVAILABLE with EvidenceLevel.UNAVAILABLE.
  - Percentage validation: accepts only authentic numbers 0-100; rejects malformed, negative, or >100 values.
  - Multi-device segregation: preserves separate consumable readings for identical HP models
    using stable device identifiers.
  - Source tracking: identifies exact verified source (WINDOWS_DRIVER, SNMP, WMI, PRINTER_LOCAL, UNAVAILABLE).
  - Performance: isolates heavy/slow consumable polling to a slow loop (configurable, default 300s)
    to protect the fast 15s connectivity polling loop.
  - Scope discipline: strictly targets HP printers; immediately rejects Bixolon, Zebra, Epson, and generic printers.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
import logging
import re
import socket
import struct
import time
from typing import Any, Dict, List, Optional, Tuple, Union

from .models import PrinterDevice, PrinterStatus, WindowsPrinterMetadata
from .topology import EvidenceLevel

logger = logging.getLogger("printer_agent.printers.hp_consumables")

# Standard Printer MIB (RFC 3805 / RFC 1759) base OIDs
OID_SYS_DESCR = "1.3.6.1.2.1.1.1.0"
OID_PRT_SUPPLIES_TABLE = "1.3.6.1.2.1.43.11.1.1"
OID_PRT_SUPPLIES_CLASS = "1.3.6.1.2.1.43.11.1.1.4"
OID_PRT_SUPPLIES_TYPE = "1.3.6.1.2.1.43.11.1.1.5"
OID_PRT_SUPPLIES_DESC = "1.3.6.1.2.1.43.11.1.1.6"
OID_PRT_SUPPLIES_UNIT = "1.3.6.1.2.1.43.11.1.1.7"
OID_PRT_SUPPLIES_MAX_CAP = "1.3.6.1.2.1.43.11.1.1.8"
OID_PRT_SUPPLIES_LEVEL = "1.3.6.1.2.1.43.11.1.1.9"

# HP Enterprise specific MIB for LaserJet supplies (fallback/enrichment)
OID_HP_LASERJET_SUPPLIES = "1.3.6.1.4.1.11.2.3.9.4.2.1.4.1.2"

# HP USB Vendor ID (USB-IF registered)
HP_USB_VID = "03F0"

DEFAULT_CONSUMABLE_POLL_INTERVAL_SECONDS = 300
DEFAULT_SNMP_TIMEOUT_SECONDS = 2.0


class ConsumableType(str, Enum):
    """Categorization of marker supplies and consumables."""

    BLACK = "BLACK"
    CYAN = "CYAN"
    MAGENTA = "MAGENTA"
    YELLOW = "YELLOW"
    PHOTO_BLACK = "PHOTO_BLACK"
    OTHER = "OTHER"


class ConsumableSource(str, Enum):
    """Exact data origin for retrieved consumable information."""

    WINDOWS_DRIVER = "WINDOWS_DRIVER"
    WMI = "WMI"
    SNMP = "SNMP"
    PRINTER_LOCAL = "PRINTER_LOCAL"
    UNAVAILABLE = "UNAVAILABLE"


class ConsumableAvailability(str, Enum):
    """Overall availability indicator for printer consumable monitoring."""

    EXACT = "EXACT"
    NOT_AVAILABLE = "NOT_AVAILABLE"


def validate_consumable_percentage(val: Any) -> Optional[int]:
    """Validate and normalize a reported consumable percentage.

    Rules:
      - Only valid numeric representations between 0 and 100 are accepted.
      - Floats are safely rounded to the nearest integer.
      - Negative values (< 0) are strictly rejected -> returns None.
      - Values > 100 are strictly rejected -> returns None.
      - Non-numeric strings, NaN, infinity, None are rejected -> returns None.
      - Never silently coerces invalid numbers into plausible numbers.
    """
    if val is None:
        return None

    if isinstance(val, (int, float)):
        # Check for NaN / inf
        if val != val or val == float("inf") or val == float("-inf"):
            return None
        rounded = int(round(val))
        if 0 <= rounded <= 100:
            return rounded
        return None

    if isinstance(val, str):
        clean = val.strip().rstrip("%").strip()
        try:
            num = float(clean)
            if num != num or num == float("inf") or num == float("-inf"):
                return None
            rounded = int(round(num))
            if 0 <= rounded <= 100:
                return rounded
        except (ValueError, TypeError):
            return None

    return None


def calculate_percentage_from_raw(level: Optional[int], max_capacity: Optional[int]) -> Optional[int]:
    """Calculate remaining consumable percentage from verified raw level and capacity.

    Conforms to RFC 3805 (Printer MIB v2) section 2.2.13.2:
      - max_capacity:
          -2 = unknown
          -1 = undetermined
          > 0 = valid capacity
      - level:
          -3 = some remaining (at least 1 unit, but exact amount unknown)
          -2 = unknown
          -1 = undetermined
          0 = empty
          > 0 = current level
      - If max_capacity <= 0 or level < 0: returns None (cannot reliably compute percentage).
      - If level > max_capacity: returns None (protocol violation / corrupted data).
      - Otherwise: int(round((level / max_capacity) * 100)).
    """
    if max_capacity is None or level is None:
        return None

    try:
        max_cap_int = int(max_capacity)
        level_int = int(level)
    except (ValueError, TypeError):
        return None

    # RFC 3805 special codes (-1, -2, -3) or invalid zero/negative capacities
    if max_cap_int <= 0 or level_int < 0:
        return None

    # Level cannot exceed max capacity in valid physical hardware
    if level_int > max_cap_int:
        logger.debug(
            "RFC 3805 raw level (%d) exceeds max capacity (%d); rejecting as invalid data.",
            level_int,
            max_cap_int,
        )
        return None

    pct = (level_int / max_cap_int) * 100.0
    return validate_consumable_percentage(pct)


def parse_consumable_color_or_type(description: str) -> Tuple[ConsumableType, str]:
    """Parse consumable description string into a ConsumableType and standardized color name."""
    if not description:
        return ConsumableType.OTHER, "Unknown"

    text = description.upper()

    # Photo black check first
    if "PHOTO BLACK" in text or "PHOTO-BLACK" in text or "PBK" in text:
        return ConsumableType.PHOTO_BLACK, "Photo Black"

    # Standard CMYK colors
    if "BLACK" in text or " BLK" in text or "(K)" in text or re.search(r"\bK\b", text):
        return ConsumableType.BLACK, "Black"
    if "CYAN" in text or "(C)" in text or re.search(r"\bCY\b", text):
        return ConsumableType.CYAN, "Cyan"
    if "MAGENTA" in text or "(M)" in text or re.search(r"\bMG\b", text):
        return ConsumableType.MAGENTA, "Magenta"
    if "YELLOW" in text or "(Y)" in text or re.search(r"\bYL\b", text):
        return ConsumableType.YELLOW, "Yellow"

    return ConsumableType.OTHER, "Other"


def extract_hp_part_number(text: str) -> Optional[str]:
    """Extract standard HP toner/ink cartridge part numbers from descriptive text.

    Examples:
      - CF258A, CF258X, W1470A, Q2612A, CC364A, CF410A, W2020A, HP 58A, HP 414A
    """
    if not text:
        return None

    # Common HP cartridge part number formats
    patterns = [
        # Standard HP format: CF258A, W1470X, Q2612A, CE505A, etc.
        r"\b([A-Z]{1,2}[0-9]{3,5}[A-Z]{1,2})\b",
        # HP commercial name: "HP 58A", "HP 414X", "HP 206A"
        r"\b(HP\s+[0-9]{2,3}[A-Z]{1,2})\b",
    ]

    for pat in patterns:
        match = re.search(pat, text, re.IGNORECASE)
        if match:
            part = match.group(1).strip().upper()
            # Filter false positives like "PAGE" or "MONO"
            if len(part) >= 4 and any(c.isdigit() for c in part):
                return part

    return None


def extract_ip_or_hostname_from_port(port_name: Optional[str]) -> Optional[str]:
    """Safely extract IP address or hostname from a Windows printer port string.

    Returns None for local USB, LPT, COM, FILE, or virtual ports.
    Strictly avoids scanning networks or inventing IP addresses.
    """
    if not port_name:
        return None

    clean = port_name.strip()
    upper = clean.upper()

    # Reject local / non-network ports immediately
    if (
        upper.startswith("USB")
        or upper.startswith("COM")
        or upper.startswith("LPT")
        or upper.startswith("FILE:")
        or upper.startswith("PORTPROMPT")
        or upper.startswith("NUL")
        or upper.startswith("BTH")
    ):
        return None

    # Windows Standard TCP/IP Port formats:
    #   "IP_192.168.1.100"
    #   "192.168.1.100"
    #   "TCP_10.0.0.50_9100"
    #   "10.0.0.50:9100"
    #   "printer-sales.corp.local"
    target = clean
    if upper.startswith("IP_"):
        target = clean[3:]
    elif upper.startswith("TCP_"):
        target = clean[4:]

    # Strip port number if appended with colon or underscore
    if ":" in target:
        target = target.split(":", 1)[0]
    elif "_" in target:
        parts = target.split("_")
        target = parts[0]

    target = target.strip()
    if not target:
        return None

    # Validate IPv4 format
    ipv4_pattern = r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$"
    ip_match = re.match(ipv4_pattern, target)
    if ip_match:
        octets = [int(g) for g in ip_match.groups()]
        if all(0 <= o <= 255 for o in octets):
            # Reject loopback or broadcast
            if octets[0] == 127 or octets[0] == 0 or octets[0] >= 224:
                return None
            return target

    # Validate hostname format (RFC 1123)
    hostname_pattern = r"^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*$"
    if re.match(hostname_pattern, target) and len(target) <= 253 and "." in target:
        return target

    return None


def is_hp_printer(
    device: Optional[PrinterDevice] = None,
    metadata: Optional[WindowsPrinterMetadata] = None,
    driver_name: Optional[str] = None,
    pnp_id: Optional[str] = None,
    usb_vid: Optional[str] = None,
    manufacturer: Optional[str] = None,
    name: Optional[str] = None,
) -> bool:
    """Verify with certainty whether a printer is manufactured by Hewlett-Packard (HP).

    Strict requirements:
      - Never classifies a printer as HP merely because its queue name contains "HP"
        (e.g., "SHP-100", "PHP Printer", "Shopping Receipt" must NOT match).
      - Checks verified hardware Vendor ID (03F0).
      - Checks PnP Device ID hardware tags.
      - Checks explicit manufacturer / driver naming (LaserJet, PageWide, OfficeJet, DeskJet, HP Inc).
      - Explicitly rejects known non-HP brands (Bixolon, Zebra, Epson, etc.).
    """
    # 1. Direct hardware USB Vendor ID check
    effective_vid = usb_vid or (metadata.usb_vid if metadata else None)
    if effective_vid and effective_vid.upper().strip() == HP_USB_VID:
        return True

    # 2. PnP ID check for VID_03F0
    effective_pnp = pnp_id or (metadata.pnp_device_id if metadata else None)
    if effective_pnp:
        pnp_upper = effective_pnp.upper()
        if f"VID_{HP_USB_VID}" in pnp_upper or f"VEN_{HP_USB_VID}" in pnp_upper:
            return True

    # 3. Hardware IDs list
    if metadata and metadata.hardware_ids:
        for hw in metadata.hardware_ids:
            hw_upper = hw.upper()
            if f"VID_{HP_USB_VID}" in hw_upper or "HEWLETT-PACKARD" in hw_upper or "HP" in hw_upper:
                return True

    # 4. Check explicit non-HP brands to prevent false positives
    combined_info = " ".join([
        driver_name or "",
        manufacturer or "",
        (metadata.driver_name if metadata else "") or "",
        (device.manufacturer if device else "") or "",
        (device.model if device else "") or "",
    ]).upper()

    non_hp_brands = [
        "BIXOLON",
        "ZEBRA",
        "EPSON",
        "SAMSUNG ELECTRO-MECHANICS",
        "STAR MICRONICS",
        "BROTHER",
        "CANON",
        "RICOH",
        "KYOCERA",
        "KONICA",
        "XEROX",
    ]
    if any(brand in combined_info for brand in non_hp_brands):
        # Unless HP is explicitly indicated as manufacturer or driver
        if not ("HEWLETT-PACKARD" in combined_info or "HP INC" in combined_info or "HP LASERJET" in combined_info):
            return False

    # 5. Check manufacturer string
    effective_mfg = (
        manufacturer
        or (device.manufacturer if device else None)
        or (metadata.driver_name if metadata else None)
        or ""
    ).upper()

    if "HEWLETT-PACKARD" in effective_mfg or "HP INC" in effective_mfg or "HEWLETT PACKARD" in effective_mfg:
        return True

    # 6. Check driver name
    effective_driver = (driver_name or (metadata.driver_name if metadata else "") or "").upper()
    hp_driver_markers = [
        "HP LASERJET",
        "HP COLOR LASERJET",
        "HP PAGEWIDE",
        "HP OFFICEJET",
        "HP DESKJET",
        "HP SMART TANK",
        "HP DESIGNJET",
        "HP ENVY",
        "HEWLETT-PACKARD",
    ]
    if any(marker in effective_driver for marker in hp_driver_markers):
        return True

    # Check driver name with word boundary for HP
    if re.search(r"\bHP\b", effective_driver):
        return True

    # 7. Device printer_type classification
    if device and device.printer_type == "HP":
        return True

    return False


@dataclass(frozen=True)
class PrinterConsumableInfo:
    """Lightweight immutable model representing a single printer consumable / cartridge.

    Maintains complete data fidelity for verified HP supplies:
      - Percentage remaining (0-100) or None if unavailable.
      - Raw current level and capacity when exposed by hardware/driver.
      - Exact evidence classification (EXACT or UNAVAILABLE).
      - Strict rejection of estimated or fabricated values.
    """

    printer_id: str
    manufacturer: str = "HP"
    model: Optional[str] = None
    consumable_type: ConsumableType = ConsumableType.BLACK
    cartridge_name: str = "Toner Cartridge"
    cartridge_color: Optional[str] = None
    part_number: Optional[str] = None
    serial_number: Optional[str] = None
    remaining_percent: Optional[int] = None
    remaining_level_raw: Optional[int] = None
    capacity_raw: Optional[int] = None
    status: str = "UNKNOWN"
    source: ConsumableSource = ConsumableSource.UNAVAILABLE
    evidence_level: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    collected_at: str = ""
    availability: str = "NOT_AVAILABLE"

    def __post_init__(self) -> None:
        """Validate and normalize consumable fields."""
        if not self.collected_at:
            object.__setattr__(
                self,
                "collected_at",
                datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            )

        # Percentage validation
        raw_pct = self.remaining_percent
        validated_pct = validate_consumable_percentage(raw_pct)

        if raw_pct is not None and validated_pct is None:
            # Value was provided but invalid (e.g., -5, 150, "abc")
            logger.debug(
                "Invalid consumable percentage %r for cartridge '%s'; normalizing to UNAVAILABLE.",
                raw_pct,
                self.cartridge_name,
            )
            object.__setattr__(self, "remaining_percent", None)
            object.__setattr__(self, "evidence_level", EvidenceLevel.UNAVAILABLE)
            object.__setattr__(self, "availability", "NOT_AVAILABLE")
            object.__setattr__(self, "status", "UNKNOWN")
        elif validated_pct is not None:
            object.__setattr__(self, "remaining_percent", validated_pct)
            object.__setattr__(self, "evidence_level", EvidenceLevel.EXACT)
            object.__setattr__(self, "availability", "EXACT")

            # Derive status from verified percentage
            if validated_pct == 0:
                object.__setattr__(self, "status", "EMPTY")
            elif validated_pct <= 10:
                object.__setattr__(self, "status", "LOW")
            else:
                object.__setattr__(self, "status", "OK")
        else:
            object.__setattr__(self, "remaining_percent", None)
            object.__setattr__(self, "evidence_level", EvidenceLevel.UNAVAILABLE)
            object.__setattr__(self, "availability", "NOT_AVAILABLE")

    def to_dict(self) -> dict:
        """Serialize consumable info to dictionary."""
        return {
            "printer_id": self.printer_id,
            "manufacturer": self.manufacturer,
            "model": self.model,
            "consumable_type": self.consumable_type.value,
            "cartridge_name": self.cartridge_name,
            "cartridge_color": self.cartridge_color,
            "part_number": self.part_number,
            "serial_number": self.serial_number,
            "remaining_percent": self.remaining_percent,
            "remaining_level_raw": self.remaining_level_raw,
            "capacity_raw": self.capacity_raw,
            "status": self.status,
            "source": self.source.value,
            "evidence_level": self.evidence_level.value,
            "collected_at": self.collected_at,
            "availability": self.availability,
        }


@dataclass(frozen=True)
class HpConsumablesReport:
    """Consolidated consumable report for an individual printer device."""

    device_identifier: str
    printer_name: str
    is_hp: bool
    consumables: List[PrinterConsumableInfo] = field(default_factory=list)
    overall_availability: str = "NOT_AVAILABLE"  # "EXACT" or "NOT_AVAILABLE"
    collected_at: str = ""
    source: ConsumableSource = ConsumableSource.UNAVAILABLE
    details: Optional[str] = None

    def __post_init__(self) -> None:
        if not self.collected_at:
            object.__setattr__(
                self,
                "collected_at",
                datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            )

    def to_dict(self) -> dict:
        return {
            "device_identifier": self.device_identifier,
            "printer_name": self.printer_name,
            "is_hp": self.is_hp,
            "consumables": [c.to_dict() for c in self.consumables],
            "overall_availability": self.overall_availability,
            "collected_at": self.collected_at,
            "source": self.source.value,
            "details": self.details,
        }


# =====================================================================
# Pure-Python Lightweight SNMP v1/v2c ASN.1 BER Client
# =====================================================================


def _encode_asn1_length(length: int) -> bytes:
    """Encode an ASN.1 definite length octet sequence."""
    if length < 128:
        return bytes([length])
    octets = []
    while length > 0:
        octets.insert(0, length & 0xFF)
        length >>= 8
    return bytes([0x80 | len(octets)] + octets)


def _encode_asn1_tlv(tag: int, value: bytes) -> bytes:
    """Encode Tag-Length-Value (TLV)."""
    return bytes([tag]) + _encode_asn1_length(len(value)) + value


def _encode_asn1_integer(val: int) -> bytes:
    """Encode an ASN.1 INTEGER (signed 32-bit)."""
    if val == 0:
        return _encode_asn1_tlv(0x02, b"\x00")
    octets = []
    neg = val < 0
    if neg:
        val = (1 << (val.bit_length() + 8)) + val
    while val > 0:
        octets.insert(0, val & 0xFF)
        val >>= 8
    if not neg and (octets[0] & 0x80):
        octets.insert(0, 0)
    return _encode_asn1_tlv(0x02, bytes(octets))


def _encode_asn1_octet_string(val: Union[str, bytes]) -> bytes:
    """Encode an ASN.1 OCTET STRING."""
    raw = val.encode("utf-8") if isinstance(val, str) else val
    return _encode_asn1_tlv(0x04, raw)


def _encode_asn1_oid(oid_str: str) -> bytes:
    """Encode an ASN.1 OBJECT IDENTIFIER string (e.g. '1.3.6.1.2.1.1.1.0')."""
    parts = [int(p) for p in oid_str.strip(".").split(".")]
    if len(parts) < 2:
        parts = [1, 3]
    first = parts[0] * 40 + parts[1]
    res = [first]
    for p in parts[2:]:
        if p < 128:
            res.append(p)
        else:
            sub = []
            while p > 0:
                sub.insert(0, (p & 0x7F) | (0x80 if sub else 0x00))
                p >>= 7
            res.extend(sub)
    return _encode_asn1_tlv(0x06, bytes(res))


def _decode_asn1_tlv(data: bytes, offset: int = 0) -> Tuple[int, bytes, int]:
    """Decode Tag, Value, and Next Offset from an ASN.1 BER byte stream."""
    if offset >= len(data):
        raise ValueError("Buffer underflow while decoding ASN.1 tag.")
    tag = data[offset]
    offset += 1
    if offset >= len(data):
        raise ValueError("Buffer underflow while decoding ASN.1 length.")
    length_byte = data[offset]
    offset += 1
    if length_byte & 0x80:
        num_octets = length_byte & 0x7F
        if offset + num_octets > len(data):
            raise ValueError("Buffer underflow reading multi-byte length.")
        length = 0
        for _ in range(num_octets):
            length = (length << 8) | data[offset]
            offset += 1
    else:
        length = length_byte

    if offset + length > len(data):
        raise ValueError(f"TLV value exceeds available buffer (len {length} > remaining {len(data)-offset}).")

    value = data[offset : offset + length]
    return tag, value, offset + length


def _decode_asn1_integer(raw: bytes) -> int:
    """Decode an ASN.1 INTEGER into a Python int."""
    if not raw:
        return 0
    return int.from_bytes(raw, byteorder="big", signed=True)


def _decode_asn1_oid(raw: bytes) -> str:
    """Decode an ASN.1 OID byte sequence into a dotted OID string."""
    if not raw:
        return ""
    first = raw[0]
    parts = [str(first // 40), str(first % 40)]
    cur = 0
    for b in raw[1:]:
        cur = (cur << 7) | (b & 0x7F)
        if not (b & 0x80):
            parts.append(str(cur))
            cur = 0
    return ".".join(parts)


class HpSnmpConsumableClient:
    """Pure-Python, zero-dependency SNMP client for querying RFC 3805 printer consumables.

    Security & Safety guarantees:
      - Queries exclusively the single host address explicitly defined in the printer's port.
      - Strictly NO subnet, broadcast, or network range scanning.
      - Short configurable timeout (default 2.0s) prevents thread stalling.
      - Does NOT print or leak community strings in logs.
      - Returns empty list on any socket failure, timeout, or malformed packet.
    """

    def __init__(self, timeout_seconds: float = DEFAULT_SNMP_TIMEOUT_SECONDS) -> None:
        self.timeout_seconds = timeout_seconds

    def build_snmp_get_request(
        self,
        oid: str,
        community: str = "public",
        request_id: int = 1,
        pdu_tag: int = 0xA0,  # 0xA0 = GetRequest, 0xA1 = GetNextRequest
    ) -> bytes:
        """Build an SNMP v2c request packet."""
        # VarBind: SEQUENCE { name OID, value NULL }
        varbind = _encode_asn1_tlv(
            0x30,
            _encode_asn1_oid(oid) + _encode_asn1_tlv(0x05, b""),
        )
        # VarBindList: SEQUENCE OF VarBind
        varbind_list = _encode_asn1_tlv(0x30, varbind)

        # PDU: GetRequest-PDU { request-id INTEGER, error-status INTEGER(0), error-index INTEGER(0), varbind_list }
        pdu = _encode_asn1_tlv(
            pdu_tag,
            _encode_asn1_integer(request_id)
            + _encode_asn1_integer(0)
            + _encode_asn1_integer(0)
            + varbind_list,
        )

        # Message: SEQUENCE { version INTEGER(1 = v2c), community OCTET STRING, pdu }
        snmp_version = 1  # SNMPv2c
        message = _encode_asn1_tlv(
            0x30,
            _encode_asn1_integer(snmp_version)
            + _encode_asn1_octet_string(community)
            + pdu,
        )
        return message

    def parse_snmp_response(
        self, data: bytes
    ) -> List[Tuple[str, int, Any]]:
        """Parse an SNMP Response packet into a list of (oid, tag, decoded_value)."""
        results = []
        try:
            tag, msg_val, _ = _decode_asn1_tlv(data, 0)
            if tag != 0x30:
                return []

            # Decode version, community, pdu
            _, _, off = _decode_asn1_tlv(msg_val, 0)
            _, _, off = _decode_asn1_tlv(msg_val, off)
            pdu_tag, pdu_val, _ = _decode_asn1_tlv(msg_val, off)

            if pdu_tag != 0xA2:  # Response-PDU
                return []

            # Decode request-id, error-status, error-index, varbinds
            _, _, off2 = _decode_asn1_tlv(pdu_val, 0)
            _, err_status_raw, off2 = _decode_asn1_tlv(pdu_val, off2)
            _, _, off2 = _decode_asn1_tlv(pdu_val, off2)

            err_status = _decode_asn1_integer(err_status_raw)
            if err_status != 0:
                return []

            _, vbs_val, _ = _decode_asn1_tlv(pdu_val, off2)

            # Iterate over varbinds
            vb_off = 0
            while vb_off < len(vbs_val):
                _, vb_bytes, vb_off = _decode_asn1_tlv(vbs_val, vb_off)
                _, oid_bytes, val_off = _decode_asn1_tlv(vb_bytes, 0)
                val_tag, raw_val, _ = _decode_asn1_tlv(vb_bytes, val_off)

                oid = _decode_asn1_oid(oid_bytes)

                # Decode value based on tag
                if val_tag == 0x02:  # INTEGER
                    val = _decode_asn1_integer(raw_val)
                elif val_tag in (0x41, 0x42, 0x43):  # Counter32 / Gauge32 / TimeTicks
                    val = int.from_bytes(raw_val, byteorder="big", signed=False)
                elif val_tag == 0x04:  # OCTET STRING
                    try:
                        val = raw_val.decode("utf-8", errors="replace").strip()
                    except Exception:
                        val = raw_val.hex()
                elif val_tag == 0x06:  # OID
                    val = _decode_asn1_oid(raw_val)
                elif val_tag in (0x80, 0x81, 0x82):  # NoSuchObject / NoSuchInstance / EndOfMibView
                    val = None
                else:
                    val = raw_val

                results.append((oid, val_tag, val))

        except Exception as exc:
            logger.debug("Failed to parse SNMP response packet: %s", exc)

        return results

    def send_and_receive(
        self, host: str, packet: bytes, port: int = 161
    ) -> Optional[bytes]:
        """Send UDP packet to host and receive response with timeout."""
        sock = None
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.settimeout(self.timeout_seconds)
            sock.sendto(packet, (host, port))
            response, _ = sock.recvfrom(4096)
            return response
        except (socket.timeout, TimeoutError):
            logger.debug("SNMP request to %s:%d timed out (timeout=%.1fs)", host, port, self.timeout_seconds)
            return None
        except OSError as exc:
            logger.debug("SNMP socket communication failed with %s:%d: %s", host, port, exc)
            return None
        finally:
            if sock:
                try:
                    sock.close()
                except Exception:
                    pass

    def query_single_oid(
        self, host: str, oid: str, community: str = "public", port: int = 161
    ) -> Optional[Any]:
        """Query a single OID using GET."""
        try:
            req = self.build_snmp_get_request(oid, community, request_id=101, pdu_tag=0xA0)
            resp = self.send_and_receive(host, req, port)
            if not resp:
                return None
            varbinds = self.parse_snmp_response(resp)
            if varbinds:
                return varbinds[0][2]
        except Exception as exc:
            logger.debug("SNMP query_single_oid failed for %s: %s", host, exc)
        return None

    def walk_column(
        self,
        host: str,
        base_oid: str,
        community: str = "public",
        port: int = 161,
        max_rows: int = 16,
    ) -> Dict[str, Any]:
        """Walk a table column starting from base_oid using SNMP GETNEXT."""
        results: Dict[str, Any] = {}
        current_oid = base_oid
        req_id = 200

        try:
            for _ in range(max_rows):
                req_id += 1
                req = self.build_snmp_get_request(current_oid, community, request_id=req_id, pdu_tag=0xA1)
                resp = self.send_and_receive(host, req, port)
                if not resp:
                    break

                varbinds = self.parse_snmp_response(resp)
                if not varbinds:
                    break

                resp_oid, _, val = varbinds[0]

                # Stop if out of table prefix or end of MIB
                if not resp_oid.startswith(base_oid) or val is None:
                    break

                # Extract row sub-index
                sub_index = resp_oid[len(base_oid) :].lstrip(".")
                results[sub_index] = val
                current_oid = resp_oid
        except Exception as exc:
            logger.debug("SNMP walk_column encountered exception for %s: %s", host, exc)

        return results

    def query_hp_consumables(
        self,
        host: str,
        community: str = "public",
        port: int = 161,
        printer_id: str = "HP_DEVICE",
        model: Optional[str] = None,
    ) -> List[PrinterConsumableInfo]:
        """Query RFC 3805 printer supplies table from the target HP host.

        Returns verified PrinterConsumableInfo records.
        """
        # 1. Verify sysDescr to confirm host is an HP printer
        sys_descr = self.query_single_oid(host, OID_SYS_DESCR, community, port)
        if sys_descr is None:
            logger.debug("Host %s did not respond to SNMP sysDescr query.", host)
            return []

        descr_str = str(sys_descr).upper()
        if not ("HP" in descr_str or "HEWLETT-PACKARD" in descr_str or "LASERJET" in descr_str or "PAGEWIDE" in descr_str):
            logger.warning(
                "Host %s answered SNMP but is not recognized as an HP device (sysDescr: %s).",
                host,
                descr_str[:40],
            )
            return []

        # 2. Walk RFC 3805 prtMarkerSupplies columns
        descriptions = self.walk_column(host, OID_PRT_SUPPLIES_DESC, community, port)
        max_capacities = self.walk_column(host, OID_PRT_SUPPLIES_MAX_CAP, community, port)
        current_levels = self.walk_column(host, OID_PRT_SUPPLIES_LEVEL, community, port)
        supply_types = self.walk_column(host, OID_PRT_SUPPLIES_TYPE, community, port)
        supply_classes = self.walk_column(host, OID_PRT_SUPPLIES_CLASS, community, port)

        if not descriptions and not current_levels:
            logger.debug("Host %s returned no supplies table rows.", host)
            return []

        # Determine all row indices
        all_indices = sorted(set(descriptions.keys()) | set(current_levels.keys()))
        consumables: List[PrinterConsumableInfo] = []

        for idx in all_indices:
            desc = str(descriptions.get(idx, "") or "")
            s_class = supply_classes.get(idx)
            s_type = supply_types.get(idx)

            # Class 3 = supplyThatIsConsumed, Class 4 = receptacleThatIsFilled (waste)
            # Filter out waste receptacles unless toner/ink
            if s_class == 4 and "WASTE" in desc.upper():
                continue

            max_cap = max_capacities.get(idx)
            lvl = current_levels.get(idx)

            c_type, color = parse_consumable_color_or_type(desc)
            part_num = extract_hp_part_number(desc)

            pct = calculate_percentage_from_raw(lvl, max_cap)

            cartridge_name = desc.strip() if desc.strip() else f"HP {color} Cartridge"

            info = PrinterConsumableInfo(
                printer_id=printer_id,
                manufacturer="HP",
                model=model,
                consumable_type=c_type,
                cartridge_name=cartridge_name,
                cartridge_color=color,
                part_number=part_num,
                serial_number=None,  # Not exposed in standard RFC 3805 supplies table
                remaining_percent=pct,
                remaining_level_raw=int(lvl) if lvl is not None and isinstance(lvl, (int, str)) and str(lvl).lstrip("-").isdigit() else None,
                capacity_raw=int(max_cap) if max_cap is not None and isinstance(max_cap, (int, str)) and str(max_cap).lstrip("-").isdigit() else None,
                source=ConsumableSource.SNMP,
            )
            consumables.append(info)

        return consumables


# =====================================================================
# Windows Driver / Spooler Consumable Provider
# =====================================================================


class HpWindowsDriverConsumableProvider:
    """Extracts authentic consumable information from installed HP Windows drivers.

    Uses Windows Print Spooler APIs (win32print.GetPrinterDataEx / GetPrinterData)
    to read manufacturer-exposed supply keys from the Windows registry / driver store.

    Strict rules:
      - If driver or printer does not expose consumable keys: returns empty list.
      - Never fabricates percentage from printer status, page count, or model.
    """

    # Common HP driver registry keys for supply levels
    HP_SUPPLY_KEYS = [
        "PrinterDriverData",
        "HP Toner Level",
        "HPStatus",
        "SupplyLevels",
    ]

    def __init__(self, is_windows: bool) -> None:
        self.is_windows = is_windows

    def query_driver_consumables(
        self, printer_name: str, printer_id: str, model: Optional[str] = None
    ) -> List[PrinterConsumableInfo]:
        """Attempt to read verified HP consumable data from the Windows Print Spooler."""
        if not self.is_windows:
            return []

        consumables: List[PrinterConsumableInfo] = []
        h_printer = None

        try:
            import win32print  # type: ignore

            h_printer = win32print.OpenPrinter(printer_name)

            # Probe driver data keys for HP supply information
            found_supplies: Dict[str, Any] = {}

            for key in self.HP_SUPPLY_KEYS:
                try:
                    # Attempt GetPrinterDataEx (standard for V3/V4 drivers)
                    # Common value names used by HP Universal and model-specific drivers:
                    # "BlackTonerPercent", "SupplyLevelBlack", "TonerLevel", "Supply1Remaining"
                    candidates = [
                        ("BlackTonerPercent", ConsumableType.BLACK, "Black"),
                        ("SupplyLevelBlack", ConsumableType.BLACK, "Black"),
                        ("TonerLevel", ConsumableType.BLACK, "Black"),
                        ("BlackLevel", ConsumableType.BLACK, "Black"),
                        ("SupplyLevelCyan", ConsumableType.CYAN, "Cyan"),
                        ("CyanTonerPercent", ConsumableType.CYAN, "Cyan"),
                        ("SupplyLevelMagenta", ConsumableType.MAGENTA, "Magenta"),
                        ("MagentaTonerPercent", ConsumableType.MAGENTA, "Magenta"),
                        ("SupplyLevelYellow", ConsumableType.YELLOW, "Yellow"),
                        ("YellowTonerPercent", ConsumableType.YELLOW, "Yellow"),
                    ]

                    for val_name, c_type, color in candidates:
                        try:
                            # win32print.GetPrinterDataEx(hPrinter, pKeyName, pValueName) -> (type, data)
                            val_type, val_data = win32print.GetPrinterDataEx(h_printer, key, val_name)
                            validated = validate_consumable_percentage(val_data)
                            if validated is not None and color not in found_supplies:
                                found_supplies[color] = (c_type, validated, val_data)
                        except Exception:
                            # Not found in this key/value pair
                            pass

                except Exception:
                    pass

            # Convert found supplies to PrinterConsumableInfo records
            for color, (c_type, pct, raw_val) in found_supplies.items():
                cartridge_name = f"HP {color} Toner Cartridge"
                info = PrinterConsumableInfo(
                    printer_id=printer_id,
                    manufacturer="HP",
                    model=model,
                    consumable_type=c_type,
                    cartridge_name=cartridge_name,
                    cartridge_color=color,
                    part_number=None,
                    serial_number=None,
                    remaining_percent=pct,
                    remaining_level_raw=pct,
                    capacity_raw=100,
                    source=ConsumableSource.WINDOWS_DRIVER,
                )
                consumables.append(info)

        except ImportError:
            logger.debug("win32print is not available on this platform.")
        except Exception as exc:
            logger.debug("Spooler driver consumable query for '%s' encountered: %s", printer_name, exc)
        finally:
            if h_printer:
                try:
                    import win32print  # type: ignore

                    win32print.ClosePrinter(h_printer)
                except Exception:
                    pass

        return consumables


# =====================================================================
# Consumables Monitor Coordinator
# =====================================================================


class HpConsumablesMonitor:
    """High-level coordinator for authentic HP printer consumable monitoring.

    Features:
      - Multi-factor HP printer detection.
      - Immediate rejection of non-HP printers (Bixolon, Zebra, generic).
      - Slow-loop polling (default 300s) to prevent impacting the fast 15s connectivity loop.
      - Per-device caching indexed by stable device_identifier.
      - Complete fault isolation: errors return NOT_AVAILABLE without crashing.
    """

    def __init__(
        self,
        is_windows: bool = False,
        poll_interval_seconds: float = DEFAULT_CONSUMABLE_POLL_INTERVAL_SECONDS,
        snmp_timeout_seconds: float = DEFAULT_SNMP_TIMEOUT_SECONDS,
        snmp_community: str = "public",
        snmp_enabled: bool = True,
    ) -> None:
        self.is_windows = is_windows
        self.poll_interval_seconds = poll_interval_seconds
        self.snmp_timeout_seconds = snmp_timeout_seconds
        self.snmp_community = snmp_community
        self.snmp_enabled = snmp_enabled

        self.driver_provider = HpWindowsDriverConsumableProvider(is_windows=self.is_windows)
        self.snmp_client = HpSnmpConsumableClient(timeout_seconds=self.snmp_timeout_seconds)

        # Cache indexed by stable device_identifier: (timestamp, HpConsumablesReport)
        self._cache: Dict[str, Tuple[float, HpConsumablesReport]] = {}

    def get_consumables(
        self,
        device: PrinterDevice,
        metadata: Optional[WindowsPrinterMetadata] = None,
        force_refresh: bool = False,
    ) -> HpConsumablesReport:
        """Retrieve authentic consumable report for the specified printer device."""
        dev_id = device.device_identifier or f"PRN_{device.name}"
        now = time.time()

        # 1. Non-HP check: strictly reject non-HP printers
        hp_detected = is_hp_printer(
            device=device,
            metadata=metadata,
            driver_name=metadata.driver_name if metadata else None,
            pnp_id=metadata.pnp_device_id if metadata else None,
            usb_vid=metadata.usb_vid if metadata else None,
            manufacturer=device.manufacturer,
            name=device.name,
        )

        if not hp_detected:
            # Immediately return non-HP report without querying network or driver
            return HpConsumablesReport(
                device_identifier=dev_id,
                printer_name=device.name,
                is_hp=False,
                consumables=[],
                overall_availability="NOT_AVAILABLE",
                source=ConsumableSource.UNAVAILABLE,
                details="Consumable monitoring is only supported for verified HP printers.",
            )

        # 2. Check cache (unless force_refresh is requested)
        if not force_refresh and dev_id in self._cache:
            cached_time, cached_report = self._cache[dev_id]
            if (now - cached_time) < self.poll_interval_seconds:
                return cached_report

        # 3. Check if printer is offline
        if device.status == PrinterStatus.DISCONNECTED:
            report = HpConsumablesReport(
                device_identifier=dev_id,
                printer_name=device.name,
                is_hp=True,
                consumables=[],
                overall_availability="NOT_AVAILABLE",
                source=ConsumableSource.UNAVAILABLE,
                details="Printer is disconnected / offline. Consumable levels unavailable.",
            )
            self._cache[dev_id] = (now, report)
            return report

        # 4. Attempt Windows Driver extraction
        driver_consumables: List[PrinterConsumableInfo] = []
        try:
            driver_consumables = self.driver_provider.query_driver_consumables(
                printer_name=device.name,
                printer_id=dev_id,
                model=device.model,
            )
        except Exception as exc:
            logger.debug("Driver consumable query error for %s: %s", device.name, exc)

        if driver_consumables:
            has_exact = any(c.availability == "EXACT" for c in driver_consumables)
            report = HpConsumablesReport(
                device_identifier=dev_id,
                printer_name=device.name,
                is_hp=True,
                consumables=driver_consumables,
                overall_availability="EXACT" if has_exact else "NOT_AVAILABLE",
                source=ConsumableSource.WINDOWS_DRIVER,
                details="Consumables retrieved via Windows Print Spooler driver interface.",
            )
            self._cache[dev_id] = (now, report)
            return report

        # 5. Attempt SNMP if network port is present and SNMP is enabled
        port_name = metadata.port_name if metadata else None
        ip_target = extract_ip_or_hostname_from_port(port_name)

        if ip_target and self.snmp_enabled:
            try:
                snmp_consumables = self.snmp_client.query_hp_consumables(
                    host=ip_target,
                    community=self.snmp_community,
                    printer_id=dev_id,
                    model=device.model,
                )
                if snmp_consumables:
                    has_exact = any(c.availability == "EXACT" for c in snmp_consumables)
                    report = HpConsumablesReport(
                        device_identifier=dev_id,
                        printer_name=device.name,
                        is_hp=True,
                        consumables=snmp_consumables,
                        overall_availability="EXACT" if has_exact else "NOT_AVAILABLE",
                        source=ConsumableSource.SNMP,
                        details=f"Consumables retrieved via SNMP from {ip_target}.",
                    )
                    self._cache[dev_id] = (now, report)
                    return report
            except Exception as exc:
                logger.debug("SNMP consumable query failed for %s (%s): %s", device.name, ip_target, exc)

        # 6. Fallback: Consumables NOT_AVAILABLE
        # Many USB HP printers or unmanaged network printers do not expose supplies
        reason = (
            "USB-connected HP printer without driver-exposed supply data."
            if not ip_target
            else f"Network HP printer ({ip_target}) did not expose consumable data via SNMP or driver."
        )

        report = HpConsumablesReport(
            device_identifier=dev_id,
            printer_name=device.name,
            is_hp=True,
            consumables=[],
            overall_availability="NOT_AVAILABLE",
            source=ConsumableSource.UNAVAILABLE,
            details=reason,
        )
        self._cache[dev_id] = (now, report)
        return report

    def clear_cache(self) -> None:
        """Clear the in-memory consumable cache."""
        self._cache.clear()
