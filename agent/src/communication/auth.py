"""Authentication providers and credential interfaces for outbound HTTPS communication.

Provides clean abstraction for Bearer tokens or mutual credentials without hardcoding tokens
or embedding database credentials.
"""

from abc import ABC, abstractmethod
from typing import Dict, Optional


class BaseAuthProvider(ABC):
    """Abstract interface for injecting authentication headers into API requests."""

    @abstractmethod
    def get_auth_headers(self) -> Dict[str, str]:
        """Return HTTP headers required for request authentication."""
        pass

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True if active authentication credentials exist."""
        pass


class NoopAuthProvider(BaseAuthProvider):
    """Null provider used when no authentication credential is configured."""

    def get_auth_headers(self) -> Dict[str, str]:
        return {}

    def is_configured(self) -> bool:
        return False

    def __repr__(self) -> str:
        return "NoopAuthProvider(configured=False)"


class BearerTokenAuthProvider(BaseAuthProvider):
    """Bearer token authentication provider.

    Securely stores token in memory and guarantees token redaction in logs/repr.
    """

    def __init__(self, token: Optional[str]) -> None:
        self._token = (token or "").strip()
        if self._token:
            # Reject newlines to prevent HTTP header injection attacks
            if any(c in self._token for c in ("\r", "\n")):
                raise ValueError("Authentication token contains invalid newline characters.")

    def get_auth_headers(self) -> Dict[str, str]:
        if not self._token:
            return {}
        return {"Authorization": f"Bearer {self._token}"}

    def is_configured(self) -> bool:
        return bool(self._token)

    def __repr__(self) -> str:
        status = "[CONFIGURED: REDACTED]" if self._token else "[EMPTY]"
        return f"BearerTokenAuthProvider(token={status})"

    def __str__(self) -> str:
        return self.__repr__()
