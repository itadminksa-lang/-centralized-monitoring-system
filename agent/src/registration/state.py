"""Local registration state representation for the monitoring agent.

Maintains a clear and unambiguous distinction between local identity existence
(`LOCAL_IDENTITY_EXISTS`) and confirmed central registration (`CENTRAL_REGISTRATION_CONFIRMED`).
"""

from dataclasses import asdict, dataclass
from enum import Enum
from typing import Any, Dict, Optional


class RegistrationState(str, Enum):
    """Lifecycle states of agent registration relative to the central control plane."""

    UNREGISTERED = "unregistered"
    REGISTRATION_PENDING = "registration_pending"
    REGISTERED = "registered"
    REGISTRATION_FAILED = "registration_failed"


@dataclass(frozen=True)
class AgentRegistrationStatus:
    """Immutable snapshot of the agent's current registration status.

    CRITICAL INVARIANT:
      local_identity_exists == True does NOT imply central_registration_confirmed == True.
      A persistent local UUID is an offline prerequisite, not a confirmation of backend registration.
    """

    state: RegistrationState
    local_identity_exists: bool
    central_registration_confirmed: bool
    last_attempt_timestamp: Optional[str] = None
    registered_timestamp: Optional[str] = None
    error_message: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "state": self.state.value,
            "local_identity_exists": self.local_identity_exists,
            "central_registration_confirmed": self.central_registration_confirmed,
            "last_attempt_timestamp": self.last_attempt_timestamp,
            "registered_timestamp": self.registered_timestamp,
            "error_message": self.error_message,
        }
