"""Windows Plug-and-Play (PnP) hardware identifier parsing and USB metadata extraction.

Safely parses hardware IDs, compatible IDs, and device instance paths across USB,
USBPRINT, DOT4, and virtual device buses without inventing fake vendor/product mappings.
"""

from dataclasses import dataclass
import re
from typing import List, Optional, Tuple


# Regex patterns for Windows hardware IDs
# Matches VID_xxxx and PID_yyyy across USB, USBPRINT, DOT4PRT buses
VID_PATTERN = re.compile(r"VID[_-]([0-9A-Fa-f]{4})\b", re.IGNORECASE)
PID_PATTERN = re.compile(r"PID[_-]([0-9A-Fa-f]{4})\b", re.IGNORECASE)

# Pattern for Bus prefix (USB, USBPRINT, DOT4, SWD, LPTENUM, etc.)
BUS_PATTERN = re.compile(r"^([A-Za-z0-9_-]+)\\", re.IGNORECASE)


@dataclass(frozen=True)
class ParsedHardwareId:
    """Structured representation of a parsed Windows hardware identifier."""

    raw_id: str
    bus_type: Optional[str] = None
    vid: Optional[str] = None
    pid: Optional[str] = None
    serial_number: Optional[str] = None
    is_usb: bool = False

    @property
    def has_vid_pid(self) -> bool:
        return bool(self.vid and self.pid)


def extract_vid_pid(hardware_id: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    """Extract and normalize 4-digit hexadecimal VID and PID from a hardware string.

    Returns (vid, pid) as uppercase strings, or (None, None) if not present or invalid.
    Never throws exceptions on malformed input.
    """
    if not hardware_id or not isinstance(hardware_id, str):
        return None, None

    vid_match = VID_PATTERN.search(hardware_id)
    pid_match = PID_PATTERN.search(hardware_id)

    vid = vid_match.group(1).upper() if vid_match else None
    pid = pid_match.group(1).upper() if pid_match else None

    # Validate 4-char hex format
    if vid and not (len(vid) == 4 and all(c in "0123456789ABCDEF" for c in vid)):
        vid = None
    if pid and not (len(pid) == 4 and all(c in "0123456789ABCDEF" for c in pid)):
        pid = None

    return vid, pid


def extract_serial_number(device_instance_id: Optional[str]) -> Optional[str]:
    """Extract USB device serial number or instance path from a device instance string.

    Example: 'USB\\VID_1504&PID_0006\\6&1E6A0D4&0&1' -> '6&1E6A0D4&0&1'
    """
    if not device_instance_id or not isinstance(device_instance_id, str):
        return None

    parts = device_instance_id.strip().split("\\")
    if len(parts) >= 3 and parts[2].strip():
        # The 3rd segment in standard Windows Device Instance ID is the serial number or instance ID
        serial = parts[2].strip()
        # Avoid returning generic subsystem indicators
        if not serial.startswith("&") and len(serial) > 2:
            return serial

    return None


def parse_hardware_id(hardware_id: Optional[str]) -> ParsedHardwareId:
    """Parse a Windows hardware identifier into its component parts safely.

    Never crashes on malformed, partial, or empty input strings.
    """
    if not hardware_id or not isinstance(hardware_id, str):
        return ParsedHardwareId(raw_id="", is_usb=False)

    clean_id = hardware_id.strip()

    # 1. Bus Type
    bus_match = BUS_PATTERN.match(clean_id)
    bus_type = bus_match.group(1).upper() if bus_match else None

    # 2. VID and PID
    vid, pid = extract_vid_pid(clean_id)

    # 3. Serial / Instance
    serial = extract_serial_number(clean_id)

    # 4. USB determination
    is_usb = bool(
        bus_type in ("USB", "USBPRINT") or (vid is not None and pid is not None)
    )

    return ParsedHardwareId(
        raw_id=clean_id,
        bus_type=bus_type,
        vid=vid,
        pid=pid,
        serial_number=serial,
        is_usb=is_usb,
    )


def extract_best_hardware_identity(hardware_ids: List[str]) -> ParsedHardwareId:
    """Select the richest hardware identity from a list of hardware and compatible IDs.

    Prioritizes entries with both VID and PID.
    """
    if not hardware_ids:
        return ParsedHardwareId(raw_id="", is_usb=False)

    best: Optional[ParsedHardwareId] = None

    for hw in hardware_ids:
        parsed = parse_hardware_id(hw)
        if parsed.has_vid_pid:
            return parsed  # First match with both VID and PID
        if parsed.is_usb and best is None:
            best = parsed
        elif best is None and parsed.bus_type:
            best = parsed

    return best or parse_hardware_id(hardware_ids[0])
