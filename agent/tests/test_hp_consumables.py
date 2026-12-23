"""Unit test suite for HP Toner and Cartridge Monitoring Subsystem.

Covers all 25 validation scenarios specified in Phase 2 Part 6:
  1. Valid HP printer reporting authentic toner percentage
  2. Monochrome HP printer reporting single black toner
  3. Color HP printer reporting CMYK cartridges
  4. HP printer reporting NOT_AVAILABLE
  5. USB HP printer returning NOT_AVAILABLE when driver/PnP does not expose supplies
  6. Non-HP printer (Bixolon) immediately returning NOT_AVAILABLE (no toner query made)
  7. Non-HP printer (Zebra) immediately returning NOT_AVAILABLE
  8. Non-HP printer (Epson) immediately returning NOT_AVAILABLE
  9. Generic/virtual printer returning NOT_AVAILABLE
  10. Offline HP printer returning NOT_AVAILABLE
  11. Printer queue name containing "HP" but manufacturer is NOT HP ("SHP-100", "PHP Printer")
  12. SNMP reachable HP printer with valid RFC 3805 supply table
  13. SNMP reachable printer where host is not an HP device
  14. SNMP timeout / socket error returning NOT_AVAILABLE without crashing
  15. SNMP unreachable / network failure returning NOT_AVAILABLE
  16. SNMP table reporting raw current/max capacity converted to percentage
  17. Invalid percentage (>100) normalized to NOT_AVAILABLE
  18. Negative percentage (<0) normalized to NOT_AVAILABLE
  19. String percentage correctly converted ("72%" -> 72)
  20. Malformed supply data safely handled
  21. Slow polling interval behavior: fast status checks do not repeatedly query toner
  22. Multiple identical HP printers maintain separate consumable readings
  23. Evidence level classification (EXACT vs UNAVAILABLE)
  24. Source identification (WINDOWS_DRIVER, SNMP, UNAVAILABLE)
  25. Serialization integrity and schema stability
"""

from dataclasses import replace
import socket
import time
import unittest
from unittest.mock import MagicMock, patch

from agent.src.printers.hp_consumables import (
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
from agent.src.printers.models import (
    PrinterDevice,
    PrinterStatus,
    WindowsPrinterMetadata,
)
from agent.src.printers.topology import ConnectionType, EvidenceLevel, UsbTopologyInfo
from agent.src.printers.windows import WindowsPrinterMonitor


class TestHpConsumablesSubsystem(unittest.TestCase):
    """Comprehensive test suite for HP Toner/Cartridge monitoring."""

    def setUp(self) -> None:
        self.monitor = HpConsumablesMonitor(
            is_windows=False,
            poll_interval_seconds=300.0,
            snmp_timeout_seconds=0.5,
            snmp_enabled=True,
        )

    # ------------------------------------------------------------------
    # 1. Valid HP printer reporting authentic toner percentage
    # ------------------------------------------------------------------
    def test_valid_hp_printer_reporting_authentic_toner(self) -> None:
        info = PrinterConsumableInfo(
            printer_id="HP_PRN_01",
            manufacturer="HP",
            model="LaserJet Pro M404dn",
            consumable_type=ConsumableType.BLACK,
            cartridge_name="HP 58A Black Toner Cartridge",
            cartridge_color="Black",
            part_number="CF258A",
            remaining_percent=72,
            source=ConsumableSource.WINDOWS_DRIVER,
        )
        self.assertEqual(info.remaining_percent, 72)
        self.assertEqual(info.availability, "EXACT")
        self.assertEqual(info.evidence_level, EvidenceLevel.EXACT)
        self.assertEqual(info.status, "OK")
        self.assertEqual(info.source, ConsumableSource.WINDOWS_DRIVER)
        self.assertEqual(info.part_number, "CF258A")

    # ------------------------------------------------------------------
    # 2. Monochrome HP printer reporting single black toner
    # ------------------------------------------------------------------
    def test_monochrome_hp_printer_single_black_toner(self) -> None:
        dev = PrinterDevice(
            name="Office LaserJet Mono",
            printer_type="HP",
            manufacturer="HP",
            model="LaserJet P2055dn",
            device_identifier="HP_MONO_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="Office LaserJet Mono",
            driver_name="HP LaserJet P2055 Series PCL6",
            port_name="USB001",
        )

        mock_provider = MagicMock()
        mock_provider.query_driver_consumables.return_value = [
            PrinterConsumableInfo(
                printer_id="HP_MONO_01",
                consumable_type=ConsumableType.BLACK,
                cartridge_name="HP 05A Black Toner",
                cartridge_color="Black",
                part_number="CE505A",
                remaining_percent=45,
                source=ConsumableSource.WINDOWS_DRIVER,
            )
        ]
        self.monitor.driver_provider = mock_provider

        report = self.monitor.get_consumables(dev, meta)
        self.assertTrue(report.is_hp)
        self.assertEqual(report.overall_availability, "EXACT")
        self.assertEqual(len(report.consumables), 1)
        self.assertEqual(report.consumables[0].consumable_type, ConsumableType.BLACK)
        self.assertEqual(report.consumables[0].remaining_percent, 45)

    # ------------------------------------------------------------------
    # 3. Color HP printer reporting CMYK cartridges
    # ------------------------------------------------------------------
    def test_color_hp_printer_reporting_cmyk_cartridges(self) -> None:
        dev = PrinterDevice(
            name="Design Dept Color LaserJet",
            printer_type="HP",
            manufacturer="HP Inc.",
            model="Color LaserJet Pro M454dw",
            device_identifier="HP_COLOR_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="Design Dept Color LaserJet",
            driver_name="HP Color LaserJet Pro M454 PCL 6",
            port_name="IP_192.168.1.150",
        )

        cmyk_supplies = [
            PrinterConsumableInfo(
                printer_id="HP_COLOR_01",
                consumable_type=ConsumableType.BLACK,
                cartridge_name="HP 414A Black",
                cartridge_color="Black",
                part_number="W2020A",
                remaining_percent=85,
                source=ConsumableSource.SNMP,
            ),
            PrinterConsumableInfo(
                printer_id="HP_COLOR_01",
                consumable_type=ConsumableType.CYAN,
                cartridge_name="HP 414A Cyan",
                cartridge_color="Cyan",
                part_number="W2021A",
                remaining_percent=60,
                source=ConsumableSource.SNMP,
            ),
            PrinterConsumableInfo(
                printer_id="HP_COLOR_01",
                consumable_type=ConsumableType.MAGENTA,
                cartridge_name="HP 414A Magenta",
                cartridge_color="Magenta",
                part_number="W2022A",
                remaining_percent=40,
                source=ConsumableSource.SNMP,
            ),
            PrinterConsumableInfo(
                printer_id="HP_COLOR_01",
                consumable_type=ConsumableType.YELLOW,
                cartridge_name="HP 414A Yellow",
                cartridge_color="Yellow",
                part_number="W2023A",
                remaining_percent=10,
                source=ConsumableSource.SNMP,
            ),
        ]

        mock_snmp = MagicMock()
        mock_snmp.query_hp_consumables.return_value = cmyk_supplies
        self.monitor.snmp_client = mock_snmp

        report = self.monitor.get_consumables(dev, meta)
        self.assertTrue(report.is_hp)
        self.assertEqual(report.overall_availability, "EXACT")
        self.assertEqual(len(report.consumables), 4)

        colors = {c.cartridge_color: c.remaining_percent for c in report.consumables}
        self.assertEqual(colors, {"Black": 85, "Cyan": 60, "Magenta": 40, "Yellow": 10})
        # Yellow at 10% should derive LOW status
        yellow = [c for c in report.consumables if c.cartridge_color == "Yellow"][0]
        self.assertEqual(yellow.status, "LOW")

    # ------------------------------------------------------------------
    # 4. HP printer reporting NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_hp_printer_reporting_not_available(self) -> None:
        info = PrinterConsumableInfo(
            printer_id="HP_UNKNOWN",
            manufacturer="HP",
            consumable_type=ConsumableType.BLACK,
            cartridge_name="HP Toner",
            remaining_percent=None,
        )
        self.assertIsNone(info.remaining_percent)
        self.assertEqual(info.availability, "NOT_AVAILABLE")
        self.assertEqual(info.evidence_level, EvidenceLevel.UNAVAILABLE)

    # ------------------------------------------------------------------
    # 5. USB HP printer returning NOT_AVAILABLE when driver does not expose
    # ------------------------------------------------------------------
    def test_usb_hp_printer_not_available_when_driver_silent(self) -> None:
        dev = PrinterDevice(
            name="HP DeskJet USB",
            printer_type="HP",
            manufacturer="HP",
            model="DeskJet 2700",
            device_identifier="HP_USB_SILENT",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="HP DeskJet USB",
            driver_name="HP DeskJet 2700 series",
            port_name="USB001",
        )

        mock_driver = MagicMock()
        mock_driver.query_driver_consumables.return_value = []
        self.monitor.driver_provider = mock_driver

        report = self.monitor.get_consumables(dev, meta)
        self.assertTrue(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")
        self.assertEqual(report.consumables, [])
        self.assertEqual(report.source, ConsumableSource.UNAVAILABLE)
        self.assertIn("USB-connected HP printer without driver-exposed supply data", report.details)

    # ------------------------------------------------------------------
    # 6. Non-HP printer (Bixolon) immediately returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_bixolon_printer_rejected_without_query(self) -> None:
        dev = PrinterDevice(
            name="POS Kitchen Receipt",
            printer_type="BIXOLON",
            manufacturer="BIXOLON",
            model="SRP-350III",
            device_identifier="BIX_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="POS Kitchen Receipt",
            driver_name="BIXOLON SRP-350III",
            port_name="IP_192.168.1.50",
        )

        mock_driver = MagicMock()
        mock_snmp = MagicMock()
        self.monitor.driver_provider = mock_driver
        self.monitor.snmp_client = mock_snmp

        report = self.monitor.get_consumables(dev, meta)
        self.assertFalse(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")
        self.assertEqual(report.consumables, [])
        mock_driver.query_driver_consumables.assert_not_called()
        mock_snmp.query_hp_consumables.assert_not_called()

    # ------------------------------------------------------------------
    # 7. Non-HP printer (Zebra) immediately returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_zebra_printer_rejected_without_query(self) -> None:
        dev = PrinterDevice(
            name="Warehouse Shipping Label",
            printer_type="ZEBRA",
            manufacturer="Zebra Technologies",
            model="ZD420",
            device_identifier="ZEB_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="Warehouse Shipping Label",
            driver_name="ZDesigner ZD420-203dpi ZPL",
            port_name="USB002",
        )

        mock_driver = MagicMock()
        self.monitor.driver_provider = mock_driver

        report = self.monitor.get_consumables(dev, meta)
        self.assertFalse(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")
        mock_driver.query_driver_consumables.assert_not_called()

    # ------------------------------------------------------------------
    # 8. Non-HP printer (Epson) immediately returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_epson_printer_rejected_without_query(self) -> None:
        dev = PrinterDevice(
            name="Epson Receipt",
            printer_type="GENERIC",
            manufacturer="Epson",
            model="TM-T88VI",
            device_identifier="EPS_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="Epson Receipt",
            driver_name="EPSON Advanced Printer Driver 6",
            port_name="IP_10.0.0.120",
        )

        report = self.monitor.get_consumables(dev, meta)
        self.assertFalse(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")

    # ------------------------------------------------------------------
    # 9. Generic / virtual printer returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_generic_virtual_printer_rejected(self) -> None:
        dev = PrinterDevice(
            name="Microsoft Print to PDF",
            printer_type="GENERIC",
            manufacturer="Microsoft",
            model="Print to PDF",
            device_identifier="VIRT_PDF",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="Microsoft Print to PDF",
            driver_name="Microsoft Print To PDF",
            port_name="PORTPROMPT:",
        )

        report = self.monitor.get_consumables(dev, meta)
        self.assertFalse(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")

    # ------------------------------------------------------------------
    # 10. Offline HP printer returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_offline_hp_printer_returns_not_available(self) -> None:
        dev = PrinterDevice(
            name="HP Accounting LaserJet",
            printer_type="HP",
            manufacturer="HP",
            model="LaserJet M608",
            device_identifier="HP_OFFLINE_01",
            status=PrinterStatus.DISCONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="HP Accounting LaserJet",
            driver_name="HP LaserJet M608 PCL 6",
            port_name="IP_192.168.1.100",
            work_offline=True,
        )

        mock_driver = MagicMock()
        mock_snmp = MagicMock()
        self.monitor.driver_provider = mock_driver
        self.monitor.snmp_client = mock_snmp

        report = self.monitor.get_consumables(dev, meta)
        self.assertTrue(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")
        self.assertIn("disconnected / offline", report.details)
        mock_driver.query_driver_consumables.assert_not_called()
        mock_snmp.query_hp_consumables.assert_not_called()

    # ------------------------------------------------------------------
    # 11. Queue name containing 'HP' but manufacturer is NOT HP
    # ------------------------------------------------------------------
    def test_queue_name_contains_hp_but_manufacturer_not_hp(self) -> None:
        # e.g., "SHP-100" (Samsung / Star Micronics) or "PHP Printer"
        dev = PrinterDevice(
            name="SHP-100 Star Labeler",
            printer_type="GENERIC",
            manufacturer="Star Micronics",
            model="TSP100",
            device_identifier="STAR_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="SHP-100 Star Labeler",
            driver_name="Star TSP100 Cutter (TSP143)",
            port_name="USB003",
        )

        self.assertFalse(is_hp_printer(device=dev, metadata=meta, name=dev.name))
        report = self.monitor.get_consumables(dev, meta)
        self.assertFalse(report.is_hp)
        self.assertEqual(report.overall_availability, "NOT_AVAILABLE")

        # Test "PHP Printer" queue name
        self.assertFalse(is_hp_printer(name="PHP Web Order Printer", driver_name="Generic / Text Only"))

    # ------------------------------------------------------------------
    # 12. SNMP reachable HP printer with valid RFC 3805 supply table
    # ------------------------------------------------------------------
    def test_snmp_reachable_hp_printer_rfc3805(self) -> None:
        client = HpSnmpConsumableClient()
        with patch.object(client, "query_single_oid") as mock_descr, \
             patch.object(client, "walk_column") as mock_walk:

            mock_descr.return_value = "HP LaserJet M404dn Firmware 20201021"
            mock_walk.side_effect = [
                # descriptions
                {"1": "Black Cartridge HP CF258A"},
                # max capacities
                {"1": 3000},
                # current levels
                {"1": 2100},
                # types (3 = toner)
                {"1": 3},
                # classes (3 = consumed)
                {"1": 3},
            ]

            consumables = client.query_hp_consumables("192.168.1.88", printer_id="HP_NET_01")
            self.assertEqual(len(consumables), 1)
            c = consumables[0]
            self.assertEqual(c.consumable_type, ConsumableType.BLACK)
            self.assertEqual(c.cartridge_color, "Black")
            self.assertEqual(c.part_number, "CF258A")
            # 2100 / 3000 = 70%
            self.assertEqual(c.remaining_percent, 70)
            self.assertEqual(c.availability, "EXACT")
            self.assertEqual(c.source, ConsumableSource.SNMP)

    # ------------------------------------------------------------------
    # 13. SNMP reachable printer where host is not an HP device
    # ------------------------------------------------------------------
    def test_snmp_reachable_host_not_hp(self) -> None:
        client = HpSnmpConsumableClient()
        with patch.object(client, "query_single_oid") as mock_descr:
            mock_descr.return_value = "Cisco IOS Switch C2960"

            consumables = client.query_hp_consumables("192.168.1.1", printer_id="SWITCH_01")
            self.assertEqual(consumables, [])

    # ------------------------------------------------------------------
    # 14. SNMP timeout / socket error returning NOT_AVAILABLE without crashing
    # ------------------------------------------------------------------
    def test_snmp_timeout_returns_not_available_safely(self) -> None:
        client = HpSnmpConsumableClient(timeout_seconds=0.1)
        with patch.object(client, "send_and_receive", return_value=None):
            consumables = client.query_hp_consumables("10.255.255.1", printer_id="HP_TIMEOUT")
            self.assertEqual(consumables, [])

    # ------------------------------------------------------------------
    # 15. SNMP unreachable / network failure returning NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_snmp_network_failure_handling(self) -> None:
        client = HpSnmpConsumableClient(timeout_seconds=0.1)
        with patch.object(client, "send_and_receive", side_effect=socket.error("Host unreachable")):
            val = client.query_single_oid("192.168.99.99", "1.3.6.1.2.1.1.1.0")
            self.assertIsNone(val)

    # ------------------------------------------------------------------
    # 16. SNMP table reporting raw current/max capacity converted to percentage
    # ------------------------------------------------------------------
    def test_raw_current_max_capacity_percentage_conversion(self) -> None:
        # RFC 3805 valid calculation
        self.assertEqual(calculate_percentage_from_raw(500, 1000), 50)
        self.assertEqual(calculate_percentage_from_raw(720, 1000), 72)
        self.assertEqual(calculate_percentage_from_raw(0, 5000), 0)
        self.assertEqual(calculate_percentage_from_raw(5000, 5000), 100)

        # RFC 3805 special codes (-1 unknown, -2 undetermined, -3 some remaining)
        self.assertIsNone(calculate_percentage_from_raw(-1, 1000))
        self.assertIsNone(calculate_percentage_from_raw(500, -1))
        self.assertIsNone(calculate_percentage_from_raw(-3, 1000))

        # Hardware defect: level > max capacity must return None
        self.assertIsNone(calculate_percentage_from_raw(1200, 1000))

    # ------------------------------------------------------------------
    # 17. Invalid percentage (>100) normalized to NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_invalid_percentage_greater_than_100(self) -> None:
        self.assertIsNone(validate_consumable_percentage(101))
        self.assertIsNone(validate_consumable_percentage(250))
        self.assertIsNone(validate_consumable_percentage("120%"))

        info = PrinterConsumableInfo(
            printer_id="HP_TEST",
            remaining_percent=150,
        )
        self.assertIsNone(info.remaining_percent)
        self.assertEqual(info.availability, "NOT_AVAILABLE")
        self.assertEqual(info.evidence_level, EvidenceLevel.UNAVAILABLE)

    # ------------------------------------------------------------------
    # 18. Negative percentage (<0) normalized to NOT_AVAILABLE
    # ------------------------------------------------------------------
    def test_negative_percentage_normalized(self) -> None:
        self.assertIsNone(validate_consumable_percentage(-1))
        self.assertIsNone(validate_consumable_percentage(-50))
        self.assertIsNone(validate_consumable_percentage("-10%"))

        info = PrinterConsumableInfo(
            printer_id="HP_TEST",
            remaining_percent=-5,
        )
        self.assertIsNone(info.remaining_percent)
        self.assertEqual(info.availability, "NOT_AVAILABLE")
        self.assertEqual(info.evidence_level, EvidenceLevel.UNAVAILABLE)

    # ------------------------------------------------------------------
    # 19. String percentage correctly converted ("72%" -> 72)
    # ------------------------------------------------------------------
    def test_string_percentage_converted_safely(self) -> None:
        self.assertEqual(validate_consumable_percentage("72%"), 72)
        self.assertEqual(validate_consumable_percentage(" 45 % "), 45)
        self.assertEqual(validate_consumable_percentage("100%"), 100)
        self.assertEqual(validate_consumable_percentage("0%"), 0)
        self.assertEqual(validate_consumable_percentage("10.4"), 10)
        self.assertEqual(validate_consumable_percentage("10.6"), 11)

    # ------------------------------------------------------------------
    # 20. Malformed supply data safely handled
    # ------------------------------------------------------------------
    def test_malformed_supply_data_handled(self) -> None:
        self.assertIsNone(validate_consumable_percentage("NaN"))
        self.assertIsNone(validate_consumable_percentage("Infinity"))
        self.assertIsNone(validate_consumable_percentage("UNKNOWN"))
        self.assertIsNone(validate_consumable_percentage(None))
        self.assertIsNone(validate_consumable_percentage([]))

        info = PrinterConsumableInfo(
            printer_id="HP_TEST",
            remaining_percent="CorruptHexValue0xDEAD",  # type: ignore
        )
        self.assertIsNone(info.remaining_percent)
        self.assertEqual(info.availability, "NOT_AVAILABLE")

    # ------------------------------------------------------------------
    # 21. Slow polling interval behavior: caching protects fast loop
    # ------------------------------------------------------------------
    def test_slow_polling_cache_behavior(self) -> None:
        dev = PrinterDevice(
            name="HP Laser Shared",
            printer_type="HP",
            manufacturer="HP",
            model="LaserJet Pro",
            device_identifier="HP_SHARED_01",
            status=PrinterStatus.CONNECTED,
        )
        meta = WindowsPrinterMetadata(
            printer_name="HP Laser Shared",
            driver_name="HP LaserJet Pro PCL 6",
            port_name="IP_10.0.0.40",
        )

        mock_snmp = MagicMock()
        mock_snmp.query_hp_consumables.return_value = [
            PrinterConsumableInfo(
                printer_id="HP_SHARED_01",
                consumable_type=ConsumableType.BLACK,
                cartridge_name="HP 58A",
                remaining_percent=88,
                source=ConsumableSource.SNMP,
            )
        ]
        self.monitor.snmp_client = mock_snmp

        # First query: populates cache
        r1 = self.monitor.get_consumables(dev, meta)
        self.assertEqual(r1.overall_availability, "EXACT")
        self.assertEqual(mock_snmp.query_hp_consumables.call_count, 1)

        # Subsequent fast query (within 300s): must use cache
        r2 = self.monitor.get_consumables(dev, meta)
        self.assertEqual(r2.overall_availability, "EXACT")
        self.assertEqual(mock_snmp.query_hp_consumables.call_count, 1)  # No second SNMP call!

        # Force refresh: bypasses cache
        r3 = self.monitor.get_consumables(dev, meta, force_refresh=True)
        self.assertEqual(r3.overall_availability, "EXACT")
        self.assertEqual(mock_snmp.query_hp_consumables.call_count, 2)

    # ------------------------------------------------------------------
    # 22. Multiple identical HP printers maintain separate consumable readings
    # ------------------------------------------------------------------
    def test_multiple_identical_hp_printers_isolated(self) -> None:
        dev1 = PrinterDevice(
            name="HP LaserJet Counter 1",
            printer_type="HP",
            manufacturer="HP",
            model="LaserJet M404dn",
            device_identifier="DEV_HP_M404_PORT1",
            status=PrinterStatus.CONNECTED,
        )
        meta1 = WindowsPrinterMetadata(
            printer_name="HP LaserJet Counter 1",
            driver_name="HP LaserJet Pro M404",
            port_name="IP_192.168.1.101",
        )

        dev2 = PrinterDevice(
            name="HP LaserJet Counter 2",
            printer_type="HP",
            manufacturer="HP",
            model="LaserJet M404dn",
            device_identifier="DEV_HP_M404_PORT2",
            status=PrinterStatus.CONNECTED,
        )
        meta2 = WindowsPrinterMetadata(
            printer_name="HP LaserJet Counter 2",
            driver_name="HP LaserJet Pro M404",
            port_name="IP_192.168.1.102",
        )

        mock_snmp = MagicMock()

        def side_effect(host, **kwargs):
            if host == "192.168.1.101":
                return [
                    PrinterConsumableInfo(
                        printer_id="DEV_HP_M404_PORT1",
                        consumable_type=ConsumableType.BLACK,
                        remaining_percent=92,
                        source=ConsumableSource.SNMP,
                    )
                ]
            else:
                return [
                    PrinterConsumableInfo(
                        printer_id="DEV_HP_M404_PORT2",
                        consumable_type=ConsumableType.BLACK,
                        remaining_percent=15,
                        source=ConsumableSource.SNMP,
                    )
                ]

        mock_snmp.query_hp_consumables.side_effect = side_effect
        self.monitor.snmp_client = mock_snmp

        rep1 = self.monitor.get_consumables(dev1, meta1)
        rep2 = self.monitor.get_consumables(dev2, meta2)

        self.assertEqual(rep1.device_identifier, "DEV_HP_M404_PORT1")
        self.assertEqual(rep1.consumables[0].remaining_percent, 92)

        self.assertEqual(rep2.device_identifier, "DEV_HP_M404_PORT2")
        self.assertEqual(rep2.consumables[0].remaining_percent, 15)

    # ------------------------------------------------------------------
    # 23. Evidence level classification (EXACT vs UNAVAILABLE)
    # ------------------------------------------------------------------
    def test_evidence_level_classification(self) -> None:
        exact_c = PrinterConsumableInfo(
            printer_id="HP_1",
            remaining_percent=65,
            source=ConsumableSource.WINDOWS_DRIVER,
        )
        self.assertEqual(exact_c.evidence_level, EvidenceLevel.EXACT)

        unavail_c = PrinterConsumableInfo(
            printer_id="HP_2",
            remaining_percent=None,
            source=ConsumableSource.UNAVAILABLE,
        )
        self.assertEqual(unavail_c.evidence_level, EvidenceLevel.UNAVAILABLE)

    # ------------------------------------------------------------------
    # 24. Source identification (WINDOWS_DRIVER, SNMP, UNAVAILABLE)
    # ------------------------------------------------------------------
    def test_source_identification(self) -> None:
        c_driver = PrinterConsumableInfo(
            printer_id="HP_DRV",
            remaining_percent=80,
            source=ConsumableSource.WINDOWS_DRIVER,
        )
        self.assertEqual(c_driver.source, ConsumableSource.WINDOWS_DRIVER)

        c_snmp = PrinterConsumableInfo(
            printer_id="HP_SNMP",
            remaining_percent=40,
            source=ConsumableSource.SNMP,
        )
        self.assertEqual(c_snmp.source, ConsumableSource.SNMP)

        c_unavail = PrinterConsumableInfo(
            printer_id="HP_NONE",
            remaining_percent=None,
            source=ConsumableSource.UNAVAILABLE,
        )
        self.assertEqual(c_unavail.source, ConsumableSource.UNAVAILABLE)

    # ------------------------------------------------------------------
    # 25. Serialization integrity and schema stability
    # ------------------------------------------------------------------
    def test_serialization_integrity(self) -> None:
        info = PrinterConsumableInfo(
            printer_id="HP_SERIALIZE_01",
            manufacturer="HP",
            model="LaserJet Enterprise M507",
            consumable_type=ConsumableType.BLACK,
            cartridge_name="HP 89A Black Toner Cartridge",
            cartridge_color="Black",
            part_number="CF289A",
            serial_number="SER-TONER-9912",
            remaining_percent=55,
            remaining_level_raw=2750,
            capacity_raw=5000,
            source=ConsumableSource.SNMP,
        )

        d = info.to_dict()
        self.assertEqual(d["printer_id"], "HP_SERIALIZE_01")
        self.assertEqual(d["manufacturer"], "HP")
        self.assertEqual(d["consumable_type"], "BLACK")
        self.assertEqual(d["cartridge_name"], "HP 89A Black Toner Cartridge")
        self.assertEqual(d["part_number"], "CF289A")
        self.assertEqual(d["remaining_percent"], 55)
        self.assertEqual(d["remaining_level_raw"], 2750)
        self.assertEqual(d["capacity_raw"], 5000)
        self.assertEqual(d["source"], "SNMP")
        self.assertEqual(d["evidence_level"], "EXACT")
        self.assertEqual(d["availability"], "EXACT")
        self.assertTrue(d["collected_at"].endswith("Z"))

        report = HpConsumablesReport(
            device_identifier="HP_SERIALIZE_01",
            printer_name="Office HP M507",
            is_hp=True,
            consumables=[info],
            overall_availability="EXACT",
            source=ConsumableSource.SNMP,
            details="Retrieved via SNMP",
        )
        rd = report.to_dict()
        self.assertEqual(rd["device_identifier"], "HP_SERIALIZE_01")
        self.assertTrue(rd["is_hp"])
        self.assertEqual(rd["overall_availability"], "EXACT")
        self.assertEqual(len(rd["consumables"]), 1)

    # ------------------------------------------------------------------
    # Additional: Color / Part number parsing tests
    # ------------------------------------------------------------------
    def test_color_and_part_number_extraction(self) -> None:
        self.assertEqual(extract_hp_part_number("HP LaserJet Black Cartridge CF258A"), "CF258A")
        self.assertEqual(extract_hp_part_number("Cyan Cartridge HP 414A"), "HP 414A")
        self.assertEqual(extract_hp_part_number("W1470X Extra High Yield"), "W1470X")
        self.assertIsNone(extract_hp_part_number("Standard Black Toner Unit"))

        c_type, color = parse_consumable_color_or_type("HP LaserJet Black Print Cartridge")
        self.assertEqual(c_type, ConsumableType.BLACK)
        self.assertEqual(color, "Black")

        c_type, color = parse_consumable_color_or_type("Cyan Toner Cartridge")
        self.assertEqual(c_type, ConsumableType.CYAN)
        self.assertEqual(color, "Cyan")

        c_type, color = parse_consumable_color_or_type("HP Photo Black Ink Cartridge")
        self.assertEqual(c_type, ConsumableType.PHOTO_BLACK)
        self.assertEqual(color, "Photo Black")

    # ------------------------------------------------------------------
    # Additional: Port extraction for IP addresses
    # ------------------------------------------------------------------
    def test_extract_ip_from_port(self) -> None:
        self.assertEqual(extract_ip_or_hostname_from_port("IP_192.168.1.50"), "192.168.1.50")
        self.assertEqual(extract_ip_or_hostname_from_port("10.0.0.22"), "10.0.0.22")
        self.assertEqual(extract_ip_or_hostname_from_port("TCP_172.16.0.5_9100"), "172.16.0.5")
        self.assertEqual(extract_ip_or_hostname_from_port("printer-acct.corp.local"), "printer-acct.corp.local")

        # USB or virtual ports must return None
        self.assertIsNone(extract_ip_or_hostname_from_port("USB001"))
        self.assertIsNone(extract_ip_or_hostname_from_port("COM1"))
        self.assertIsNone(extract_ip_or_hostname_from_port("LPT1"))
        self.assertIsNone(extract_ip_or_hostname_from_port("PORTPROMPT:"))
        self.assertIsNone(extract_ip_or_hostname_from_port(None))


class TestWindowsPrinterMonitorConsumablesIntegration(unittest.TestCase):
    """Integration test suite verifying WindowsPrinterMonitor consumable queries."""

    def test_monitor_hp_consumables_attached_to_metadata(self) -> None:
        monitor = WindowsPrinterMonitor(
            discovery_interval_seconds=60.0,
            consumable_poll_interval_seconds=300.0,
        )

        fake_devices = [
            PrinterDevice(
                name="HP OfficeJet Pro",
                printer_type="HP",
                manufacturer="HP",
                model="OfficeJet Pro 9010",
                device_identifier="DEV_HP_9010",
                status=PrinterStatus.CONNECTED,
            )
        ]
        monitor._device_cache = {d.device_identifier: d for d in fake_devices}
        meta = WindowsPrinterMetadata(
            printer_name="HP OfficeJet Pro",
            driver_name="HP OfficeJet Pro 9010 series",
            port_name="IP_192.168.1.75",
        )
        monitor._metadata_cache = {"DEV_HP_9010": meta}

        # Mock consumable monitor response
        expected_report = HpConsumablesReport(
            device_identifier="DEV_HP_9010",
            printer_name="HP OfficeJet Pro",
            is_hp=True,
            consumables=[
                PrinterConsumableInfo(
                    printer_id="DEV_HP_9010",
                    consumable_type=ConsumableType.BLACK,
                    cartridge_name="HP 962 Black",
                    remaining_percent=60,
                    source=ConsumableSource.SNMP,
                )
            ],
            overall_availability="EXACT",
            source=ConsumableSource.SNMP,
        )

        with patch.object(monitor._consumables_monitor, "get_consumables", return_value=expected_report):
            rep = monitor.get_hp_consumables("DEV_HP_9010")
            self.assertIsNotNone(rep)
            self.assertEqual(rep.overall_availability, "EXACT")
            self.assertEqual(rep.consumables[0].remaining_percent, 60)

            # Check that metadata cache was updated
            updated_meta = monitor.get_metadata("DEV_HP_9010")
            self.assertIsNotNone(updated_meta)
            self.assertEqual(updated_meta.consumables, expected_report)
            self.assertIn("consumables", updated_meta.to_dict())


if __name__ == "__main__":
    unittest.main()
