"""Unit tests for printer models and type classification."""

import unittest

from agent.src.printers.models import (
    PrinterDevice,
    PrinterStatus,
    classify_printer_type,
)


class TestPrinterModels(unittest.TestCase):
    """Test suite for PrinterDevice, PrinterStatus, and type classifier."""

    def test_printer_status_enum_values(self) -> None:
        self.assertEqual(PrinterStatus.CONNECTED.value, "connected")
        self.assertEqual(PrinterStatus.DISCONNECTED.value, "disconnected")
        self.assertEqual(len(PrinterStatus), 2)  # Strictly two states

    def test_valid_printer_device_creation(self) -> None:
        device = PrinterDevice(
            name="Receipt-01",
            printer_type="BIXOLON",
            manufacturer="Bixolon Co.",
            model="SRP-350III",
            device_identifier="USB\\VID_1504&PID_0006",
            status=PrinterStatus.CONNECTED,
        )
        self.assertEqual(device.name, "Receipt-01")
        self.assertEqual(device.printer_type, "BIXOLON")
        self.assertEqual(device.status, PrinterStatus.CONNECTED)
        self.assertTrue(device.is_active)

    def test_string_status_normalized_to_enum(self) -> None:
        device = PrinterDevice(
            name="Zebra-Dispatch",
            printer_type="ZEBRA",
            status="connected",  # type: ignore
        )
        self.assertEqual(device.status, PrinterStatus.CONNECTED)

        device_disc = PrinterDevice(
            name="Zebra-Dispatch",
            printer_type="ZEBRA",
            status="disconnected",  # type: ignore
        )
        self.assertEqual(device_disc.status, PrinterStatus.DISCONNECTED)

    def test_invalid_status_raises_error(self) -> None:
        with self.assertRaises(ValueError):
            PrinterDevice(
                name="Test-Printer",
                printer_type="HP",
                status="warning",  # type: ignore
            )

    def test_empty_printer_name_raises_error(self) -> None:
        with self.assertRaises(ValueError):
            PrinterDevice(
                name="",
                printer_type="HP",
                status=PrinterStatus.CONNECTED,
            )

        with self.assertRaises(ValueError):
            PrinterDevice(
                name="   ",
                printer_type="HP",
                status=PrinterStatus.CONNECTED,
            )

    def test_type_classification_bixolon(self) -> None:
        self.assertEqual(classify_printer_type("BIXOLON Thermal Printer"), "BIXOLON")
        self.assertEqual(classify_printer_type("SRP-350plus"), "BIXOLON")
        self.assertEqual(classify_printer_type("Kitchen-01", model="SLP-TX400"), "BIXOLON")

    def test_type_classification_zebra(self) -> None:
        self.assertEqual(classify_printer_type("Zebra ZD421"), "ZEBRA")
        self.assertEqual(classify_printer_type("Dispatch Label", model="GK420d"), "ZEBRA")
        self.assertEqual(classify_printer_type("Barcode", manufacturer="Zebra Technologies"), "ZEBRA")

    def test_type_classification_hp(self) -> None:
        self.assertEqual(classify_printer_type("HP LaserJet Pro"), "HP")
        self.assertEqual(classify_printer_type("Admin Invoice", model="LaserJet M404"), "HP")
        self.assertEqual(classify_printer_type("Counter Doc", manufacturer="Hewlett-Packard"), "HP")

    def test_type_classification_generic(self) -> None:
        self.assertEqual(classify_printer_type("Unknown Virtual PDF Printer"), "GENERIC")

    def test_serialization_to_dict(self) -> None:
        device = PrinterDevice(
            name="FrontDesk-HP",
            printer_type="HP",
            model="LaserJet M404dn",
            device_identifier="USB001",
            status=PrinterStatus.DISCONNECTED,
        )
        data = device.to_dict()
        self.assertEqual(data["name"], "FrontDesk-HP")
        self.assertEqual(data["status"], "disconnected")
        self.assertEqual(data["printer_type"], "HP")
        self.assertIsInstance(data["status"], str)


if __name__ == "__main__":
    unittest.main()
