"""Centralized Printer Monitoring Agent Communication Subsystem."""

from .auth import (
    BaseAuthProvider,
    BearerTokenAuthProvider,
    NoopAuthProvider,
)
from .exceptions import (
    AgentCommunicationError,
    ApiNotConfiguredError,
    AuthenticationError,
    AuthorizationError,
    ConfigurationError,
    ConnectionFailureError,
    HttpError,
    NetworkTimeoutError,
    TlsVerificationError,
    UnexpectedResponseError,
    ValidationError,
)
from .models import (
    HeartbeatPayload,
    PrinterSnapshotPayload,
    PrinterStatusChangeItem,
    PrinterStatusChangePayload,
    PrinterStatusItem,
    generate_idempotency_key,
    get_utc_now_iso,
    validate_iso8601_utc_timestamp,
    validate_uuid_string,
)
from .sync_manager import (
    StatusSyncManager,
    SyncResult,
)
from .transport import SecureHttpsClient

__all__ = [
    "AgentCommunicationError",
    "ApiNotConfiguredError",
    "AuthenticationError",
    "AuthorizationError",
    "BaseAuthProvider",
    "BearerTokenAuthProvider",
    "ConfigurationError",
    "ConnectionFailureError",
    "HeartbeatPayload",
    "HttpError",
    "NetworkTimeoutError",
    "NoopAuthProvider",
    "PrinterSnapshotPayload",
    "PrinterStatusChangeItem",
    "PrinterStatusChangePayload",
    "PrinterStatusItem",
    "SecureHttpsClient",
    "StatusSyncManager",
    "SyncResult",
    "TlsVerificationError",
    "UnexpectedResponseError",
    "ValidationError",
    "generate_idempotency_key",
    "get_utc_now_iso",
    "validate_iso8601_utc_timestamp",
    "validate_uuid_string",
]
