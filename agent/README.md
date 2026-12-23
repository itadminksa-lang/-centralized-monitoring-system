# Windows Python Printer Monitoring Agent

Lightweight, production-oriented background monitoring service designed to run on physical branch workstations (Windows 10 / 11 / Server) to monitor locally connected receipt, barcode, and document printers (BIXOLON, ZEBRA, HP, and generic models).

---

## 1. Architectural Role & Boundary

The monitoring agent operates at the edge within physical branch sites:
```text
[ Windows Workstation (Branch PC) ]
       │
       ├── Agent Identity (Local Persistent UUID with Corruption Quarantine)
       ├── Single-Instance Lock (Exclusive process lock with stale PID cleanup)
       ├── Crash Supervisor (Bounded exponential backoff & isolation)
       ├── Windows Service Subsystem (Native SCM via pywin32)
       ├── Windows Print Spooler / WMI (Win32_Printer & Win32_PnPEntity)
       │       ├── Bixolon (Thermal Receipt)
       │       ├── Zebra (Barcode Dispatch)
       │       └── HP (Document LaserJet)
       │
       ▼ (Strict Outbound HTTPS Transport with TLS Verification)
[ Centralized Monitoring Control Plane ]
       │
       ▼ (RLS / Supabase API)
[ Supabase PostgreSQL 17.6 & Realtime ]
```

### Security Guardrails (Strict):
- **NO Database Credentials:** The agent does **NOT** contain `SUPABASE_DB_URL`, `SUPABASE_DB_PASSWORD`, or PostgreSQL credentials.
- **NO Direct Database Connection:** The agent never connects directly to PostgreSQL port 5432. All communications occur exclusively via secure HTTPS APIs.
- **NO Service Role Keys:** No elevated administration secrets exist inside the agent.
- **Strict Two-State Model:** Normalized status is strictly `connected` or `disconnected`, adhering to the Phase 1 database CHECK constraint.
- **Credential Protection:** Bearer tokens are redacted in all logs, strings, and diagnostics (`[REDACTED]`).

---

## 2. Directory Structure

```text
agent/
├── README.md                 # Agent documentation & Windows deployment guide
├── requirements.txt          # Lightweight Python dependencies
├── .env.example              # Configuration environment template
├── scripts/
│   ├── install_service.bat   # Windows Service one-click installation helper
│   └── uninstall_service.bat # Windows Service one-click removal helper
├── src/
│   ├── __init__.py           # Package versioning
│   ├── main.py               # CLI entry point (--check, --once, --version, service)
│   ├── service.py            # Windows Service Framework & supervisor
│   ├── instance_lock.py      # Cross-platform single-instance host lock
│   ├── config.py             # Immutable configuration dataclass & env loader
│   ├── logging_config.py     # Structured logging with UUID & hostname context
│   ├── agent_identity.py     # Local persistent UUID manager & quarantine
│   ├── lifecycle.py          # State machine, signal handler & dual-rate polling
│   ├── registration/         # Agent registration contract & local state models
│   ├── communication/        # HTTPS transport, auth providers, differential sync
│   └── printers/             # WMI / Spooler / PnP hardware discovery
│       ├── topology.py       # USB / PnP connection topology & hub tree mapping
│       ├── hp_consumables.py # Authentic HP toner & cartridge monitoring subsystem
│       └── windows.py        # Windows printer monitor & multi-source integration
└── tests/
    ├── test_service.py       # Windows Service, supervisor & lock tests
    ├── test_identity.py      # UUID persistence & stability test suite
    ├── test_registration.py  # Outbound registration contract & invariant tests
    ├── test_sync_manager.py  # Differential status sync & heartbeat tests
    ├── test_transport.py     # HTTPS transport & TLS verification tests
    ├── test_config.py        # Configuration validation test suite
    ├── test_printer_models.py# Model & brand classification test suite
    ├── test_lifecycle.py     # Lifecycle & resilient polling test suite
    ├── test_pnp.py           # PnP hardware ID & USB VID/PID parsing test suite
    ├── test_status_normalizer.py # Status normalization & false-alarm avoidance
    ├── test_correlator.py    # Printer-to-PnP correlation & stable ID test suite
    ├── test_manufacturer.py  # Brand identification & model extraction
    ├── test_windows_monitor.py # Windows discovery, deduplication & error resilience
    └── test_hp_consumables.py# HP toner & cartridge monitoring validation suite
```

---

## 3. Configuration (`.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGENT_VERSION` | `1.0.0` | Software release version. |
| `AGENT_LOG_LEVEL` | `INFO` | Logging verbosity (`DEBUG`, `INFO`, `WARNING`, `ERROR`). |
| `AGENT_POLL_INTERVAL_SECONDS` | `15` | Fast status polling frequency in seconds (must be `>= 1`). |
| `AGENT_DISCOVERY_INTERVAL_SECONDS` | `60` | Full hardware/queue inventory discovery frequency in seconds. |
| `AGENT_CONSUMABLE_POLL_INTERVAL_SECONDS`| `300` | Slow polling frequency for authentic HP supply queries. |
| `HP_SNMP_ENABLED` | `true` | Enable RFC 3805 SNMP supply queries for networked HP printers. |
| `HP_SNMP_COMMUNITY` | `public` | Read-only SNMP community name for HP MIB queries. |
| `HP_SNMP_TIMEOUT_SECONDS` | `2.0` | Socket timeout for non-blocking SNMP supply queries. |
| `AGENT_DATA_DIR` | OS default | Local storage for identity and logs (`%LOCALAPPDATA%\CentralizedPrinterMonitoring` on Windows). |
| `AGENT_UUID` | *(empty)* | Optional manual override for the agent UUID. |
| `CUSTOMER_CODE` | *(empty)* | Tenant customer identifier. |
| `BRANCH_CODE` | *(empty)* | Physical branch site identifier. |
| `API_BASE_URL` | *(empty)* | HTTPS endpoint for centralized status reporting (alias: `CONTROL_PLANE_URL`). |
| `AGENT_AUTH_TOKEN` | *(empty)* | Bearer authentication token for control plane API. |

---

## 4. Running the Agent

### A. Pre-Flight Diagnostic Check
Validates local configuration, verifies storage write access, Windows Service subsystem, and outputs the persistent Agent UUID:
```bash
python -m agent.src.main --check
```

### B. Single Test Polling Iteration
Performs a single hardware discovery iteration and exits:
```bash
python -m agent.src.main --once
```

### C. Continuous Foreground / Debug Execution
Runs the agent in supervisor mode with single-instance lock and crash recovery:
```bash
python -m agent.src.main
```

---

## 5. Windows Service Management

The agent natively integrates with the **Windows Service Control Manager (SCM)** via `pywin32`.

### Administrative CLI Commands (Run as Administrator):
```cmd
REM Check current Windows Service status
python -m agent.src.main service status

REM Install the Windows Service with automatic startup
python -m agent.src.main service install --startup auto

REM Start the installed Windows Service
python -m agent.src.main service start

REM Stop the Windows Service
python -m agent.src.main service stop

REM Restart the Windows Service
python -m agent.src.main service restart

REM Uninstall / Remove the Windows Service
python -m agent.src.main service remove
```

### One-Click Helper Scripts:
Administrative batch scripts are provided in `agent/scripts/`:
- `agent\scripts\install_service.bat`: Installs and starts the service automatically.
- `agent\scripts\uninstall_service.bat`: Stops and uninstalls the service.

---

## 6. Single-Instance & Crash Recovery Architecture

1. **Single-Instance Enforcement (`agent.lock`):**
   - Automatically prevents duplicate agent processes on the same host from polling printers or transmitting conflicting states.
   - Detects stale lock files from abnormal host shutdowns or crashes, safely reclaiming the lock without manual intervention.
2. **Crash Isolation & Backoff (`AgentSupervisor`):**
   - Intercepts unhandled hardware driver faults or network stack errors.
   - Applies bounded exponential backoff (e.g. 3s, 6s, 12s... up to 60s) before restarting the polling loop, preventing CPU thrashing or log flooding.
   - Resets crash counters after periods of stable execution.

---

## 7. Running the Unit Tests

Execute the comprehensive 192-test suite:
```bash
python3 -m unittest discover -s agent/tests -p "test_*.py" -v
```

All 192 tests execute in isolated temporary environments and pass on both Windows and non-Windows hosts.
