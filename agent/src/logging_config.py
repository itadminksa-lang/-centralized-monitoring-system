"""Lightweight structured logging configuration for the Windows monitoring agent.

Formats log records with contextual agent metadata (UUID, hostname, subsystem)
without exposing sensitive credentials.
"""

from logging.handlers import RotatingFileHandler
import logging
from pathlib import Path
import sys
from typing import Optional


class AgentLogFormatter(logging.Formatter):
    """Custom formatter that embeds agent identity context into every log entry."""

    def __init__(self, agent_uuid: str = "uninitialized", hostname: str = "unknown"):
        super().__init__()
        self.agent_uuid = agent_uuid
        self.hostname = hostname

    def format(self, record: logging.LogRecord) -> str:
        # Standard ISO-like timestamp format
        timestamp = self.formatTime(record, "%Y-%m-%d %H:%M:%S")
        record_uuid = getattr(record, "agent_uuid", self.agent_uuid)
        record_host = getattr(record, "hostname", self.hostname)

        # Truncate UUID for readable console log lines if valid UUID
        short_uuid = record_uuid[:8] if len(record_uuid) >= 8 else record_uuid

        return (
            f"[{timestamp}] [{record.levelname:<7}] [{short_uuid}@{record_host}] "
            f"[{record.name}]: {record.getMessage()}"
        )


def configure_logging(
    level_name: str = "INFO",
    data_dir: Optional[Path] = None,
    agent_uuid: str = "uninitialized",
    hostname: str = "unknown",
    log_to_file: bool = True,
) -> logging.Logger:
    """Initialize agent-wide logging with console and optional rotating file handlers."""
    level = getattr(logging, level_name.upper(), logging.INFO)
    root_logger = logging.getLogger("printer_agent")
    root_logger.setLevel(level)

    # Safely close and clear existing handlers to prevent unclosed file warnings
    for h in list(root_logger.handlers):
        try:
            h.close()
        except Exception:
            pass
    root_logger.handlers.clear()

    formatter = AgentLogFormatter(agent_uuid=agent_uuid, hostname=hostname)

    # 1. Console Stream Handler (Standard Error / Output)
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setLevel(level)
    console_handler.setFormatter(formatter)
    root_logger.addHandler(console_handler)

    # 2. Optional Rotating File Handler (Keeps last 3 x 2MB logs locally)
    if log_to_file and data_dir:
        try:
            data_dir.mkdir(parents=True, exist_ok=True)
            log_file = data_dir / "agent.log"
            file_handler = RotatingFileHandler(
                filename=log_file,
                maxBytes=2 * 1024 * 1024,  # 2 MB per file
                backupCount=3,
                encoding="utf-8",
            )
            file_handler.setLevel(level)
            file_handler.setFormatter(formatter)
            root_logger.addHandler(file_handler)
        except OSError as exc:
            root_logger.warning("Could not initialize file logging at %s: %s", data_dir, exc)

    return root_logger
