"""Unit tests for printer-to-PnP correlation and deterministic device identifier generation."""

import unittest

from agent.src.printers.correlator import (
    PnpDeviceRecord,
    PrinterPnpCorrelator,
    generate_stable_device_identifier,
    normalize_token_string,
)


class TestPrinterPnpCorrelator(unittest.TestCase):
    """Test suite for correlation confidence levels and deterministic device identification."""

    def test_normalize_token_string(self) -> None:
        self.assertEqual(normalize_token_string("Bixolon SRP-350plus III"), "BIXOLONSRP350PLUSIII")
        self.assertEqual(normalize_token_string("USB\\VID_1504&PID_0006"), "USBVID1504PID0006")
        self.assertEqual(normalize_token_string(""), "")
        self.assertEqual(normalize_token_string(None), "")

    def test_high_confidence_port_matching(self) -> None:
        pnp_records = [
            PnpDeviceRecord(
                device_id="USBPRINT\\BIXOLONSRP-350PLUS\\7&2369678F&0&USB001",
                name="BIXOLON SRP-350plus",
                hardware_ids=["USBPRINT\\BIXOLONSRP-350PLUS", "USBPRINT\\VID_1504&PID_0006"],
            ),
            PnpDeviceRecord(
                device_id="USBPRINT\\ZEBRAZD421\\7&98765432&0&USB002",
                name="Zebra ZD421",
                hardware_ids=["USBPRINT\\ZEBRAZD421", "USBPRINT\\VID_0A5F&PID_0123"],
            ),
        ]

        correlator = PrinterPnpCorrelator(pnp_records)

        # Correlate printer with port 'USB001'
        result = correlator.correlate(
            printer_name="Branch Receipt Printer",
            port_name="USB001",
            driver_name="BIXOLON SRP-350plus",
        )

        self.assertEqual(result.confidence, "HIGH")
        self.assertIsNotNone(result.matched_pnp)
        self.assertEqual(result.matched_pnp.name, "BIXOLON SRP-350plus")
        self.assertEqual(result.hardware_info.vid, "1504")
        self.assertEqual(result.hardware_info.pid, "0006")

    def test_high_confidence_driver_exact_match(self) -> None:
        pnp_records = [
            PnpDeviceRecord(
                device_id="SWD\\PRINTENUM\\HP_LASERJET_PRO_M404",
                name="HP LaserJet Pro M404-M405",
                hardware_ids=["USB\\VID_03F0&PID_A411"],
            )
        ]

        correlator = PrinterPnpCorrelator(pnp_records)
        result = correlator.correlate(
            printer_name="Office Document Printer",
            port_name="IP_192.168.1.100",
            driver_name="HP LaserJet Pro M404-M405",
        )

        self.assertEqual(result.confidence, "HIGH")
        self.assertEqual(result.matched_pnp.name, "HP LaserJet Pro M404-M405")

    def test_unresolved_correlation_when_no_evidence_matches(self) -> None:
        pnp_records = [
            PnpDeviceRecord(
                device_id="USB\\VID_046D&PID_C077\\LOGITECH_MOUSE",
                name="Logitech USB Optical Mouse",
                hardware_ids=["USB\\VID_046D&PID_C077"],
            )
        ]

        correlator = PrinterPnpCorrelator(pnp_records)
        result = correlator.correlate(
            printer_name="Zebra Dispatch",
            port_name="COM3",
            driver_name="ZDesigner ZD421-203dpi ZPL",
        )

        # Must not falsely correlate printer with the Logitech mouse!
        self.assertEqual(result.confidence, "UNRESOLVED")
        self.assertIsNone(result.matched_pnp)

    def test_empty_pnp_records_returns_unresolved(self) -> None:
        correlator = PrinterPnpCorrelator([])
        result = correlator.correlate(
            printer_name="Any Printer",
            port_name="USB001",
            driver_name="Any Driver",
        )
        self.assertEqual(result.confidence, "UNRESOLVED")
        self.assertIsNone(result.matched_pnp)

    def test_stable_device_identifier_with_usb_serial(self) -> None:
        ident = generate_stable_device_identifier(
            printer_name="Receipt-01",
            port_name="USB001",
            driver_name="BIXOLON SRP-350plus",
            usb_vid="1504",
            usb_pid="0006",
            usb_serial="SN_BIX_98765",
        )
        self.assertEqual(ident, "USB:VID_1504:PID_0006:SER_SN_BIX_98765")

    def test_stable_device_identifier_with_pnp_id(self) -> None:
        ident = generate_stable_device_identifier(
            printer_name="Zebra Dispatch",
            port_name="USB002",
            driver_name="ZDesigner ZD421",
            pnp_device_id="USBPRINT\\ZEBRA_ZD421\\7&234",
            usb_vid="0A5F",
            usb_pid="0123",
        )
        self.assertEqual(ident, "PNP:USBPRINT\\ZEBRA_ZD421\\7&234")

    def test_stable_device_identifier_spooler_fallback(self) -> None:
        ident = generate_stable_device_identifier(
            printer_name="Kitchen Bixolon",
            port_name="USB003",
            driver_name="BIXOLON SRP-350III",
        )
        self.assertEqual(ident, "SPOOLER:PORT_USB003:NAME_KITCHENBIXOLON")

    def test_device_identifier_is_deterministic_not_random(self) -> None:
        # Same input parameters across multiple calls MUST produce the exact same identifier
        id1 = generate_stable_device_identifier(
            printer_name="Admin HP",
            port_name="192.168.1.50",
            driver_name="HP LaserJet",
        )
        id2 = generate_stable_device_identifier(
            printer_name="Admin HP",
            port_name="192.168.1.50",
            driver_name="HP LaserJet",
        )
        self.assertEqual(id1, id2)
        self.assertTrue(len(id1) > 0)


if __name__ == "__main__":
    unittest.main()
