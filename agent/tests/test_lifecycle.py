"""Unit tests for agent lifecycle management."""

from pathlib import Path
import shutil
import tempfile
from typing import List
import unittest

from agent.src.config import AgentConfig
from agent.src.lifecycle import AgentLifecycle, LifecycleState
from agent.src.printers.base import BasePrinterMonitor
from agent.src.printers.models import PrinterDevice, PrinterStatus


class MockPrinterMonitor(BasePrinterMonitor):
    """Test monitor providing controlled test printer lists."""

    def __init__(self, devices: List[PrinterDevice], should_raise: bool = False):
        self.devices = devices
        self.should_raise = should_raise

    def is_available(self) -> bool:
        return True

    def discover_printers(self) -> List[PrinterDevice]:
        if self.should_raise:
            raise RuntimeError("Simulated printer hardware communication failure")
        return self.devices

    def check_printer_status(self, device_identifier: str) -> PrinterStatus:
        for d in self.devices:
            if d.device_identifier == device_identifier:
                return d.status
        return PrinterStatus.DISCONNECTED


class TestAgentLifecycle(unittest.TestCase):
    """Test suite for AgentLifecycle transitions, loop, and error resilience."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="agent_lifecycle_test_"))
        self.config = AgentConfig(
            agent_version="1.0.0",
            log_level="DEBUG",
            poll_interval_seconds=1,
            data_dir=self.temp_dir,
        )

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_lifecycle_initialization(self) -> None:
        monitor = MockPrinterMonitor([])
        agent = AgentLifecycle(config=self.config, printer_monitor=monitor)

        self.assertEqual(agent.state, LifecycleState.CREATED)
        agent.initialize()

        self.assertIsNotNone(agent.identity)
        self.assertTrue(len(agent.identity.agent_uuid) > 0)
        self.assertTrue(len(agent.identity.hostname) > 0)

    def test_single_poll_cycle(self) -> None:
        test_devices = [
            PrinterDevice(
                name="POS-Bixolon",
                printer_type="BIXOLON",
                status=PrinterStatus.CONNECTED,
                device_identifier="USB001",
            ),
            PrinterDevice(
                name="Label-Zebra",
                printer_type="ZEBRA",
                status=PrinterStatus.DISCONNECTED,
                device_identifier="USB002",
            ),
        ]
        monitor = MockPrinterMonitor(test_devices)
        agent = AgentLifecycle(config=self.config, printer_monitor=monitor)
        agent.initialize()

        count = agent.run_once()
        self.assertEqual(count, 2)

    def test_resilient_error_handling_does_not_crash(self) -> None:
        monitor = MockPrinterMonitor([], should_raise=True)
        agent = AgentLifecycle(config=self.config, printer_monitor=monitor)
        agent.initialize()

        # Should catch exception internally and return 0 instead of bubbling fatal error
        count = agent.run_once()
        self.assertEqual(count, 0)

    def test_graceful_shutdown_transitions_state(self) -> None:
        monitor = MockPrinterMonitor([])
        agent = AgentLifecycle(config=self.config, printer_monitor=monitor)
        agent.initialize()

        # Start loop with max_iterations=2 to terminate quickly
        agent.start(max_iterations=2)
        self.assertEqual(agent.state, LifecycleState.STOPPED)


if __name__ == "__main__":
    unittest.main()
