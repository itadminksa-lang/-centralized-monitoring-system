"""Unit tests for WindowsPrinterMonitor discovery, deduplication, and error resilience."""

import unittest
from unittest.mock import patch

from agent.src.printers.correlator import PnpDeviceRecord
from agent.src.printers.models import PrinterStatus
from agent.src.printers.windows import WindowsPrinterMonitor


class MockableWindowsPrinterMonitor(WindowsPrinterMonitor):
    """Subclass allowing controlled testing of Windows WMI and Spooler discovery flows."""

    def __init__(self, wmi_printers=None, spooler_printers=None, pnp_entities=None):
        super().__init__()
        self._is_windows = True  # Emulate Windows platform for test logic
        self._test_wmi = wmi_printers or []
        self._test_spooler = spooler_printers or []
        self._test_pnp = pnp_entities or []

    def _query_wmi_printers(self):
        return list(self._test_wmi)

    def _query_spooler_printers(self):
        return list(self._test_spooler)

    def _query_wmi_pnp_entities(self):
        return list(self._test_pnp)


class TestWindowsPrinterMonitor(unittest.TestCase):
    """Test suite for Windows printer monitoring logic."""

    def test_non_windows_safety(self) -> None:
        """On Linux/macOS, monitor must report unavailable and return 0 devices (no fake data)."""
        monitor = WindowsPrinterMonitor()
        if not monitor._is_windows:
            self.assertFalse(monitor.is_available())
            devices = monitor.discover_printers()
            self.assertEqual(len(devices), 0)

    def test_deduplication_between_wmi_and_spooler(self) -> None:
        """A printer present in both WMI and Spooler must produce exactly one logical PrinterDevice."""
        wmi = [
            {
                "name": "Bixolon SRP-350plus",
                "driver_name": "BIXOLON SRP-350plus",
                "port_name": "USB001",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            }
        ]
        spooler = [
            {
                "name": "Bixolon SRP-350plus",
                "driver_name": "BIXOLON SRP-350plus",
                "port_name": "USB001",
                "work_offline": False,
                "printer_status": 0,
                "extended_status": 0,
                "attributes": 0x40,
            }
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi, spooler_printers=spooler)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 1)
        self.assertEqual(devices[0].name, "Bixolon SRP-350plus")
        self.assertEqual(devices[0].printer_type, "BIXOLON")
        self.assertEqual(devices[0].status, PrinterStatus.CONNECTED)

    def test_pnp_correlation_and_vid_pid_extraction(self) -> None:
        """Discovered printer correlates with PnP entity to extract USB VID/PID and serial."""
        wmi = [
            {
                "name": "Counter Receipt",
                "driver_name": "BIXOLON SRP-350plus",
                "port_name": "USB001",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            }
        ]
        pnp = [
            PnpDeviceRecord(
                device_id="USBPRINT\\BIXOLONSRP-350PLUS\\7&2369678F&0&USB001",
                name="BIXOLON SRP-350plus",
                hardware_ids=[
                    "USBPRINT\\BIXOLONSRP-350PLUS",
                    "USB\\VID_1504&PID_0006\\BIX_SN_999",
                ],
            )
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi, pnp_entities=pnp)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 1)
        device = devices[0]
        self.assertEqual(device.printer_type, "BIXOLON")

        # Verify internal diagnostic metadata was captured
        meta = monitor.get_metadata(device.device_identifier)
        self.assertIsNotNone(meta)
        self.assertEqual(meta.usb_vid, "1504")
        self.assertEqual(meta.usb_pid, "0006")
        self.assertEqual(meta.usb_serial, "BIX_SN_999")
        self.assertEqual(meta.correlation_confidence, "HIGH")

    def test_status_offline_detection(self) -> None:
        """Printer with WorkOffline set to True normalizes to disconnected."""
        wmi = [
            {
                "name": "Zebra Dispatch",
                "driver_name": "ZDesigner ZD421",
                "port_name": "USB002",
                "work_offline": True,  # Offline
                "printer_status": 7,
                "extended_status": 8,
                "attributes": 0x440,
            }
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 1)
        self.assertEqual(devices[0].status, PrinterStatus.DISCONNECTED)

    def test_resilience_to_wmi_query_failure(self) -> None:
        """If WMI fails with an exception, monitor falls back cleanly to Spooler without crashing."""
        monitor = MockableWindowsPrinterMonitor(
            spooler_printers=[
                {
                    "name": "HP LaserJet M404",
                    "driver_name": "HP LaserJet Pro M404",
                    "port_name": "192.168.1.10",
                    "work_offline": False,
                    "printer_status": 0,
                    "extended_status": 0,
                    "attributes": 0x40,
                }
            ]
        )
        # Override _query_wmi_printers to simulate unexpected WMI exception
        def _failing_wmi():
            raise RuntimeError("WMI service temporarily unresponsive")

        monitor._query_wmi_printers = _failing_wmi

        devices = monitor.discover_printers()
        self.assertEqual(len(devices), 1)
        self.assertEqual(devices[0].name, "HP LaserJet M404")
        self.assertEqual(devices[0].printer_type, "HP")

    def test_topology_integration_and_connection_type(self) -> None:
        """Discovered printer populates connection_type and attached UsbTopologyInfo."""
        wmi = [
            {
                "name": "Receipt Front Desk",
                "driver_name": "BIXOLON SRP-350plusIII",
                "port_name": "USB001",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            }
        ]
        pnp = [
            PnpDeviceRecord(
                device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&2369678F&0&USB001",
                name="BIXOLON SRP-350plusIII",
                hardware_ids=[
                    "USB\\VID_1504&PID_0006&REV_0100",
                ],
                location_information="Port_#0001.Hub_#0002",
            )
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi, pnp_entities=pnp)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 1)
        device = devices[0]
        self.assertEqual(device.connection_type, "USB")

        # Check metadata
        meta = monitor.get_metadata(device.device_identifier)
        self.assertIsNotNone(meta)
        self.assertEqual(meta.connection_type, "USB")
        self.assertIsNotNone(meta.topology)

        # Check get_topology method
        top = monitor.get_topology(device.device_identifier)
        self.assertIsNotNone(top)
        self.assertEqual(top.usb_vid, "1504")
        self.assertEqual(top.usb_pid, "0006")
        self.assertEqual(top.port_number, 1)
        self.assertEqual(top.hub_number, 2)
        self.assertEqual(top.port_evidence, "DERIVED")

    def test_parent_usb_pnp_correlation(self) -> None:
        """Printer correlates to parent USB bus entity to capture serial number and parent topology."""
        wmi = [
            {
                "name": "Label Printer",
                "driver_name": "ZDesigner ZD421-203dpi ZPL",
                "port_name": "USB002",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            }
        ]
        pnp = [
            # Child printer queue device
            PnpDeviceRecord(
                device_id="USBPRINT\\ZEBRAZD421\\7&12345&0&USB002",
                name="ZDesigner ZD421-203dpi ZPL",
                hardware_ids=["USBPRINT\\ZebraZD421"],
            ),
            # Parent physical USB device
            PnpDeviceRecord(
                device_id="USB\\VID_0A5F&PID_0165\\ZD421_SERIAL_12345",
                name="USB Printing Support",
                hardware_ids=[
                    "USB\\VID_0A5F&PID_0165&REV_0100",
                    "USB\\VID_0A5F&PID_0165",
                ],
                location_information="Port_#0003.Hub_#0001",
            ),
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi, pnp_entities=pnp)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 1)
        device = devices[0]
        self.assertEqual(device.printer_type, "ZEBRA")

        top = monitor.get_topology(device.device_identifier)
        self.assertIsNotNone(top)
        self.assertEqual(top.usb_vid, "0A5F")
        self.assertEqual(top.usb_pid, "0165")
        self.assertEqual(top.usb_serial, "ZD421_SERIAL_12345")
        self.assertEqual(top.serial_evidence, "EXACT")
        self.assertEqual(top.port_number, 3)

    def test_multiple_identical_printers_usb(self) -> None:
        """Two identical printers of the same model on different USB ports must not collide."""
        wmi = [
            {
                "name": "Bixolon Kitchen 1",
                "driver_name": "BIXOLON SRP-350plusIII",
                "port_name": "USB001",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            },
            {
                "name": "Bixolon Bar 2",
                "driver_name": "BIXOLON SRP-350plusIII",
                "port_name": "USB002",
                "work_offline": False,
                "printer_status": 3,
                "extended_status": 0,
                "attributes": 0x40,
            },
        ]
        pnp = [
            PnpDeviceRecord(
                device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&A1B2C3D4&0&USB001",
                name="BIXOLON SRP-350plusIII",
                hardware_ids=["USB\\VID_1504&PID_0006"],
                location_information="Port_#0001.Hub_#0001",
            ),
            PnpDeviceRecord(
                device_id="USBPRINT\\BIXOLONSRP-350PLUSIII\\7&E5F6G7H8&0&USB002",
                name="BIXOLON SRP-350plusIII",
                hardware_ids=["USB\\VID_1504&PID_0006"],
                location_information="Port_#0002.Hub_#0001",
            ),
        ]

        monitor = MockableWindowsPrinterMonitor(wmi_printers=wmi, pnp_entities=pnp)
        devices = monitor.discover_printers()

        self.assertEqual(len(devices), 2)
        dev1 = next(d for d in devices if d.name == "Bixolon Kitchen 1")
        dev2 = next(d for d in devices if d.name == "Bixolon Bar 2")

        # Distinct identifiers
        self.assertNotEqual(dev1.device_identifier, dev2.device_identifier)

        # Distinct topologies
        top1 = monitor.get_topology(dev1.device_identifier)
        top2 = monitor.get_topology(dev2.device_identifier)
        self.assertIsNotNone(top1)
        self.assertIsNotNone(top2)
        self.assertEqual(top1.port_number, 1)
        self.assertEqual(top2.port_number, 2)


if __name__ == "__main__":
    unittest.main()
