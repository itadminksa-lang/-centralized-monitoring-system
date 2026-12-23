"""Unit tests for communication models, timestamp validation, and payload validation."""

from datetime import datetime, timezone
import json
import unittest
import uuid

from agent.src.communication.exceptions import ValidationError
from agent.src.communication.models import (
    HeartbeatPayload,
    PrinterSnapshotPayload,
    PrinterStatusChangeItem,
    PrinterStatusChangePayload,
    PrinterStatusItem,
    generate_idempotency_key,
    get_utc_now_iso,
    validate_iso8601_utc_timestamp,
    validate_uuid_string,
    MAX_PAYLOAD_BYTES,
)


class TestCommunicationModels(unittest.TestCase):
    """Test suite for payload structure, field validation, and UTC timestamp enforcement."""

    def setUp(self) -> None:
        self.valid_uuid = "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d"
        self.valid_timestamp = "2026-09-20T22:00:00.000000+00:00"

    def test_utc_timestamp_generation(self) -> None:
        """Verify get_utc_now_iso produces a valid timezone-aware UTC ISO timestamp."""
        iso_str = get_utc_now_iso()
        dt = validate_iso8601_utc_timestamp(iso_str)
        self.assertIsNotNone(dt.tzinfo)
        self.assertEqual(dt.utcoffset().total_seconds(), 0)

    def test_validate_iso8601_utc_valid(self) -> None:
        """Verify parsing of valid UTC timestamps in both +00:00 and Z formats."""
        dt1 = validate_iso8601_utc_timestamp("2026-09-20T12:30:00Z")
        self.assertEqual(dt1.year, 2026)
        self.assertEqual(dt1.utcoffset().total_seconds(), 0)

        dt2 = validate_iso8601_utc_timestamp("2026-09-20T12:30:00.123456+00:00")
        self.assertEqual(dt2.year, 2026)
        self.assertEqual(dt2.utcoffset().total_seconds(), 0)

    def test_validate_iso8601_utc_rejection(self) -> None:
        """Verify that naive timestamps, malformed strings, or non-UTC offsets are rejected."""
        # Naive timestamp (no tz)
        with self.assertRaises(ValidationError) as ctx:
            validate_iso8601_utc_timestamp("2026-09-20T12:30:00")
        self.assertIn("timezone-aware", str(ctx.exception))

        # Non-UTC timezone (e.g. +03:00 Saudi time)
        with self.assertRaises(ValidationError) as ctx:
            validate_iso8601_utc_timestamp("2026-09-20T15:30:00+03:00")
        self.assertIn("UTC timezone", str(ctx.exception))

        # Malformed strings
        with self.assertRaises(ValidationError):
            validate_iso8601_utc_timestamp("not-a-timestamp")
        with self.assertRaises(ValidationError):
            validate_iso8601_utc_timestamp("")
        with self.assertRaises(ValidationError):
            validate_iso8601_utc_timestamp(None)

    def test_uuid_validation(self) -> None:
        """Verify UUID string validation and normalization."""
        # Valid UUID
        normalized = validate_uuid_string("A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D")
        self.assertEqual(normalized, self.valid_uuid.lower())

        # Invalid strings
        with self.assertRaises(ValidationError):
            validate_uuid_string("not-a-uuid")
        with self.assertRaises(ValidationError):
            validate_uuid_string("12345")
        with self.assertRaises(ValidationError):
            validate_uuid_string("")
        with self.assertRaises(ValidationError):
            validate_uuid_string(None)

    def test_heartbeat_payload_success(self) -> None:
        """Verify valid HeartbeatPayload creation and serialization."""
        hb = HeartbeatPayload(
            agent_uuid=self.valid_uuid,
            agent_version="1.0.0",
            hostname="BRANCH-PC-01",
            timestamp=self.valid_timestamp,
            customer_code="CUST01",
            branch_code="BR01",
        )
        data = hb.to_dict()
        self.assertEqual(data["agent_uuid"], self.valid_uuid)
        self.assertEqual(data["agent_version"], "1.0.0")
        self.assertEqual(data["hostname"], "BRANCH-PC-01")
        self.assertEqual(data["customer_code"], "CUST01")
        self.assertEqual(data["branch_code"], "BR01")
        self.assertIsNotNone(data["request_id"])
        self.assertTrue(data["request_id"].startswith("hb_"))

    def test_heartbeat_payload_validation_failures(self) -> None:
        """Verify HeartbeatPayload rejects empty version, hostname, or invalid UUID."""
        with self.assertRaises(ValidationError):
            HeartbeatPayload(
                agent_uuid="invalid-uuid",
                agent_version="1.0.0",
                hostname="HOST",
                timestamp=self.valid_timestamp,
            )
        with self.assertRaises(ValidationError):
            HeartbeatPayload(
                agent_uuid=self.valid_uuid,
                agent_version="",
                hostname="HOST",
                timestamp=self.valid_timestamp,
            )
        with self.assertRaises(ValidationError):
            HeartbeatPayload(
                agent_uuid=self.valid_uuid,
                agent_version="1.0.0",
                hostname="",
                timestamp=self.valid_timestamp,
            )

    def test_printer_status_item_validation(self) -> None:
        """Verify PrinterStatusItem strictly enforces connected/disconnected status."""
        item_conn = PrinterStatusItem(
            device_identifier="USB:VID_1504:PID_006E:SER_123",
            printer_name="BIXOLON SRP-350plusIII",
            printer_type="thermal_receipt",
            status="connected",
            manufacturer="BIXOLON",
            model="SRP-350plusIII",
        )
        self.assertEqual(item_conn.status, "connected")

        item_disc = PrinterStatusItem(
            device_identifier="USB:VID_0A5F:PID_0080:SER_456",
            printer_name="Zebra ZD421",
            printer_type="barcode_label",
            status="DISCONNECTED",  # Case insensitive
        )
        self.assertEqual(item_disc.status, "disconnected")

        # Invalid statuses must be rejected
        for invalid_status in ("online", "offline", "unknown", "error", "paper_jam", ""):
            with self.assertRaises(ValidationError):
                PrinterStatusItem(
                    device_identifier="DEV01",
                    printer_name="Printer",
                    printer_type="thermal_receipt",
                    status=invalid_status,
                )

    def test_printer_snapshot_payload(self) -> None:
        """Verify PrinterSnapshotPayload serialization and item handling."""
        p1 = PrinterStatusItem(
            device_identifier="DEV1",
            printer_name="Printer 1",
            printer_type="thermal_receipt",
            status="connected",
        )
        p2 = PrinterStatusItem(
            device_identifier="DEV2",
            printer_name="Printer 2",
            printer_type="barcode_label",
            status="disconnected",
        )

        snapshot = PrinterSnapshotPayload(
            agent_uuid=self.valid_uuid,
            timestamp=self.valid_timestamp,
            printers=[p1, p2],
        )

        data = snapshot.to_dict()
        self.assertEqual(data["agent_uuid"], self.valid_uuid)
        self.assertEqual(len(data["printers"]), 2)
        self.assertEqual(data["printers"][0]["status"], "connected")
        self.assertEqual(data["printers"][1]["status"], "disconnected")
        self.assertTrue(data["request_id"].startswith("snap_"))

    def test_printer_status_change_payload(self) -> None:
        """Verify differential status change payload structure and validation."""
        change = PrinterStatusChangeItem(
            device_identifier="DEV1",
            printer_name="Thermal Printer",
            printer_type="thermal_receipt",
            previous_status="connected",
            new_status="disconnected",
            changed_at=self.valid_timestamp,
        )

        payload = PrinterStatusChangePayload(
            agent_uuid=self.valid_uuid,
            timestamp=self.valid_timestamp,
            changes=[change],
        )

        data = payload.to_dict()
        self.assertEqual(len(data["changes"]), 1)
        self.assertEqual(data["changes"][0]["previous_status"], "connected")
        self.assertEqual(data["changes"][0]["new_status"], "disconnected")
        self.assertTrue(data["request_id"].startswith("chg_"))

    def test_empty_status_change_rejected(self) -> None:
        """Verify PrinterStatusChangePayload rejects empty change lists."""
        with self.assertRaises(ValidationError):
            PrinterStatusChangePayload(
                agent_uuid=self.valid_uuid,
                timestamp=self.valid_timestamp,
                changes=[],
            )

    def test_idempotency_key_generation(self) -> None:
        """Verify generate_idempotency_key produces stable deterministic keys."""
        k1 = generate_idempotency_key("snap", self.valid_uuid, self.valid_timestamp, "3")
        k2 = generate_idempotency_key("snap", self.valid_uuid, self.valid_timestamp, "3")
        k3 = generate_idempotency_key("snap", self.valid_uuid, self.valid_timestamp, "4")

        self.assertEqual(k1, k2)
        self.assertNotEqual(k1, k3)
        self.assertTrue(k1.startswith("snap_"))


if __name__ == "__main__":
    unittest.main()
