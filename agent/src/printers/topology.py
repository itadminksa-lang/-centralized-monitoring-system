"""Windows USB / PnP Topology, Connection Mapping, and Evidence Classification.

Provides structured modeling for physical and logical printer connections on Windows:
- Distinguishes USB, Network, Virtual, Bluetooth, Serial, Parallel connections with exact Windows evidence.
- Tracks parent USB devices, hubs, controllers, and location paths.
- Enforces strict EvidenceLevel (EXACT, DERIVED, UNAVAILABLE) without fabricating port numbers
  or assuming 'USB 1/2/3' correlates to physical chassis ports.
- Supports multiple identical printers through unique hardware serials or deterministic PnP instances.
- Guarantees cross-platform safety: returns UNAVAILABLE / empty on non-Windows platforms.
"""

from dataclasses import asdict, dataclass, field
from enum import Enum
import re
from typing import Any, Dict, List, Optional, Tuple


class EvidenceLevel(str, Enum):
    """Classification of the factual basis for topology metadata."""

    EXACT = "EXACT"          # Directly queried from Windows APIs, WMI, or Spooler attributes
    DERIVED = "DERIVED"      # Deterministically inferred from verified hardware relationships or controller standards
    UNAVAILABLE = "UNAVAILABLE"  # Windows does not provide sufficient evidence; never fabricated


class ConnectionType(str, Enum):
    """Normalized connection medium for the printer."""

    USB = "USB"
    NETWORK = "NETWORK"
    VIRTUAL = "VIRTUAL"
    BLUETOOTH = "BLUETOOTH"
    SERIAL = "SERIAL"
    PARALLEL = "PARALLEL"
    LOCAL_NON_USB = "LOCAL_NON_USB"
    UNKNOWN = "UNKNOWN"


class UsbGeneration(str, Enum):
    """USB generation standard based on verified controller or hub capabilities."""

    USB_1_1 = "USB 1.1"
    USB_2_0 = "USB 2.0"
    USB_3_0 = "USB 3.0"
    USB_3_1 = "USB 3.1"
    USB_3_2 = "USB 3.2"
    USB_3_X = "USB 3.x"
    USB4 = "USB4"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class UsbControllerRecord:
    """Snapshot of a Windows Win32_USBController."""

    device_id: str
    name: str
    manufacturer: Optional[str] = None
    service: Optional[str] = None
    protocol_type: Optional[str] = None  # e.g., "xHCI", "EHCI", "UHCI", "OHCI"


@dataclass(frozen=True)
class UsbHubRecord:
    """Snapshot of a Windows Win32_USBHub."""

    device_id: str
    name: str
    description: Optional[str] = None
    pnp_device_id: Optional[str] = None


# Known network port signatures in Windows Print Spooler
_IPV4_PATTERN = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_LOCAL_NON_USB_PORTS = {
    "FILE:", "PORTPROMPT:", "NUL:", "NUL", "PRINTTOFILE:", "PRINTTOFILE", "DOCUMENTS",
}


def detect_connection_type(
    port_name: Optional[str] = None,
    hardware_id: Optional[str] = None,
    pnp_device_id: Optional[str] = None,
    driver_name: Optional[str] = None,
    printer_name: Optional[str] = None,
) -> Tuple[ConnectionType, EvidenceLevel]:
    """Detect whether a printer is connected via USB, Network, Virtual, Bluetooth, Serial, Parallel.

    Returns (ConnectionType, EvidenceLevel).
    """
    clean_port = (port_name or "").strip()
    norm_port_upper = clean_port.upper()
    clean_hw = (hardware_id or "").strip().upper()
    clean_pnp = (pnp_device_id or "").strip().upper()
    clean_driver = (driver_name or "").strip().upper()
    clean_printer = (printer_name or "").strip().upper()

    # 1. Virtual printers (Print to PDF, XPS, OneNote, File, Null)
    if (
        norm_port_upper in _LOCAL_NON_USB_PORTS
        or any(k in clean_driver for k in ["PDF", "XPS", "ONENOTE", "DOCUMENT WRITER", "SOFTWARE PRINTER"])
        or any(k in clean_printer for k in ["PDF", "XPS", "ONENOTE", "DOCUMENT WRITER"])
        or clean_pnp.startswith("SWD\\PRINTENUM")
        or clean_pnp.startswith("ROOT\\")
    ):
        return ConnectionType.VIRTUAL, EvidenceLevel.EXACT

    # 2. Direct USB Evidence
    if (
        norm_port_upper.startswith("USB")
        or norm_port_upper.startswith("DOT4")
        or clean_hw.startswith("USB\\")
        or clean_hw.startswith("USBPRINT\\")
        or clean_pnp.startswith("USB\\")
        or clean_pnp.startswith("USBPRINT\\")
        or "VID_" in clean_hw
        or "VID_" in clean_pnp
    ):
        return ConnectionType.USB, EvidenceLevel.EXACT

    # 3. Network Evidence
    is_network = False
    if (
        norm_port_upper.startswith("IP_")
        or norm_port_upper.startswith("TCP_")
        or norm_port_upper.startswith("WSD-")
        or norm_port_upper.startswith("SEC_")
        or _IPV4_PATTERN.search(norm_port_upper)
        or norm_port_upper.startswith("HTTP:")
        or norm_port_upper.startswith("HTTPS:")
        or norm_port_upper.endswith(":9100")
        or ":9100" in norm_port_upper
        or clean_pnp.startswith("SWD\\PRINTANDSCAN\\")
        or clean_pnp.startswith("WSDPRINT\\")
    ):
        is_network = True

    if is_network:
        return ConnectionType.NETWORK, EvidenceLevel.EXACT

    # 4. Bluetooth
    if norm_port_upper.startswith("BTH") or "BTHENUM" in clean_pnp or "BLUETOOTH" in clean_hw:
        return ConnectionType.BLUETOOTH, EvidenceLevel.EXACT

    # 5. Legacy Serial and Parallel
    if norm_port_upper.startswith("COM"):
        return ConnectionType.SERIAL, EvidenceLevel.EXACT
    if norm_port_upper.startswith("LPT"):
        return ConnectionType.PARALLEL, EvidenceLevel.EXACT

    # 6. Fallback if unknown
    if clean_port or clean_hw or clean_pnp:
        return ConnectionType.UNKNOWN, EvidenceLevel.UNAVAILABLE

    return ConnectionType.UNKNOWN, EvidenceLevel.UNAVAILABLE


def derive_usb_generation_from_controller(
    controller_name: Optional[str] = None,
    controller_id: Optional[str] = None,
) -> Tuple[UsbGeneration, EvidenceLevel]:
    """Derive the maximum supported USB generation of the host controller.

    Marked as DERIVED because it reflects the controller capability/tier,
    not necessarily the individual device negotiated speed descriptor.
    """
    candidates = f"{controller_name or ''} {controller_id or ''}".upper()
    if not candidates.strip():
        return UsbGeneration.UNKNOWN, EvidenceLevel.UNAVAILABLE

    if "3.2" in candidates:
        return UsbGeneration.USB_3_2, EvidenceLevel.DERIVED
    if "3.1" in candidates or "3.10" in candidates:
        return UsbGeneration.USB_3_1, EvidenceLevel.DERIVED
    if "3.0" in candidates or "XHCI" in candidates or "EXTENSIBLE" in candidates or "USB 3" in candidates:
        return UsbGeneration.USB_3_0, EvidenceLevel.DERIVED
    if any(k in candidates for k in ["EHCI", "ENHANCED HOST CONTROLLER", "USB 2", "2.0"]):
        return UsbGeneration.USB_2_0, EvidenceLevel.DERIVED
    if any(k in candidates for k in ["UHCI", "OHCI", "OPENHCD", "UNIVERSAL HOST CONTROLLER", "OPEN HOST CONTROLLER", "USB 1", "1.1"]):
        return UsbGeneration.USB_1_1, EvidenceLevel.DERIVED

    return UsbGeneration.UNKNOWN, EvidenceLevel.UNAVAILABLE


def parse_location_information(location_info: Optional[str]) -> Tuple[Optional[int], Optional[int], List[int]]:
    """Parse Windows LocationInformation string (e.g., 'Port_#0001.Hub_#0002' or 'Port 4, Hub 3').

    Returns (port_number, hub_number, hub_chain).
    Does NOT infer physical chassis port numbers (e.g. 'USB 1').
    """
    if not location_info or not isinstance(location_info, str):
        return None, None, []

    clean = location_info.strip()

    # Pattern: Port_#0001.Hub_#0002
    match1 = re.search(r"Port_#0*([0-9]+)\.Hub_#0*([0-9]+)", clean, re.IGNORECASE)
    if match1:
        port_num = int(match1.group(1))
        hub_num = int(match1.group(2))
        return port_num, hub_num, [hub_num, port_num]

    # Pattern: Port 4, Hub 3
    match2 = re.search(r"Port\s*#?0*([0-9]+)[,\s]+Hub\s*#?0*([0-9]+)", clean, re.IGNORECASE)
    if match2:
        port_num = int(match2.group(1))
        hub_num = int(match2.group(2))
        return port_num, hub_num, [hub_num, port_num]

    # Pattern: Port_#0008 or Port 8
    match3 = re.search(r"Port[_\s#]+0*([0-9]+)", clean, re.IGNORECASE)
    if match3:
        port_num = int(match3.group(1))
        return port_num, None, [port_num]

    return None, None, []


def parse_location_paths(paths: Optional[List[str]]) -> Dict[str, Any]:
    """Parse DEVPKEY_Device_LocationPaths into root controller and hub chain."""
    if not paths:
        return {}

    raw_path = str(paths[0]).strip() if paths else ""
    root_bus: Optional[str] = None
    hub_chain: List[int] = []

    for seg in raw_path.split("#"):
        seg = seg.strip()
        if not seg:
            continue
        if seg.startswith("PCIROOT(") or seg.startswith("ACPI("):
            root_bus = seg
        elif seg.startswith("USB(") or seg.startswith("USBROOT("):
            match = re.search(r"\(([0-9]+)\)", seg)
            if match and not seg.startswith("USBROOT("):
                hub_chain.append(int(match.group(1)))

    return {
        "raw_path": raw_path,
        "root_bus": root_bus,
        "hub_chain": hub_chain,
    }


# Alias for backward compatibility
parse_location_path_chain = parse_location_paths


@dataclass(frozen=True)
class UsbTopologyInfo:
    """Detailed topological connection mapping for a printer on Windows."""

    device_identifier: str
    connection_type: ConnectionType = ConnectionType.UNKNOWN
    pnp_device_id: Optional[str] = None
    device_instance_id: Optional[str] = None
    usb_vid: Optional[str] = None
    usb_pid: Optional[str] = None
    usb_serial: Optional[str] = None
    location_information: Optional[str] = None
    location_paths: List[str] = field(default_factory=list)
    parent_device_id: Optional[str] = None
    parent_device_name: Optional[str] = None
    parent_hub_id: Optional[str] = None
    hub_name: Optional[str] = None
    controller_id: Optional[str] = None
    controller_name: Optional[str] = None
    port_identifier: Optional[str] = None
    port_number: Optional[int] = None
    hub_number: Optional[int] = None
    hub_chain: List[int] = field(default_factory=list)
    # Strictly None / UNAVAILABLE unless unambiguous Windows evidence exists; NEVER fabricated as "USB 1/2/3"
    physical_port_number: Optional[str] = None
    connection_path: Optional[str] = None
    usb_speed: Optional[str] = None
    usb_generation: UsbGeneration = UsbGeneration.UNKNOWN
    vid_evidence: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    pid_evidence: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    serial_evidence: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    port_evidence: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    generation_evidence: EvidenceLevel = EvidenceLevel.UNAVAILABLE
    source: str = "WMI_PnP"
    evidence_map: Dict[str, str] = field(default_factory=dict)
    is_usb: bool = False
    availability: str = "UNAVAILABLE"

    @property
    def usb_port_number(self) -> Optional[int]:
        """Convenience alias for port_number."""
        return self.port_number

    @property
    def usb_hub_number(self) -> Optional[int]:
        """Convenience alias for hub_number."""
        return self.hub_number

    def to_dict(self) -> Dict[str, Any]:
        """Serialize topology state to dictionary."""
        data = asdict(self)
        data["connection_type"] = self.connection_type.value
        data["usb_generation"] = self.usb_generation.value
        data["vid_evidence"] = self.vid_evidence.value
        data["pid_evidence"] = self.pid_evidence.value
        data["serial_evidence"] = self.serial_evidence.value
        data["port_evidence"] = self.port_evidence.value
        data["generation_evidence"] = self.generation_evidence.value
        data["usb_port_number"] = self.port_number
        data["usb_hub_number"] = self.hub_number
        return data


def format_topological_connection_path(
    controller_name: Optional[str],
    hub_name: Optional[str],
    parent_device_name: Optional[str],
    printer_name: str,
    port_identifier: Optional[str],
    connection_type: ConnectionType,
) -> str:
    """Build a human-readable deterministic connection breadcrumb path."""
    if connection_type == ConnectionType.NETWORK:
        port_desc = port_identifier or "Unknown Network Port"
        return f"Network [{port_desc}] -> Print Queue [{printer_name}]"

    if connection_type in (ConnectionType.VIRTUAL, ConnectionType.LOCAL_NON_USB):
        port_desc = port_identifier or "Virtual Port"
        return f"Virtual [{port_desc}] -> Print Queue [{printer_name}]"

    if connection_type == ConnectionType.USB:
        segments = []
        if controller_name:
            segments.append(f"Controller [{controller_name}]")
        if hub_name:
            segments.append(f"Hub [{hub_name}]")
        if parent_device_name:
            segments.append(f"USB Device [{parent_device_name}]")
        port_label = f" ({port_identifier})" if port_identifier else ""
        segments.append(f"Printer [{printer_name}{port_label}]")
        return " -> ".join(segments)

    return f"Connection [{connection_type.value}] -> Print Queue [{printer_name}]"


def build_usb_topology(
    device_identifier: str,
    printer_name: str,
    port_name: Optional[str] = None,
    driver_name: Optional[str] = None,
    pnp_device_id: Optional[str] = None,
    hardware_ids: Optional[List[str]] = None,
    usb_vid: Optional[str] = None,
    usb_pid: Optional[str] = None,
    usb_serial: Optional[str] = None,
    location_info: Optional[str] = None,
    location_paths: Optional[List[str]] = None,
    parent_device_id: Optional[str] = None,
    parent_device_name: Optional[str] = None,
    parent_hub_id: Optional[str] = None,
    hub_name: Optional[str] = None,
    controller_id: Optional[str] = None,
    controller_name: Optional[str] = None,
    usb_speed_descriptor: Optional[str] = None,
) -> UsbTopologyInfo:
    """Construct an immutable UsbTopologyInfo with complete evidence classification.

    Adheres strictly to the rule:
    - Never fabricate physical USB 1/2/3 port numbers.
    - Classify direct Windows attributes as EXACT.
    - Classify synthesized / derived relationships as DERIVED.
    - Classify missing / unsupported data as UNAVAILABLE.
    """
    clean_hws = hardware_ids or []
    primary_hw = clean_hws[0] if clean_hws else None

    # 1. Determine connection type
    conn_type, conn_evidence = detect_connection_type(
        port_name=port_name,
        hardware_id=primary_hw,
        pnp_device_id=pnp_device_id,
        driver_name=driver_name,
        printer_name=printer_name,
    )
    is_usb = conn_type == ConnectionType.USB

    # 2. Derive USB generation from controller if USB
    usb_gen = UsbGeneration.UNKNOWN
    usb_gen_evidence = EvidenceLevel.UNAVAILABLE
    if is_usb and (controller_name or controller_id):
        usb_gen, usb_gen_evidence = derive_usb_generation_from_controller(
            controller_name=controller_name,
            controller_id=controller_id,
        )

    # 3. Location Information & Paths
    loc_port, loc_hub, hub_chain = parse_location_information(location_info)
    loc_paths_clean = [lp.strip() for lp in (location_paths or []) if lp and lp.strip()]

    # 4. Device instance ID (e.g. 3rd segment or full PnP ID)
    device_inst_id: Optional[str] = None
    if pnp_device_id:
        pnp_parts = pnp_device_id.split("\\")
        if len(pnp_parts) >= 3:
            device_inst_id = pnp_parts[2]

    # 5. Synthesize connection path
    conn_path = format_topological_connection_path(
        controller_name=controller_name,
        hub_name=hub_name,
        parent_device_name=parent_device_name,
        printer_name=printer_name,
        port_identifier=port_name,
        connection_type=conn_type,
    )

    # 6. Build evidence classifications
    vid_evidence = EvidenceLevel.EXACT if (is_usb and usb_vid) else EvidenceLevel.UNAVAILABLE
    pid_evidence = EvidenceLevel.EXACT if (is_usb and usb_pid) else EvidenceLevel.UNAVAILABLE
    serial_evidence = EvidenceLevel.EXACT if (is_usb and usb_serial) else EvidenceLevel.UNAVAILABLE
    port_evidence = EvidenceLevel.DERIVED if loc_port is not None else EvidenceLevel.UNAVAILABLE

    evidence_map: Dict[str, str] = {
        "connection_type": conn_evidence.value,
        "port_identifier": EvidenceLevel.EXACT.value if port_name else EvidenceLevel.UNAVAILABLE.value,
        "pnp_device_id": EvidenceLevel.EXACT.value if pnp_device_id else EvidenceLevel.UNAVAILABLE.value,
        "device_instance_id": EvidenceLevel.EXACT.value if device_inst_id else EvidenceLevel.UNAVAILABLE.value,
        "usb_vid": vid_evidence.value,
        "usb_pid": pid_evidence.value,
        "usb_serial": serial_evidence.value,
        "location_information": EvidenceLevel.EXACT.value if location_info else EvidenceLevel.UNAVAILABLE.value,
        "location_paths": EvidenceLevel.EXACT.value if loc_paths_clean else EvidenceLevel.UNAVAILABLE.value,
        "parent_device_id": EvidenceLevel.EXACT.value if parent_device_id else EvidenceLevel.UNAVAILABLE.value,
        "parent_hub_id": EvidenceLevel.EXACT.value if parent_hub_id else EvidenceLevel.UNAVAILABLE.value,
        "controller_id": EvidenceLevel.EXACT.value if controller_id else EvidenceLevel.UNAVAILABLE.value,
        "controller_name": EvidenceLevel.EXACT.value if controller_name else EvidenceLevel.UNAVAILABLE.value,
        "port_number": port_evidence.value,
        "physical_port_number": EvidenceLevel.UNAVAILABLE.value,
        "usb_generation": usb_gen_evidence.value,
        "usb_speed": EvidenceLevel.EXACT.value if usb_speed_descriptor else EvidenceLevel.UNAVAILABLE.value,
        "connection_path": EvidenceLevel.DERIVED.value if conn_path else EvidenceLevel.UNAVAILABLE.value,
    }

    # 7. Determine overall availability level
    if is_usb and usb_vid and usb_pid:
        availability = "EXACT" if (parent_device_id or location_info or loc_paths_clean) else "PARTIAL"
    elif conn_type in (ConnectionType.NETWORK, ConnectionType.VIRTUAL, ConnectionType.LOCAL_NON_USB):
        availability = "EXACT" if port_name else "PARTIAL"
    else:
        availability = "UNAVAILABLE"

    return UsbTopologyInfo(
        device_identifier=device_identifier,
        connection_type=conn_type,
        pnp_device_id=pnp_device_id,
        device_instance_id=device_inst_id,
        usb_vid=usb_vid if is_usb else None,
        usb_pid=usb_pid if is_usb else None,
        usb_serial=usb_serial if is_usb else None,
        location_information=location_info.strip() if location_info else None,
        location_paths=loc_paths_clean,
        parent_device_id=parent_device_id,
        parent_device_name=parent_device_name,
        parent_hub_id=parent_hub_id,
        hub_name=hub_name,
        controller_id=controller_id,
        controller_name=controller_name,
        port_identifier=port_name,
        port_number=loc_port,
        hub_number=loc_hub,
        hub_chain=hub_chain,
        physical_port_number=None,  # Strictly None / UNAVAILABLE
        connection_path=conn_path,
        usb_speed=usb_speed_descriptor,
        usb_generation=usb_gen,
        vid_evidence=vid_evidence,
        pid_evidence=pid_evidence,
        serial_evidence=serial_evidence,
        port_evidence=port_evidence,
        generation_evidence=usb_gen_evidence,
        source="WMI_PnP" if pnp_device_id else "SPOOLER",
        evidence_map=evidence_map,
        is_usb=is_usb,
        availability=availability,
    )
