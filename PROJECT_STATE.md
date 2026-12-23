# PROJECT STATE — Centralized Printer Monitoring System

## 1. Project Overview & Objective
The objective is to establish an enterprise-grade, multi-tenant centralized printer monitoring and audio-visual alarm system backed by **Supabase (PostgreSQL 17.6, Realtime, Row Level Security)**, a high-performance **Central Control Plane API**, and lightweight **Windows Python Monitoring Agents** deployed at physical branch workstations.

- **Initial Target:** 150 branches and ~450 printers (BIXOLON, ZEBRA, HP).
- **Architecture Principle:** Dynamic, unlimited scale (500, 1000, 5000+ branches). Zero hardcoded limits.

---

## 2. Phase Execution Status
- **PHASE 1 — SUPABASE DATABASE & SECURITY FOUNDATION:** **`COMPLETE / PASS`**
  - Live PostgreSQL 17.6 database verified with 5 foundational tables (`customers`, `branches`, `monitoring_agents`, `printers`, `printer_status`).
  - Strict Fail-Closed RLS, zero public DML, 9 performance indexes, universal triggers, Realtime publication on `printer_status` (FULL replica identity).
  - 0 rows of demo/fake data inserted.
- **PHASE 2 — WINDOWS PYTHON PRINTER MONITORING AGENT:** **`COMPLETE / PASS`**
  - **PART 1 — Foundation / Project Inspection / Agent Skeleton:** **`COMPLETE / PASS`**
  - **PART 2 — Windows Printer Discovery, USB / PNP Device Identification & Hardening:** **`COMPLETE / PASS`**
  - **PART 3 — Agent Heartbeat, Printer Status Payload Generation & Secure API Communication Foundation:** **`COMPLETE / PASS`**
  - **PART 4 — Production Agent Identity, Registration & Secure Configuration Foundation:** **`COMPLETE / PASS`**
  - **PART 5 — Windows Service Wrapper, Background Execution & Production Hardening:** **`COMPLETE / PASS`**
  - **PART 5B — Windows USB / PnP Topology & Connection Mapping:** **`COMPLETE / PASS`**
  - **PART 6 — Production HP Toner / Cartridge Monitoring Subsystem:** **`COMPLETE / PASS`**
  - 192 / 192 unit tests passing (100% OK).
- **PHASE 3 — CENTRALIZED CONTROL PLANE API & INGESTION BACKEND:** **`COMPLETE / PASS`**
  - **PART 1 — Central Control Plane API Foundation:** **`COMPLETE / PASS`**
    - Production-grade Express backend foundation in `server/` decoupled from React/Vite client.
    - Public operational health check at `GET /api/health`.
    - Centralized error handling, request body size capping, and redaction-safe logging.
  - **PART 2 — Agent Authentication & Registration Ingestion:** **`COMPLETE / PASS`**
    - `POST /api/agent/register`, `GET /api/agent/status/:agentUuid`, `GET /api/agent/verify/:agentUuid`.
    - Secure SHA-256 token hashing and bearer authentication validation.
  - **PART 3 — Agent Telemetry Ingestion (Heartbeat, Snapshot, Status):** **`COMPLETE / PASS`**
    - `POST /api/agent/heartbeat`, `POST /api/agent/printers/snapshot`, `POST /api/agent/printers/status`.
    - Monotonic out-of-order clock timestamp safeguards.
    - 34 / 34 API automated integration test suites passing (100% OK).
- **PHASE 4 — CENTRAL CONTROL PLANE DASHBOARD & OPERATIONS CONSOLE:** **`COMPLETE (PARTS 1, 2, 3 COMPLETE / PASS)`**
  - **PART 1 — Dashboard Foundation & Verification Console:** **`COMPLETE / PASS`**
    - Multi-tenant architecture topology viewer, schema inspector, zero-mock baseline.
  - **PART 2 — Branch & Printer Monitoring UI:** **`COMPLETE / PASS`**
    - Live branch cards with agent status, printer health breakdown (connected, problem, disconnected).
    - Responsive printer table with 9 normalized status badges and detailed hardware panel.
  - **PART 3 — Realtime Telemetry, Visual/Audio Alarm Engine & Operations Suite:** **`COMPLETE / PASS`**
    - Differential state transition detection with automatic severity categorization.
    - Web Audio API synthesizer for critical pulsing sirens (880Hz/659Hz), warning chimes (587Hz), and recovery arpeggios (523Hz/659Hz/784Hz).
    - Audio alarm volume, mute toggles, and snooze management.
    - Slide-over Fleet Alarm Center drawer with single and bulk acknowledgment workflows.
    - Polling cadence selector (5s Live, 10s Fast, 30s Normal, Paused) with live status indicators.
    - Operations fleet reporting with one-click CSV and JSON data exports.
    - In-app Telemetry Event Simulator modal for testing live hardware transitions and alarm responses.
- **PRODUCTION PILOT PREPARATION & PRE-PILOT HARDENING:** **`COMPLETE / READY FOR PILOT`**
  - **Database TLS:** Strict TLS certificate verification (`ssl: { rejectUnauthorized: true }`) across all PostgreSQL pools, migrations, and scripts with custom CA certificate support (`SUPABASE_DB_CA_CERT` / `SUPABASE_DB_CA_PATH`).
  - **Body Size Consistency:** Default and configured JSON request body size standardized to 1 MB (`MAX_REQUEST_BODY_SIZE=1048576` bytes) across server config, `.env.example`, and runbooks.
  - **SNMP Security:** Support for authentic read-only SNMP community names; `"public"` explicitly documented as example only; `HP_SNMP_ENABLED=false` cleanly disables SNMP without breaking printer discovery or status monitoring; zero consumable fabrication.
  - **Secret/Placeholder Review:** Verified 0 secrets committed; 0 secrets in frontend bundles; placeholders explicitly marked for replacement before pilot deployment; `https://monitoring.example.com` marked as placeholder example only.
  - **Windows Service Environment:** Python interpreter detection made independent of interactive user `PATH`; automatic `PythonPath` registration under Windows SCM.
  - **Pilot Runbook:** Formalized explicit steps A through U verification sequence in `PILOT_RUNBOOK.md` without arbitrary latency assumptions.
  - All 192 Python Agent unit tests passing (100% OK).
  - All 34 Control Plane API integration tests passing (100% OK).
  - TypeScript compilation: 0 errors (`tsc --noEmit`).
  - Production build: PASS (`dist/server.cjs` + `dist/`).
- **PHASE 5 — AUTOMATED INCIDENT ALERTING & ENTERPRISE NOTIFICATIONS:** **`PENDING INSTRUCTIONS`**

---

## 3. Architecture & System Topology

```text
[ Windows Workstation (Branch PC) ]
       │
       ├── Agent Identity (Local Persistent UUIDv4 with Corruption Quarantine)
       ├── Single-Instance Host Lock (Stale recovery)
       ├── Crash Supervisor (Bounded exponential backoff)
       ├── Native Windows Service Framework (pywin32)
       ├── Registration Contract & Local State Machine
       ├── Windows Hardware & Spooler Subsystems (win32print, WMI)
       ├── PnP Hardware Correlator (VID/PID, serial number, topology mapping)
       ├── HP Consumable Monitoring Subsystem (RFC 3805 SNMP / driver, REAL DATA ONLY)
       ├── Two-State Normalizer ("connected" | "disconnected")
       └── Differential Synchronization & Transport Security (TLS HTTPS)
       │
       ▼ (Outbound Only: TLS Verified HTTPS REST API)
[ Central Control Plane API ]
       │
       ├── Root Server Entry (`server.ts`) ─── Port 3000 / 0.0.0.0
       ├── Application Factory (`server/app.ts`)
       ├── Operational Health Check: GET /api/health
       ├── Security Middleware:
       │     ├─ Request Limits: 1mb JSON body, timeouts
       │     ├─ Safe CORS: Whitelisted origins, preflight OPTIONS
       │     ├─ Structured Logger: Redaction of auth tokens & secrets
       │     └─ Central Error Handler: Standardized format, zero stack leaks
       ├── Production CommonJS Bundle: `dist/server.cjs`
       │
       ▼ (Backend Service Integration — Phase 3 Parts 2 & 3)
[ Supabase PostgreSQL 17.6 & Realtime ]
       │
       ├── Row Level Security (Fail-Closed)
       ├── monitoring_agents / printers / printer_status
       └── Realtime Broadcast Publication
```

---

## 4. Security & Isolation Posture
- **Zero Database Credentials in Agent or Frontend:** Neither `SUPABASE_DB_URL` nor `SUPABASE_DB_PASSWORD` is bundled into frontend assets or client code.
- **Strict Server-Only Environment Separation:** Control plane API server secrets (`SUPABASE_SERVICE_ROLE_KEY`, DB URLs) are stored in server-only environment variables without `VITE_*` prefixes.
- **Redaction-Safe Logging:** Structured request logging automatically masks `authorization`, `cookie`, `x-agent-secret`, and sensitive body keys as `[REDACTED]`.
- **Safe Error Responses:** In production mode, unexpected server errors return sanitized messages with zero stack traces or internal paths.
- **Safe CORS Configuration:** Whitelists allowed origins with explicit cache headers and preflight handling.

---

## 5. Scope Boundary (Deferred to Future Phases)
- Phase 5: Automated threshold alert rules & escalation policies
- Phase 5: Multi-channel external notifications (webhooks, email, SMS)
- Phase 5: Enterprise SLA calculation, maintenance schedules, and audit log history
- Production rollout across all 150 branches (pending pilot sign-off)
