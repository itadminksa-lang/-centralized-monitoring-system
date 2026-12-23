"""Unit tests for StatusSyncManager, differential change detection, and offline resilience."""

from unittest.mock import MagicMock
import unittest

from agent.src.communication.exceptions import NetworkTimeoutError
from agent.src.communication.sync_manager import StatusSyncManager
from agent.src.config import AgentConfig
from agent.src.lifecycle import AgentLifecycle
from agent.src.printers.base import BasePrinterMonitor
from agent.src.printers.models import PrinterDevice, PrinterStatus


class DummyPrinterMonitor(BasePrinterMonitor):
    """Deterministic printer monitor for unit testing."""

    def __init__(self, devices=None):
        self.devices = devices or []

    def is_available(self) -> bool:
        return True

    def discover_printers(self):
        return self.devices

    def check_printer_status(self, device_identifier: str):
        for dev in self.devices:
            if dev.device_identifier == device_identifier or dev.name == device_identifier:
                return dev.status
        return PrinterStatus.DISCONNECTED


class TestStatusSyncManager(unittest.TestCase):
    """Test suite for payload generation, change detection, and error resilience."""

    def setUp(self) -> None:
        self.config = AgentConfig(
            control_plane_url="https://monitoring.example.com",
            heartbeat_interval_seconds=30,
            poll_interval_seconds=15,
        )
        self.agent_uuid = "e7f8a9b0-c1d2-4e3f-8a9b-0c1d2e3f4a5b"
        self.mock_transport = MagicMock()
        self.mock_transport.is_configured = True
        self.sync_manager = StatusSyncManager(
            config=self.config,
            agent_uuid=self.agent_uuid,
            transport=self.mock_transport,
        )

    def test_heartbeat_interval_evaluation(self) -> None:
        """Verify should_send_heartbeat respects the configured interval."""
        self.assertTrue(self.sync_manager.should_send_heartbeat(current_time=100.0))
        self.sync_manager._last_heartbeat_time = 100.0

        # After 10s (less than 30s)
        self.assertFalse(self.sync_manager.should_send_heartbeat(current_time=110.0))

        # After 30s
        self.assertTrue(self.sync_manager.should_send_heartbeat(current_time=130.0))

    def test_differential_change_detection_avoidance(self) -> None:
        """Verify unchanged printer status avoids generating status change payloads."""
        p1 = PrinterDevice(
            name="Receipt Printer",
            device_identifier="DEV01",
            printer_type="thermal_receipt",
            status=PrinterStatus.CONNECTED,
        )

        # First cycle: initial snapshot seeds cache
        res1 = self.sync_manager.sync_printer_status_safe([p1])
        self.assertTrue(res1.success)
        self.assertEqual(res1.operation, "snapshot")
        self.mock_transport.send_printer_snapshot.assert_called_once()

        # Second cycle: state remains CONNECTED
        self.mock_transport.reset_mock()
        res2 = self.sync_manager.sync_printer_status_safe([p1])
        self.assertTrue(res2.success)
        self.assertEqual(res2.operation, "status_change")
        self.assertEqual(res2.items_count, 0)
        self.assertIn("avoided", res2.message)
        # Transport must NOT have been called!
        self.mock_transport.send_printer_status_change.assert_not_called()

    def test_status_transition_generates_differential_payload(self) -> None:
        """Verify printer transition (connected -> disconnected) triggers differential change payload."""
        p1_conn = PrinterDevice(
            name="Receipt Printer",
            device_identifier="DEV01",
            printer_type="thermal_receipt",
            status=PrinterStatus.CONNECTED,
        )
        # Seed cache
        self.sync_manager.sync_printer_status_safe([p1_conn])

        # State transition: printer disconnected
        p1_disc = PrinterDevice(
            name="Receipt Printer",
            device_identifier="DEV01",
            printer_type="thermal_receipt",
            status=PrinterStatus.DISCONNECTED,
        )

        self.mock_transport.reset_mock()
        res = self.sync_manager.sync_printer_status_safe([p1_disc])

        self.assertTrue(res.success)
        self.assertEqual(res.operation, "status_change")
        self.assertEqual(res.items_count, 1)
        self.mock_transport.send_printer_status_change.assert_called_once()

        change_payload = self.mock_transport.send_printer_status_change.call_args[0][0]
        self.assertEqual(len(change_payload.changes), 1)
        self.assertEqual(change_payload.changes[0].device_identifier, "DEV01")
        self.assertEqual(change_payload.changes[0].previous_status, "connected")
        self.assertEqual(change_payload.changes[0].new_status, "disconnected")

    def test_unconfigured_api_safe_behavior(self) -> None:
        """Verify that when CONTROL_PLANE_URL is unset, operations return safely without throwing."""
        unconfigured_mgr = StatusSyncManager(
            config=AgentConfig(control_plane_url=None),
            agent_uuid=self.agent_uuid,
        )
        self.assertFalse(unconfigured_mgr.is_api_configured)

        # Heartbeat does not raise
        hb_res = unconfigured_mgr.send_heartbeat_safe()
        self.assertFalse(hb_res.success)
        self.assertIn("not configured", hb_res.message)

        # Snapshot does not raise
        snap_res = unconfigured_mgr.send_snapshot_safe([])
        self.assertFalse(snap_res.success)
        self.assertIn("not configured", snap_res.message)

    def test_transport_error_does_not_crash_lifecycle(self) -> None:
        """Verify that transport network failures are safely caught and do not crash AgentLifecycle."""
        failing_transport = MagicMock()
        failing_transport.is_configured = True
        failing_transport.send_printer_snapshot.side_effect = NetworkTimeoutError("Timeout reaching API")

        failing_sync_mgr = StatusSyncManager(
            config=self.config,
            agent_uuid=self.agent_uuid,
            transport=failing_transport,
        )

        monitor = DummyPrinterMonitor([
            PrinterDevice(
                name="Printer",
                device_identifier="DEV01",
                printer_type="thermal_receipt",
                status=PrinterStatus.CONNECTED,
            )
        ])

        lifecycle = AgentLifecycle(
            config=self.config,
            printer_monitor=monitor,
            sync_manager=failing_sync_mgr,
        )

        lifecycle.initialize()
        # run_once must return 1 device and complete without raising
        discovered_count = lifecycle.run_once()
        self.assertEqual(discovered_count, 1)


if __name__ == "__main__":
    unittest.main()
