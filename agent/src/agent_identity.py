"""Agent identity management.

Maintains a stable, locally persisted unique identifier (UUID) for the Windows monitoring
agent, independent of the operating system hostname.
"""

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import socket
import time
from typing import Optional, Tuple
import uuid

logger = logging.getLogger("printer_agent.identity")

IDENTITY_FILE_NAME = "agent_identity.json"


@dataclass(frozen=True)
class AgentIdentity:
    """Stable runtime identity of the monitoring agent instance."""

    agent_uuid: str
    hostname: str
    created_at: str

    def to_dict(self) -> dict:
        return asdict(self)


class IdentityManager:
    """Manages creation, loading, and persistence of the agent's unique identity.

    Guarantees:
      1. UUID stability: The agent UUID remains strictly identical across service restarts and reboots.
      2. No silent identity loss: If an existing identity file is corrupted, the corrupted file is
         safely quarantined rather than silently overwritten, preventing permanent loss of identity.
      3. Process-level caching: Subsequent calls within the same process lifetime return the
         cached instance to prevent redundant disk I/O and accidental re-generation.
      4. Decoupled hostname: Hostname is monitored separately and never treated as a UUID or credential.
    """

    def __init__(self, data_dir: Path, override_uuid: Optional[str] = None):
        self.data_dir = data_dir
        self.identity_file = self.data_dir / IDENTITY_FILE_NAME
        self.override_uuid = override_uuid
        self._cached_identity: Optional[AgentIdentity] = None

    def get_hostname(self) -> str:
        """Retrieve local machine hostname."""
        try:
            return socket.gethostname()
        except Exception:
            return "unknown-host"

    def validate_identity_file(self) -> Tuple[bool, Optional[str]]:
        """Validate existing identity file without modifying it.

        Returns (is_valid, error_reason).
        """
        if not self.identity_file.exists():
            return False, "Identity file does not exist."

        try:
            with open(self.identity_file, "r", encoding="utf-8") as f:
                data = json.load(f)

            if not isinstance(data, dict):
                return False, "Identity file content is not a valid JSON object."

            raw_uuid = data.get("agent_uuid")
            if not raw_uuid or not isinstance(raw_uuid, str):
                return False, "Missing or invalid 'agent_uuid' in identity file."

            # Verify UUID format
            uuid_obj = uuid.UUID(raw_uuid)
            if str(uuid_obj) != raw_uuid.lower():
                # Allow mixed case but confirm parsing
                pass

            return True, None
        except (json.JSONDecodeError, ValueError, OSError) as exc:
            return False, f"Identity file validation failed: {exc}"

    def load_or_create_identity(self) -> AgentIdentity:
        """Load existing identity from disk or generate and persist a new one.

        Ensures the Agent UUID remains permanent across system reboots and service restarts.
        """
        # Return in-memory cached identity if already established in this process
        if self._cached_identity is not None:
            return self._cached_identity

        # If an explicit UUID override is supplied via configuration, honor it
        if self.override_uuid:
            try:
                valid_uuid = str(uuid.UUID(self.override_uuid.strip()))
                logger.info("Using configured agent UUID override: %s", valid_uuid)
                self._cached_identity = AgentIdentity(
                    agent_uuid=valid_uuid,
                    hostname=self.get_hostname(),
                    created_at="env_override",
                )
                return self._cached_identity
            except ValueError as exc:
                raise ValueError(
                    f"Configured AGENT_UUID override '{self.override_uuid}' is not a valid UUID string."
                ) from exc

        # Attempt to load existing identity file
        if self.identity_file.exists():
            is_valid, error_reason = self.validate_identity_file()
            if is_valid:
                try:
                    with open(self.identity_file, "r", encoding="utf-8") as f:
                        data = json.load(f)

                    valid_uuid = str(uuid.UUID(data["agent_uuid"]))
                    created_at = data.get("created_at") or datetime.now(timezone.utc).isoformat()
                    logger.debug("Loaded existing agent identity: %s from %s", valid_uuid, self.identity_file)
                    self._cached_identity = AgentIdentity(
                        agent_uuid=valid_uuid,
                        hostname=self.get_hostname(),
                        created_at=created_at,
                    )
                    return self._cached_identity
                except Exception as exc:
                    logger.error("Unexpected error reading validated identity file: %s", exc)

            # Identity file exists but is corrupted: Quarantine rather than silently overwriting
            self._quarantine_corrupted_identity(error_reason or "Unknown corruption")

        # Generate a new persistent UUID
        new_uuid = str(uuid.uuid4())
        created_timestamp = datetime.now(timezone.utc).isoformat()
        current_hostname = self.get_hostname()

        new_identity = AgentIdentity(
            agent_uuid=new_uuid,
            hostname=current_hostname,
            created_at=created_timestamp,
        )

        self._persist_identity(new_identity)
        logger.info("Generated new persistent agent identity: %s (stored at %s)", new_uuid, self.identity_file)
        self._cached_identity = new_identity
        return new_identity

    def _quarantine_corrupted_identity(self, reason: str) -> None:
        """Safely move a corrupted identity file to a timestamped backup to prevent silent data loss."""
        try:
            timestamp_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
            quarantine_path = self.identity_file.with_name(
                f"{self.identity_file.name}.corrupted_{timestamp_str}.bak"
            )
            self.identity_file.rename(quarantine_path)
            logger.warning(
                "CRITICAL: Identity file at %s was corrupted (%s). Quarantined to %s to prevent silent loss. "
                "Generating new identity.",
                self.identity_file,
                reason,
                quarantine_path,
            )
        except OSError as exc:
            logger.error(
                "Failed to quarantine corrupted identity file %s: %s",
                self.identity_file,
                exc,
            )

    def _persist_identity(self, identity: AgentIdentity) -> None:
        """Safely write identity to disk with directory creation."""
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            temp_file = self.identity_file.with_suffix(".tmp")

            payload = {
                "agent_uuid": identity.agent_uuid,
                "initial_hostname": identity.hostname,
                "created_at": identity.created_at,
            }

            with open(temp_file, "w", encoding="utf-8") as f:
                json.dump(payload, f, indent=2)

            # Atomic replace
            temp_file.replace(self.identity_file)
        except OSError as exc:
            logger.error("Failed to persist agent identity file to %s: %s", self.identity_file, exc)
            raise
