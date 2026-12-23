"""Typed exception hierarchy for agent communication and API interactions."""

from typing import Optional


class AgentCommunicationError(Exception):
    """Base exception for all agent communication failures."""


class ConfigurationError(AgentCommunicationError):
    """Raised when client or URL configuration is invalid (e.g. non-HTTPS URL)."""


class ValidationError(AgentCommunicationError):
    """Raised when an outbound payload fails semantic or format validation."""


class ApiNotConfiguredError(AgentCommunicationError):
    """Raised when an API action is attempted but CONTROL_PLANE_URL is not set."""


class AuthenticationError(AgentCommunicationError):
    """Raised when API returns HTTP 401 Unauthorized."""


class AuthorizationError(AgentCommunicationError):
    """Raised when API returns HTTP 403 Forbidden."""


class NetworkTimeoutError(AgentCommunicationError):
    """Raised when a socket connect, read, or total request timeout occurs."""


class ConnectionFailureError(AgentCommunicationError):
    """Raised when the host cannot be resolved, reached, or connection is refused."""


class TlsVerificationError(AgentCommunicationError):
    """Raised when TLS handshake or certificate verification fails."""


class HttpError(AgentCommunicationError):
    """Raised on general HTTP 4xx / 5xx error responses."""

    def __init__(self, status_code: int, message: str, response_body: Optional[str] = None):
        super().__init__(f"HTTP {status_code}: {message}")
        self.status_code = status_code
        self.response_body = response_body


class UnexpectedResponseError(AgentCommunicationError):
    """Raised when server returns invalid or malformed response body."""
