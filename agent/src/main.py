"""Centralized Printer Monitoring Agent — Main Entry Point.

Executes configuration loading, identity establishment, and starts the background monitoring service.
Supports diagnostic pre-flight checks, one-shot polling, and Windows Service management.
"""

import argparse
import sys

from .config import load_config_from_env
from .instance_lock import InstanceAlreadyRunningError, InstanceLock
from .lifecycle import AgentLifecycle
from .logging_config import configure_logging
from .service import (
    AgentSupervisor,
    get_service_status,
    handle_service_command,
    is_windows_service_supported,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Centralized Printer Monitoring Agent for physical branch sites."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate local configuration, storage paths, identity, and API readiness without entering monitoring loop.",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Execute a single printer discovery/poll cycle and exit.",
    )
    parser.add_argument(
        "--version",
        action="store_true",
        help="Print agent software version and exit.",
    )
    parser.add_argument(
        "--service",
        choices=["install", "start", "stop", "restart", "remove", "status", "run"],
        help="Manage Windows background service (install, start, stop, restart, remove, status, run).",
    )
    parser.add_argument(
        "--startup",
        choices=["auto", "manual"],
        default="auto",
        help="Startup type for Windows Service installation (default: auto).",
    )
    parser.add_argument(
        "positional_service_action",
        nargs="?",
        choices=["install", "start", "stop", "restart", "remove", "status", "run"],
        help="Optional positional service action (e.g., 'agent.exe service install' or 'agent.exe status').",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    # Determine if service management command was invoked
    service_action = args.service or args.positional_service_action
    if service_action:
        return handle_service_command(action=service_action, startup_mode=args.startup)

    # 1. Load configuration
    try:
        config = load_config_from_env()
    except Exception as exc:
        print(f"ERROR: Configuration validation failed: {exc}", file=sys.stderr)
        return 1

    if args.version:
        print(f"Centralized Printer Monitoring Agent v{config.agent_version}")
        return 0

    # 2. Early bootstrap logger
    configure_logging(level_name=config.log_level, data_dir=config.data_dir)

    # 3. Pre-flight check
    if args.check:
        agent = AgentLifecycle(config=config)
        try:
            agent.initialize()
            reg_status = agent.registration_manager.get_status()
            reg_display = (
                f"{reg_status.state.value.capitalize()} "
                f"(Local Identity: {'Persistent' if reg_status.local_identity_exists else 'None'}, "
                f"Central Registration: {'Confirmed' if reg_status.central_registration_confirmed else 'Unregistered'})"
            )
            auth_display = "Configured [REDACTED]" if config.agent_auth_token else "Not configured"
            service_support = "Available" if is_windows_service_supported() else "Not available on this platform"
            service_state_str = get_service_status().value.upper() if is_windows_service_supported() else "N/A"

            print("AGENT PRE-FLIGHT CHECK: PASS")
            print(f" - Version:       {config.agent_version}")
            print(f" - Agent UUID:    {agent.identity.agent_uuid}")
            print(f" - Hostname:      {agent.identity.hostname}")
            print(f" - Customer Code: {config.customer_code or 'Not configured'}")
            print(f" - Branch Code:   {config.branch_code or 'Not configured'}")
            print(f" - Registration:  {reg_display}")
            print(f" - Poll Interval: {config.poll_interval_seconds}s")
            print(f" - Discovery Int: {config.discovery_interval_seconds}s")
            print(f" - Heartbeat Int: {config.heartbeat_interval_seconds}s")
            print(f" - Control Plane: {config.control_plane_url or 'Not configured (local offline mode)'}")
            print(f" - Auth Status:   {auth_display}")
            print(f" - Data Dir:      {config.data_dir}")
            print(f" - Hardware API:  {'Available' if agent.printer_monitor.is_available() else 'Not available on this platform'}")
            print(f" - Win Service:   {service_support} (Status: {service_state_str})")
            return 0
        except Exception as exc:
            print(f"AGENT PRE-FLIGHT CHECK: FAIL - {exc}", file=sys.stderr)
            return 1

    # 4. One-shot poll cycle
    if args.once:
        agent = AgentLifecycle(config=config)
        try:
            agent.initialize()
            count = agent.run_once()
            print(f"Single poll cycle completed. Discovered: {count} printer(s).")
            return 0
        except Exception as exc:
            print(f"ERROR: Poll cycle failed: {exc}", file=sys.stderr)
            return 1

    # 5. Continuous execution via supervisor (crash isolation & instance lock)
    supervisor = AgentSupervisor(config=config)

    import signal
    def _sig_handler(sig, frame):
        supervisor.stop()

    try:
        signal.signal(signal.SIGINT, _sig_handler)
        signal.signal(signal.SIGTERM, _sig_handler)
    except (ValueError, AttributeError):
        pass

    return supervisor.run()


if __name__ == "__main__":
    sys.exit(main())
