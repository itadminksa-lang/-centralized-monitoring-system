"""Unit tests for Windows printer status normalization logic."""

import unittest

from agent.src.printers.models import PrinterStatus
from agent.src.printers.status_normalizer import (
    EXTENDED_STATUS_DOOR_OPEN,
    EXTENDED_STATUS_NOT_AVAILABLE,
    EXTENDED_STATUS_OFFLINE,
    EXTENDED_STATUS_PAPER_JAM,
    EXTENDED_STATUS_PAPER_OUT,
    EXTENDED_STATUS_PAUSED,
    EXTENDED_STATUS_PENDING_DELETION,
    EXTENDED_STATUS_PRINTING,
    EXTENDED_STATUS_SERVER_UNKNOWN,
    EXTENDED_STATUS_TONER_LOW,
    PRINTER_ATTRIBUTE_WORK_OFFLINE,
    PRINTER_STATUS_IDLE,
    PRINTER_STATUS_OFFLINE,
    normalize_printer_status,
)


class TestPrinterStatusNormalizer(unittest.TestCase):
    """Test suite verifying strictly two-state normalization and avoidance of false alarms."""

    def test_default_healthy_printer_is_connected(self) -> None:
        status = normalize_printer_status(
            work_offline=False,
            printer_status=PRINTER_STATUS_IDLE,
            extended_status=0,
            attributes=0x00000040,  # PRINTER_ATTRIBUTE_LOCAL
        )
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_work_offline_flag_is_disconnected(self) -> None:
        status = normalize_printer_status(work_offline=True)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_spooler_work_offline_attribute_bitmask_is_disconnected(self) -> None:
        status = normalize_printer_status(
            work_offline=False,
            attributes=PRINTER_ATTRIBUTE_WORK_OFFLINE,
        )
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_extended_status_offline_is_disconnected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_OFFLINE)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_extended_status_not_available_is_disconnected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_NOT_AVAILABLE)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_extended_status_pending_deletion_is_disconnected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_PENDING_DELETION)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_extended_status_server_unknown_is_disconnected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_SERVER_UNKNOWN)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_printer_status_offline_is_disconnected(self) -> None:
        status = normalize_printer_status(printer_status=PRINTER_STATUS_OFFLINE)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_pnp_unplugged_presence_is_disconnected(self) -> None:
        status = normalize_printer_status(pnp_present=False)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_pnp_device_not_there_error_code_is_disconnected(self) -> None:
        # ConfigManagerErrorCode 24 = CM_PROB_DEVICE_NOT_THERE
        status = normalize_printer_status(pnp_error_code=24)
        self.assertEqual(status, PrinterStatus.DISCONNECTED)

    def test_transient_paper_out_remains_connected(self) -> None:
        """Printer is out of paper but hardware remains actively connected to host."""
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_PAPER_OUT)
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_transient_paper_jam_remains_connected(self) -> None:
        """Printer has paper jam but USB communication is intact."""
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_PAPER_JAM)
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_transient_door_open_remains_connected(self) -> None:
        """Printer door is open but hardware remains connected."""
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_DOOR_OPEN)
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_transient_toner_low_remains_connected(self) -> None:
        """Toner low is a supply state, not a disconnection state."""
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_TONER_LOW)
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_transient_active_printing_remains_connected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_PRINTING)
        self.assertEqual(status, PrinterStatus.CONNECTED)

    def test_transient_paused_remains_connected(self) -> None:
        status = normalize_printer_status(extended_status=EXTENDED_STATUS_PAUSED)
        self.assertEqual(status, PrinterStatus.CONNECTED)


if __name__ == "__main__":
    unittest.main()
