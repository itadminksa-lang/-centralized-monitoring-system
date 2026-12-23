"""Unit tests for agent identity management subsystem."""

from pathlib import Path
import shutil
import tempfile
import unittest
import uuid

from agent.src.agent_identity import IdentityManager, IDENTITY_FILE_NAME


class TestAgentIdentity(unittest.TestCase):
    """Test suite for IdentityManager persistence, stability, and formatting."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="agent_identity_test_"))

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_generates_valid_uuid_on_first_run(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir)
        identity = manager.load_or_create_identity()

        # Check UUID format
        parsed_uuid = uuid.UUID(identity.agent_uuid)
        self.assertEqual(str(parsed_uuid), identity.agent_uuid)

        # Hostname should be present
        self.assertTrue(len(identity.hostname) > 0)
        self.assertNotEqual(identity.hostname, identity.agent_uuid)

        # Identity file must exist on disk
        identity_file = self.temp_dir / IDENTITY_FILE_NAME
        self.assertTrue(identity_file.exists())

    def test_identity_is_stable_across_restarts(self) -> None:
        manager1 = IdentityManager(data_dir=self.temp_dir)
        identity1 = manager1.load_or_create_identity()

        # Simulate process restart by creating a new IdentityManager on the same path
        manager2 = IdentityManager(data_dir=self.temp_dir)
        identity2 = manager2.load_or_create_identity()

        self.assertEqual(identity1.agent_uuid, identity2.agent_uuid)
        self.assertEqual(identity1.created_at, identity2.created_at)

    def test_override_uuid_is_honored(self) -> None:
        custom_uuid = "11111111-2222-3333-4444-555555555555"
        manager = IdentityManager(data_dir=self.temp_dir, override_uuid=custom_uuid)
        identity = manager.load_or_create_identity()

        self.assertEqual(identity.agent_uuid, custom_uuid)

    def test_invalid_override_uuid_raises_error(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir, override_uuid="not-a-valid-uuid")
        with self.assertRaises(ValueError):
            manager.load_or_create_identity()

    def test_corrupted_identity_file_is_recovered_gracefully(self) -> None:
        identity_file = self.temp_dir / IDENTITY_FILE_NAME
        identity_file.write_text("{corrupt json", encoding="utf-8")

        manager = IdentityManager(data_dir=self.temp_dir)
        identity = manager.load_or_create_identity()

        # A new valid UUID should be generated
        parsed = uuid.UUID(identity.agent_uuid)
        self.assertEqual(str(parsed), identity.agent_uuid)


if __name__ == "__main__":
    unittest.main()
