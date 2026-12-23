"""Automated test suite for Windows USB/PnP Topology & Printer Connection Mapping.

Validates:
- Strict evidence classification (EXACT, DERIVED, UNAVAILABLE).
- Connection type detection (USB, NETWORK, VIRTUAL, BLUETOOTH, SERIAL, PARALLEL).
- USB generation derivation from controller names.
- LocationInformation and LocationPaths parser fidelity.
- Handling of identical printer models (with and without serial numbers).
- Handling of missing/virtual serial numbers without hallucinating data.
- Metadata and device serialization.
"""

import json
import unittest

from agent.src.printers.correlator import (
    PnpDeviceRecord,
    PrinterPnpCorrelator,
    generate_stable_device_identifier,
)
from agent.src.printers.models import (
    PrinterDevice,
    PrinterStatus,
    WindowsPrinterMetadata,
)
from agent.src.printers.topology import (
    ConnectionType,
    EvidenceLevel,
    UsbControllerRecord,
    UsbGeneration,
    UsbHubRecord,
    UsbTopologyInfo,
    build_usb_topology,
    derive_usb_generation_from_controller,
    detect_connection_type,
    parse_location_information,
    parse_location_paths,
)


class TestUsbTopologyMapping(unittest.TestCase):
    """Unit tests for USB and PnP topology extraction and evidence classification."""

    def test_connection_type_detection(self) -> None:
        """Connection types must be properly categorized from port names and drivers."""
        # USB Ports
        self.assertEqual(detect_connection_type("USB001")[0], ConnectionType.USB)
        self.assertEqual(detect_connection_type("USB002")[0], ConnectionType.USB)
        self.assertEqual(detect_connection_type("DOT4_001")[0], ConnectionType.USB)

        # Network Ports
        self.assertEqual(detect_connection_type("192.168.1.100")[0], ConnectionType.NETWORK)
        self.assertEqual(detect_connection_type("IP_10.0.0.50")[0], ConnectionType.NETWORK)
        self.assertEqual(detect_connection_type("TCP_192.168.0.2:9100")[0], ConnectionType.NETWORK)
        self.assertEqual(detect_connection_type("WSD-12345-abcd")[0], ConnectionType.NETWORK)
        self.assertEqual(detect_connection_type("http://printer.local/ipp")[0], ConnectionType.NETWORK)

        # Virtual Ports & Printers
        self.assertEqual(detect_connection_type("PORTPROMPT:")[0], ConnectionType.VIRTUAL)
        self.assertEqual(detect_connection_type("FILE:")[0], ConnectionType.VIRTUAL)
        self.assertEqual(detect_connection_type("NUL:")[0], ConnectionType.VIRTUAL)
        self.assertEqual(
            detect_connection_type("COM1", printer_name="Microsoft Print to PDF")[0],
            ConnectionType.VIRTUAL,
        )
        self.assertEqual(
            detect_connection_type("COM1", driver_name="Microsoft Software Printer Driver")[0],
            ConnectionType.VIRTUAL,
        )

        # Serial and Parallel Legacy Ports
        self.assertEqual(detect_connection_type("COM1")[0], ConnectionType.SERIAL)
        self.assertEqual(detect_connection_type("COM3:")[0], ConnectionType.SERIAL)
        self.assertEqual(detect_connection_type("LPT1")[0], ConnectionType.PARALLEL)
        self.assertEqual(detect_connection_type("LPT2:")[0], ConnectionType.PARALLEL)

        # Bluetooth
        self.assertEqual(detect_connection_type("BTH001")[0], ConnectionType.BLUETOOTH)
        self.assertEqual(detect_connection_type("BTHENUM")[0], ConnectionType.BLUETOOTH)

    def test_usb_generation_derivation(self) -> None:
        """USB generation must be derived from standard Windows USB controller names."""
        self.assertEqual(
            derive_usb_generation_from_controller("Intel(R) USB 3.0 eXtensible Host Controller - 1.0 (xHCI)")[0],
            UsbGeneration.USB_3_0,
        )
        self.assertEqual(
            derive_usb_generation_from_controller("AMD USB 3.10 eXtensible Host Controller")[0],
            UsbGeneration.USB_3_1,
        )
        self.assertEqual(
            derive_usb_generation_from_controller("ASMedia USB 3.2 Gen 2x2 Host Controller")[0],
            UsbGeneration.USB_3_2,
        )
        self.assertEqual(
            derive_usb_generation_from_controller("Intel(R) 82801EB USB2 Enhanced Host Controller - 24DD")[0],
            UsbGeneration.USB_2_0,
        )
        self.assertEqual(
            derive_usb_generation_from_controller("Standard Universal PCI to USB Host Controller (UHCI)")[0],
            UsbGeneration.USB_1_1,
        )
        self.assertEqual(
            derive_usb_generation_from_controller("OpenHCD USB Host Controller")[0],
            UsbGeneration.USB_1_1,
        )
        self.assertEqual(
            derive_usb_generation_from_controller(None)[0],
            UsbGeneration.UNKNOWN,
        )

    def test_location_information_parsing(self) -> None:
        """LocationInformation strings like Port_#0001.Hub_#0002 must parse port and hub numbers."""
        # Standard format
        port, hub, chain = parse_location_information("Port_#0001.Hub_#0002")
        self.assertEqual(port, 1)
        self.assertEqual(hub, 2)
        self.assertEqual(chain, [2, 1])

        # Space/comma format
        port, hub, chain = parse_location_information("Port 4, Hub 3")
        self.assertEqual(port, 4)
        self.assertEqual(hub, 3)

        # Single port number
        port, hub, chain = parse_location_information("Port_#0008")
        self.assertEqual(port, 8)
        self.assertIsNone(hub)

        # Invalid or empty string
        port, hub, chain = parse_location_information("Invalid String")
        self.assertIsNone(port)
        self.assertIsNone(hub)
        self.assertEqual(chain, [])

    def test_location_paths_parsing(self) -> None:
        """DEVPKEY_Device_LocationPaths should be parsed into root controller and port chains."""
        paths = [
            "PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(1)#USB(3)",
            "ACPI(_SB_)#PCI0(0)#USB0(1)",
        ]
        summary = parse_location_paths(paths)
        self.assertIsNotNone(summary)
        self.assertEqual(summary.get("root_bus"), "PCIROOT(0)")
        self.assertIn("PCI(1400)", summary.get("raw_path", ""))
        self.assertEqual(summary.get("hub_chain"), [1, 3])

    def test_usb_printer_with_exact_serial_evidence(self) -> None:
        """A USB printer with verified serial and port produces exact and derived evidence."""
        topology = build_usb_topology(
            device_identifier="USB:VID_1504:PID_0006:SER_SN998877",
            printer_name="POS Receipt Bixolon",
            port_name="USB001",
            driver_name="BIXOLON SRP-350plusIII",
            pnp_device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&2369678F&0&USB001",
            hardware_ids=[
                "USBPRINT\\BIXOLONSRP-350PLUSIII",
                "USB\\VID_1504&PID_0006",
            ],
            usb_vid="1504",
            usb_pid="0006",
            usb_serial="SN998877",
            location_info="Port_#0002.Hub_#0001",
            controller_name="Intel(R) USB 3.0 eXtensible Host Controller - 1.0 (xHCI)",
            controller_id="PCI\\VEN_8086&DEV_8C31&SUBSYS_1234103C",
        )

        self.assertEqual(topology.connection_type, ConnectionType.USB)
        self.assertEqual(topology.usb_vid, "1504")
        self.assertEqual(topology.vid_evidence, EvidenceLevel.EXACT)
        self.assertEqual(topology.usb_pid, "0006")
        self.assertEqual(topology.pid_evidence, EvidenceLevel.EXACT)
        self.assertEqual(topology.usb_serial, "SN998877")
        self.assertEqual(topology.serial_evidence, EvidenceLevel.EXACT)
        self.assertEqual(topology.port_number, 2)
        self.assertEqual(topology.port_evidence, EvidenceLevel.DERIVED)
        self.assertEqual(topology.hub_number, 1)
        self.assertEqual(topology.usb_generation, UsbGeneration.USB_3_0)
        self.assertEqual(topology.generation_evidence, EvidenceLevel.DERIVED)

    def test_usb_printer_without_serial_missing_serial_handling(self) -> None:
        """When hardware lacks a serial number, serial_evidence MUST be UNAVAILABLE without hallucinating."""
        topology = build_usb_topology(
            device_identifier="USB:VID_0A5F:PID_0080:PORT_USB002",
            printer_name="Zebra Desktop Label",
            port_name="USB002",
            driver_name="ZDesigner GK420t",
            pnp_device_id="USBPRINT\\ZEBRAGK420T\\7&12345&0&USB002",
            hardware_ids=["USBPRINT\\ZebraGK420t"],
            usb_vid="0A5F",
            usb_pid="0080",
            usb_serial=None,  # No serial exposed by device
            location_info="Port_#0003.Hub_#0001",
        )

        self.assertEqual(topology.connection_type, ConnectionType.USB)
        self.assertEqual(topology.usb_vid, "0A5F")
        self.assertEqual(topology.vid_evidence, EvidenceLevel.EXACT)
        self.assertEqual(topology.usb_pid, "0080")
        self.assertEqual(topology.pid_evidence, EvidenceLevel.EXACT)
        self.assertIsNone(topology.usb_serial)
        self.assertEqual(topology.serial_evidence, EvidenceLevel.UNAVAILABLE)
        self.assertEqual(topology.port_number, 3)
        self.assertEqual(topology.port_evidence, EvidenceLevel.DERIVED)

    def test_network_printer_topology(self) -> None:
        """Network printers must be classified as NETWORK with USB fields UNAVAILABLE."""
        topology = build_usb_topology(
            device_identifier="SPOOLER:PORT_192.168.1.200:NAME_HP_LASERJET",
            printer_name="HP LaserJet Pro M404",
            port_name="192.168.1.200",
            driver_name="HP LaserJet Pro M404 PCL 6",
            pnp_device_id=None,
        )

        self.assertEqual(topology.connection_type, ConnectionType.NETWORK)
        self.assertIsNone(topology.usb_vid)
        self.assertEqual(topology.vid_evidence, EvidenceLevel.UNAVAILABLE)
        self.assertIsNone(topology.usb_pid)
        self.assertEqual(topology.pid_evidence, EvidenceLevel.UNAVAILABLE)
        self.assertIsNone(topology.usb_serial)
        self.assertEqual(topology.serial_evidence, EvidenceLevel.UNAVAILABLE)
        self.assertIsNone(topology.port_number)
        self.assertEqual(topology.port_evidence, EvidenceLevel.UNAVAILABLE)

    def test_virtual_printer_topology(self) -> None:
        """Virtual printers (e.g. PDF/XPS) must be classified as VIRTUAL."""
        topology = build_usb_topology(
            device_identifier="SPOOLER:PORT_PORTPROMPT:NAME_MICROSOFT_PRINT_TO_PDF",
            printer_name="Microsoft Print to PDF",
            port_name="PORTPROMPT:",
            driver_name="Microsoft Print To PDF",
            pnp_device_id="SWD\\PRINTENUM\\{E434D3D7-611D-4158-9A82-C2B114FEFF0C}",
        )

        self.assertEqual(topology.connection_type, ConnectionType.VIRTUAL)
        self.assertEqual(topology.vid_evidence, EvidenceLevel.UNAVAILABLE)
        self.assertEqual(topology.serial_evidence, EvidenceLevel.UNAVAILABLE)

    def test_multiple_identical_printers_deterministic_mapping(self) -> None:
        """Multiple identical printers with different serials or ports must have distinct identifiers and topology."""
        # Printer A
        top_a = build_usb_topology(
            device_identifier="USB:VID_1504:PID_0006:SER_SERIAL_A",
            printer_name="Receipt Printer 1",
            port_name="USB001",
            driver_name="BIXOLON SRP-350plusIII",
            pnp_device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&11111&0&USB001",
            usb_vid="1504",
            usb_pid="0006",
            usb_serial="SERIAL_A",
            location_info="Port_#0001.Hub_#0001",
        )

        # Printer B (same model, different port & serial)
        top_b = build_usb_topology(
            device_identifier="USB:VID_1504:PID_0006:SER_SERIAL_B",
            printer_name="Receipt Printer 2",
            port_name="USB002",
            driver_name="BIXOLON SRP-350plusIII",
            pnp_device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&22222&0&USB002",
            usb_vid="1504",
            usb_pid="0006",
            usb_serial="SERIAL_B",
            location_info="Port_#0002.Hub_#0001",
        )

        self.assertNotEqual(top_a.device_identifier, top_b.device_identifier)
        self.assertNotEqual(top_a.usb_serial, top_b.usb_serial)
        self.assertEqual(top_a.port_number, 1)
        self.assertEqual(top_b.port_number, 2)
        self.assertEqual(top_a.vid_evidence, EvidenceLevel.EXACT)
        self.assertEqual(top_b.vid_evidence, EvidenceLevel.EXACT)

    def test_serialization_and_metadata_nesting(self) -> None:
        """UsbTopologyInfo must serialize to a clean JSON-serializable dictionary."""
        topology = build_usb_topology(
            device_identifier="USB:VID_1504:PID_0006:SER_BIX_123",
            printer_name="Counter Receipt",
            port_name="USB001",
            driver_name="BIXOLON SRP-350plus",
            pnp_device_id="USBPRINT\\BIXOLONSRP-350PLUS\\7&2369678F&0&USB001",
            usb_vid="1504",
            usb_pid="0006",
            usb_serial="BIX_123",
            location_info="Port_#0001.Hub_#0002",
            controller_name="Intel(R) USB 3.0 eXtensible Host Controller",
        )

        data = topology.to_dict()
        self.assertIsInstance(data, dict)
        self.assertEqual(data["connection_type"], "USB")
        self.assertEqual(data["usb_vid"], "1504")
        self.assertEqual(data["vid_evidence"], "EXACT")
        self.assertEqual(data["port_number"], 1)
        self.assertEqual(data["port_evidence"], "DERIVED")

        # Must be completely JSON encodable
        json_str = json.dumps(data)
        self.assertIn('"connection_type": "USB"', json_str)
        self.assertIn('"usb_vid": "1504"', json_str)

        # Test WindowsPrinterMetadata nesting
        meta = WindowsPrinterMetadata(
            printer_name="Counter Receipt",
            driver_name="BIXOLON SRP-350plus",
            port_name="USB001",
            topology=topology,
            connection_type=topology.connection_type.value,
        )

        meta_dict = meta.to_dict()
        self.assertIn("topology", meta_dict)
        self.assertEqual(meta_dict["topology"]["usb_vid"], "1504")
        self.assertEqual(meta_dict["connection_type"], "USB")
        json_meta = json.dumps(meta_dict)
        self.assertIn('"topology": {', json_meta)


if __name__ == "__main__":
    unittest.main()
