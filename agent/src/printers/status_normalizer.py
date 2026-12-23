"""Windows printer connectivity status normalizer.

Maps complex Windows Print Spooler and WMI status flags into the foundational two-state model:
'connected' vs 'disconnected'.
"""

import logging
from typing import Optional

from .models import PrinterStatus

logger = logging.getLogger("printer_agent.printers.status")

# Microsoft Win32_Printer ExtendedPrinterStatus constants
EXTENDED_STATUS_PAUSED = 1
EXTENDED_STATUS_ERROR = 2
EXTENDED_STATUS_PENDING_DELETION = 3
EXTENDED_STATUS_PAPER_JAM = 4
EXTENDED_STATUS_PAPER_OUT = 5
EXTENDED_STATUS_MANUAL_FEED = 6
EXTENDED_STATUS_PAPER_PROBLEM = 7
EXTENDED_STATUS_OFFLINE = 8
EXTENDED_STATUS_IO_ACTIVE = 9
EXTENDED_STATUS_BUSY = 10
EXTENDED_STATUS_PRINTING = 11
EXTENDED_STATUS_OUTPUT_BIN_FULL = 12
EXTENDED_STATUS_NOT_AVAILABLE = 13
EXTENDED_STATUS_WAITING = 14
EXTENDED_STATUS_PROCESSING = 15
EXTENDED_STATUS_INITIALIZING = 16
EXTENDED_STATUS_WARMING_UP = 17
EXTENDED_STATUS_TONER_LOW = 18
EXTENDED_STATUS_NO_TONER = 19
EXTENDED_STATUS_PAGE_PUNT = 20
EXTENDED_STATUS_USER_INTERVENTION = 21
EXTENDED_STATUS_OUT_OF_MEMORY = 22
EXTENDED_STATUS_DOOR_OPEN = 23
EXTENDED_STATUS_SERVER_UNKNOWN = 24
EXTENDED_STATUS_POWER_SAVE = 25

# Windows Print Spooler Attribute flags
# Reference: PRINTER_INFO_2 Attributes (wingdi.h / winspool.h)
PRINTER_ATTRIBUTE_QUEUED = 0x00000001
PRINTER_ATTRIBUTE_DIRECT = 0x00000002
PRINTER_ATTRIBUTE_DEFAULT = 0x00000004
PRINTER_ATTRIBUTE_SHARED = 0x00000008
PRINTER_ATTRIBUTE_NETWORK = 0x00000010
PRINTER_ATTRIBUTE_HIDDEN = 0x00000020
PRINTER_ATTRIBUTE_LOCAL = 0x00000040
PRINTER_ATTRIBUTE_ENABLE_DEVQ = 0x00000080
PRINTER_ATTRIBUTE_KEEPPRINTEDJOBS = 0x00000100
PRINTER_ATTRIBUTE_DO_COMPLETE_FIRST = 0x00000200
PRINTER_ATTRIBUTE_WORK_OFFLINE = 0x00000400
PRINTER_ATTRIBUTE_ENABLE_BIDI = 0x00000800
PRINTER_ATTRIBUTE_RAW_ONLY = 0x00001000
PRINTER_ATTRIBUTE_PUBLISHED = 0x00002000

# Win32_Printer PrinterStatus constants
PRINTER_STATUS_OTHER = 1
PRINTER_STATUS_UNKNOWN = 2
PRINTER_STATUS_IDLE = 3
PRINTER_STATUS_PRINTING = 4
PRINTER_STATUS_WARMING_UP = 5
PRINTER_STATUS_STOPPED_PRINTING = 6
PRINTER_STATUS_OFFLINE = 7


def normalize_printer_status(
    work_offline: bool = False,
    printer_status: int = 0,
    extended_status: int = 0,
    attributes: int = 0,
    pnp_present: Optional[bool] = None,
    pnp_status: Optional[str] = None,
    pnp_error_code: Optional[int] = None,
) -> PrinterStatus:
    """Evaluate Windows spooler, WMI, and PnP metrics to determine connectivity status.

    Normalization Rules:
    1. Explicit Offline Flags:
       - WorkOffline == True -> DISCONNECTED
       - attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE (0x0400) -> DISCONNECTED
    2. Extended Status Flags indicating disconnection/unavailability:
       - OFFLINE (8) -> DISCONNECTED
       - NOT_AVAILABLE (13) -> DISCONNECTED
       - PENDING_DELETION (3) -> DISCONNECTED
       - SERVER_UNKNOWN (24) -> DISCONNECTED
    3. WMI PrinterStatus:
       - OFFLINE (7) -> DISCONNECTED
    4. PnP Hardware Level:
       - If correlated PnP device is present and pnp_present is False -> DISCONNECTED
       - If PnP error code indicates device unplugged/not present (e.g. CM_PROB_DEVICE_NOT_THERE = 24) -> DISCONNECTED
    5. Operational/Transient States (PAPER_JAM, PAPER_OUT, BUSY, PRINTING, PAUSED, DOOR_OPEN):
       - These indicate the printer IS physically connected and actively communicating with Windows.
       - Normalized strictly to CONNECTED to prevent false disconnect alarms.
    6. Default / Ambiguous State:
       - If printer queue is installed and not explicitly offline -> CONNECTED.
    """
    # 1. Direct Spooler WorkOffline flag
    if work_offline:
        return PrinterStatus.DISCONNECTED

    # 2. Spooler Attribute bitmask check
    if attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE:
        return PrinterStatus.DISCONNECTED

    # 3. Extended Printer Status checks
    if extended_status in (
        EXTENDED_STATUS_OFFLINE,
        EXTENDED_STATUS_NOT_AVAILABLE,
        EXTENDED_STATUS_PENDING_DELETION,
        EXTENDED_STATUS_SERVER_UNKNOWN,
    ):
        return PrinterStatus.DISCONNECTED

    # 4. Win32_Printer PrinterStatus
    if printer_status == PRINTER_STATUS_OFFLINE:
        return PrinterStatus.DISCONNECTED

    # 5. PnP Hardware Presence check
    if pnp_present is False:
        return PrinterStatus.DISCONNECTED

    if pnp_error_code is not None:
        # ConfigManagerErrorCode 24 = Device does not exist / not present
        # ConfigManagerErrorCode 10 = Device cannot start (often disconnected cable)
        if pnp_error_code in (10, 24):
            return PrinterStatus.DISCONNECTED

    # Operational or healthy state
    return PrinterStatus.CONNECTED
