"""Secure HTTPS transport client using Python standard library with bounded retries and strict TLS.

Zero external dependencies required. Pure Python standard library implementation ensuring
maximum portability and reliability across 150+ Windows branch workstations without pip.

Guarantees:
- Strict HTTPS enforcement for remote hosts.
- Mandatory TLS certificate verification (ssl.create_default_context()).
- Bounded retries with exponential backoff (no infinite loops).
- Typed exception mapping.
- Zero secret / credential leakage in logs.
- Safe disabled-by-default behavior when control_plane_url is unset.
"""

import http.client
import json
import logging
import socket
import ssl
import time
from typing import Any, Callable, Dict, Optional
import urllib.error
import urllib.request

from .auth import BaseAuthProvider, NoopAuthProvider
from .exceptions import (
    ApiNotConfiguredError,
    AuthenticationError,
    AuthorizationError,
    ConfigurationError,
    ConnectionFailureError,
    HttpError,
    NetworkTimeoutError,
    TlsVerificationError,
    UnexpectedResponseError,
)
from .models import (
    HeartbeatPayload,
    PrinterSnapshotPayload,
    PrinterStatusChangePayload,
)
from ..registration.models import AgentRegistrationPayload

logger = logging.getLogger("printer_agent.communication.transport")


class SecureHttpsClient:
    """Production-hardened HTTPS client for transmitting monitoring payloads via standard library."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        auth_provider: Optional[BaseAuthProvider] = None,
        timeout_seconds: float = 10.0,
        max_retries: int = 3,
        retry_backoff_factor: float = 1.5,
        opener: Optional[Callable[..., Any]] = None,
    ) -> None:
        self.base_url = (base_url or "").strip().rstrip("/")
        self.auth_provider = auth_provider or NoopAuthProvider()
        self.timeout_seconds = timeout_seconds
        self.max_retries = max(0, int(max_retries))
        self.retry_backoff_factor = max(1.0, float(retry_backoff_factor))

        if self.base_url:
            is_local = self.base_url.startswith("http://localhost") or self.base_url.startswith("http://127.0.0.1")
            if not (self.base_url.startswith("https://") or is_local):
                raise ConfigurationError(
                    f"Insecure transport protocol rejected: '{self.base_url}'. Only HTTPS is permitted in production."
                )

        self._opener = opener or urllib.request.urlopen

    @property
    def is_configured(self) -> bool:
        """Return True if an API base URL is specified and ready for communication."""
        return bool(self.base_url)

    def _get_headers(self, request_id: Optional[str] = None) -> Dict[str, str]:
        """Construct standard outbound request headers including auth and idempotency."""
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "CentralizedPrinterMonitoringAgent/1.0",
        }
        if request_id:
            headers["X-Request-ID"] = request_id
            headers["Idempotency-Key"] = request_id

        # Merge authenticated headers without logging their values
        auth_headers = self.auth_provider.get_auth_headers()
        headers.update(auth_headers)
        return headers

    def post_json(
        self, endpoint_path: str, payload_data: Dict[str, Any], request_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """Send a JSON payload to the specified API endpoint with bounded retries."""
        if not self.is_configured:
            raise ApiNotConfiguredError(
                "Cannot transmit payload: CONTROL_PLANE_URL is not configured."
            )

        endpoint_clean = "/" + endpoint_path.lstrip("/")
        full_url = f"{self.base_url}{endpoint_clean}"
        headers = self._get_headers(request_id)
        json_bytes = json.dumps(payload_data).encode("utf-8")

        # SSL context: strictly verify certificates and hostnames in production
        is_local = self.base_url.startswith("http://localhost") or self.base_url.startswith("http://127.0.0.1")
        if not is_local:
            ssl_context = ssl.create_default_context()
            ssl_context.check_hostname = True
            ssl_context.verify_mode = ssl.CERT_REQUIRED
        else:
            ssl_context = None

        attempts = 0
        max_attempts = 1 + self.max_retries

        while attempts < max_attempts:
            attempts += 1
            try:
                logger.debug(
                    "Transmitting outbound request (attempt %d/%d) to endpoint %s [RequestID: %s]",
                    attempts,
                    max_attempts,
                    endpoint_clean,
                    request_id or "none",
                )

                req = urllib.request.Request(
                    url=full_url,
                    data=json_bytes,
                    headers=headers,
                    method="POST",
                )

                kwargs: Dict[str, Any] = {"timeout": self.timeout_seconds}
                if ssl_context is not None:
                    kwargs["context"] = ssl_context

                with self._opener(req, **kwargs) as response:
                    status_code = getattr(response, "status", 200)
                    body_bytes = response.read()

                    logger.info(
                        "Payload accepted by control plane [HTTP %d] for endpoint %s",
                        status_code,
                        endpoint_clean,
                    )

                    if not body_bytes:
                        return {"status": "ok", "code": status_code}

                    try:
                        return json.loads(body_bytes.decode("utf-8"))
                    except Exception as exc:
                        raise UnexpectedResponseError(
                            f"Control plane returned invalid JSON on HTTP {status_code}: {exc}"
                        ) from exc

            except urllib.error.HTTPError as exc:
                status_code = exc.code
                err_body = ""
                try:
                    err_body = exc.read().decode("utf-8")[:200]
                except Exception:
                    pass

                # Authentication / Authorization (non-retryable)
                if status_code == 401:
                    logger.error("Authentication failed: HTTP 401 Unauthorized from control plane.")
                    raise AuthenticationError(f"HTTP 401 Unauthorized from endpoint: {endpoint_clean}") from exc
                if status_code == 403:
                    logger.error("Authorization failed: HTTP 403 Forbidden from control plane.")
                    raise AuthorizationError(f"HTTP 403 Forbidden from endpoint: {endpoint_clean}") from exc

                # Client errors 4xx (non-retryable)
                if 400 <= status_code < 500:
                    logger.warning("Client request rejected [HTTP %d]: %s", status_code, err_body)
                    raise HttpError(status_code, f"Client error: {err_body}", response_body=err_body) from exc

                # Server errors 5xx (transient / retryable)
                if attempts < max_attempts:
                    sleep_duration = self.retry_backoff_factor * (2 ** (attempts - 1))
                    logger.warning(
                        "Server error HTTP %d received. Retrying in %.1fs (attempt %d/%d)...",
                        status_code,
                        sleep_duration,
                        attempts,
                        max_attempts,
                    )
                    time.sleep(sleep_duration)
                    continue
                else:
                    raise HttpError(
                        status_code,
                        f"Server error after {max_attempts} attempts: {err_body}",
                        response_body=err_body,
                    ) from exc

            except urllib.error.URLError as exc:
                reason = exc.reason
                # Check for TLS / SSL failure
                if isinstance(reason, ssl.SSLError) or "CERTIFICATE" in str(reason).upper():
                    logger.error("TLS certificate verification failed connecting to %s: %s", self.base_url, reason)
                    raise TlsVerificationError(f"TLS certificate verification failed: {reason}") from exc

                # Check for network timeout
                if isinstance(reason, (socket.timeout, TimeoutError)) or "timed out" in str(reason).lower():
                    if attempts < max_attempts:
                        sleep_duration = self.retry_backoff_factor * (2 ** (attempts - 1))
                        logger.warning(
                            "Network timeout connecting to control plane. Retrying in %.1fs (attempt %d/%d)...",
                            sleep_duration,
                            attempts,
                            max_attempts,
                        )
                        time.sleep(sleep_duration)
                        continue
                    logger.error("Network request timed out after %d attempts: %s", max_attempts, reason)
                    raise NetworkTimeoutError(f"Network timeout after {max_attempts} attempts: {reason}") from exc

                # General connection failure
                if attempts < max_attempts:
                    sleep_duration = self.retry_backoff_factor * (2 ** (attempts - 1))
                    logger.warning(
                        "Connection failure reaching control plane. Retrying in %.1fs (attempt %d/%d)...",
                        sleep_duration,
                        attempts,
                        max_attempts,
                    )
                    time.sleep(sleep_duration)
                    continue
                logger.error("Connection failed after %d attempts: %s", max_attempts, reason)
                raise ConnectionFailureError(f"Connection failed after {max_attempts} attempts: {reason}") from exc

            except (socket.timeout, TimeoutError) as exc:
                if attempts < max_attempts:
                    sleep_duration = self.retry_backoff_factor * (2 ** (attempts - 1))
                    logger.warning(
                        "Network timeout connecting to control plane. Retrying in %.1fs (attempt %d/%d)...",
                        sleep_duration,
                        attempts,
                        max_attempts,
                    )
                    time.sleep(sleep_duration)
                    continue
                logger.error("Network request timed out after %d attempts: %s", max_attempts, exc)
                raise NetworkTimeoutError(f"Network timeout after {max_attempts} attempts: {exc}") from exc

            except (AuthenticationError, AuthorizationError, HttpError, UnexpectedResponseError, ApiNotConfiguredError):
                raise

            except Exception as exc:
                exc_str = str(exc)
                if attempts < max_attempts:
                    sleep_duration = self.retry_backoff_factor * (2 ** (attempts - 1))
                    logger.warning("Transport error: %s. Retrying in %.1fs...", exc_str, sleep_duration)
                    time.sleep(sleep_duration)
                    continue
                logger.error("Unexpected error during API communication: %s", exc_str)
                raise ConnectionFailureError(f"Unexpected transport failure: {exc_str}") from exc

        raise ConnectionFailureError(f"Failed to transmit payload after {max_attempts} attempts.")

    def send_heartbeat(self, payload: HeartbeatPayload) -> Dict[str, Any]:
        """Transmit agent heartbeat to POST /api/agent/heartbeat."""
        return self.post_json("/api/agent/heartbeat", payload.to_dict(), payload.request_id)

    def send_printer_snapshot(self, payload: PrinterSnapshotPayload) -> Dict[str, Any]:
        """Transmit full printer inventory snapshot to POST /api/agent/printers/snapshot."""
        return self.post_json("/api/agent/printers/snapshot", payload.to_dict(), payload.request_id)

    def send_printer_status_change(self, payload: PrinterStatusChangePayload) -> Dict[str, Any]:
        """Transmit differential status transition event to POST /api/agent/printers/status."""
        return self.post_json("/api/agent/printers/status", payload.to_dict(), payload.request_id)

    def send_registration(self, payload: AgentRegistrationPayload) -> Dict[str, Any]:
        """Transmit agent registration contract to POST /api/agent/register."""
        return self.post_json("/api/agent/register", payload.to_dict(), payload.request_id)

    def register_agent(self, payload: AgentRegistrationPayload) -> Dict[str, Any]:
        """Transmit agent registration contract to POST /api/agent/register."""
        return self.send_registration(payload)
