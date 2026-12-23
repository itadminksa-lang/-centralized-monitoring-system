"""Unit tests for agent registration models, contracts, and lifecycle state management."""

import json
from unittest.mock import MagicMock
import unittest

from agent.src.agent_identity import AgentIdentity
from agent.src.communication.exceptions import ValidationError
from agent.src.config import AgentConfig
from agent.src.registration.manager import RegistrationManager
from agent.src.registration.models import AgentRegistrationPayload
from agent.src.registration.state import AgentRegistrationStatus, RegistrationState


class TestRegistrationSubsystem(unittest.TestCase):
    """Test suite for AgentRegistrationPayload, state management, and separation of concerns."""

    def setUp(self) -> None:
        self.valid_uuid = "a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d"
        self.valid_timestamp = "2026-09-20T12:00:00+00:00"
        self.identity = AgentIdentity(
            agent_uuid=self.valid_uuid,
            hostname="WIN-DESKTOP-POS",
            created_at=self.valid_timestamp,
        )
        self.config = AgentConfig(
            agent_version="1.2.0",
            customer_code="RETAIL_CORP",
            branch_code="STORE_42",
            agent_auth_token="secret-auth-token-do-not-expose",
        )

    def test_registration_payload_construction_and_serialization(self) -> None:
        payload = AgentRegistrationPayload(
            agent_uuid=self.valid_uuid,
            hostname="WIN-DESKTOP-POS",
            agent_version="1.2.0",
            registration_timestamp=self.valid_timestamp,
            customer_code="RETAIL_CORP",
            branch_code="STORE_42",
        )

        data = payload.to_dict()
        self.assertEqual(data["agent_uuid"], self.valid_uuid)
        self.assertEqual(data["hostname"], "WIN-DESKTOP-POS")
        self.assertEqual(data["agent_version"], "1.2.0")
        self.assertEqual(data["customer_code"], "RETAIL_CORP")
        self.assertEqual(data["branch_code"], "STORE_42")
        self.assertEqual(data["protocol_version"], "1.0")
        self.assertTrue(data["request_id"].startswith("reg_"))

        # Crucial security verification: Authentication credentials must NEVER be in payload
        self.assertNotIn("agent_auth_token", data)
        self.assertNotIn("secret-auth-token-do-not-expose", json.dumps(data))

    def test_registration_payload_validation_rejects_invalid_uuid(self) -> None:
        with self.assertRaises(ValidationError):
            AgentRegistrationPayload(
                agent_uuid="invalid-not-a-uuid",
                hostname="HOST",
                agent_version="1.0.0",
                registration_timestamp=self.valid_timestamp,
            )

    def test_registration_payload_validation_rejects_empty_hostname(self) -> None:
        with self.assertRaises(ValidationError):
            AgentRegistrationPayload(
                agent_uuid=self.valid_uuid,
                hostname="",
                agent_version="1.0.0",
                registration_timestamp=self.valid_timestamp,
            )

    def test_registration_payload_validation_rejects_empty_version(self) -> None:
        with self.assertRaises(ValidationError):
            AgentRegistrationPayload(
                agent_uuid=self.valid_uuid,
                hostname="HOST",
                agent_version="  ",
                registration_timestamp=self.valid_timestamp,
            )

    def test_registration_payload_validation_rejects_invalid_timestamp(self) -> None:
        with self.assertRaises(ValidationError):
            AgentRegistrationPayload(
                agent_uuid=self.valid_uuid,
                hostname="HOST",
                agent_version="1.0.0",
                registration_timestamp="2026-09-20 12:00:00",  # Missing timezone
            )

    def test_registration_payload_validation_rejects_control_characters_in_codes(self) -> None:
        with self.assertRaises(ValidationError):
            AgentRegistrationPayload(
                agent_uuid=self.valid_uuid,
                hostname="HOST",
                agent_version="1.0.0",
                registration_timestamp=self.valid_timestamp,
                customer_code="CORP\x00_BAD",
            )

    def test_registration_manager_local_identity_vs_central_registration_invariant(self) -> None:
        """Verify that local identity existence does NOT imply central registration."""
        manager = RegistrationManager()
        status_init = manager.get_status()

        self.assertEqual(status_init.state, RegistrationState.UNREGISTERED)
        self.assertFalse(status_init.local_identity_exists)
        self.assertFalse(status_init.central_registration_confirmed)

        # Attach local identity
        manager.set_local_identity(self.identity)
        status_with_identity = manager.get_status()

        # Invariant: local identity exists, but central registration is strictly unconfirmed!
        self.assertTrue(status_with_identity.local_identity_exists)
        self.assertFalse(status_with_identity.central_registration_confirmed)
        self.assertEqual(status_with_identity.state, RegistrationState.UNREGISTERED)
        self.assertFalse(manager.is_centrally_registered)

    def test_registration_manager_state_transitions(self) -> None:
        manager = RegistrationManager(local_identity=self.identity)

        # Transition to pending
        manager.mark_pending("2026-09-20T12:01:00+00:00")
        st_pending = manager.get_status()
        self.assertEqual(st_pending.state, RegistrationState.REGISTRATION_PENDING)
        self.assertFalse(st_pending.central_registration_confirmed)
        self.assertEqual(st_pending.last_attempt_timestamp, "2026-09-20T12:01:00+00:00")

        # Transition to failed
        manager.mark_failed("503 Service Unavailable: Central API offline", "2026-09-20T12:01:05+00:00")
        st_failed = manager.get_status()
        self.assertEqual(st_failed.state, RegistrationState.REGISTRATION_FAILED)
        self.assertFalse(st_failed.central_registration_confirmed)
        self.assertTrue(st_failed.local_identity_exists)  # Local identity MUST be preserved
        self.assertIn("503 Service Unavailable", st_failed.error_message)

        # Transition to confirmed registered
        manager.mark_registered("2026-09-20T12:02:00+00:00")
        st_reg = manager.get_status()
        self.assertEqual(st_reg.state, RegistrationState.REGISTERED)
        self.assertTrue(st_reg.central_registration_confirmed)
        self.assertEqual(st_reg.registered_timestamp, "2026-09-20T12:02:00+00:00")
        self.assertTrue(manager.is_centrally_registered)

        # Reset
        manager.reset()
        st_reset = manager.get_status()
        self.assertEqual(st_reset.state, RegistrationState.UNREGISTERED)
        self.assertFalse(st_reset.central_registration_confirmed)
        self.assertTrue(st_reset.local_identity_exists)

    def test_build_registration_payload_from_manager(self) -> None:
        manager = RegistrationManager(local_identity=self.identity)
        payload = manager.build_registration_payload(self.config)

        self.assertEqual(payload.agent_uuid, self.identity.agent_uuid)
        self.assertEqual(payload.hostname, self.identity.hostname)
        self.assertEqual(payload.agent_version, self.config.agent_version)
        self.assertEqual(payload.customer_code, self.config.customer_code)
        self.assertEqual(payload.branch_code, self.config.branch_code)

    def test_build_registration_payload_without_identity_raises(self) -> None:
        manager = RegistrationManager()
        with self.assertRaises(ValueError):
            manager.build_registration_payload(self.config)

    def test_register_safe_success(self) -> None:
        manager = RegistrationManager(local_identity=self.identity)
        mock_transport = MagicMock()
        mock_transport.is_configured = True
        mock_transport.send_registration.return_value = {
            "status": "ok",
            "registered": True,
            "registered_at": "2026-09-22T10:00:00Z",
            "agent_uuid": self.identity.agent_uuid,
        }

        success = manager.register_safe(mock_transport, self.config)
        self.assertTrue(success)
        self.assertTrue(manager.is_centrally_registered)
        status = manager.get_status()
        self.assertEqual(status.state, RegistrationState.REGISTERED)
        self.assertEqual(status.registered_timestamp, "2026-09-22T10:00:00Z")

    def test_register_safe_failure_rejection(self) -> None:
        manager = RegistrationManager(local_identity=self.identity)
        mock_transport = MagicMock()
        mock_transport.is_configured = True
        mock_transport.send_registration.return_value = {
            "status": "error",
            "registered": False,
            "error": {"message": "Customer not found"},
        }

        success = manager.register_safe(mock_transport, self.config)
        self.assertFalse(success)
        self.assertFalse(manager.is_centrally_registered)
        status = manager.get_status()
        self.assertEqual(status.state, RegistrationState.REGISTRATION_FAILED)
        self.assertIn("Customer not found", status.error_message)

    def test_register_safe_when_unconfigured_skips(self) -> None:
        manager = RegistrationManager(local_identity=self.identity)
        mock_transport = MagicMock()
        mock_transport.is_configured = False

        success = manager.register_safe(mock_transport, self.config)
        self.assertFalse(success)
        self.assertEqual(manager.get_status().state, RegistrationState.UNREGISTERED)


if __name__ == "__main__":
    unittest.main()
