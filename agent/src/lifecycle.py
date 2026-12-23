"""Agent process lifecycle and execution management.

Controls startup sequence, periodic printer polling loop, signal handling, and graceful shutdown.
"""

from enum import Enum
import logging
import signal
import sys
import threading
import time
from typing import Optional

from .agent_identity import AgentIdentity, IdentityManager
from .communication.sync_manager import StatusSyncManager
from .config import AgentConfig
from .logging_config import configure_logging
from .printers.base import BasePrinterMonitor
from .printers.windows import WindowsPrinterMonitor
from .registration.manager import RegistrationManager

logger = logging.getLogger("printer_agent.lifecycle")


class LifecycleState(str, Enum):
    """Lifecycle stages of the agent runtime."""

    CREATED = "created"
    INITIALIZING = "initializing"
    RUNNING = "running"
    STOPPING = "stopping"
    STOPPED = "stopped"


class AgentLifecycle:
    """Manages the background execution, state transitions, and clean shutdown of the agent."""

    def __init__(
        self,
        config: AgentConfig,
        printer_monitor: Optional[BasePrinterMonitor] = None,
        identity_manager: Optional[IdentityManager] = None,
        sync_manager: Optional[StatusSyncManager] = None,
        registration_manager: Optional[RegistrationManager] = None,
    ) -> None:
        self.config = config
        self.state: LifecycleState = LifecycleState.CREATED
        self._stop_event = threading.Event()
        self.identity: Optional[AgentIdentity] = None
        self.identity_manager = identity_manager or IdentityManager(
            data_dir=self.config.data_dir,
            override_uuid=self.config.agent_uuid_override,
        )
        self.printer_monitor = printer_monitor or WindowsPrinterMonitor(
            discovery_interval_seconds=self.config.discovery_interval_seconds,
            consumable_poll_interval_seconds=self.config.consumable_poll_interval_seconds,
            hp_snmp_community=self.config.hp_snmp_community or "public",
            hp_snmp_timeout_seconds=self.config.hp_snmp_timeout_seconds,
            hp_snmp_enabled=self.config.hp_snmp_enabled,
        )
        self.sync_manager: Optional[StatusSyncManager] = sync_manager
        self.registration_manager = registration_manager or RegistrationManager()
        self._loop_count = 0

    def initialize(self) -> None:
        """Execute pre-run bootstrap: logging, identity, hardware subsystem validation, and API setup."""
        self.state = LifecycleState.INITIALIZING

        # 1. Load or persist local agent identity
        self.identity = self.identity_manager.load_or_create_identity()

        # 2. Attach identity to local registration manager
        self.registration_manager.set_local_identity(self.identity)

        # 3. Reconfigure logging with verified identity
        configure_logging(
            level_name=self.config.log_level,
            data_dir=self.config.data_dir,
            agent_uuid=self.identity.agent_uuid,
            hostname=self.identity.hostname,
        )

        reg_status = self.registration_manager.get_status()
        logger.info(
            "Agent initialized successfully [UUID: %s, Hostname: %s, Version: %s, Registration: %s]",
            self.identity.agent_uuid,
            self.identity.hostname,
            self.config.agent_version,
            reg_status.state.value,
        )

        # 4. Setup communication sync manager if not injected
        if self.sync_manager is None:
            # Check if remote production communication has incomplete tenant/branch association
            if self.config.control_plane_url and self.config.is_remote_production() and (not self.config.customer_code or not self.config.branch_code):
                logger.warning(
                    "Remote production communication incomplete: CUSTOMER_CODE and BRANCH_CODE "
                    "are required for central control plane synchronization. "
                    "Running in local offline monitoring mode."
                )
                from dataclasses import replace
                offline_config = replace(self.config, control_plane_url=None)
                self.sync_manager = StatusSyncManager(
                    config=offline_config,
                    agent_uuid=self.identity.agent_uuid,
                )
            else:
                self.sync_manager = StatusSyncManager(
                    config=self.config,
                    agent_uuid=self.identity.agent_uuid,
                )

        if self.sync_manager.is_api_configured:
            logger.info("API communication configured: %s", self.config.control_plane_url)
            if self.config.customer_code and self.config.branch_code:
                logger.info("Initiating central registration with control plane...")
                self.registration_manager.register_safe(self.sync_manager.transport, self.config)
        else:
            logger.info("API communication NOT configured (running in local offline monitoring mode).")

        # 5. Log printer subsystem status
        if self.printer_monitor.is_available():
            logger.info("Printer monitoring subsystem is available on this host.")
        else:
            logger.warning(
                "Printer monitoring subsystem is NOT available on this platform (%s). "
                "Discovery will report 0 devices.",
                sys.platform,
            )

    def register_signal_handlers(self) -> None:
        """Attach operating system signal handlers for clean process shutdown."""
        def _handle_signal(signum, frame):
            sig_name = signal.Signals(signum).name
            logger.info("Received termination signal %s. Initiating graceful shutdown...", sig_name)
            self.shutdown()

        # Catch standard termination signals
        try:
            signal.signal(signal.SIGINT, _handle_signal)
            signal.signal(signal.SIGTERM, _handle_signal)
        except (ValueError, AttributeError) as exc:
            # Signal handling might be restricted in non-main threads or specific Windows contexts
            logger.debug("Signal registration skipped: %s", exc)

    def run_once(self) -> int:
        """Perform a single discovery, status polling, and synchronization iteration.

        Returns count of discovered printers.
        """
        if self.state != LifecycleState.RUNNING and self.state != LifecycleState.INITIALIZING:
            raise RuntimeError(f"Cannot execute poll cycle in state: {self.state}")

        self._loop_count += 1
        logger.debug("Starting poll iteration #%d...", self._loop_count)

        try:
            printers = self.printer_monitor.discover_printers()
            connected = sum(1 for p in printers if p.status.value == "connected")
            disconnected = len(printers) - connected

            logger.info(
                "Poll iteration #%d complete: %d printer(s) found (%d connected, %d disconnected)",
                self._loop_count,
                len(printers),
                connected,
                disconnected,
            )

            # Ensure central registration is confirmed before telemetry dispatch
            if (
                self.sync_manager
                and self.sync_manager.is_api_configured
                and self.config.customer_code
                and self.config.branch_code
                and not self.registration_manager.is_centrally_registered
            ):
                self.registration_manager.register_safe(self.sync_manager.transport, self.config)

            # Transmit heartbeat if interval elapsed
            if self.sync_manager and self.sync_manager.should_send_heartbeat():
                self.sync_manager.send_heartbeat_safe()

            # Synchronize printer status (differential or initial snapshot)
            if self.sync_manager:
                self.sync_manager.sync_printer_status_safe(printers)

            return len(printers)

        except Exception as exc:
            # Resilient error handling: An isolated poll error must not crash the entire agent
            logger.error("Error encountered during printer polling iteration: %s", exc, exc_info=True)
            return 0

    def start(self, max_iterations: Optional[int] = None) -> None:
        """Start the continuous background monitoring loop until shutdown is signaled."""
        if self.state == LifecycleState.CREATED:
            self.initialize()

        self.register_signal_handlers()
        self.state = LifecycleState.RUNNING
        self._stop_event.clear()

        logger.info("Starting monitoring loop with %d-second interval...", self.config.poll_interval_seconds)

        iterations = 0
        try:
            while not self._stop_event.is_set():
                self.run_once()
                iterations += 1

                if max_iterations is not None and iterations >= max_iterations:
                    logger.debug("Reached max_iterations limit (%d). Exiting loop.", max_iterations)
                    break

                # Sleep in short increments to respond swiftly to stop signals
                interval = self.config.poll_interval_seconds
                sleep_chunk = 0.5
                elapsed = 0.0

                while elapsed < interval and not self._stop_event.is_set():
                    time.sleep(min(sleep_chunk, interval - elapsed))
                    elapsed += sleep_chunk

        except Exception as exc:
            logger.critical("Fatal unhandled exception in monitoring loop: %s", exc, exc_info=True)
        finally:
            self.shutdown()

    def shutdown(self) -> None:
        """Signal the monitoring loop to stop and perform resource cleanup."""
        if self.state in (LifecycleState.STOPPING, LifecycleState.STOPPED):
            return

        self.state = LifecycleState.STOPPING
        logger.info("Shutting down Centralized Printer Monitoring Agent...")

        self._stop_event.set()
        self.state = LifecycleState.STOPPED
        logger.info("Agent process terminated cleanly.")
