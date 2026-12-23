# PILOT RUNBOOK — Centralized Printer Monitoring System

**Purpose:** Standard Operating Procedure (SOP) for executing a controlled, single-branch pilot deployment of the Centralized Printer Monitoring System.  
**Audience:** Systems Operations, Infrastructure Administrators, and Branch IT Support Engineers.  
**Scope:** Deployment of one Windows Monitoring Agent, registration to Central Control Plane, connecting 2–5 physical printers (BIXOLON, ZEBRA, HP), verifying real-time telemetry/alarms, and executing rollback procedures.

> **IMPORTANT SECURITY & PLACEHOLDER NOTICE:**  
> All domains (such as `https://monitoring.example.com`), secrets (`AGENT_AUTH_TOKEN`, database passwords, service role keys), and SNMP communities (such as `public`) referenced throughout this document are **placeholders and examples only**. They MUST be replaced with your organization's authentic production values prior to pilot activation. Never commit secrets to source control.

---

## 1. Pre-Deployment Prerequisites & Checklist

### 1.1 Central Control Plane Prerequisites
- [ ] Central Control Plane API running in production mode (`npm run start` or containerized service) listening behind an authenticated HTTPS reverse proxy or Cloud Run service with a valid TLS certificate.
- [ ] Production domain configured (Note: `https://monitoring.example.com` is a documentation placeholder; configure your real corporate domain).
- [ ] PostgreSQL database migrations applied (Migrations 1–4 verified).
- [ ] PostgreSQL TLS certificate verification enabled (`ssl: { rejectUnauthorized: true }`). Custom CA certificates configured if required by your infrastructure (`SUPABASE_DB_CA_CERT` / `SUPABASE_DB_CA_PATH`).
- [ ] Request body limit consistently set to 1 MB (`MAX_REQUEST_BODY_SIZE=1048576`).
- [ ] Customer and Branch pre-provisioned and marked **ACTIVE** in database:
  - `customer_code`: e.g. `CUST-PILOT-01` (`is_active = true`)
  - `branch_code`: e.g. `BR-RIYADH-01` (`is_active = true`)
- [ ] Shared Agent Authentication Secret generated (minimum 32 random characters/hex):
  - Example generation: `openssl rand -hex 32`
  - Configured in server environment as `AGENT_AUTH_TOKEN`.
  - Stored securely in secret manager; never exposed to browser bundles.

### 1.2 Branch Workstation Prerequisites
- [ ] Dedicated physical Windows 10, Windows 11, or Windows Server 2019/2022 (x64) host on the target branch subnet.
- [ ] Python 3.10+ installed and available (with `pywin32` and `requirements.txt` installed).
- [ ] Administrator rights on the branch workstation (required for Windows Service Control Manager and Print Spooler enumeration).
- [ ] Outbound HTTPS access (TCP port 443 / TLS) from the branch host to the Central Control Plane API.
  - *No inbound firewall ports are opened on the branch workstation.*
  - Direct database connections (port 5432) from branch hosts are strictly prohibited.
- [ ] 2 to 5 physical printers connected via USB or local branch network:
  - POS thermal receipt printer (e.g. BIXOLON SRP-350plusIII)
  - Barcode label printer (e.g. ZEBRA ZD421 / ZD420)
  - Departmental laser printer (e.g. HP LaserJet Pro M404 / Enterprise series)

---

## 2. Windows Agent Installation Procedure

### Step 1: Package Distribution to Branch Host
1. Copy the `agent/` folder to the target installation directory:
   ```cmd
   C:\Program Files\CentralizedPrinterMonitoring\agent
   ```
2. Open an **Elevated Command Prompt** or **PowerShell (Run as Administrator)**.
3. Install dependencies using the target Python environment:
   ```cmd
   cd "C:\Program Files\CentralizedPrinterMonitoring\agent"
   pip install -r requirements.txt
   ```

### Step 2: Agent Environment Configuration
1. Create `.env` from the template:
   ```cmd
   copy .env.example .env
   ```
2. Configure `.env` with authentic branch pilot settings:
   ```ini
   # Agent Identity & Operational Cadence
   AGENT_VERSION=1.0.0
   AGENT_LOG_LEVEL=INFO
   AGENT_POLL_INTERVAL_SECONDS=15
   AGENT_DISCOVERY_INTERVAL_SECONDS=60
   AGENT_HEARTBEAT_INTERVAL_SECONDS=30
   AGENT_CONSUMABLE_POLL_INTERVAL_SECONDS=300

   # Physical Site Associations (Must exist and be active in database)
   CUSTOMER_CODE=CUST-PILOT-01
   BRANCH_CODE=BR-RIYADH-01

   # Central Control Plane API Endpoint (HTTPS required in production)
   # PLACEHOLDER: Replace with your actual control plane HTTPS URL
   API_BASE_URL=https://monitoring.example.com
   API_TIMEOUT_SECONDS=10
   API_MAX_RETRIES=3
   API_RETRY_BACKOFF=1.5

   # Bearer Authentication Secret (Server-agent shared secret)
   # PLACEHOLDER: Must match AGENT_AUTH_TOKEN configured on Central Control Plane
   AGENT_AUTH_TOKEN=your_secure_random_agent_token_here

   # Authentic HP Consumables / SNMP Monitoring
   # If SNMP is not configured or not required for the pilot, disable cleanly:
   HP_SNMP_ENABLED=false
   # When SNMP is enabled on managed printers, set your network's real read-only community:
   # NOTE: "public" is a well-known documentation example only, NOT a production secret.
   # HP_SNMP_COMMUNITY=your_readonly_snmp_community
   HP_SNMP_TIMEOUT_SECONDS=2.0
   ```
3. Restrict `.env` file permissions (accessible only by SYSTEM and Local Administrators):
   ```cmd
   icacls .env /inheritance:r /grant:r "SYSTEM":(F) "Administrators":(F)
   ```

---

## 3. Explicit Pilot Verification Sequence (Steps A through U)

The pilot verification sequence MUST follow the exact steps below:

### Step A: Customer and Branch Exist and Are Active
- Verify database records for the pilot tenant:
  ```sql
  SELECT c.name as customer, c.is_active as customer_active, 
         b.name as branch, b.code as branch_code, b.is_active as branch_active
  FROM branches b
  JOIN customers c ON b.customer_id = c.id
  WHERE b.code = 'BR-RIYADH-01';
  ```
- **Pass Criteria:** Both `customer_active` and `branch_active` are `true`.

### Step B: Control Plane Is Running on HTTPS
- From the branch workstation, verify HTTPS connectivity to the Control Plane API:
  ```cmd
  curl -I https://monitoring.example.com/api/health
  ```
- **Pass Criteria:** HTTP 200 response over TLS/HTTPS with a valid certificate. No certificate errors.

### Step C: Agent Configuration Is Valid
- Validate syntax and environment values using the built-in configuration validator:
  ```cmd
  python -m agent.src.main --check
  ```
- **Pass Criteria:** `CUSTOMER_CODE`, `BRANCH_CODE`, and `API_BASE_URL` load cleanly with zero validation errors.

### Step D: Agent Preflight Passes
- In the same `--check` execution, verify all hardware subsystem checks pass:
  - Local data directory initialized: `%LOCALAPPDATA%\CentralizedPrinterMonitoring`
  - Persistent Agent UUID generated or retrieved
  - Windows Print Spooler interface: available
  - Windows Service integration: available
- **Pass Criteria:** Process exits with exit code `0`.

### Step E: Windows Service Starts
- Install and start the Windows Service via elevated prompt:
  ```cmd
  agent\scripts\install_service.bat
  ```
- Verify service status:
  ```cmd
  sc query CentralizedPrinterMonitoringAgent
  ```
- **Pass Criteria:** Service status reports `STATE: 4 RUNNING`.

### Step F: Agent Registers Successfully
- Inspect `%LOCALAPPDATA%\CentralizedPrinterMonitoring\logs\agent.log`.
- **Pass Criteria:** Log confirms successful registration:
  `[INFO] Payload accepted by control plane [HTTP 201] for endpoint /api/agent/register` (or `[HTTP 200]` on re-registration).

### Step G: Dashboard Shows Agent Online
- Open the Central Monitoring Dashboard in a browser.
- Navigate to the **Topology & Infrastructure Console** or Branch overview.
- **Pass Criteria:** The pilot branch displays `agent_online` with the registered agent UUID and current `last_seen` timestamp.

### Step H: Connect 2–5 Real Printers
- Physically connect 2 to 5 production printers (e.g. 1 BIXOLON thermal receipt printer, 1 ZEBRA barcode label printer, 1 HP LaserJet).
- Ensure printer cables (USB) or Ethernet connections are secure and printers are powered on.

### Step I: Printer Discovery Occurs
- Observe agent logs or await the configured discovery cycle (default: `AGENT_DISCOVERY_INTERVAL_SECONDS=60`).
- **Pass Criteria:** Agent logs report device discovery:
  `[INFO] Discovered X physical printers via Windows Spooler and WMI`.

### Step J: Printer Status Appears in Dashboard
- In the dashboard **Printer Fleet** table:
- **Pass Criteria:** All 2–5 connected printers appear with:
  - Accurate manufacturer (`BIXOLON`, `ZEBRA`, `HEWLETT-PACKARD`)
  - Accurate model and port name
  - Status displayed as green `connected`

### Step K: Turn / Power Off One Printer
- Physically power off or disconnect the USB cable of one printer (e.g. Printer #1).
- Record the exact time of disconnection.

### Step L: Verify Disconnected / Critical Status
- Await the agent's configured polling cycle (`AGENT_POLL_INTERVAL_SECONDS=15`).
- **Pass Criteria:**
  - Agent detects device unavailability and transmits telemetry update.
  - Dashboard updates printer card and table row to red `disconnected` / `critical`.

### Step M: Verify Visual and Audio Alarm After Browser Interaction
- Ensure browser tab has received at least one user interaction (e.g. click "Enable Sound" button in top bar) to permit HTML5 Web Audio API context.
- **Pass Criteria:**
  - **Visual Alarm:** Emergency alert banner mounts in header; Alarm Center bell icon displays active badge counter.
  - **Audio Alarm:** Dual-frequency pulsing siren (880 Hz / 659 Hz) begins sounding through browser speakers.

### Step N: Acknowledge Alarm
- Open the slide-over **Alarm Center Drawer** in the dashboard.
- Locate the active critical incident for the disconnected printer.
- Click **Acknowledge**.
- **Pass Criteria:**
  - Audio alarm silences immediately upon acknowledgement.
  - Incident state updates to `Acknowledged` with timestamp and user record.

### Step O: Restore Printer
- Power the printer back on or reconnect the USB cable.
- Await the agent's configured status polling cycle.

### Step P: Verify Recovery State and Recovery Chime
- **Pass Criteria:**
  - Agent detects printer hardware online and transmits `status: "connected"`.
  - Dashboard updates printer status pill back to green `connected`.
  - Browser audio synthesizer plays ascending C-Major recovery arpeggio (523 Hz -> 659 Hz -> 784 Hz).
  - Incident is marked as resolved in Alarm Center.
  - Emergency alert banner dismisses once all active critical incidents are clear.

### Step Q: Restart Windows Agent Service
- From an elevated Command Prompt on the branch host, restart the service:
  ```cmd
  net stop CentralizedPrinterMonitoringAgent
  net start CentralizedPrinterMonitoringAgent
  ```
- **Pass Criteria:** Service stops and restarts cleanly without orphaned processes or locked files.

### Step R: Verify Heartbeat Resumes
- Observe the dashboard branch status and agent logs.
- **Pass Criteria:** Heartbeats resume at the configured interval (`AGENT_HEARTBEAT_INTERVAL_SECONDS=30`) and `Last Seen` timestamp updates continuously.

### Step S: Temporarily Interrupt Network Connectivity
- Temporarily disconnect the branch workstation's network cable or disable the network adapter for 60–90 seconds.
- **Pass Criteria:**
  - Agent buffers telemetry in memory and enters exponential backoff retry mode.
  - No crash or unhandled exception occurs in agent logs.

### Step T: Verify Offline and Recovery Behavior
- Re-enable the workstation network connection.
- **Pass Criteria:**
  - Agent automatically reconnects to Central Control Plane API upon network restoration.
  - Buffered status and pending heartbeats transmit successfully.
  - Dashboard resumes live monitoring without requiring manual page reload.

### Step U: Confirm No Duplicate Alarms or Events
- Inspect the Alarm Center event log and database `printer_status_events` table for the test session:
  ```sql
  SELECT printer_id, status, event_timestamp, created_at 
  FROM printer_status_events 
  WHERE created_at >= NOW() - INTERVAL '1 hour'
  ORDER BY event_timestamp ASC;
  ```
- **Pass Criteria:** Out-of-order protection and status deduplication prevent duplicate consecutive events for stable states. Each physical disconnect and reconnect corresponds to exactly one state transition.

---

## 4. Rollback & Uninstallation Procedure

If the pilot must be stopped or rolled back to pre-pilot state:

### Step 1: Stop and Uninstall Windows Service
Execute from an Elevated Command Prompt on the branch host:
```cmd
cd "C:\Program Files\CentralizedPrinterMonitoring\agent"
agent\scripts\uninstall_service.bat
```
Verify the service is removed:
```cmd
sc query CentralizedPrinterMonitoringAgent
```
Expected: `[SC] EnumQueryServicesStatus: OpenService FAILED 1060: The specified service does not exist as an installed service.`

### Step 2: Remove Local Identity & Data (Optional)
To completely clear local cached identities and logs:
```cmd
rmdir /s /q "%LOCALAPPDATA%\CentralizedPrinterMonitoring"
```

### Step 3: Remove Application Files
```cmd
rmdir /s /q "C:\Program Files\CentralizedPrinterMonitoring"
```

### Step 4: De-register Agent in Database
Mark the pilot agent record as unregistered in the control plane:
```sql
UPDATE monitoring_agents 
SET registration_status = 'unregistered', is_active = false, updated_at = NOW()
WHERE branch_id = (SELECT id FROM branches WHERE code = 'BR-RIYADH-01');
```
