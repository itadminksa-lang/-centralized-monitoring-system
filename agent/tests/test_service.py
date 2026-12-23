"""Unit tests for Windows Service wrapper, background supervisor, and instance lock."""

import json
import os
from pathlib import Path
import shutil
import tempfile
import time
import unittest
from unittest.mock import MagicMock, patch

from agent.src.config import AgentConfig
from agent.src.instance_lock import (
    InstanceAlreadyRunningError,
    InstanceLock,
    InstanceLockError,
    is_process_alive,
)
from agent.src.lifecycle import AgentLifecycle, LifecycleState
from agent.src.service import (
    AgentSupervisor,
    ServiceState,
    get_service_status,
    handle_service_command,
    is_admin,
    is_windows,
)


class TestInstanceLock(unittest.TestCase):
    """Test suite for host single-instance lock file and stale lock recovery."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="agent_lock_test_"))

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_acquire_and_release_success(self) -> None:
        lock = InstanceLock(data_dir=self.temp_dir)
        self.assertFalse(lock.is_acquired)

        lock.acquire()
        self.assertTrue(lock.is_acquired)
        self.assertTrue(lock.lock_path.exists())

        # Inspect lock file content
        with open(lock.lock_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(data["pid"], os.getpid())
        self.assertIn("acquired_at", data)

        lock.release()
        self.assertFalse(lock.is_acquired)
        self.assertFalse(lock.lock_path.exists())

    def test_context_manager_usage(self) -> None:
        lock_path = self.temp_dir / "agent.lock"
        with InstanceLock(data_dir=self.temp_dir) as lock:
            self.assertTrue(lock.is_acquired)
            self.assertTrue(lock_path.exists())

        self.assertFalse(lock.is_acquired)
        self.assertFalse(lock_path.exists())

    def test_idempotent_acquire_same_instance(self) -> None:
        lock = InstanceLock(data_dir=self.temp_dir)
        lock.acquire()
        self.assertTrue(lock.is_acquired)

        # Second acquire in the exact same instance is a no-op
        lock.acquire()
        self.assertTrue(lock.is_acquired)

        lock.release()

    def test_double_acquisition_active_pid_raises_error(self) -> None:
        lock1 = InstanceLock(data_dir=self.temp_dir)
        lock1.acquire()
        original_pid = os.getpid()

        # Simulate another process trying to acquire the lock while lock1 is held
        with patch("agent.src.instance_lock.is_process_alive", return_value=True):
            # Create a second lock pointing to the same file with a simulated different PID
            lock2 = InstanceLock(data_dir=self.temp_dir)
            with patch("os.getpid", return_value=original_pid + 1000):
                with self.assertRaises(InstanceAlreadyRunningError) as ctx:
                    lock2.acquire()
                self.assertEqual(ctx.exception.pid, original_pid)

        lock1.release()

    def test_stale_lock_file_reclaimed_safely(self) -> None:
        # Pre-create a stale lock file with an inactive simulated PID
        dead_pid = 99999999
        lock_file = self.temp_dir / "agent.lock"
        with open(lock_file, "w", encoding="utf-8") as f:
            json.dump({"pid": dead_pid, "acquired_at": "2026-09-20T10:00:00Z"}, f)

        # Force is_process_alive(dead_pid) to return False
        with patch("agent.src.instance_lock.is_process_alive", return_value=False):
            lock = InstanceLock(data_dir=self.temp_dir)
            lock.acquire()

            self.assertTrue(lock.is_acquired)
            # The stale lock was safely reclaimed and replaced with current PID
            with open(lock_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            self.assertEqual(data["pid"], os.getpid())

            lock.release()

    def test_corrupted_lock_file_reclaimed_safely(self) -> None:
        lock_file = self.temp_dir / "agent.lock"
        with open(lock_file, "w", encoding="utf-8") as f:
            f.write("corrupted-not-json-content")

        lock = InstanceLock(data_dir=self.temp_dir)
        lock.acquire()
        self.assertTrue(lock.is_acquired)

        with open(lock_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(data["pid"], os.getpid())

        lock.release()

    def test_is_process_alive_helper(self) -> None:
        # Current process PID is definitely alive
        self.assertTrue(is_process_alive(os.getpid()))
        # Non-existent or invalid PIDs
        self.assertFalse(is_process_alive(-1))
        self.assertFalse(is_process_alive(0))


class TestAgentSupervisor(unittest.TestCase):
    """Test suite for crash recovery, supervisor loop, and backoff."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="agent_supervisor_test_"))
        self.config = AgentConfig(data_dir=self.temp_dir)

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_supervisor_normal_run_and_clean_stop(self) -> None:
        supervisor = AgentSupervisor(config=self.config)

        # Mock AgentLifecycle so it starts and stops gracefully
        with patch("agent.src.service.AgentLifecycle") as mock_lifecycle_cls:
            mock_agent = MagicMock()
            mock_lifecycle_cls.return_value = mock_agent

            def _sim_start():
                # Simulate running until supervisor stops
                time.sleep(0.05)
                supervisor.stop()

            mock_agent.start.side_effect = _sim_start
            exit_code = supervisor.run()

            self.assertEqual(exit_code, 0)
            mock_agent.initialize.assert_called_once()
            mock_agent.start.assert_called_once()

    def test_supervisor_aborts_when_instance_lock_held(self) -> None:
        # Pre-acquire the lock
        lock = InstanceLock(data_dir=self.temp_dir)
        lock.acquire()

        try:
            # Another supervisor attempting to run with a different PID must be blocked
            supervisor = AgentSupervisor(config=self.config)
            with patch("agent.src.instance_lock.is_process_alive", return_value=True):
                with patch("os.getpid", return_value=os.getpid() + 500):
                    exit_code = supervisor.run()
                    self.assertEqual(exit_code, 2)
        finally:
            lock.release()

    def test_supervisor_crash_backoff_and_exhaustion(self) -> None:
        supervisor = AgentSupervisor(
            config=self.config,
            max_consecutive_crashes=2,
            initial_backoff_seconds=0.01,
            max_backoff_seconds=0.05,
        )

        with patch("agent.src.service.AgentLifecycle") as mock_lifecycle_cls:
            mock_agent = MagicMock()
            mock_lifecycle_cls.return_value = mock_agent
            mock_agent.start.side_effect = RuntimeError("Fatal hardware driver fault")

            exit_code = supervisor.run()
            # Must hit consecutive crash limit and return exit code 1
            self.assertEqual(exit_code, 1)
            self.assertEqual(mock_agent.start.call_count, 2)


class TestServiceManagementCommands(unittest.TestCase):
    """Test suite for CLI service dispatching, cross-platform safety, and status queries."""

    def test_service_status_command_cross_platform(self) -> None:
        # On Linux/macOS in CI, status should report cleanly with exit code 0
        with patch("agent.src.service.is_windows", return_value=False):
            code = handle_service_command("status")
            self.assertEqual(code, 0)

    def test_service_install_fails_on_non_windows_safely(self) -> None:
        with patch("agent.src.service.is_windows", return_value=False):
            code = handle_service_command("install")
            self.assertEqual(code, 1)

    def test_service_start_fails_on_non_windows_safely(self) -> None:
        with patch("agent.src.service.is_windows", return_value=False):
            code = handle_service_command("start")
            self.assertEqual(code, 1)

    def test_service_stop_fails_on_non_windows_safely(self) -> None:
        with patch("agent.src.service.is_windows", return_value=False):
            code = handle_service_command("stop")
            self.assertEqual(code, 1)

    def test_service_remove_fails_on_non_windows_safely(self) -> None:
        with patch("agent.src.service.is_windows", return_value=False):
            code = handle_service_command("remove")
            self.assertEqual(code, 1)

    def test_unknown_service_command_returns_error(self) -> None:
        code = handle_service_command("invalid_action")
        self.assertEqual(code, 1)

    def test_service_install_checks_admin_privileges_on_windows(self) -> None:
        with patch("agent.src.service.is_windows", return_value=True):
            with patch("agent.src.service._WIN32_SERVICE_AVAILABLE", True):
                with patch("agent.src.service.is_admin", return_value=False):
                    code = handle_service_command("install")
                    # Must fail with code 1 if not admin
                    self.assertEqual(code, 1)

    def test_get_service_status_mapping_mocked_scm(self) -> None:
        mock_win32service = MagicMock()
        mock_win32service.SERVICE_RUNNING = 4
        mock_win32service.QueryServiceStatus.return_value = (0, 4)  # RUNNING

        with patch("agent.src.service.is_windows_service_supported", return_value=True):
            with patch("agent.src.service.win32service", mock_win32service, create=True):
                status = get_service_status()
                self.assertEqual(status, ServiceState.RUNNING)

    def test_get_service_status_not_installed_mocked_scm(self) -> None:
        mock_win32service = MagicMock()
        mock_win32service.OpenService.side_effect = Exception("Service not found")

        with patch("agent.src.service.is_windows_service_supported", return_value=True):
            with patch("agent.src.service.win32service", mock_win32service, create=True):
                status = get_service_status()
                self.assertEqual(status, ServiceState.NOT_INSTALLED)


if __name__ == "__main__":
    unittest.main()
