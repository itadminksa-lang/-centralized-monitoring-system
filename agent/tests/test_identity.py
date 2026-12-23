"""Unit tests for agent identity persistence, stability, and corruption recovery."""

import json
from pathlib import Path
import shutil
import tempfile
import unittest
import uuid

from agent.src.agent_identity import IDENTITY_FILE_NAME, AgentIdentity, IdentityManager


class TestAgentIdentity(unittest.TestCase):
    """Test suite for persistent agent UUID stability, corruption quarantine, and validation."""

    def setUp(self) -> None:
        self.temp_dir = Path(tempfile.mkdtemp(prefix="agent_identity_test_"))

    def tearDown(self) -> None:
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_new_identity_generation_and_persistence(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir)
        identity = manager.load_or_create_identity()

        self.assertIsNotNone(identity.agent_uuid)
        # Verify it's a valid UUID
        parsed_uuid = uuid.UUID(identity.agent_uuid)
        self.assertEqual(str(parsed_uuid), identity.agent_uuid)

        # Verify file was written to disk
        identity_file = self.temp_dir / IDENTITY_FILE_NAME
        self.assertTrue(identity_file.exists())

        with open(identity_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(data["agent_uuid"], identity.agent_uuid)

    def test_identity_stability_across_process_restarts(self) -> None:
        # First process session
        manager1 = IdentityManager(data_dir=self.temp_dir)
        id1 = manager1.load_or_create_identity()

        # Simulated service restart (new manager instance with fresh memory)
        manager2 = IdentityManager(data_dir=self.temp_dir)
        id2 = manager2.load_or_create_identity()

        # The UUID MUST remain strictly identical
        self.assertEqual(id1.agent_uuid, id2.agent_uuid)
        self.assertEqual(id1.created_at, id2.created_at)

    def test_in_memory_caching_returns_identical_instance(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir)
        id1 = manager.load_or_create_identity()
        id2 = manager.load_or_create_identity()

        # Must return the identical cached object in memory
        self.assertIs(id1, id2)

    def test_hostname_decoupling(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir)
        identity = manager.load_or_create_identity()

        # Hostname is separate and not part of the UUID
        self.assertNotEqual(identity.agent_uuid, identity.hostname)
        self.assertNotIn(identity.hostname, identity.agent_uuid)

    def test_uuid_override_validation(self) -> None:
        valid_override = "12345678-1234-5678-1234-567812345678"
        manager = IdentityManager(data_dir=self.temp_dir, override_uuid=valid_override)
        identity = manager.load_or_create_identity()
        self.assertEqual(identity.agent_uuid, valid_override)

        # Invalid override raises ValueError
        invalid_manager = IdentityManager(data_dir=self.temp_dir, override_uuid="not-a-uuid")
        with self.assertRaises(ValueError):
            invalid_manager.load_or_create_identity()

    def test_identity_file_validation_helper(self) -> None:
        manager = IdentityManager(data_dir=self.temp_dir)
        # Not existing initially
        is_valid, err = manager.validate_identity_file()
        self.assertFalse(is_valid)
        self.assertIn("does not exist", err)

        # Created
        manager.load_or_create_identity()
        is_valid, err = manager.validate_identity_file()
        self.assertTrue(is_valid)
        self.assertIsNone(err)

    def test_corrupted_identity_file_quarantined_and_not_silently_destroyed(self) -> None:
        identity_file = self.temp_dir / IDENTITY_FILE_NAME
        self.temp_dir.mkdir(parents=True, exist_ok=True)

        # Write corrupted, non-JSON data to the identity file
        with open(identity_file, "w", encoding="utf-8") as f:
            f.write("{corrupt_garbage_not_json:")

        manager = IdentityManager(data_dir=self.temp_dir)
        is_valid, err = manager.validate_identity_file()
        self.assertFalse(is_valid)
        self.assertIsNotNone(err)

        # Load or create should detect corruption, quarantine the file, and create a new recovery identity
        recovery_identity = manager.load_or_create_identity()
        self.assertIsNotNone(recovery_identity.agent_uuid)

        # Crucial requirement: A quarantined backup file MUST exist so previous data wasn't silently lost
        backup_files = list(self.temp_dir.glob("*.bak"))
        self.assertGreaterEqual(len(backup_files), 1)

        # The new identity file is now valid
        is_valid_now, _ = manager.validate_identity_file()
        self.assertTrue(is_valid_now)


if __name__ == "__main__":
    unittest.main()
