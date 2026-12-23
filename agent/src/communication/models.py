"""Payload data models and strict validation for agent communication.

Guarantees strict schema conformance: UUIDv4 validation, timezone-aware UTC timestamps,
strict two-state printer statuses, and request-level idempotency keys.
"""

from dataclasses import dataclass, asdict, field
from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any, Dict, List, Optional
import uuid

from .exceptions import ValidationError

PROTOCOL_VERSION = "1.0"
MAX_PAYLOAD_BYTES = 1024 * 1024  # 1 MB maximum payload ceiling
ALLOWED_PRINTER_STATUSES = {"connected", "disconnected"}
UUID_REGEX = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def get_utc_now_iso() -> str:
    """Generate a timezone-aware ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()


def validate_uuid_string(val: Optional[str], field_name: str = "agent_uuid") -> str:
    """Validate that a string is a well-formed UUID.

    Raises ValidationError on invalid input.
    """
    if not val or not isinstance(val, str):
        raise ValidationError(f"Field '{field_name}' must be a non-empty UUID string.")
    clean = val.strip()
    if not UUID_REGEX.match(clean):
        raise ValidationError(f"Field '{field_name}' is not a valid UUID format: '{val}'.")
    try:
        uuid.UUID(clean)
    except ValueError as exc:
        raise ValidationError(f"Field '{field_name}' cannot be parsed as a UUID: '{val}'.") from exc
    return clean.lower()


def validate_iso8601_utc_timestamp(val: Optional[str], field_name: str = "timestamp") -> datetime:
    """Validate that a string is a valid timezone-aware ISO-8601 timestamp in UTC.

    Raises ValidationError on invalid or naive timestamps.
    """
    if not val or not isinstance(val, str):
        raise ValidationError(f"Field '{field_name}' must be a non-empty ISO-8601 timestamp string.")
    clean = val.strip()

    # Normalize 'Z' suffix to '+00:00' for standard fromisoformat parsing
    iso_str = clean[:-1] + "+00:00" if clean.endswith("Z") else clean

    try:
        dt = datetime.fromisoformat(iso_str)
    except (ValueError, TypeError) as exc:
        raise ValidationError(
            f"Field '{field_name}' is not a valid ISO-8601 timestamp: '{val}'."
        ) from exc

    if dt.tzinfo is None:
        raise ValidationError(
            f"Field '{field_name}' timestamp must be timezone-aware (received naive datetime: '{val}')."
        )

    # Ensure timestamp resolves to UTC (offset is 0)
    utc_offset = dt.utcoffset()
    if utc_offset is None or utc_offset.total_seconds() != 0:
        raise ValidationError(
            f"Field '{field_name}' timestamp must be in UTC timezone (offset=0, received offset={utc_offset})."
        )

    return dt


def generate_idempotency_key(prefix: str, agent_uuid: str, timestamp: str, *extra_parts: str) -> str:
    """Generate a deterministic, unique client-side request idempotency key."""
    seed = f"{prefix}:{agent_uuid}:{timestamp}:" + ":".join(str(p) for p in extra_parts)
    digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16]
    return f"{prefix}_{digest}"


def check_payload_size(serialized_json: str) -> None:
    """Ensure serialized payload does not exceed safety threshold."""
    byte_len = len(serialized_json.encode("utf-8"))
    if byte_len > MAX_PAYLOAD_BYTES:
        raise ValidationError(
            f"Outbound payload size ({byte_len} bytes) exceeds maximum allowable limit of {MAX_PAYLOAD_BYTES} bytes."
        )


@dataclass(frozen=True)
class HeartbeatPayload:
    """Agent heartbeat payload affirming agent liveness to the control plane."""

    agent_uuid: str
    agent_version: str
    hostname: str
    timestamp: str
    customer_code: Optional[str] = None
    branch_code: Optional[str] = None
    protocol_version: str = PROTOCOL_VERSION
    request_id: Optional[str] = None

    def __post_init__(self) -> None:
        validate_uuid_string(self.agent_uuid, "agent_uuid")
        validate_iso8601_utc_timestamp(self.timestamp, "timestamp")

        if not self.agent_version or not self.agent_version.strip():
            raise ValidationError("Heartbeat 'agent_version' cannot be empty.")
        if not self.hostname or not self.hostname.strip():
            raise ValidationError("Heartbeat 'hostname' cannot be empty.")

        if not self.request_id:
            req_id = generate_idempotency_key("hb", self.agent_uuid, self.timestamp)
            object.__setattr__(self, "request_id", req_id)

    def to_dict(self) -> Dict[str, Any]:
        data = asdict(self)
        check_payload_size(json.dumps(data))
        return data


@dataclass(frozen=True)
class PrinterStatusItem:
    """Individual printer state representation within a payload."""

    device_identifier: str
    printer_name: str
    printer_type: str
    status: str
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    is_active: bool = True

    def __post_init__(self) -> None:
        if not self.device_identifier or not self.device_identifier.strip():
            raise ValidationError("Printer 'device_identifier' cannot be empty.")
        if not self.printer_name or not self.printer_name.strip():
            raise ValidationError("Printer 'printer_name' cannot be empty.")
        if not self.printer_type or not self.printer_type.strip():
            raise ValidationError("Printer 'printer_type' cannot be empty.")

        norm_status = str(self.status).lower().strip()
        if norm_status not in ALLOWED_PRINTER_STATUSES:
            raise ValidationError(
                f"Invalid printer status '{self.status}'. Must be strictly 'connected' or 'disconnected'."
            )
        object.__setattr__(self, "status", norm_status)


@dataclass(frozen=True)
class PrinterSnapshotPayload:
    """Complete inventory and connectivity snapshot of all local printers."""

    agent_uuid: str
    timestamp: str
    printers: List[PrinterStatusItem] = field(default_factory=list)
    customer_code: Optional[str] = None
    branch_code: Optional[str] = None
    protocol_version: str = PROTOCOL_VERSION
    request_id: Optional[str] = None

    def __post_init__(self) -> None:
        validate_uuid_string(self.agent_uuid, "agent_uuid")
        validate_iso8601_utc_timestamp(self.timestamp, "timestamp")

        if not isinstance(self.printers, list):
            raise ValidationError("'printers' field must be a list.")

        # Ensure each item is a PrinterStatusItem
        for p in self.printers:
            if not isinstance(p, PrinterStatusItem):
                raise ValidationError(f"Invalid item in 'printers' list: {type(p)}")

        if not self.request_id:
            # Generate deterministic idempotency key incorporating printer count
            req_id = generate_idempotency_key("snap", self.agent_uuid, self.timestamp, str(len(self.printers)))
            object.__setattr__(self, "request_id", req_id)

    def to_dict(self) -> Dict[str, Any]:
        data = {
            "agent_uuid": self.agent_uuid,
            "timestamp": self.timestamp,
            "customer_code": self.customer_code,
            "branch_code": self.branch_code,
            "protocol_version": self.protocol_version,
            "request_id": self.request_id,
            "printers": [asdict(p) for p in self.printers],
        }
        check_payload_size(json.dumps(data))
        return data


@dataclass(frozen=True)
class PrinterStatusChangeItem:
    """Representation of an isolated printer connectivity transition."""

    device_identifier: str
    printer_name: str
    printer_type: str
    previous_status: str
    new_status: str
    changed_at: str

    def __post_init__(self) -> None:
        if not self.device_identifier or not self.device_identifier.strip():
            raise ValidationError("Change item 'device_identifier' cannot be empty.")
        if not self.printer_name or not self.printer_name.strip():
            raise ValidationError("Change item 'printer_name' cannot be empty.")

        prev = str(self.previous_status).lower().strip()
        new = str(self.new_status).lower().strip()

        if prev not in ALLOWED_PRINTER_STATUSES:
            raise ValidationError(f"Invalid previous_status '{self.previous_status}'. Must be 'connected' or 'disconnected'.")
        if new not in ALLOWED_PRINTER_STATUSES:
            raise ValidationError(f"Invalid new_status '{self.new_status}'. Must be 'connected' or 'disconnected'.")

        object.__setattr__(self, "previous_status", prev)
        object.__setattr__(self, "new_status", new)
        validate_iso8601_utc_timestamp(self.changed_at, "changed_at")


@dataclass(frozen=True)
class PrinterStatusChangePayload:
    """Differential status-change event payload containing only printers whose status transitioned."""

    agent_uuid: str
    timestamp: str
    changes: List[PrinterStatusChangeItem] = field(default_factory=list)
    customer_code: Optional[str] = None
    branch_code: Optional[str] = None
    protocol_version: str = PROTOCOL_VERSION
    request_id: Optional[str] = None

    def __post_init__(self) -> None:
        validate_uuid_string(self.agent_uuid, "agent_uuid")
        validate_iso8601_utc_timestamp(self.timestamp, "timestamp")

        if not self.changes:
            raise ValidationError("Status change payload cannot have an empty 'changes' list.")

        for c in self.changes:
            if not isinstance(c, PrinterStatusChangeItem):
                raise ValidationError(f"Invalid item in 'changes' list: {type(c)}")

        if not self.request_id:
            req_id = generate_idempotency_key("chg", self.agent_uuid, self.timestamp, str(len(self.changes)))
            object.__setattr__(self, "request_id", req_id)

    def to_dict(self) -> Dict[str, Any]:
        data = {
            "agent_uuid": self.agent_uuid,
            "timestamp": self.timestamp,
            "customer_code": self.customer_code,
            "branch_code": self.branch_code,
            "protocol_version": self.protocol_version,
            "request_id": self.request_id,
            "changes": [asdict(c) for c in self.changes],
        }
        check_payload_size(json.dumps(data))
        return data
