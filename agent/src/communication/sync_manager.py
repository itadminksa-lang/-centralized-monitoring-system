"""Status synchronization orchestrator and payload builder.

Decouples local hardware collection from HTTP payload preparation, change detection,
and outbound dispatch. Guarantees that unchanged printer statuses do not produce
redundant network traffic.
"""

from dataclasses import dataclass
import logging
import socket
import time
from typing import Any, Dict, List, Optional

from .auth import BaseAuthProvider, BearerTokenAuthProvider, NoopAuthProvider
from .exceptions import (
    AgentCommunicationError,
    ApiNotConfiguredError,
)
from .models import (
    HeartbeatPayload,
    PrinterSnapshotPayload,
    PrinterStatusChangeItem,
    PrinterStatusChangePayload,
    PrinterStatusItem,
    get_utc_now_iso,
)
from .transport import SecureHttpsClient
from ..config import AgentConfig
from ..printers.models import PrinterDevice

logger = logging.getLogger("printer_agent.communication.sync")


@dataclass(frozen=True)
class SyncResult:
    """Outcome of a synchronization operation."""

    success: bool
    operation: str
    message: str
    items_count: int = 0
    error: Optional[str] = None


class StatusSyncManager:
    """Coordinates payload generation, differential change detection, and API transmission."""

    def __init__(
        self,
        config: AgentConfig,
        agent_uuid: str,
        transport: Optional[SecureHttpsClient] = None,
    ) -> None:
        self.config = config
        self.agent_uuid = agent_uuid
        self.hostname = socket.gethostname()

        # Build auth provider from config
        if config.agent_auth_token:
            auth_provider: BaseAuthProvider = BearerTokenAuthProvider(config.agent_auth_token)
        else:
            auth_provider = NoopAuthProvider()

        self.transport = transport or SecureHttpsClient(
            base_url=config.control_plane_url,
            auth_provider=auth_provider,
            timeout_seconds=config.api_timeout_seconds,
            max_retries=config.api_max_retries,
            retry_backoff_factor=config.api_retry_backoff,
        )

        # Track previous status per device_identifier for differential change detection
        self._last_known_status: Dict[str, str] = {}
        self._last_heartbeat_time: float = 0.0

    @property
    def is_api_configured(self) -> bool:
        """Return True if central control plane communication is configured."""
        return self.transport.is_configured

    def should_send_heartbeat(self, current_time: Optional[float] = None) -> bool:
        """Evaluate whether the heartbeat interval has elapsed."""
        now = current_time if current_time is not None else time.time()
        elapsed = now - self._last_heartbeat_time
        return elapsed >= self.config.heartbeat_interval_seconds

    def build_heartbeat_payload(self) -> HeartbeatPayload:
        """Construct and validate an agent heartbeat payload."""
        return HeartbeatPayload(
            agent_uuid=self.agent_uuid,
            agent_version=self.config.agent_version,
            hostname=self.hostname,
            timestamp=get_utc_now_iso(),
            customer_code=self.config.customer_code,
            branch_code=self.config.branch_code,
        )

    def build_snapshot_payload(self, devices: List[PrinterDevice]) -> PrinterSnapshotPayload:
        """Construct and validate a full printer snapshot payload."""
        items: List[PrinterStatusItem] = []
        for dev in devices:
            dev_id = dev.device_identifier or f"PRN:{dev.name}"
            items.append(
                PrinterStatusItem(
                    device_identifier=dev_id,
                    printer_name=dev.name,
                    printer_type=dev.printer_type,
                    status=dev.status.value,
                    manufacturer=dev.manufacturer,
                    model=dev.model,
                    is_active=dev.is_active,
                )
            )

        return PrinterSnapshotPayload(
            agent_uuid=self.agent_uuid,
            timestamp=get_utc_now_iso(),
            printers=items,
            customer_code=self.config.customer_code,
            branch_code=self.config.branch_code,
        )

    def detect_changes_and_build_payload(
        self, devices: List[PrinterDevice]
    ) -> Optional[PrinterStatusChangePayload]:
        """Examine printer statuses and generate a differential change payload if any state transitioned.

        Returns None if all printer statuses are identical to their last known states.
        """
        changes: List[PrinterStatusChangeItem] = []
        now_iso = get_utc_now_iso()

        for dev in devices:
            dev_id = dev.device_identifier or f"PRN:{dev.name}"
            curr_status = dev.status.value
            prev_status = self._last_known_status.get(dev_id)

            if prev_status is not None and prev_status != curr_status:
                # State transition detected
                logger.info(
                    "Printer '%s' (%s) transitioned: %s -> %s",
                    dev.name,
                    dev_id,
                    prev_status,
                    curr_status,
                )
                changes.append(
                    PrinterStatusChangeItem(
                        device_identifier=dev_id,
                        printer_name=dev.name,
                        printer_type=dev.printer_type,
                        previous_status=prev_status,
                        new_status=curr_status,
                        changed_at=now_iso,
                    )
                )

            # Update cache
            self._last_known_status[dev_id] = curr_status

        if not changes:
            return None

        return PrinterStatusChangePayload(
            agent_uuid=self.agent_uuid,
            timestamp=now_iso,
            changes=changes,
            customer_code=self.config.customer_code,
            branch_code=self.config.branch_code,
        )

    def send_heartbeat_safe(self) -> SyncResult:
        """Safely build and transmit a heartbeat without raising unhandled exceptions."""
        if not self.is_api_configured:
            logger.debug("Heartbeat skipped: CONTROL_PLANE_URL is not configured.")
            return SyncResult(
                success=False,
                operation="heartbeat",
                message="CONTROL_PLANE_URL is not configured (offline mode).",
            )

        try:
            payload = self.build_heartbeat_payload()
            self.transport.send_heartbeat(payload)
            self._last_heartbeat_time = time.time()
            return SyncResult(
                success=True,
                operation="heartbeat",
                message="Heartbeat accepted by control plane.",
                items_count=1,
            )
        except ApiNotConfiguredError as exc:
            return SyncResult(
                success=False,
                operation="heartbeat",
                message=str(exc),
                error="ApiNotConfigured",
            )
        except AgentCommunicationError as exc:
            logger.warning("Heartbeat transmission failed: %s", exc)
            return SyncResult(
                success=False,
                operation="heartbeat",
                message=f"Failed to transmit heartbeat: {exc}",
                error=type(exc).__name__,
            )
        except Exception as exc:
            logger.error("Unexpected error transmitting heartbeat: %s", exc)
            return SyncResult(
                success=False,
                operation="heartbeat",
                message=f"Unexpected error: {exc}",
                error=type(exc).__name__,
            )

    def send_snapshot_safe(self, devices: List[PrinterDevice]) -> SyncResult:
        """Safely build and transmit a full snapshot without raising unhandled exceptions."""
        # Synchronize local cache regardless of network availability
        for dev in devices:
            self._last_known_status[dev.device_identifier] = dev.status.value

        if not self.is_api_configured:
            logger.debug("Printer snapshot transmission skipped: CONTROL_PLANE_URL is not configured.")
            return SyncResult(
                success=False,
                operation="snapshot",
                message="CONTROL_PLANE_URL is not configured (offline mode).",
                items_count=len(devices),
            )

        try:
            payload = self.build_snapshot_payload(devices)
            self.transport.send_printer_snapshot(payload)
            return SyncResult(
                success=True,
                operation="snapshot",
                message=f"Successfully synchronized inventory of {len(devices)} printer(s).",
                items_count=len(devices),
            )
        except AgentCommunicationError as exc:
            logger.warning("Printer snapshot transmission failed: %s", exc)
            return SyncResult(
                success=False,
                operation="snapshot",
                message=f"Failed to transmit snapshot: {exc}",
                items_count=len(devices),
                error=type(exc).__name__,
            )
        except Exception as exc:
            logger.error("Unexpected error transmitting printer snapshot: %s", exc)
            return SyncResult(
                success=False,
                operation="snapshot",
                message=f"Unexpected error: {exc}",
                items_count=len(devices),
                error=type(exc).__name__,
            )

    def sync_printer_status_safe(
        self, devices: List[PrinterDevice], force_snapshot: bool = False
    ) -> SyncResult:
        """Perform status synchronization: sends differential changes if any, or full snapshot if requested."""
        if force_snapshot or not self._last_known_status:
            return self.send_snapshot_safe(devices)

        # Detect differential changes
        change_payload = self.detect_changes_and_build_payload(devices)
        if change_payload is None:
            # Zero status transitions occurred
            return SyncResult(
                success=True,
                operation="status_change",
                message="No status transitions detected; network transmission avoided.",
                items_count=0,
            )

        if not self.is_api_configured:
            logger.debug("Printer status change transmission skipped: CONTROL_PLANE_URL is not configured.")
            return SyncResult(
                success=False,
                operation="status_change",
                message="CONTROL_PLANE_URL is not configured (offline mode).",
                items_count=len(change_payload.changes),
            )

        try:
            self.transport.send_printer_status_change(change_payload)
            return SyncResult(
                success=True,
                operation="status_change",
                message=f"Synchronized {len(change_payload.changes)} printer status transition(s).",
                items_count=len(change_payload.changes),
            )
        except AgentCommunicationError as exc:
            logger.warning("Status change transmission failed: %s", exc)
            return SyncResult(
                success=False,
                operation="status_change",
                message=f"Failed to transmit status changes: {exc}",
                items_count=len(change_payload.changes),
                error=type(exc).__name__,
            )
        except Exception as exc:
            logger.error("Unexpected error transmitting status changes: %s", exc)
            return SyncResult(
                success=False,
                operation="status_change",
                message=f"Unexpected error: {exc}",
                items_count=len(change_payload.changes),
                error=type(exc).__name__,
            )
