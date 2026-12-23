"""Unit tests for SecureHttpsClient, TLS verification, bounded retries, and error mapping."""

from io import BytesIO
import json
import ssl
from unittest.mock import MagicMock, patch
import unittest
import urllib.error

from agent.src.communication.auth import BearerTokenAuthProvider, NoopAuthProvider
from agent.src.communication.exceptions import (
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
from agent.src.communication.models import HeartbeatPayload
from agent.src.registration.models import AgentRegistrationPayload
from agent.src.communication.transport import SecureHttpsClient


class MockHttpResponse:
    """Mock standard library HTTP response context manager."""

    def __init__(self, status: int = 200, body_bytes: bytes = b'{"status": "ok"}'):
        self.status = status
        self._body = body_bytes

    def read(self) -> bytes:
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass


class TestSecureHttpsClient(unittest.TestCase):
    """Test suite for HTTPS transport, bounded retry loop, error classification, and security."""

    def setUp(self) -> None:
        self.valid_uuid = "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d"
        self.sample_heartbeat = HeartbeatPayload(
            agent_uuid=self.valid_uuid,
            agent_version="1.0.0",
            hostname="TEST-HOST",
            timestamp="2026-09-20T22:00:00.000000+00:00",
        )

    def test_https_enforcement(self) -> None:
        """Verify non-HTTPS remote URLs are strictly rejected."""
        with self.assertRaises(ConfigurationError) as ctx:
            SecureHttpsClient(base_url="http://insecure-api.example.com")
        self.assertIn("Insecure transport protocol rejected", str(ctx.exception))

        # HTTPS URLs must be accepted
        client_https = SecureHttpsClient(base_url="https://monitoring.example.com")
        self.assertEqual(client_https.base_url, "https://monitoring.example.com")

        # Localhost loopback accepted for offline test environments
        client_local = SecureHttpsClient(base_url="http://127.0.0.1:8080")
        self.assertEqual(client_local.base_url, "http://127.0.0.1:8080")

    def test_unconfigured_api_raises_safely(self) -> None:
        """Verify client raises ApiNotConfiguredError when base_url is empty."""
        client = SecureHttpsClient(base_url=None)
        self.assertFalse(client.is_configured)

        with self.assertRaises(ApiNotConfiguredError):
            client.send_heartbeat(self.sample_heartbeat)

    def test_successful_request_and_tls_verify_true(self) -> None:
        """Verify successful response and that strict SSL context is passed."""
        mock_opener = MagicMock()
        mock_opener.return_value = MockHttpResponse(200, b'{"status": "ok"}')

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
        )

        res = client.send_heartbeat(self.sample_heartbeat)
        self.assertEqual(res, {"status": "ok"})

        mock_opener.assert_called_once()
        req, kwargs = mock_opener.call_args[0][0], mock_opener.call_args[1]

        # Verify SSL context exists and checks hostname
        ssl_ctx = kwargs.get("context")
        self.assertIsNotNone(ssl_ctx)
        self.assertTrue(ssl_ctx.check_hostname)
        self.assertEqual(ssl_ctx.verify_mode, ssl.CERT_REQUIRED)

        # Verify idempotency headers
        self.assertIn("X-request-id", req.headers)
        self.assertIn("Idempotency-key", req.headers)

    def test_auth_provider_bearer_header_and_redaction(self) -> None:
        """Verify Bearer token provider injects header and redacts secret in repr/str."""
        raw_secret = "secret-super-token-12345"
        auth = BearerTokenAuthProvider(raw_secret)

        self.assertTrue(auth.is_configured())
        self.assertEqual(auth.get_auth_headers(), {"Authorization": f"Bearer {raw_secret}"})

        # Redaction verification: raw secret MUST NOT appear in __repr__ or __str__
        self.assertNotIn(raw_secret, repr(auth))
        self.assertNotIn(raw_secret, str(auth))
        self.assertIn("REDACTED", str(auth))

        # Noop auth provider
        noop = NoopAuthProvider()
        self.assertFalse(noop.is_configured())
        self.assertEqual(noop.get_auth_headers(), {})

    def test_auth_rejection_newline_injection(self) -> None:
        """Verify tokens with newline characters are rejected to prevent header injection."""
        with self.assertRaises(ValueError):
            BearerTokenAuthProvider("token\r\nInjected-Header: evil")

    def test_http_401_authentication_error(self) -> None:
        """Verify HTTP 401 raises AuthenticationError immediately without retrying."""
        mock_opener = MagicMock()
        mock_opener.side_effect = urllib.error.HTTPError(
            url="https://api.monitoring.example.com/api/agent/heartbeat",
            code=401,
            msg="Unauthorized",
            hdrs={},
            fp=BytesIO(b'{"error": "Unauthorized"}'),
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=3,
        )

        with self.assertRaises(AuthenticationError):
            client.send_heartbeat(self.sample_heartbeat)

        self.assertEqual(mock_opener.call_count, 1)

    def test_http_403_authorization_error(self) -> None:
        """Verify HTTP 403 raises AuthorizationError immediately without retrying."""
        mock_opener = MagicMock()
        mock_opener.side_effect = urllib.error.HTTPError(
            url="https://api.monitoring.example.com/api/agent/heartbeat",
            code=403,
            msg="Forbidden",
            hdrs={},
            fp=BytesIO(b'{"error": "Forbidden"}'),
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=3,
        )

        with self.assertRaises(AuthorizationError):
            client.send_heartbeat(self.sample_heartbeat)

        self.assertEqual(mock_opener.call_count, 1)

    def test_http_400_client_error_not_retried(self) -> None:
        """Verify general 4xx client errors raise HttpError immediately without retrying."""
        mock_opener = MagicMock()
        mock_opener.side_effect = urllib.error.HTTPError(
            url="https://api.monitoring.example.com/api/agent/heartbeat",
            code=400,
            msg="Bad Request",
            hdrs={},
            fp=BytesIO(b'{"error": "Bad Request"}'),
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=3,
        )

        with self.assertRaises(HttpError) as ctx:
            client.send_heartbeat(self.sample_heartbeat)

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertEqual(mock_opener.call_count, 1)

    @patch("time.sleep", return_value=None)
    def test_http_500_bounded_retries(self, mock_sleep) -> None:
        """Verify 5xx server errors retry exactly max_retries times with backoff, then raise HttpError."""
        mock_opener = MagicMock()
        mock_opener.side_effect = urllib.error.HTTPError(
            url="https://api.monitoring.example.com/api/agent/heartbeat",
            code=500,
            msg="Internal Server Error",
            hdrs={},
            fp=BytesIO(b'{"error": "Internal Server Error"}'),
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=2,
            retry_backoff_factor=1.0,
        )

        with self.assertRaises(HttpError) as ctx:
            client.send_heartbeat(self.sample_heartbeat)

        self.assertEqual(ctx.exception.status_code, 500)
        self.assertEqual(mock_opener.call_count, 3)
        self.assertEqual(mock_sleep.call_count, 2)

    @patch("time.sleep", return_value=None)
    def test_network_timeout_retries_and_raises(self, mock_sleep) -> None:
        """Verify timeout retries up to limit and maps to NetworkTimeoutError."""
        mock_opener = MagicMock()
        mock_opener.side_effect = TimeoutError("Connection timed out")

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=2,
        )

        with self.assertRaises(NetworkTimeoutError):
            client.send_heartbeat(self.sample_heartbeat)

        self.assertEqual(mock_opener.call_count, 3)

    def test_tls_verification_error_mapped(self) -> None:
        """Verify SSL error maps to TlsVerificationError."""
        mock_opener = MagicMock()
        mock_opener.side_effect = urllib.error.URLError(
            ssl.SSLError("CERTIFICATE_VERIFY_FAILED: certificate has expired")
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
            max_retries=1,
        )

        with self.assertRaises(TlsVerificationError):
            client.send_heartbeat(self.sample_heartbeat)

    def test_register_agent_payload_transmission(self) -> None:
        """Verify register_agent transmits payload to /api/agent/register."""
        mock_opener = MagicMock()
        mock_opener.return_value = MockHttpResponse(
            status=201,
            body_bytes=b'{"status": "ok", "registration_status": "registered", "agent_uuid": "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d"}'
        )

        client = SecureHttpsClient(
            base_url="https://api.monitoring.example.com",
            opener=mock_opener,
        )

        reg_payload = AgentRegistrationPayload(
            agent_uuid=self.valid_uuid,
            hostname="TEST-HOST",
            agent_version="1.0.0",
            registration_timestamp="2026-09-20T22:00:00.000000+00:00",
            customer_code="CORP_DEMO",
            branch_code="BRANCH_01",
        )

        resp = client.register_agent(reg_payload)
        self.assertEqual(resp["status"], "ok")
        self.assertEqual(resp["registration_status"], "registered")

        # Verify the requested URL path
        call_args = mock_opener.call_args
        req = call_args[0][0]
        self.assertEqual(req.full_url, "https://api.monitoring.example.com/api/agent/register")
        self.assertEqual(req.get_method(), "POST")


if __name__ == "__main__":
    unittest.main()
