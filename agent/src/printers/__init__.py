"""Printer monitoring subsystem interfaces and models."""

from .models import (
    PrinterDevice,
    PrinterStatus,
    WindowsPrinterMetadata,
    classify_printer_type,
    extract_printer_model,
)
from .base import BasePrinterMonitor
from .windows import WindowsPrinterMonitor
from .pnp import parse_hardware_id, extract_vid_pid
from .status_normalizer import normalize_printer_status
from .topology import (
    ConnectionType,
    EvidenceLevel,
    UsbControllerRecord,
    UsbGeneration,
    UsbHubRecord,
    UsbTopologyInfo,
    build_usb_topology,
    detect_connection_type,
    derive_usb_generation_from_controller,
    parse_location_information,
)
from .hp_consumables import (
    ConsumableAvailability,
    ConsumableSource,
    ConsumableType,
    HpConsumablesMonitor,
    HpConsumablesReport,
    HpSnmpConsumableClient,
    HpWindowsDriverConsumableProvider,
    PrinterConsumableInfo,
    calculate_percentage_from_raw,
    extract_hp_part_number,
    extract_ip_or_hostname_from_port,
    is_hp_printer,
    parse_consumable_color_or_type,
    validate_consumable_percentage,
)

__all__ = [
    "PrinterDevice",
    "PrinterStatus",
    "WindowsPrinterMetadata",
    "BasePrinterMonitor",
    "WindowsPrinterMonitor",
    "classify_printer_type",
    "extract_printer_model",
    "parse_hardware_id",
    "extract_vid_pid",
    "normalize_printer_status",
    "ConnectionType",
    "EvidenceLevel",
    "UsbControllerRecord",
    "UsbGeneration",
    "UsbHubRecord",
    "UsbTopologyInfo",
    "build_usb_topology",
    "detect_connection_type",
    "derive_usb_generation_from_controller",
    "parse_location_information",
    "ConsumableAvailability",
    "ConsumableSource",
    "ConsumableType",
    "HpConsumablesMonitor",
    "HpConsumablesReport",
    "HpSnmpConsumableClient",
    "HpWindowsDriverConsumableProvider",
    "PrinterConsumableInfo",
    "calculate_percentage_from_raw",
    "extract_hp_part_number",
    "extract_ip_or_hostname_from_port",
    "is_hp_printer",
    "parse_consumable_color_or_type",
    "validate_consumable_percentage",
]
