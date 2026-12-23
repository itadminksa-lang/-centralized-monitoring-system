"""Windows Service Wrapper, Background Execution, and Production Hardening.

Provides native Windows Service integration via pywin32 (when running on Windows)
and a hardened cross-platform supervisor for background execution, crash isolation,
and single-instance enforcement.
"""

from enum import Enum
import logging
import os
from pathlib import Path
import sys
import threading
import time
from typing import Any, Callable, Dict, List, Optional

from .config import AgentConfig, load_config_from_env
from .instance_lock import InstanceAlreadyRunningError, InstanceLock
from .lifecycle import AgentLifecycle, LifecycleState
from .logging_config import configure_logging

logger = logging.getLogger("printer_agent.service")

SERVICE_NAME = "CentralizedPrinterMonitoringAgent"
SERVICE_DISPLAY_NAME = "Centralized Printer Monitoring Agent"
SERVICE_DESCRIPTION = (
    "Enterprise-grade background monitoring agent for physical branch printers "
    "(BIXOLON, ZEBRA, HP), synchronizing real-time connectivity status to the centralized control plane."
)


class ServiceState(str, Enum):
    """Normalized Windows Service status states."""
    NOT_INSTALLED = "not_installed"
    STOPPED = "stopped"
    START_PENDING = "start_pending"
    STOP_PENDING = "stop_pending"
    RUNNING = "running"
    CONTINUE_PENDING = "continue_pending"
    PAUSE_PENDING = "pause_pending"
    PAUSED = "paused"
    UNKNOWN = "unknown"


def is_windows() -> bool:
    """Return True if running on Microsoft Windows."""
    return sys.platform == "win32"


def is_admin() -> bool:
    """Check if the current process has administrative / root privileges."""
    if is_windows():
        try:
            import ctypes
            return bool(ctypes.windll.shell32.IsUserAnAdmin())
        except Exception:
            return False
    else:
        try:
            return os.geteuid() == 0  # type: ignore[attr-defined]
        except AttributeError:
            return False


# pywin32 service module references (loaded on Windows when available)
win32service: Any = None
win32serviceutil: Any = None
win32event: Any = None
servicemanager: Any = None
_WIN32_SERVICE_AVAILABLE: bool = False

if is_windows():
    try:
        import servicemanager as _sm  # type: ignore[import-untyped]
        import win32event as _we  # type: ignore[import-untyped]
        import win32service as _ws  # type: ignore[import-untyped]
        import win32serviceutil as _wsu  # type: ignore[import-untyped]

        servicemanager = _sm
        win32event = _we
        win32service = _ws
        win32serviceutil = _wsu
        _WIN32_SERVICE_AVAILABLE = True
    except ImportError:
        _WIN32_SERVICE_AVAILABLE = False


def is_windows_service_supported() -> bool:
    """Check if native Windows Service control is available in this environment."""
    return is_windows() and _WIN32_SERVICE_AVAILABLE and win32service is not None


class AgentSupervisor:
    """Hardened execution supervisor with crash loop isolation and exponential backoff.

    Guarantees that unhandled crashes in the polling or networking stack do not
    cause high-CPU thrashing, while respecting termination signals swiftly.
    """

    def __init__(
        self,
        config: AgentConfig,
        max_consecutive_crashes: int = 5,
        initial_backoff_seconds: float = 3.0,
        max_backoff_seconds: float = 60.0,
        stable_run_threshold_seconds: float = 60.0,
    ):
        self.config = config
        self.max_consecutive_crashes = max_consecutive_crashes
        self.initial_backoff_seconds = initial_backoff_seconds
        self.max_backoff_seconds = max_backoff_seconds
        self.stable_run_threshold_seconds = stable_run_threshold_seconds

        self._stop_event = threading.Event()
        self._consecutive_crashes = 0
        self._current_agent: Optional[AgentLifecycle] = None

    def stop(self) -> None:
        """Signal the supervisor and active agent to terminate."""
        logger.info("Supervisor stop requested.")
        self._stop_event.set()
        if self._current_agent:
            self._current_agent.shutdown()

    def run(self) -> int:
        """Execute the agent lifecycle with single-instance lock and crash recovery."""
        lock = InstanceLock(data_dir=self.config.data_dir)

        try:
            lock.acquire()
        except InstanceAlreadyRunningError as err:
            logger.error(str(err))
            print(f"ERROR: {err}", file=sys.stderr)
            return 2
        except Exception as err:
            logger.error("Failed to acquire instance lock: %s", err)
            print(f"ERROR: Instance lock acquisition failed: {err}", file=sys.stderr)
            return 1

        try:
            while not self._stop_event.is_set():
                run_start = time.time()
                try:
                    logger.info(
                        "Starting Centralized Printer Monitoring Agent supervisor loop (Version: %s)...",
                        self.config.agent_version,
                    )
                    agent = AgentLifecycle(config=self.config)
                    self._current_agent = agent
                    agent.initialize()

                    # Start continuous monitoring
                    agent.start()

                    # If agent stopped cleanly via stop signal
                    if self._stop_event.is_set() or agent.state == LifecycleState.STOPPED:
                        logger.info("Agent stopped normally.")
                        break

                except Exception as exc:
                    run_duration = time.time() - run_start
                    if run_duration >= self.stable_run_threshold_seconds:
                        # Reset crash counter if it ran stably for a reasonable duration
                        self._consecutive_crashes = 0

                    self._consecutive_crashes += 1
                    logger.critical(
                        "Agent crashed with unhandled exception (Crash %d/%d): %s",
                        self._consecutive_crashes,
                        self.max_consecutive_crashes,
                        exc,
                        exc_info=True,
                    )

                    if self._stop_event.is_set():
                        break

                    if self._consecutive_crashes >= self.max_consecutive_crashes:
                        logger.critical(
                            "Maximum consecutive crash limit (%d) reached. Aborting supervisor.",
                            self.max_consecutive_crashes,
                        )
                        return 1

                    # Bounded exponential backoff
                    backoff = min(
                        self.initial_backoff_seconds * (2 ** (self._consecutive_crashes - 1)),
                        self.max_backoff_seconds,
                    )
                    logger.warning("Backing off for %.1f seconds before restarting agent...", backoff)

                    # Interruptible sleep
                    sleep_interval = 0.5
                    elapsed = 0.0
                    while elapsed < backoff and not self._stop_event.is_set():
                        time.sleep(min(sleep_interval, backoff - elapsed))
                        elapsed += sleep_interval

                finally:
                    self._current_agent = None

            return 0

        finally:
            lock.release()


# ---------------------------------------------------------------------------
# Native Windows Service Implementation (pywin32)
# ---------------------------------------------------------------------------

if _WIN32_SERVICE_AVAILABLE:

    class WindowsPrinterMonitoringService(win32serviceutil.ServiceFramework):
        """Native Windows Service implementation for Centralized Printer Monitoring."""

        _svc_name_ = SERVICE_NAME
        _svc_display_name_ = SERVICE_DISPLAY_NAME
        _svc_description_ = SERVICE_DESCRIPTION

        def __init__(self, args):
            super().__init__(args)
            self.hWaitStop = win32event.CreateEvent(None, 0, 0, None)
            self.is_running = True
            self.supervisor: Optional[AgentSupervisor] = None
            self.worker_thread: Optional[threading.Thread] = None

        def SvcStop(self) -> None:
            """Handler invoked by Windows Service Control Manager when stopping."""
            logger.info("Windows Service stop command received from SCM.")
            self.ReportServiceStatus(win32service.SERVICE_STOP_PENDING)
            self.is_running = False

            if self.supervisor:
                self.supervisor.stop()

            win32event.SetEvent(self.hWaitStop)

        def SvcDoRun(self) -> None:
            """Handler invoked by Windows Service Control Manager when starting."""
            servicemanager.LogMsg(
                servicemanager.EVENTLOG_INFORMATION_TYPE,
                servicemanager.PYS_SERVICE_STARTED,
                (self._svc_name_, ""),
            )

            try:
                config = load_config_from_env()
                configure_logging(level_name=config.log_level, data_dir=config.data_dir)
                logger.info("Windows Service initializing agent supervisor...")

                self.supervisor = AgentSupervisor(config=config)

                # Execute supervisor in a background worker thread
                self.worker_thread = threading.Thread(
                    target=self.supervisor.run,
                    name="AgentSupervisorThread",
                    daemon=True,
                )
                self.worker_thread.start()

                # Report running status
                self.ReportServiceStatus(win32service.SERVICE_RUNNING)

                # Wait for stop signal from SCM
                win32event.WaitForSingleObject(self.hWaitStop, win32event.INFINITE)

                # Wait up to 10s for thread to finish cleanly
                if self.worker_thread and self.worker_thread.is_alive():
                    self.worker_thread.join(timeout=10.0)

            except Exception as exc:
                logger.critical("Fatal error in Windows Service execution: %s", exc, exc_info=True)
            finally:
                self.ReportServiceStatus(win32service.SERVICE_STOPPED)
                servicemanager.LogMsg(
                    servicemanager.EVENTLOG_INFORMATION_TYPE,
                    servicemanager.PYS_SERVICE_STOPPED,
                    (self._svc_name_, ""),
                )

else:
    # Dummy placeholder class on non-Windows platforms
    class WindowsPrinterMonitoringService:  # type: ignore[no-redef]
        pass


# ---------------------------------------------------------------------------
# CLI Management & Control Operations
# ---------------------------------------------------------------------------

def get_service_status() -> ServiceState:
    """Query current Windows Service status from Service Control Manager."""
    if not is_windows_service_supported():
        return ServiceState.UNKNOWN

    try:
        scm_handle = win32service.OpenSCManager(None, None, win32service.SC_MANAGER_ENUMERATE_SERVICE)
        try:
            service_handle = win32service.OpenService(
                scm_handle,
                SERVICE_NAME,
                win32service.SERVICE_QUERY_STATUS,
            )
            try:
                status_info = win32service.QueryServiceStatus(service_handle)
                current_state = status_info[1]

                mapping = {
                    win32service.SERVICE_STOPPED: ServiceState.STOPPED,
                    win32service.SERVICE_START_PENDING: ServiceState.START_PENDING,
                    win32service.SERVICE_STOP_PENDING: ServiceState.STOP_PENDING,
                    win32service.SERVICE_RUNNING: ServiceState.RUNNING,
                    win32service.SERVICE_CONTINUE_PENDING: ServiceState.CONTINUE_PENDING,
                    win32service.SERVICE_PAUSE_PENDING: ServiceState.PAUSE_PENDING,
                    win32service.SERVICE_PAUSED: ServiceState.PAUSED,
                }
                return mapping.get(current_state, ServiceState.UNKNOWN)
            finally:
                win32service.CloseServiceHandle(service_handle)
        except Exception:
            return ServiceState.NOT_INSTALLED
        finally:
            win32service.CloseServiceHandle(scm_handle)
    except Exception:
        return ServiceState.UNKNOWN


def install_service(startup_mode: str = "auto") -> int:
    """Register the Windows Service with the Service Control Manager."""
    if not is_windows():
        print("ERROR: Windows Service installation is only supported on Microsoft Windows.", file=sys.stderr)
        return 1

    if not _WIN32_SERVICE_AVAILABLE:
        print("ERROR: pywin32 library is not installed. Run 'pip install pywin32' to enable Windows Service support.", file=sys.stderr)
        return 1

    if not is_admin():
        print("ERROR: Administrative privileges are required to install Windows Services.", file=sys.stderr)
        print("Please run this command from an elevated PowerShell or Command Prompt (Run as Administrator).", file=sys.stderr)
        return 1

    try:
        start_type = "auto" if startup_mode == "auto" else "manual"
        python_exe = sys.executable
        script_path = os.path.abspath(__file__)

        # Use win32serviceutil to install with appropriate parameters
        win32serviceutil.InstallService(
            pythonClassString="agent.src.service.WindowsPrinterMonitoringService",
            serviceName=SERVICE_NAME,
            displayName=SERVICE_DISPLAY_NAME,
            startType=win32service.SERVICE_AUTO_START if start_type == "auto" else win32service.SERVICE_DEMAND_START,
            description=SERVICE_DESCRIPTION,
        )

        # Register custom PythonPath option so the Windows Service host has access to
        # the project root and the exact virtualenv / python environment packages
        try:
            project_root = str(Path(__file__).resolve().parent.parent.parent)
            service_python_paths = [project_root] + [p for p in sys.path if p and os.path.exists(p)]
            # Deduplicate preserving order
            unique_paths = list(dict.fromkeys(service_python_paths))
            win32serviceutil.SetServiceCustomOption(
                SERVICE_NAME,
                "PythonPath",
                os.pathsep.join(unique_paths),
            )
        except Exception as custom_err:
            logger.debug("Optional service PythonPath configuration notice: %s", custom_err)

        print(f"SUCCESS: Service '{SERVICE_NAME}' installed successfully (Startup: {start_type.capitalize()}).")
        return 0
    except Exception as exc:
        print(f"ERROR: Failed to install Windows Service '{SERVICE_NAME}': {exc}", file=sys.stderr)
        return 1


def start_service() -> int:
    """Start the registered Windows Service."""
    if not is_windows() or not _WIN32_SERVICE_AVAILABLE:
        print("ERROR: Windows Service operations require Windows with pywin32.", file=sys.stderr)
        return 1

    if not is_admin():
        print("ERROR: Administrative privileges are required to start Windows Services.", file=sys.stderr)
        return 1

    try:
        win32serviceutil.StartService(SERVICE_NAME)
        print(f"SUCCESS: Service '{SERVICE_NAME}' start request sent.")
        return 0
    except Exception as exc:
        print(f"ERROR: Failed to start Windows Service '{SERVICE_NAME}': {exc}", file=sys.stderr)
        return 1


def stop_service() -> int:
    """Stop the running Windows Service."""
    if not is_windows() or not _WIN32_SERVICE_AVAILABLE:
        print("ERROR: Windows Service operations require Windows with pywin32.", file=sys.stderr)
        return 1

    if not is_admin():
        print("ERROR: Administrative privileges are required to stop Windows Services.", file=sys.stderr)
        return 1

    try:
        win32serviceutil.StopService(SERVICE_NAME)
        print(f"SUCCESS: Service '{SERVICE_NAME}' stop request sent.")
        return 0
    except Exception as exc:
        print(f"ERROR: Failed to stop Windows Service '{SERVICE_NAME}': {exc}", file=sys.stderr)
        return 1


def restart_service() -> int:
    """Restart the running Windows Service."""
    if not is_windows() or not _WIN32_SERVICE_AVAILABLE:
        print("ERROR: Windows Service operations require Windows with pywin32.", file=sys.stderr)
        return 1

    if not is_admin():
        print("ERROR: Administrative privileges are required to restart Windows Services.", file=sys.stderr)
        return 1

    try:
        win32serviceutil.RestartService(SERVICE_NAME)
        print(f"SUCCESS: Service '{SERVICE_NAME}' restart request sent.")
        return 0
    except Exception as exc:
        print(f"ERROR: Failed to restart Windows Service '{SERVICE_NAME}': {exc}", file=sys.stderr)
        return 1


def remove_service() -> int:
    """Remove/uninstall the registered Windows Service."""
    if not is_windows() or not _WIN32_SERVICE_AVAILABLE:
        print("ERROR: Windows Service operations require Windows with pywin32.", file=sys.stderr)
        return 1

    if not is_admin():
        print("ERROR: Administrative privileges are required to remove Windows Services.", file=sys.stderr)
        return 1

    try:
        win32serviceutil.RemoveService(SERVICE_NAME)
        print(f"SUCCESS: Service '{SERVICE_NAME}' uninstalled successfully.")
        return 0
    except Exception as exc:
        print(f"ERROR: Failed to remove Windows Service '{SERVICE_NAME}': {exc}", file=sys.stderr)
        return 1


def run_standalone_supervisor(config: Optional[AgentConfig] = None) -> int:
    """Run the supervisor directly in the foreground or standalone background process."""
    try:
        cfg = config or load_config_from_env()
    except Exception as exc:
        print(f"ERROR: Configuration loading failed: {exc}", file=sys.stderr)
        return 1

    configure_logging(level_name=cfg.log_level, data_dir=cfg.data_dir)
    supervisor = AgentSupervisor(config=cfg)

    # Attach standard signal handlers for standalone mode
    import signal
    def _sig_handler(sig, frame):
        logger.info("Caught signal %s, stopping supervisor...", sig)
        supervisor.stop()

    try:
        signal.signal(signal.SIGINT, _sig_handler)
        signal.signal(signal.SIGTERM, _sig_handler)
    except (ValueError, AttributeError):
        pass

    return supervisor.run()


def handle_service_command(action: str, startup_mode: str = "auto") -> int:
    """Dispatch service commands (install, start, stop, restart, remove, status, run)."""
    action = action.lower().strip()

    if action == "status":
        if not is_windows():
            print("Windows Service Subsystem: Not supported on this operating system (requires Windows).")
            return 0
        if not _WIN32_SERVICE_AVAILABLE:
            print("Windows Service Subsystem: pywin32 library is not installed.")
            return 0

        status = get_service_status()
        print(f"Windows Service: {SERVICE_NAME}")
        print(f"Display Name:    {SERVICE_DISPLAY_NAME}")
        print(f"Current Status:  {status.value.upper()}")
        return 0

    elif action == "install":
        return install_service(startup_mode=startup_mode)

    elif action == "start":
        return start_service()

    elif action == "stop":
        return stop_service()

    elif action == "restart":
        return restart_service()

    elif action in ("remove", "uninstall"):
        return remove_service()

    elif action in ("run", "debug"):
        print(f"Starting {SERVICE_DISPLAY_NAME} in standalone supervisor mode...")
        return run_standalone_supervisor()

    else:
        print(f"ERROR: Unknown service action '{action}'.", file=sys.stderr)
        print("Valid actions: status, install, start, stop, restart, remove, run", file=sys.stderr)
        return 1
