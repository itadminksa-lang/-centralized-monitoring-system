"""Local registration state manager.

Coordinates registration status, payload creation, and state transitions
while ensuring that local identity is never conflated with central registration.
"""

from datetime import datetime, timezone
import logging
from typing import Any, Optional

from ..agent_identity import AgentIdentity
from ..config import AgentConfig
from .models import AgentRegistrationPayload
from .state import AgentRegistrationStatus, RegistrationState

logger = logging.getLogger("printer_agent.registration")


class RegistrationManager:
    """Manages the local lifecycle state and contract payload generation for agent registration."""

    def __init__(self, local_identity: Optional[AgentIdentity] = None) -> None:
        self._local_identity: Optional[AgentIdentity] = local_identity
        self._state: RegistrationState = RegistrationState.UNREGISTERED
        self._central_confirmed: bool = False
        self._last_attempt_timestamp: Optional[str] = None
        self._registered_timestamp: Optional[str] = None
        self._last_error: Optional[str] = None

    def set_local_identity(self, identity: AgentIdentity) -> None:
        """Record verified local persistent identity."""
        self._local_identity = identity
        logger.debug("Local identity associated with registration manager: %s", identity.agent_uuid)

    @property
    def has_local_identity(self) -> bool:
        """True if the agent has loaded or created a persistent local identity."""
        return self._local_identity is not None

    @property
    def is_centrally_registered(self) -> bool:
        """True ONLY if central registration has been explicitly confirmed by the control plane."""
        return self._central_confirmed and self._state == RegistrationState.REGISTERED

    def get_status(self) -> AgentRegistrationStatus:
        """Return an immutable snapshot of current registration status."""
        return AgentRegistrationStatus(
            state=self._state,
            local_identity_exists=self.has_local_identity,
            central_registration_confirmed=self._central_confirmed,
            last_attempt_timestamp=self._last_attempt_timestamp,
            registered_timestamp=self._registered_timestamp,
            error_message=self._last_error,
        )

    def build_registration_payload(
        self,
        config: AgentConfig,
        identity: Optional[AgentIdentity] = None,
    ) -> AgentRegistrationPayload:
        """Construct a validated outbound registration contract payload using real host metadata.

        Does NOT include any authentication tokens or credentials.
        """
        active_identity = identity or self._local_identity
        if not active_identity:
            raise ValueError("Cannot construct registration payload: local identity is not established.")

        now_utc = datetime.now(timezone.utc).isoformat()

        return AgentRegistrationPayload(
            agent_uuid=active_identity.agent_uuid,
            hostname=active_identity.hostname,
            agent_version=config.agent_version,
            registration_timestamp=now_utc,
            customer_code=config.customer_code,
            branch_code=config.branch_code,
        )

    def mark_pending(self, timestamp: Optional[str] = None) -> None:
        """Transition state to registration pending."""
        now_utc = timestamp or datetime.now(timezone.utc).isoformat()
        self._state = RegistrationState.REGISTRATION_PENDING
        self._last_attempt_timestamp = now_utc
        self._last_error = None
        logger.info("Agent registration attempt started at %s (State: %s)", now_utc, self._state.value)

    def mark_registered(self, timestamp: Optional[str] = None) -> None:
        """Record confirmed registration from central control plane."""
        now_utc = timestamp or datetime.now(timezone.utc).isoformat()
        self._state = RegistrationState.REGISTERED
        self._central_confirmed = True
        self._registered_timestamp = now_utc
        self._last_error = None
        logger.info("Agent central registration confirmed at %s [UUID: %s]", now_utc, self._local_identity.agent_uuid if self._local_identity else "unknown")

    def mark_failed(self, error_message: str, timestamp: Optional[str] = None) -> None:
        """Record registration attempt failure without losing local identity."""
        now_utc = timestamp or datetime.now(timezone.utc).isoformat()
        self._state = RegistrationState.REGISTRATION_FAILED
        self._central_confirmed = False
        self._last_error = error_message
        logger.warning(
            "Agent registration attempt failed: %s (State: %s, Local Identity Preserved)",
            error_message,
            self._state.value,
        )

    def register_safe(self, transport: Optional[Any], config: AgentConfig) -> bool:
        """Attempt to register agent with central control plane via HTTPS.

        Transitions state accordingly and guarantees no unhandled exception.
        """
        if transport is None or not getattr(transport, "is_configured", False):
            logger.debug("Central registration skipped: transport is not configured.")
            return False

        try:
            self.mark_pending()
            payload = self.build_registration_payload(config)
            response = transport.send_registration(payload)
            if response.get("status") == "ok" or response.get("registered") is True:
                self.mark_registered(response.get("registered_at"))
                return True
            else:
                err = response.get("message") or (response.get("error") or {}).get("message") or "Registration rejected by control plane"
                self.mark_failed(str(err))
                return False
        except Exception as exc:
            self.mark_failed(str(exc))
            return False

    def reset(self) -> None:
        """Reset registration state to unregistered (local identity remains preserved)."""
        self._state = RegistrationState.UNREGISTERED
        self._central_confirmed = False
        self._last_attempt_timestamp = None
        self._registered_timestamp = None
        self._last_error = None
