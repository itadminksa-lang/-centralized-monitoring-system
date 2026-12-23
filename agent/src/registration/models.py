"""Registration contract data models for agent registration with the central control plane.

Encapsulates verifiable, real agent machine attributes, persistent identity, and
branch association without embedding credentials or assuming central server state.
"""

from dataclasses import asdict, dataclass
import json
import platform as os_platform
import sys
from typing import Any, Dict, Optional

from ..communication.models import (
    PROTOCOL_VERSION,
    check_payload_size,
    generate_idempotency_key,
    validate_iso8601_utc_timestamp,
    validate_uuid_string,
)
from ..communication.exceptions import ValidationError


def validate_code_identifier(val: Optional[str], field_name: str, max_length: int = 64) -> Optional[str]:
    """Validate customer or branch code identifier for valid printable characters and length."""
    if val is None:
        return None
    clean = val.strip()
    if not clean:
        raise ValidationError(f"Field '{field_name}' cannot be empty or whitespace only.")
    if len(clean) > max_length:
        raise ValidationError(
            f"Field '{field_name}' exceeds maximum allowed length of {max_length} characters (got {len(clean)})."
        )
    for ch in clean:
        if ord(ch) < 32 or ord(ch) == 127:
            raise ValidationError(f"Field '{field_name}' contains illegal control characters.")
    return clean


@dataclass(frozen=True)
class AgentRegistrationPayload:
    """Outbound registration contract payload representing real agent host information.

    Maintains strict separation:
      - Identity: agent_uuid, hostname, agent_version
      - Configuration / Association: customer_code, branch_code
      - Platform metadata: platform, operating_system, registration_timestamp
      - Authentication credentials (tokens/passwords) are NEVER included in this payload.
    """

    agent_uuid: str
    hostname: str
    agent_version: str
    registration_timestamp: str
    platform: str = sys.platform
    operating_system: str = os_platform.platform()
    customer_code: Optional[str] = None
    branch_code: Optional[str] = None
    protocol_version: str = PROTOCOL_VERSION
    request_id: Optional[str] = None

    def __post_init__(self) -> None:
        validate_uuid_string(self.agent_uuid, "agent_uuid")
        validate_iso8601_utc_timestamp(self.registration_timestamp, "registration_timestamp")

        if not self.hostname or not self.hostname.strip():
            raise ValidationError("Registration 'hostname' cannot be empty.")

        if not self.agent_version or not self.agent_version.strip():
            raise ValidationError("Registration 'agent_version' cannot be empty.")

        if not self.platform or not self.platform.strip():
            raise ValidationError("Registration 'platform' cannot be empty.")

        if not self.operating_system or not self.operating_system.strip():
            raise ValidationError("Registration 'operating_system' cannot be empty.")

        if self.customer_code is not None:
            clean_customer = validate_code_identifier(self.customer_code, "customer_code")
            object.__setattr__(self, "customer_code", clean_customer)

        if self.branch_code is not None:
            clean_branch = validate_code_identifier(self.branch_code, "branch_code")
            object.__setattr__(self, "branch_code", clean_branch)

        if not self.request_id:
            req_id = generate_idempotency_key(
                "reg",
                self.agent_uuid,
                self.registration_timestamp,
                self.hostname,
                self.agent_version,
            )
            object.__setattr__(self, "request_id", req_id)

    def to_dict(self) -> Dict[str, Any]:
        """Serialize payload to dict and verify strict size bounds."""
        data = asdict(self)
        check_payload_size(json.dumps(data))
        return data
