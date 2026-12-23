"""Immutable configuration definitions and environment loading for the monitoring agent.

Provides strict validation of operational settings, branch/customer associations,
endpoint URLs, and secure credential handling with secret redaction.
"""

from dataclasses import dataclass, field
import os
from pathlib import Path
from typing import Optional
import urllib.parse

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


DEFAULT_POLL_INTERVAL_SECONDS = 15
DEFAULT_DISCOVERY_INTERVAL_SECONDS = 60
DEFAULT_CONSUMABLE_POLL_INTERVAL_SECONDS = 300
DEFAULT_HEARTBEAT_INTERVAL_SECONDS = 30
DEFAULT_API_TIMEOUT_SECONDS = 10.0
DEFAULT_API_MAX_RETRIES = 3
DEFAULT_API_RETRY_BACKOFF = 1.5
DEFAULT_HP_SNMP_TIMEOUT_SECONDS = 2.0
DEFAULT_HP_SNMP_COMMUNITY = "public"
DEFAULT_LOG_LEVEL = "INFO"
DEFAULT_AGENT_VERSION = "1.0.0"
VALID_LOG_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
MAX_IDENTIFIER_LENGTH = 64
LOCAL_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1", "[::1]"}


def validate_code_string(val: Optional[str], field_name: str, max_length: int = MAX_IDENTIFIER_LENGTH) -> Optional[str]:
    """Validate customer or branch code strings: non-empty, reasonable length, no control characters."""
    if val is None:
        return None
    clean = val.strip()
    if not clean:
        raise ValueError(f"'{field_name}' cannot be empty or whitespace only.")
    if len(clean) > max_length:
        raise ValueError(f"'{field_name}' exceeds maximum allowed length of {max_length} characters (got {len(clean)}).")
    for ch in clean:
        if ord(ch) < 32 or ord(ch) == 127:
            raise ValueError(f"'{field_name}' contains illegal control characters.")
    return clean


@dataclass(frozen=True)
class AgentConfig:
    """Immutable agent configuration settings.

    Separates:
      - Operational parameters: intervals, log level, timeouts, retry counts
      - Site/tenant associations: customer_code, branch_code
      - Connectivity: control_plane_url / api_base_url
      - Authentication credentials: agent_auth_token (strictly redacted in logs and string representations)
    """

    agent_version: str = DEFAULT_AGENT_VERSION
    log_level: str = DEFAULT_LOG_LEVEL
    poll_interval_seconds: int = DEFAULT_POLL_INTERVAL_SECONDS
    discovery_interval_seconds: int = DEFAULT_DISCOVERY_INTERVAL_SECONDS
    consumable_poll_interval_seconds: int = DEFAULT_CONSUMABLE_POLL_INTERVAL_SECONDS
    heartbeat_interval_seconds: int = DEFAULT_HEARTBEAT_INTERVAL_SECONDS
    api_timeout_seconds: float = DEFAULT_API_TIMEOUT_SECONDS
    api_max_retries: int = DEFAULT_API_MAX_RETRIES
    api_retry_backoff: float = DEFAULT_API_RETRY_BACKOFF
    hp_snmp_community: Optional[str] = field(default=DEFAULT_HP_SNMP_COMMUNITY, repr=False)
    hp_snmp_timeout_seconds: float = DEFAULT_HP_SNMP_TIMEOUT_SECONDS
    hp_snmp_enabled: bool = True
    data_dir: Optional[Path] = None
    customer_code: Optional[str] = None
    branch_code: Optional[str] = None
    control_plane_url: Optional[str] = None
    agent_auth_token: Optional[str] = field(default=None, repr=False)
    agent_uuid_override: Optional[str] = None

    @property
    def api_base_url(self) -> Optional[str]:
        """Alias for control_plane_url."""
        return self.control_plane_url

    def is_remote_production(self) -> bool:
        """Return True if control_plane_url is configured for a remote host (non-loopback)."""
        if not self.control_plane_url:
            return False
        try:
            parsed = urllib.parse.urlsplit(self.control_plane_url.strip())
            hostname = (parsed.hostname or "").lower().strip()
            return hostname not in LOCAL_LOOPBACK_HOSTS
        except Exception:
            return True

    def validate_production_readiness(self) -> None:
        """Validate that required production associations are present when remote API communication is configured."""
        if self.is_remote_production():
            if not self.customer_code:
                raise ValueError(
                    "CUSTOMER_CODE is required when remote production communication is enabled."
                )
            if not self.branch_code:
                raise ValueError(
                    "BRANCH_CODE is required when remote production communication is enabled."
                )

    def __post_init__(self) -> None:
        """Validate configuration values upon instantiation."""
        # Validate poll_interval_seconds
        if not isinstance(self.poll_interval_seconds, int):
            try:
                object.__setattr__(self, "poll_interval_seconds", int(self.poll_interval_seconds))
            except (ValueError, TypeError) as exc:
                raise ValueError(
                    f"Invalid poll_interval_seconds: {self.poll_interval_seconds}. Must be an integer."
                ) from exc

        if self.poll_interval_seconds < 1:
            raise ValueError(
                f"poll_interval_seconds must be at least 1, received {self.poll_interval_seconds}."
            )

        # Validate discovery_interval_seconds
        if not isinstance(self.discovery_interval_seconds, int):
            try:
                object.__setattr__(self, "discovery_interval_seconds", int(self.discovery_interval_seconds))
            except (ValueError, TypeError) as exc:
                raise ValueError(
                    f"Invalid discovery_interval_seconds: {self.discovery_interval_seconds}. Must be an integer."
                ) from exc

        if self.discovery_interval_seconds < 1:
            raise ValueError(
                f"discovery_interval_seconds must be at least 1, received {self.discovery_interval_seconds}."
            )

        # Validate consumable_poll_interval_seconds
        if not isinstance(self.consumable_poll_interval_seconds, int):
            try:
                object.__setattr__(self, "consumable_poll_interval_seconds", int(self.consumable_poll_interval_seconds))
            except (ValueError, TypeError) as exc:
                raise ValueError(
                    f"Invalid consumable_poll_interval_seconds: {self.consumable_poll_interval_seconds}. Must be an integer."
                ) from exc

        if self.consumable_poll_interval_seconds < 1:
            raise ValueError(
                f"consumable_poll_interval_seconds must be at least 1, received {self.consumable_poll_interval_seconds}."
            )

        # Validate hp_snmp_timeout_seconds
        if not isinstance(self.hp_snmp_timeout_seconds, (int, float)) or self.hp_snmp_timeout_seconds <= 0:
            raise ValueError(
                f"hp_snmp_timeout_seconds must be a positive number, received {self.hp_snmp_timeout_seconds}."
            )

        # Validate hp_snmp_community
        if self.hp_snmp_community is not None:
            comm_clean = str(self.hp_snmp_community).strip()
            if any(c in comm_clean for c in ("\r", "\n")):
                raise ValueError("hp_snmp_community contains illegal newline characters.")
            object.__setattr__(self, "hp_snmp_community", comm_clean or None)

        # Validate heartbeat_interval_seconds
        if not isinstance(self.heartbeat_interval_seconds, int):
            try:
                object.__setattr__(self, "heartbeat_interval_seconds", int(self.heartbeat_interval_seconds))
            except (ValueError, TypeError) as exc:
                raise ValueError(
                    f"Invalid heartbeat_interval_seconds: {self.heartbeat_interval_seconds}. Must be an integer."
                ) from exc

        if self.heartbeat_interval_seconds < 1:
            raise ValueError(
                f"heartbeat_interval_seconds must be at least 1, received {self.heartbeat_interval_seconds}."
            )

        # Validate api_timeout_seconds
        if not isinstance(self.api_timeout_seconds, (int, float)) or self.api_timeout_seconds <= 0:
            raise ValueError(
                f"api_timeout_seconds must be a positive number, received {self.api_timeout_seconds}."
            )

        # Validate api_max_retries
        if not isinstance(self.api_max_retries, int) or self.api_max_retries < 0:
            raise ValueError(
                f"api_max_retries must be a non-negative integer, received {self.api_max_retries}."
            )

        # Validate api_retry_backoff
        if not isinstance(self.api_retry_backoff, (int, float)) or self.api_retry_backoff < 1.0:
            raise ValueError(
                f"api_retry_backoff must be at least 1.0, received {self.api_retry_backoff}."
            )

        # Validate control_plane_url / api_base_url if provided
        if self.control_plane_url:
            url = self.control_plane_url.strip()
            parsed = urllib.parse.urlsplit(url)
            scheme = (parsed.scheme or "").lower()

            if scheme not in ("https", "http"):
                raise ValueError(
                    f"Unsupported protocol for control_plane_url: '{url}'. Only HTTPS is permitted in production."
                )

            hostname = (parsed.hostname or "").lower()
            if not hostname:
                raise ValueError(f"Malformed control_plane_url (missing hostname): '{url}'.")

            # Must use HTTPS in production; local loopback permitted for offline testing harness
            is_local = hostname in LOCAL_LOOPBACK_HOSTS
            if not (scheme == "https" or is_local):
                raise ValueError(
                    f"control_plane_url must use HTTPS protocol for remote production endpoints: '{self.control_plane_url}'"
                )
            object.__setattr__(self, "control_plane_url", url.rstrip("/"))

        # Validate customer_code if provided
        if self.customer_code is not None:
            clean_customer = validate_code_string(self.customer_code, "customer_code")
            object.__setattr__(self, "customer_code", clean_customer)

        # Validate branch_code if provided
        if self.branch_code is not None:
            clean_branch = validate_code_string(self.branch_code, "branch_code")
            object.__setattr__(self, "branch_code", clean_branch)

        # Validate agent_auth_token if provided
        if self.agent_auth_token is not None:
            token_clean = self.agent_auth_token.strip()
            if any(c in token_clean for c in ("\r", "\n")):
                raise ValueError("agent_auth_token contains illegal newline characters.")
            object.__setattr__(self, "agent_auth_token", token_clean or None)

        norm_level = self.log_level.upper().strip()
        if norm_level not in VALID_LOG_LEVELS:
            raise ValueError(
                f"Invalid log_level: {self.log_level}. Must be one of: {', '.join(sorted(VALID_LOG_LEVELS))}."
            )
        object.__setattr__(self, "log_level", norm_level)

        if self.data_dir is None:
            object.__setattr__(self, "data_dir", get_default_data_dir())
        elif not isinstance(self.data_dir, Path):
            object.__setattr__(self, "data_dir", Path(self.data_dir))

    def __repr__(self) -> str:
        auth_status = "[CONFIGURED: REDACTED]" if self.agent_auth_token else "None"
        return (
            f"AgentConfig("
            f"agent_version='{self.agent_version}', "
            f"control_plane_url='{self.control_plane_url}', "
            f"customer_code='{self.customer_code}', "
            f"branch_code='{self.branch_code}', "
            f"agent_auth_token={auth_status}, "
            f"log_level='{self.log_level}', "
            f"poll_interval_seconds={self.poll_interval_seconds})"
        )

    def __str__(self) -> str:
        return self.__repr__()


def get_default_data_dir() -> Path:
    """Determine the standard OS-appropriate application data directory.

    On Windows: %LOCALAPPDATA%\\CentralizedPrinterMonitoring (or %APPDATA%)
    On Linux/macOS: ~/.config/centralized_printer_monitoring
    """
    if os.name == "nt":
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            return Path(local_app_data) / "CentralizedPrinterMonitoring"
        app_data = os.environ.get("APPDATA")
        if app_data:
            return Path(app_data) / "CentralizedPrinterMonitoring"
        return Path.home() / "AppData" / "Local" / "CentralizedPrinterMonitoring"

    # Unix-like fallback
    xdg_config = os.environ.get("XDG_CONFIG_HOME")
    if xdg_config:
        return Path(xdg_config) / "centralized_printer_monitoring"
    return Path.home() / ".config" / "centralized_printer_monitoring"


def load_config_from_env() -> AgentConfig:
    """Load configuration from environment variables with safe defaults."""
    version = os.environ.get("AGENT_VERSION", DEFAULT_AGENT_VERSION).strip() or DEFAULT_AGENT_VERSION
    log_level = os.environ.get("AGENT_LOG_LEVEL", DEFAULT_LOG_LEVEL).strip() or DEFAULT_LOG_LEVEL

    raw_poll = os.environ.get("AGENT_POLL_INTERVAL_SECONDS")
    if raw_poll is not None and raw_poll.strip():
        try:
            poll_interval = int(raw_poll.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable AGENT_POLL_INTERVAL_SECONDS must be an integer, got: {raw_poll}"
            ) from exc
    else:
        poll_interval = DEFAULT_POLL_INTERVAL_SECONDS

    raw_discovery = os.environ.get("AGENT_DISCOVERY_INTERVAL_SECONDS")
    if raw_discovery is not None and raw_discovery.strip():
        try:
            discovery_interval = int(raw_discovery.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable AGENT_DISCOVERY_INTERVAL_SECONDS must be an integer, got: {raw_discovery}"
            ) from exc
    else:
        discovery_interval = DEFAULT_DISCOVERY_INTERVAL_SECONDS

    raw_heartbeat = os.environ.get("AGENT_HEARTBEAT_INTERVAL_SECONDS")
    if raw_heartbeat is not None and raw_heartbeat.strip():
        try:
            heartbeat_interval = int(raw_heartbeat.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable AGENT_HEARTBEAT_INTERVAL_SECONDS must be an integer, got: {raw_heartbeat}"
            ) from exc
    else:
        heartbeat_interval = DEFAULT_HEARTBEAT_INTERVAL_SECONDS

    raw_consumable_poll = os.environ.get("AGENT_CONSUMABLE_POLL_INTERVAL_SECONDS") or os.environ.get("CONSUMABLE_POLL_INTERVAL_SECONDS")
    if raw_consumable_poll is not None and raw_consumable_poll.strip():
        try:
            consumable_poll_interval = int(raw_consumable_poll.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable AGENT_CONSUMABLE_POLL_INTERVAL_SECONDS must be an integer, got: {raw_consumable_poll}"
            ) from exc
    else:
        consumable_poll_interval = DEFAULT_CONSUMABLE_POLL_INTERVAL_SECONDS

    raw_snmp_timeout = os.environ.get("HP_SNMP_TIMEOUT_SECONDS")
    if raw_snmp_timeout is not None and raw_snmp_timeout.strip():
        try:
            hp_snmp_timeout = float(raw_snmp_timeout.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable HP_SNMP_TIMEOUT_SECONDS must be a number, got: {raw_snmp_timeout}"
            ) from exc
    else:
        hp_snmp_timeout = DEFAULT_HP_SNMP_TIMEOUT_SECONDS

    raw_snmp_community = os.environ.get("HP_SNMP_COMMUNITY")
    hp_snmp_community = raw_snmp_community.strip() if raw_snmp_community is not None and raw_snmp_community.strip() else DEFAULT_HP_SNMP_COMMUNITY

    raw_snmp_enabled = os.environ.get("HP_SNMP_ENABLED")
    if raw_snmp_enabled is not None:
        hp_snmp_enabled = raw_snmp_enabled.strip().lower() in ("true", "1", "yes", "on")
    else:
        hp_snmp_enabled = True

    raw_timeout = os.environ.get("API_TIMEOUT_SECONDS")
    if raw_timeout is not None and raw_timeout.strip():
        try:
            api_timeout = float(raw_timeout.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable API_TIMEOUT_SECONDS must be a number, got: {raw_timeout}"
            ) from exc
    else:
        api_timeout = DEFAULT_API_TIMEOUT_SECONDS

    raw_retries = os.environ.get("API_MAX_RETRIES")
    if raw_retries is not None and raw_retries.strip():
        try:
            api_retries = int(raw_retries.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable API_MAX_RETRIES must be an integer, got: {raw_retries}"
            ) from exc
    else:
        api_retries = DEFAULT_API_MAX_RETRIES

    raw_backoff = os.environ.get("API_RETRY_BACKOFF")
    if raw_backoff is not None and raw_backoff.strip():
        try:
            api_backoff = float(raw_backoff.strip())
        except ValueError as exc:
            raise ValueError(
                f"Environment variable API_RETRY_BACKOFF must be a number, got: {raw_backoff}"
            ) from exc
    else:
        api_backoff = DEFAULT_API_RETRY_BACKOFF

    custom_data_dir = os.environ.get("AGENT_DATA_DIR")
    data_dir = Path(custom_data_dir).expanduser().resolve() if custom_data_dir else get_default_data_dir()

    customer_code = os.environ.get("CUSTOMER_CODE", "").strip() or None
    branch_code = os.environ.get("BRANCH_CODE", "").strip() or None

    # Support API_BASE_URL as well as CONTROL_PLANE_URL
    control_plane_url = (
        os.environ.get("API_BASE_URL", "").strip()
        or os.environ.get("CONTROL_PLANE_URL", "").strip()
        or None
    )
    agent_auth_token = os.environ.get("AGENT_AUTH_TOKEN", "").strip() or None
    agent_uuid_override = os.environ.get("AGENT_UUID", "").strip() or None

    return AgentConfig(
        agent_version=version,
        log_level=log_level,
        poll_interval_seconds=poll_interval,
        discovery_interval_seconds=discovery_interval,
        consumable_poll_interval_seconds=consumable_poll_interval,
        heartbeat_interval_seconds=heartbeat_interval,
        api_timeout_seconds=api_timeout,
        api_max_retries=api_retries,
        api_retry_backoff=api_backoff,
        hp_snmp_community=hp_snmp_community,
        hp_snmp_timeout_seconds=hp_snmp_timeout,
        hp_snmp_enabled=hp_snmp_enabled,
        data_dir=data_dir,
        customer_code=customer_code,
        branch_code=branch_code,
        control_plane_url=control_plane_url,
        agent_auth_token=agent_auth_token,
        agent_uuid_override=agent_uuid_override,
    )
