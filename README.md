# Centralized Printer Monitoring System

Enterprise-grade, multi-tenant centralized printer monitoring and audio-visual operations control plane backed by **Supabase (PostgreSQL 17.6, Realtime, Row Level Security)**, an **Express Central Control Plane API**, and lightweight **Windows Python Monitoring Agents** running as native Windows Services across physical branch locations.

---

## 1. System Architecture & Topology

```text
[ Windows Workstations (Branch PCs) ]
       │
       ├── Agent Identity: Persistent UUIDv4 with corruption quarantine
       ├── Host Exclusivity: Single-instance lock file with stale PID recovery
       ├── Supervisor: Bounded exponential backoff crash supervisor
       ├── Native Service: Windows Service Control Manager (SCM via pywin32)
       ├── Hardware Discovery: Win32_Printer, Win32_PnPEntity, USB topology
       ├── Supplies Subsystem: RFC 3805 SNMP MIB queries for HP toner/cartridges
       ├── Normalization: Two-state model ("connected" | "disconnected")
       └── Transport Security: Strict outbound HTTPS with TLS verification
       │
       ▼ (Strict Outbound HTTPS — Port 443)
[ Central Control Plane API & Express Backend ]
       │
       ├── Production Entry: node dist/server.cjs (Port 3000 / 0.0.0.0)
       ├── Public Health: GET /api/health
       ├── Agent Registration: POST /api/agent/register (SHA-256 token hashing)
       ├── Telemetry Ingestion: POST /api/agent/heartbeat, /api/agent/printers/snapshot, /api/agent/printers/status
       ├── Monotonic Clock Safeguard: Rejects stale / out-of-order timestamps
       ├── Security: Strict CORS whitelist, redaction logging, body size capping
       └── Static Serving: Serves optimized Vite React production build
       │
       ▼ (Fail-Closed Row Level Security & Service Role)
[ Supabase PostgreSQL 17.6 & Realtime ]
       │
       ├── customers / branches / monitoring_agents
       ├── printers / printer_status (FULL replica identity)
       └── Realtime Broadcast Publication on printer_status
```

---

## 2. Test Verification & Quality Gates

All subsystems are covered by automated unit and integration tests:

| Subsystem | Test Framework | Test Count | Status |
| :--- | :--- | :--- | :--- |
| **Python Windows Agent** | Python `unittest` | **192 / 192** | **PASS (100% OK)** |
| **Central Control Plane API** | Node.js Test Runner (`tsx --test`) | **34 / 34** | **PASS (100% OK)** |
| **TypeScript Type Checking** | TypeScript Compiler (`tsc --noEmit`) | **0 Errors** | **PASS (100% Clean)** |
| **Production Bundle** | Vite 8 & esbuild | **PASS** | **PASS (dist/server.cjs + dist/)** |

---

## 3. Environment Variables Specification

### 3.1 Control Plane Backend (Server-Side Only — Never Expose to Client)

> **PLACEHOLDER NOTICE:** Values below in brackets or marked as examples (including `https://monitoring.example.com`) are placeholders and MUST be replaced with real infrastructure credentials before pilot deployment.

| Variable | Type | Production Example | Description |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | String | `production` | Enables production mode and error sanitization. |
| `PORT` | Integer | `3000` | Port the Express server listens on. |
| `HOST` | String | `0.0.0.0` | Binding host address. |
| `CORS_ALLOWED_ORIGINS` | String | `https://monitoring.example.com` | Allowed browser origins (example placeholder; set real domain). |
| `MAX_REQUEST_BODY_SIZE` | String / Integer | `1048576` | Maximum JSON request payload size (consistent 1 MB / 1048576 bytes). |
| `REQUEST_TIMEOUT_MS` | Integer | `15000` | Request timeout in milliseconds. |
| `AGENT_AUTH_TOKEN` | String | `[RANDOM_64_CHAR_SECRET]` | Bearer token secret required for agent telemetry ingestion. |
| `SUPABASE_URL` | String | `https://[PROJECT].supabase.co` | Supabase project API URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | String | `[SERVICE_ROLE_KEY]` | Server-only secret key for backend database operations. |
| `SUPABASE_DB_URL` | String | `postgresql://...` | Connection URI for migrations. Requires strict TLS (`rejectUnauthorized: true`). |
| `SUPABASE_DB_PASSWORD` | String | `[DB_PASSWORD]` | PostgreSQL database password for migrations. |
| `SUPABASE_DB_CA_CERT` | String | *(Optional)* | Custom CA certificate PEM string for strict TLS verification. |
| `SUPABASE_DB_CA_PATH` | String | *(Optional)* | Path to custom CA certificate file. |

### 3.2 Client Frontend (Vite Safe — Prefix with `VITE_`)

| Variable | Type | Production Example | Description |
| :--- | :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | String | `https://[PROJECT].supabase.co` | Public Supabase endpoint for Realtime subscriptions. |
| `VITE_SUPABASE_ANON_KEY` | String | `[ANON_PUBLIC_KEY]` | Public anon key protected by PostgreSQL Row Level Security. |

### 3.3 Windows Monitoring Agent (`agent/.env`)

| Variable | Type | Production Example | Description |
| :--- | :--- | :--- | :--- |
| `AGENT_VERSION` | String | `1.0.0` | Agent release version string. |
| `AGENT_LOG_LEVEL` | String | `INFO` | Logging level (`DEBUG`, `INFO`, `WARNING`, `ERROR`). |
| `AGENT_POLL_INTERVAL_SECONDS` | Integer | `15` | Fast polling interval for printer status. |
| `AGENT_DISCOVERY_INTERVAL_SECONDS` | Integer | `60` | Full hardware inventory discovery interval. |
| `AGENT_HEARTBEAT_INTERVAL_SECONDS` | Integer | `30` | Agent heartbeat transmission interval. |
| `CUSTOMER_CODE` | String | `CUST-PILOT-01` | Multi-tenant customer identifier (must be active in DB). |
| `BRANCH_CODE` | String | `BR-RIYADH-01` | Physical branch location identifier (must be active in DB). |
| `API_BASE_URL` | String | `https://monitoring.example.com` | Control plane HTTPS endpoint (placeholder example). |
| `AGENT_AUTH_TOKEN` | String | `[AGENT_SECRET]` | Bearer token matching the control plane secret. |
| `HP_SNMP_ENABLED` | Boolean | `false` | Set `false` if SNMP is not used in pilot; does not break discovery. |
| `HP_SNMP_COMMUNITY` | String | *(Real RO Community)* | Read-only SNMP community string. `"public"` is an example only. |

---

## 4. Deployment & Build Commands

### 4.1 Production Build
Compile both the frontend SPA and the backend CommonJS server bundle:
```bash
npm run build
```
Produces:
- `dist/` — Optimized static React/Vite assets.
- `dist/server.cjs` — Self-contained Express backend executable.

### 4.2 Start Production Server
```bash
npm run start
```
Spawns `node dist/server.cjs` listening on `PORT` (default: `3000`).

### 4.3 Database Migration Execution
Apply all database schema, RLS policies, and token security migrations:
```bash
SUPABASE_DB_URL="postgresql://postgres:password@db.xyz.supabase.co:5432/postgres" npx tsx scripts/execute_migrations.ts
```

### 4.4 Windows Agent Service Installation
On target Windows branch workstation (Elevated Administrator):
```cmd
agent\scripts\install_service.bat
```

---

## 5. Pilot Runbook & Rollback

For detailed step-by-step instructions on deploying a single branch agent, connecting 2–5 printers, validating real-time alarms, and rollback procedures, consult:
- **[`PILOT_RUNBOOK.md`](./PILOT_RUNBOOK.md)**
