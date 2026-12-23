"""Unit tests for agent configuration subsystem and security validation."""

import os
from pathlib import Path
import tempfile
import unittest

from agent.src.config import AgentConfig, load_config_from_env


class TestAgentConfig(unittest.TestCase):
    """Test suite for AgentConfig validation, defaults, and security constraints."""

    def test_default_configuration(self) -> None:
        config = AgentConfig()
        self.assertEqual(config.agent_version, "1.0.0")
        self.assertEqual(config.log_level, "INFO")
        self.assertEqual(config.poll_interval_seconds, 15)
        self.assertIsNone(config.customer_code)
        self.assertIsNone(config.branch_code)
        self.assertIsNone(config.control_plane_url)
        self.assertIsNone(config.api_base_url)

    def test_custom_valid_configuration(self) -> None:
        config = AgentConfig(
            agent_version="2.1.0",
            log_level="debug",
            poll_interval_seconds=30,
            customer_code="APEX",
            branch_code="BR-001",
        )
        self.assertEqual(config.agent_version, "2.1.0")
        self.assertEqual(config.log_level, "DEBUG")  # Normalized to uppercase
        self.assertEqual(config.poll_interval_seconds, 30)
        self.assertEqual(config.customer_code, "APEX")
        self.assertEqual(config.branch_code, "BR-001")

    def test_invalid_poll_interval_zero_or_negative(self) -> None:
        with self.assertRaises(ValueError):
            AgentConfig(poll_interval_seconds=0)

        with self.assertRaises(ValueError):
            AgentConfig(poll_interval_seconds=-5)

    def test_invalid_poll_interval_non_integer(self) -> None:
        with self.assertRaises(ValueError):
            AgentConfig(poll_interval_seconds="not_a_number")  # type: ignore

    def test_invalid_log_level(self) -> None:
        with self.assertRaises(ValueError):
            AgentConfig(log_level="VERBOSE_INVALID")

    def test_remote_url_https_enforcement(self) -> None:
        # Valid remote HTTPS
        config = AgentConfig(control_plane_url="https://api.monitoring.example.com")
        self.assertEqual(config.control_plane_url, "https://api.monitoring.example.com")
        self.assertEqual(config.api_base_url, "https://api.monitoring.example.com")
        self.assertTrue(config.is_remote_production())

        # Insecure remote HTTP must be rejected
        with self.assertRaises(ValueError) as ctx:
            AgentConfig(control_plane_url="http://insecure-api.example.com/api")
        self.assertIn("HTTPS", str(ctx.exception))

    def test_loopback_url_allowed_for_testing(self) -> None:
        # Local loopback HTTP is permitted for testing harness
        config1 = AgentConfig(control_plane_url="http://localhost:3000")
        self.assertEqual(config1.control_plane_url, "http://localhost:3000")
        self.assertFalse(config1.is_remote_production())

        config2 = AgentConfig(control_plane_url="http://127.0.0.1:8080")
        self.assertEqual(config2.control_plane_url, "http://127.0.0.1:8080")
        self.assertFalse(config2.is_remote_production())

    def test_unsupported_url_schemes_rejected(self) -> None:
        with self.assertRaises(ValueError) as ctx:
            AgentConfig(control_plane_url="ftp://api.example.com")
        self.assertIn("Unsupported protocol", str(ctx.exception))

        with self.assertRaises(ValueError) as ctx:
            AgentConfig(control_plane_url="ws://api.example.com")
        self.assertIn("Unsupported protocol", str(ctx.exception))

    def test_malformed_url_rejected(self) -> None:
        with self.assertRaises(ValueError):
            AgentConfig(control_plane_url="https://")

    def test_customer_and_branch_code_validation(self) -> None:
        # Valid codes
        config = AgentConfig(customer_code="CUST-100", branch_code="BRANCH_NORTH")
        self.assertEqual(config.customer_code, "CUST-100")
        self.assertEqual(config.branch_code, "BRANCH_NORTH")

        # Empty or whitespace only
        with self.assertRaises(ValueError):
            AgentConfig(customer_code="   ")

        with self.assertRaises(ValueError):
            AgentConfig(branch_code="")

        # Control characters rejected
        with self.assertRaises(ValueError):
            AgentConfig(customer_code="CUST\x001")

        with self.assertRaises(ValueError):
            AgentConfig(branch_code="BRANCH\n01")

        # Length constraint (> 64 characters)
        with self.assertRaises(ValueError):
            AgentConfig(customer_code="X" * 65)

    def test_agent_auth_token_validation_and_redaction(self) -> None:
        # Valid token
        config = AgentConfig(agent_auth_token="secret_token_12345")
        self.assertEqual(config.agent_auth_token, "secret_token_12345")

        # Token with newlines must be rejected
        with self.assertRaises(ValueError):
            AgentConfig(agent_auth_token="token\r\ninjection")

        # Crucial security requirement: Raw token MUST NOT appear in repr or str
        config_repr = repr(config)
        self.assertNotIn("secret_token_12345", config_repr)
        self.assertIn("[CONFIGURED: REDACTED]", config_repr)

        config_str = str(config)
        self.assertNotIn("secret_token_12345", config_str)
        self.assertIn("[CONFIGURED: REDACTED]", config_str)

    def test_production_readiness_validation(self) -> None:
        # Remote production URL without customer/branch code raises ValueError
        config_incomplete = AgentConfig(control_plane_url="https://api.example.com")
        with self.assertRaises(ValueError) as ctx:
            config_incomplete.validate_production_readiness()
        self.assertIn("CUSTOMER_CODE", str(ctx.exception))

        config_with_customer = AgentConfig(
            control_plane_url="https://api.example.com",
            customer_code="TENANT1",
        )
        with self.assertRaises(ValueError) as ctx:
            config_with_customer.validate_production_readiness()
        self.assertIn("BRANCH_CODE", str(ctx.exception))

        # Complete production configuration succeeds
        config_complete = AgentConfig(
            control_plane_url="https://api.example.com",
            customer_code="TENANT1",
            branch_code="BRANCH1",
        )
        config_complete.validate_production_readiness()

        # Local loopback configuration does not strictly require customer/branch
        config_local = AgentConfig(control_plane_url="http://localhost:3000")
        config_local.validate_production_readiness()

    def test_load_from_environment_variables(self) -> None:
        original_env = dict(os.environ)
        try:
            os.environ["AGENT_VERSION"] = "1.5.2"
            os.environ["AGENT_LOG_LEVEL"] = "WARNING"
            os.environ["AGENT_POLL_INTERVAL_SECONDS"] = "45"
            os.environ["CUSTOMER_CODE"] = "TEST-TENANT"
            os.environ["BRANCH_CODE"] = "BRANCH-99"
            os.environ["API_BASE_URL"] = "https://controlplane.example.com"
            os.environ["AGENT_AUTH_TOKEN"] = "token_env_secure"

            config = load_config_from_env()
            self.assertEqual(config.agent_version, "1.5.2")
            self.assertEqual(config.log_level, "WARNING")
            self.assertEqual(config.poll_interval_seconds, 45)
            self.assertEqual(config.customer_code, "TEST-TENANT")
            self.assertEqual(config.branch_code, "BRANCH-99")
            self.assertEqual(config.control_plane_url, "https://controlplane.example.com")
            self.assertEqual(config.api_base_url, "https://controlplane.example.com")
            self.assertEqual(config.agent_auth_token, "token_env_secure")
        finally:
            os.environ.clear()
            os.environ.update(original_env)

    def test_environment_variable_invalid_integer_raises(self) -> None:
        original_env = dict(os.environ)
        try:
            os.environ["AGENT_POLL_INTERVAL_SECONDS"] = "invalid_int"
            with self.assertRaises(ValueError):
                load_config_from_env()
        finally:
            os.environ.clear()
            os.environ.update(original_env)


if __name__ == "__main__":
    unittest.main()
