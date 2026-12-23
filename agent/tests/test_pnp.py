"""Unit tests for Windows PnP hardware identifier parsing and USB metadata extraction."""

import unittest

from agent.src.printers.pnp import (
    extract_best_hardware_identity,
    extract_serial_number,
    extract_vid_pid,
    parse_hardware_id,
    ParsedHardwareId,
)


class TestPnpHardwareParser(unittest.TestCase):
    """Test suite for Windows hardware ID parsing, VID/PID extraction, and hex validation."""

    def test_extract_vid_pid_standard_usb(self) -> None:
        hw_id = "USB\\VID_1504&PID_0006\\6&1E6A0D4&0&1"
        vid, pid = extract_vid_pid(hw_id)
        self.assertEqual(vid, "1504")
        self.assertEqual(pid, "0006")

    def test_extract_vid_pid_case_normalization(self) -> None:
        hw_id = "usb\\vid_0a5f&pid_008a"
        vid, pid = extract_vid_pid(hw_id)
        self.assertEqual(vid, "0A5F")
        self.assertEqual(pid, "008A")

    def test_extract_vid_pid_usbprint_bus(self) -> None:
        hw_id = "USBPRINT\\VID_03F0&PID_2B17"
        vid, pid = extract_vid_pid(hw_id)
        self.assertEqual(vid, "03F0")
        self.assertEqual(pid, "2B17")

    def test_extract_vid_pid_dot4_bus(self) -> None:
        hw_id = "DOT4PRT\\VID_03F0&PID_A411&REV_0100"
        vid, pid = extract_vid_pid(hw_id)
        self.assertEqual(vid, "03F0")
        self.assertEqual(pid, "A411")

    def test_invalid_hexadecimal_vid_rejected(self) -> None:
        # 'GGGG' is not valid hex
        hw_id = "USB\\VID_GGGG&PID_0006"
        vid, pid = extract_vid_pid(hw_id)
        self.assertIsNone(vid)
        self.assertEqual(pid, "0006")

    def test_missing_vid_pid_returns_none(self) -> None:
        hw_id = "USBPRINT\\BIXOLONSRP-350PLUS\\7&2369678F&0&USB001"
        vid, pid = extract_vid_pid(hw_id)
        self.assertIsNone(vid)
        self.assertIsNone(pid)

    def test_network_or_virtual_id_returns_none(self) -> None:
        hw_id = "SWD\\PRINTENUM\\{E2E8F47D-8DC4-47B2-B6DB-78BBE9FE8938}"
        vid, pid = extract_vid_pid(hw_id)
        self.assertIsNone(vid)
        self.assertIsNone(pid)

    def test_extract_serial_number(self) -> None:
        hw_id = "USB\\VID_1504&PID_0006\\SERIAL_BIX_12345"
        serial = extract_serial_number(hw_id)
        self.assertEqual(serial, "SERIAL_BIX_12345")

    def test_extract_serial_number_ignores_pnp_subsystem_codes(self) -> None:
        # Instance paths like 6&1E6A0D4&0&1 start with ampersand-based bus indices
        hw_id = "USB\\VID_1504&PID_0006\\&6&1E6A0D4&0&1"
        serial = extract_serial_number(hw_id)
        self.assertIsNone(serial)

    def test_parse_hardware_id_full_record(self) -> None:
        hw_id = "USB\\VID_1504&PID_0006\\SN123456"
        parsed = parse_hardware_id(hw_id)
        self.assertEqual(parsed.bus_type, "USB")
        self.assertEqual(parsed.vid, "1504")
        self.assertEqual(parsed.pid, "0006")
        self.assertEqual(parsed.serial_number, "SN123456")
        self.assertTrue(parsed.is_usb)
        self.assertTrue(parsed.has_vid_pid)

    def test_parse_hardware_id_resilience_to_malformed_input(self) -> None:
        # None, empty string, numbers, whitespace must never throw an uncaught exception
        parsed1 = parse_hardware_id(None)
        self.assertEqual(parsed1.raw_id, "")
        self.assertIsNone(parsed1.vid)

        parsed2 = parse_hardware_id("   ")
        self.assertEqual(parsed2.raw_id, "")

        parsed3 = parse_hardware_id("malformed;;;@@##$$")
        self.assertIsNone(parsed3.vid)
        self.assertIsNone(parsed3.bus_type)

    def test_extract_best_hardware_identity(self) -> None:
        candidates = [
            "USBPRINT\\BIXOLONSRP-350PLUS",
            "USB\\VID_1504&PID_0006\\SN9999",
            "USBPRINT\\7&2369678F&0&USB001",
        ]
        best = extract_best_hardware_identity(candidates)
        self.assertEqual(best.vid, "1504")
        self.assertEqual(best.pid, "0006")
        self.assertTrue(best.has_vid_pid)


if __name__ == "__main__":
    unittest.main()
