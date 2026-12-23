"""Agent registration models, lifecycle states, and local contract definition.

Defines the contract for future central control plane agent registration, maintaining
strict separation between agent identity, configuration parameters, and authentication credentials.
"""

from .models import AgentRegistrationPayload
from .state import AgentRegistrationStatus, RegistrationState
from .manager import RegistrationManager

__all__ = [
    "AgentRegistrationPayload",
    "AgentRegistrationStatus",
    "RegistrationState",
    "RegistrationManager",
]
