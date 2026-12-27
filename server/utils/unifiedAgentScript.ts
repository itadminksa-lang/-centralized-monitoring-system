/**
 * Unified All-in-One Branch Windows Agent Generator
 *
 * Generates a single self-contained script per branch combining:
 * 1. Agent Registration & Live Heartbeat (/api/agent/register, /api/agent/heartbeat)
 * 2. Real Hardware Printer Monitoring & Events (Win32_Printer + Get-Printer)
 * 3. Internet Ping, Jitter, Packet Loss & 4-Stream Speedtest (/api/speedtest/*)
 * 4. Two-Way Control Plane Commands (Spooler Restart, On-Demand Speedtest, Diagnostics)
 * 5. Built-in Silent Background Execution, Single-Instance Mutex & Startup Installer
 */

export interface UnifiedAgentScriptParams {
  branchCode: string;
  customerCode: string;
  controlPlaneUrl: string;
  agentAuthToken?: string;
  silentByDefault?: boolean;
}

function sanitizeLiteral(value: string): string {
  return String(value ?? '').replace(/[`$"\r\n]/g, '');
}

export function buildUnifiedBranchPowerShellScript(
  params: UnifiedAgentScriptParams,
  options?: { embeddable?: boolean }
): string {
  const branchCode = sanitizeLiteral(params.branchCode || '01');
  const customerCode = sanitizeLiteral(params.customerCode || '343');
  const controlPlaneUrl = sanitizeLiteral(params.controlPlaneUrl || 'http://localhost:3000').replace(/\/+$/, '');
  const agentAuthToken = sanitizeLiteral(params.agentAuthToken || '');
  const silentFlag = params.silentByDefault !== false ? '$true' : '$false';
  const paramHeader = options?.embeddable
    ? ''
    : `param(
    [switch]$SilentWorker,
    [switch]$Foreground,
    [switch]$InstallStartup,
    [switch]$Uninstall,
    [switch]$Replace
)
`;

  const workerBootstrap = options?.embeddable
    ? `$isConsole = $true`
    : `if ($Uninstall) {
    if (Test-Path $STARTUP_VBS) { Remove-Item $STARTUP_VBS -Force }
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" |
        Where-Object { $_.CommandLine -like "*almujtama_agent_$($branchCode.ToLower()).ps1*" -and $_.ProcessId -ne $PID } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Write-AgentLog "Uninstalled startup launcher and stopped background agent for $branchCode." "Yellow" $true
    exit 0
}

if ($InstallStartup) {
    if ($PSCommandPath -and ($PSCommandPath -ne $INSTALLED_PS)) {
        Copy-Item -Path $PSCommandPath -Destination $INSTALLED_PS -Force
    }
    $targetScript = if (Test-Path $INSTALLED_PS) { $INSTALLED_PS } else { $PSCommandPath }
    $escapedTarget = $targetScript.Replace("'", "''")
    $vbsBody = 'Set sh = CreateObject("WScript.Shell")' + [Environment]::NewLine +
               'sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""& ([scriptblock]::Create((Get-Content -LiteralPath ''' + $escapedTarget + ''' -Raw))) -SilentWorker""", 0, False'
    Set-Content -Path $STARTUP_VBS -Value $vbsBody -Encoding ASCII
    $launchCmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command \`"& ([scriptblock]::Create((Get-Content -LiteralPath '$escapedTarget' -Raw))) -SilentWorker -Replace\`""
    (New-Object -ComObject WScript.Shell).Run($launchCmd, 0, $false) | Out-Null
    Write-AgentLog "Installed silent auto-start ($STARTUP_VBS) and started unified background agent." "Green" $true
    exit 0
}

# Re-launch completely invisibly via WScript.Shell (SW_HIDE = 0) unless -Foreground or -SilentWorker
if ($SILENT_DEFAULT -and (-not $SilentWorker) -and (-not $Foreground)) {
    $scriptToRun = $PSCommandPath
    if (-not $scriptToRun) { $scriptToRun = $MyInvocation.MyCommand.Path }
    if ($scriptToRun) {
        $escapedSelf = $scriptToRun.Replace("'", "''")
        $cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command \`"& ([scriptblock]::Create((Get-Content -LiteralPath '$escapedSelf' -Raw))) -SilentWorker -Replace\`""
        (New-Object -ComObject WScript.Shell).Run($cmd, 0, $false) | Out-Null
        exit 0
    }
}

$isConsole = [bool]$Foreground -or (-not $SilentWorker -and -not $SILENT_DEFAULT)

# Replace any stale background instance for this branch when launched manually or updated
if ($Replace -or $isConsole) {
    try {
        Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -like "*almujtama_agent_$($branchCode.ToLower()).ps1*" -and $_.ProcessId -ne $PID } |
            ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        Start-Sleep -Milliseconds 300
    } catch {}
}`;

  return `# ==============================================================================
# Al-Mujtama IT Operations Hub 360 - Unified All-in-One Branch Agent
# Customer: ${customerCode} | Branch: ${branchCode}
# Monitors: Printers + Internet Ping/Speed + PC Hardware Specs + Remote Commands
# Usage:
#   Double-click / powershell -File : Silent background monitor (No window)
#   -Foreground     : Show live terminal logs for troubleshooting
#   -InstallStartup : Register zero-window auto-start on every Windows login
#   -Uninstall      : Stop background agent and remove Startup shortcut
# ==============================================================================

${paramHeader}$ErrorActionPreference = "SilentlyContinue"
$ProgressPreference    = "SilentlyContinue"

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
}
try {
    [Net.ServicePointManager]::DefaultConnectionLimit = 16
    [Net.ServicePointManager]::Expect100Continue = $false
} catch {}

$branchCode      = "${branchCode}"
$customerCode    = "${customerCode}"
$controlPlaneUrl = "${controlPlaneUrl}"
$embeddedAgentToken = "${agentAuthToken}"
$SILENT_DEFAULT  = ${silentFlag}

$APP_DIR       = Join-Path $env:LOCALAPPDATA "AlMujtamaAgent"
$LOG_FILE      = Join-Path $APP_DIR ("almujtama_agent_" + $branchCode.ToLower() + ".log")
$STARTUP_VBS   = Join-Path ([Environment]::GetFolderPath("Startup")) ("AlMujtamaAgent-" + $branchCode.ToLower() + ".vbs")
$INSTALLED_PS  = Join-Path $APP_DIR ("almujtama_agent_" + $branchCode.ToLower() + ".ps1")
$agentUuidFile = Join-Path $env:LOCALAPPDATA ("cpm_agent_uuid_" + $branchCode + ".txt")

if (-not (Test-Path $APP_DIR)) {
    New-Item -ItemType Directory -Path $APP_DIR -Force | Out-Null
}

function Write-AgentLog {
    param([string]$Message, [string]$Color = "Gray", [bool]$ToConsole = $true)
    $stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$stamp] $Message"
    try {
        if ((Test-Path $LOG_FILE) -and ((Get-Item $LOG_FILE).Length -gt 524288)) {
            $tail = Get-Content $LOG_FILE -Tail 250
            Set-Content -Path $LOG_FILE -Value $tail -Encoding UTF8
        }
        Add-Content -Path $LOG_FILE -Value $line -Encoding UTF8
    } catch {}
    if ($ToConsole) {
        Write-Host $line -ForegroundColor $Color
    }
}

${workerBootstrap}

# Prevent duplicate background instances for the same branch
$mutexCreated = $false
$mutex = New-Object System.Threading.Mutex($true, ("Local\\AlMujtamaUnified_" + $branchCode), [ref]$mutexCreated)
if (-not $mutexCreated) {
    Write-AgentLog "Unified branch agent is already running silently for $branchCode." "Yellow" $isConsole
    exit 0
}

if (Test-Path $agentUuidFile) {
    $agentUuid = (Get-Content -Path $agentUuidFile -Raw).Trim()
}
if (-not $agentUuid) {
    $agentUuid = [guid]::NewGuid().ToString()
    $agentUuid | Set-Content -Path $agentUuidFile -Encoding ASCII
}

$effectiveAgentToken = if ($env:AGENT_AUTH_TOKEN) { $env:AGENT_AUTH_TOKEN } else { $embeddedAgentToken }
$headers = @{ "Content-Type" = "application/json" }
if ($effectiveAgentToken) {
    $headers["Authorization"] = "Bearer $effectiveAgentToken"
}

if ($isConsole) {
    Write-Host "==================================================================" -ForegroundColor Cyan
    Write-Host "   AL-MUJTAMA UNIFIED BRANCH AGENT (PRINTERS + NET + PC SPECS)" -ForegroundColor Green
    Write-Host "   Control Plane: $controlPlaneUrl" -ForegroundColor Gray
    Write-Host "   Branch: $branchCode | Workstation: $env:COMPUTERNAME" -ForegroundColor Yellow
    Write-Host "==================================================================" -ForegroundColor Cyan
} else {
    Write-AgentLog "Unified silent agent started for $branchCode on $env:COMPUTERNAME (PID $PID)." "Green" $false
}

function Get-WorkstationSpecs {
    try {
        $cs   = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue
        $bios = Get-CimInstance -ClassName Win32_BIOS -ErrorAction SilentlyContinue
        $bb   = Get-CimInstance -ClassName Win32_BaseBoard -ErrorAction SilentlyContinue
        $os   = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction SilentlyContinue
        $cpus = @(Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue)
        $mems = @(Get-CimInstance -ClassName Win32_PhysicalMemory -ErrorAction SilentlyContinue)
        $memArr = Get-CimInstance -ClassName Win32_PhysicalMemoryArray -ErrorAction SilentlyContinue | Select-Object -First 1

        $manufacturer = if ($cs -and $cs.Manufacturer) { ($cs.Manufacturer).Trim() } else { "" }
        $model        = if ($cs -and $cs.Model)        { ($cs.Model).Trim() }        else { "" }
        $serialNumber = if ($bios -and $bios.SerialNumber) { ($bios.SerialNumber).Trim() } else { "" }
        $biosVersion  = if ($bios -and $bios.SMBIOSBIOSVersion) { ($bios.SMBIOSBIOSVersion).Trim() } else { "" }

        $motherboard = ""
        if ($bb) {
            $mbParts = @($bb.Manufacturer, $bb.Product) | Where-Object { $_ -and "$_" -notmatch 'To be filled|Default string' }
            $motherboard = ($mbParts -join " ").Trim()
        }

        $osName    = if ($os -and $os.Caption) { ($os.Caption).Trim() } else { "" }
        $osVersion = if ($os -and $os.Version) { ("$($os.Version) (Build $($os.BuildNumber))").Trim() } else { "" }

        $processor = ""
        if ($cpus.Count -gt 0) {
            $cpu0 = $cpus[0]
            $cpuName = (($cpu0.Name) -replace '\s+', ' ').Trim()
            $totalCores = ($cpus | Measure-Object -Property NumberOfCores -Sum).Sum
            $totalLogical = ($cpus | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum
            if ($totalCores -and $totalLogical) {
                $processor = "$cpuName ($totalCores Cores / $totalLogical Threads)"
            } elseif ($totalCores) {
                $processor = "$cpuName ($totalCores Cores)"
            } else {
                $processor = $cpuName
            }
        }

        $ramTotalGb = 0
        if ($mems.Count -gt 0) {
            $ramBytes = ($mems | Measure-Object -Property Capacity -Sum).Sum
            $ramTotalGb = [math]::Round($ramBytes / 1GB)
        } elseif ($cs -and $cs.TotalPhysicalMemory) {
            $ramTotalGb = [math]::Round($cs.TotalPhysicalMemory / 1GB)
        }

        $ddrType = ""
        $ramSpeed = ""
        if ($mems.Count -gt 0) {
            $smType = [int]($mems[0].SMBIOSMemoryType)
            if ($smType -eq 26) { $ddrType = "DDR4" }
            elseif ($smType -eq 34) { $ddrType = "DDR5" }
            elseif ($smType -eq 24) { $ddrType = "DDR3" }
            elseif ($smType -eq 21) { $ddrType = "DDR2" }
            if ($mems[0].ConfiguredClockSpeed) { $ramSpeed = "$($mems[0].ConfiguredClockSpeed) MHz" }
            elseif ($mems[0].Speed) { $ramSpeed = "$($mems[0].Speed) MHz" }
        }
        $usedSlots = $mems.Count
        $totalSlots = if ($memArr -and $memArr.MemoryDevices) { [int]$memArr.MemoryDevices } else { 0 }
        $ramSummary = if ($ramTotalGb -gt 0) { "$ramTotalGb GB" } else { "" }
        if ($ddrType) { $ramSummary = "$ramSummary $ddrType".Trim() }
        if ($ramSpeed) { $ramSummary = "$ramSummary $([char]0x2022) $ramSpeed".Trim() }
        if ($usedSlots -gt 0 -and $totalSlots -ge $usedSlots) {
            $ramSummary = "$ramSummary ($usedSlots/$totalSlots Slots)".Trim()
        }

        $compactDisks = @()
        $storageDetails = @()
        $physDisks = @()
        try {
            if (Get-Command Get-PhysicalDisk -ErrorAction SilentlyContinue) {
                $physDisks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue)
            }
        } catch {}

        if ($physDisks.Count -gt 0) {
            foreach ($d in $physDisks) {
                $gb = [math]::Round($d.Size / 1GB)
                if ($gb -le 0) { continue }
                $sizeTxt = if ($gb -ge 950) { "$([math]::Round($gb / 1000, 1)) TB" } else { "$gb GB" }
                $media = "$($d.MediaType)"
                $bus   = "$($d.BusType)"
                $kind  = if ($bus -eq 'NVMe') { "NVMe SSD" }
                         elseif ($media -eq 'SSD') { "SSD" }
                         elseif ($media -eq 'HDD') { "HDD" }
                         else { "Drive" }
                $compactDisks += "$kind $sizeTxt"
                $storageDetails += "$($d.FriendlyName) ($kind, $sizeTxt)"
            }
        } else {
            $winDisks = @(Get-CimInstance -ClassName Win32_DiskDrive -ErrorAction SilentlyContinue)
            foreach ($d in $winDisks) {
                $gb = [math]::Round($d.Size / 1GB)
                if ($gb -le 0) { continue }
                $sizeTxt = if ($gb -ge 950) { "$([math]::Round($gb / 1000, 1)) TB" } else { "$gb GB" }
                $kind = if ("$($d.Model)" -match 'NVMe') { "NVMe SSD" }
                        elseif ("$($d.Model)" -match 'SSD|Solid') { "SSD" }
                        else { "Disk" }
                $compactDisks += "$kind $sizeTxt"
                $storageDetails += "$($d.Model) ($kind, $sizeTxt)"
            }
        }

        # Append Windows drive free-space summary (e.g., C: 142/238 GB free)
        $logicalC = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue
        foreach ($vol in @($logicalC)) {
            if ($vol.Size -gt 0) {
                $freeGb = [math]::Round($vol.FreeSpace / 1GB)
                $totGb  = [math]::Round($vol.Size / 1GB)
                $storageDetails += "Volume $($vol.DeviceID) $freeGb/$totGb GB Free"
            }
        }

        return @{
            computer_name    = $env:COMPUTERNAME
            manufacturer     = $manufacturer
            model            = $model
            serial_number    = $serialNumber
            motherboard      = $motherboard
            bios_version     = $biosVersion
            operating_system = $osName
            os_version       = $osVersion
            processor        = $processor
            ram_summary      = $ramSummary
            storage_summary  = ($compactDisks -join " + ")
            storage_details  = $storageDetails
        }
    } catch {
        return @{
            computer_name = $env:COMPUTERNAME
        }
    }
}

function Send-WorkstationSpecs {
    try {
        $specs = Get-WorkstationSpecs
        $body = @{
            agent_uuid  = $agentUuid
            branch_code = $branchCode
            timestamp   = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
            system_specs = $specs
        } | ConvertTo-Json -Depth 4 -Compress
        Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/system-specs" -Method Post -Headers $headers -Body $body -TimeoutSec 10 | Out-Null
        Write-AgentLog "PC SPECS: $($specs.manufacturer) $($specs.model) | $($specs.processor) | $($specs.ram_summary) | $($specs.storage_summary)" "Cyan" $isConsole
        return $specs
    } catch {
        Write-AgentLog "PC specs sync warning: $($_.Exception.Message)" "DarkYellow" $isConsole
        return $null
    }
}

function Run-PingCheck {
    param([string]$targetHost)
    try {
        $raw = @(Test-Connection -ComputerName $targetHost -Count 4 -ErrorAction SilentlyContinue)
        if ($raw.Count -gt 0) {
            $times = @()
            foreach ($r in $raw) {
                if ($null -ne $r.ResponseTime) { $times += [double]$r.ResponseTime }
                elseif ($null -ne $r.Latency)   { $times += [double]$r.Latency }
            }
            if ($times.Count -gt 0) {
                $stats = $times | Measure-Object -Average -Minimum -Maximum
                $loss = [math]::Round(((4 - $times.Count) / 4) * 100, 1)
                $jitter = [math]::Round(($stats.Maximum - $stats.Minimum) / 2, 1)
                return @{
                    Success = $true
                    Latency = [math]::Round($stats.Average, 1)
                    Jitter  = $jitter
                    Loss    = [math]::Max(0, $loss)
                }
            }
        }
    } catch {}
    return @{ Success = $false; Latency = 999; Jitter = 0; Loss = 100 }
}

function Run-MultiThreadSpeed {
    $clients = @()
    $downloadMbps = $null
    $uploadMbps   = $null
    try {
        $streams = 4
        $bytesPerStream = 1048576
        $sw = [System.Diagnostics.Stopwatch]::StartNew()

        [System.Threading.Tasks.Task[]]$tasks = 1..$streams | ForEach-Object {
            $client = New-Object System.Net.WebClient
            $client.Headers["User-Agent"] = "AlMujtamaBranchAgent/3.1"
            $clients += $client
            $uri = [System.Uri]("\${controlPlaneUrl}/api/speedtest/chunk?bytes=$bytesPerStream&stream=$_&nocache=$([System.DateTime]::UtcNow.Ticks)")
            $client.DownloadDataTaskAsync($uri)
        }

        [System.Threading.Tasks.Task]::WaitAll($tasks)
        $sw.Stop()

        $durationSec = [math]::Max($sw.Elapsed.TotalSeconds, 0.05)
        $totalBytes = $streams * $bytesPerStream
        $downloadMbps = [math]::Round((($totalBytes * 8) / ($durationSec * 1000000)), 1)
    } catch {
        Write-AgentLog "Speedtest download warning: $($_.Exception.Message)" "DarkYellow" $isConsole
    } finally {
        foreach ($c in $clients) { try { $c.Dispose() } catch {} }
    }

    try {
        $upPayload = New-Object byte[] 393216
        $upSw = [System.Diagnostics.Stopwatch]::StartNew()
        $upClient = New-Object System.Net.WebClient
        try {
            $upClient.Headers["User-Agent"] = "AlMujtamaBranchAgent/3.1"
            $upClient.Headers["Content-Type"] = "application/octet-stream"
            $upClient.UploadData("\${controlPlaneUrl}/api/speedtest/upload?nocache=$([System.DateTime]::UtcNow.Ticks)", $upPayload) | Out-Null
        } finally {
            $upClient.Dispose()
        }
        $upSw.Stop()
        $upDuration = [math]::Max($upSw.Elapsed.TotalSeconds, 0.05)
        $uploadMbps = [math]::Round(((393216 * 8) / ($upDuration * 1000000)), 1)
    } catch {
        Write-AgentLog "Speedtest upload warning: $($_.Exception.Message)" "DarkYellow" $isConsole
    }

    return @{ Download = $downloadMbps; Upload = $uploadMbps }
}

# 1. Register unified agent with retries if Control Plane starts up later
$registered = $false
$lastRegError = ""
for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
        $regBody = @{
            agent_uuid             = $agentUuid
            hostname               = $env:COMPUTERNAME
            agent_version          = "3.1.0-unified"
            customer_code          = $customerCode
            branch_code            = $branchCode
            registration_timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        } | ConvertTo-Json -Compress

        $regRes = Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/register" -Method Post -Headers $headers -Body $regBody -TimeoutSec 12
        if (-not $regRes -or -not $regRes.agent_id) {
            if ("$regRes" -match '<html|__cookie_check|Sign in') {
                throw "Preview URL redirected to a browser login page. Publish the app first and download from the live Published URL."
            }
            throw "Unexpected non-JSON response from Control Plane API."
        }
        Write-AgentLog "Registered unified agent (ID: $($regRes.agent_id)) for branch $branchCode." "Green" $isConsole
        $registered = $true
        break
    } catch {
        $lastRegError = $_.Exception.Message
        Write-AgentLog "Registration attempt $attempt failed: $lastRegError" "Red" $isConsole
        Start-Sleep -Seconds 3
    }
}

if (-not $registered) {
    $failMsg = "Could not register branch '$branchCode' at $controlPlaneUrl. Error: $lastRegError"
    Write-AgentLog $failMsg "Red" $isConsole
    try { $mutex.ReleaseMutex(); $mutex.Dispose() } catch {}
    if ($isConsole) {
        Write-Host ""
        Write-Host "Log saved at: $LOG_FILE" -ForegroundColor Yellow
        Read-Host "Press Enter to close this window" | Out-Null
    } else {
        try {
            $popText = $failMsg + [Environment]::NewLine + [Environment]::NewLine + "Log: " + $LOG_FILE
            (New-Object -ComObject WScript.Shell).Popup($popText, 15, "Al-Mujtama Branch Agent ($branchCode)", 48) | Out-Null
        } catch {}
    }
    exit 1
}

# Send initial PC Hardware Specifications (Model, CPU/Cores, RAM, SSD/HDD, Serial, OS)
Send-WorkstationSpecs | Out-Null

$lastStatusMap = @{}
$snapshotSent  = $false
$cycleCount    = 0

try {
    while ($true) {
        $cycleCount++
        try {
            $timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

            # --- A. Hardware Printer Scan (POS + Office Network/USB Printers) ---
            $allPrinters = @(Get-CimInstance -ClassName Win32_Printer)
            $physicalPrinters = @($allPrinters | Where-Object {
                $_.Name -notmatch 'Microsoft Print to PDF|Microsoft XPS|OneNote|Fax|Send To OneNote|WebEx|PDFCreator'
            })
            if ($physicalPrinters.Count -eq 0) {
                $physicalPrinters = @($allPrinters | Where-Object { ($_.PortName -like 'USB*') -and ($_.Name -notmatch 'Fax') })
            }

            $snapshotItems = @()
            $changes       = @()

            foreach ($p in $physicalPrinters) {
                $pName  = $p.Name
                $driver = $p.DriverName

                $modernOffline = $false
                try {
                    $gp = Get-Printer -Name $pName -ErrorAction SilentlyContinue
                    if ($gp -and "$($gp.PrinterStatus)" -match 'Offline|NotAvailable|Error|PaperJam|DoorOpen') {
                        $modernOffline = $true
                    }
                } catch {}

                $isOffline = $modernOffline -or $p.WorkOffline -or ($p.PrinterStatus -eq 7) -or ($p.PrinterState -band 0x00000080)
                $status = if ($isOffline) { "disconnected" } else { "connected" }

                $cleanHostname = $env:COMPUTERNAME -replace '[^a-zA-Z0-9_-]', ''
                $cleanPName    = $pName -replace '[^a-zA-Z0-9_-]', '_'
                $devId         = "PRN_" + $cleanHostname + "_" + $cleanPName

                $mfg  = "Generic"
                $type = "office_printer"
                if ($pName -match 'BIXOLON|SRP') { $mfg = "BIXOLON"; $type = "thermal_receipt" }
                elseif ($pName -match 'Zebra|ZD|ZT|GK|GX') { $mfg = "Zebra"; $type = "barcode_label" }
                elseif ($pName -match 'HP|LaserJet|OfficeJet') { $mfg = "HP"; $type = "laser_printer" }
                elseif ($pName -match 'Epson|TM-') { $mfg = "Epson"; $type = "thermal_receipt" }
                elseif ($pName -match 'Canon|Brother') { $mfg = $Matches[0]; $type = "laser_printer" }

                $snapshotItems += @{
                    printer_name      = $pName
                    printer_type      = $type
                    manufacturer      = $mfg
                    model             = $driver
                    device_identifier = $devId
                    status            = $status
                }

                if ($lastStatusMap[$pName] -ne $status) {
                    $changes += @{
                        device_identifier = $devId
                        printer_name      = $pName
                        status            = $status
                        event_timestamp   = $timestamp
                    }
                    $lastStatusMap[$pName] = $status
                    Write-AgentLog "HARDWARE EVENT: $pName -> $status" $(if ($isOffline) { 'Red' } else { 'Green' }) $isConsole
                }
            }

            if (-not $snapshotSent -and $snapshotItems.Count -gt 0) {
                $snapBody = @{
                    agent_uuid         = $agentUuid
                    snapshot_timestamp = $timestamp
                    printers           = $snapshotItems
                } | ConvertTo-Json -Depth 4 -Compress
                Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/printers/snapshot" -Method Post -Headers $headers -Body $snapBody -TimeoutSec 10 | Out-Null
                $snapshotSent = $true
            } elseif ($changes.Count -gt 0) {
                $diffBody = @{
                    agent_uuid = $agentUuid
                    changes    = $changes
                } | ConvertTo-Json -Depth 4 -Compress
                Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/printers/status" -Method Post -Headers $headers -Body $diffBody -TimeoutSec 10 | Out-Null
            }

            # --- B. Live Agent Heartbeat ---
            $hbBody = @{
                agent_uuid    = $agentUuid
                timestamp     = $timestamp
                hostname      = $env:COMPUTERNAME
                agent_version = "3.1.0-unified"
            } | ConvertTo-Json -Compress
            Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/heartbeat" -Method Post -Headers $headers -Body $hbBody -TimeoutSec 10 | Out-Null

            # --- C. Periodic PC Hardware Spec Refresh (every ~6 hours) ---
            if ($cycleCount % 4320 -eq 0) {
                Send-WorkstationSpecs | Out-Null
            }

            # --- D. Internet Ping (every 30s) & Multi-Thread Speedtest (every ~10 min) ---
            if (($cycleCount -eq 1) -or ($cycleCount % 6 -eq 0)) {
                $wan = Run-PingCheck "84.235.57.230"
                if (-not $wan.Success) { $wan = Run-PingCheck "8.8.8.8" }

                $speed = @{ Download = $null; Upload = $null }
                if (($cycleCount -eq 1) -or ($cycleCount % 120 -eq 0)) {
                    $speed = Run-MultiThreadSpeed
                }

                $telObj = @{
                    branch_code = $branchCode
                    hostname    = $env:COMPUTERNAME
                    latency_ms  = $wan.Latency
                    ping_ms     = $wan.Latency
                    jitter_ms   = $wan.Jitter
                    packet_loss = $wan.Loss
                    status      = if ($wan.Loss -lt 50) { "online" } else { "offline" }
                    timestamp   = $timestamp
                }
                if ($null -ne $speed.Download) { $telObj.download_mbps = $speed.Download }
                if ($null -ne $speed.Upload)   { $telObj.upload_mbps   = $speed.Upload }
                $telBody = $telObj | ConvertTo-Json -Compress

                try {
                    Invoke-RestMethod -Uri "$controlPlaneUrl/api/speedtest/telemetry" -Method Post -Headers $headers -Body $telBody -TimeoutSec 8 | Out-Null
                    Write-AgentLog "NET: Ping $($wan.Latency)ms | Jitter $($wan.Jitter)ms | Loss $($wan.Loss)%$(if ($speed.Download) { " | Down $($speed.Download)Mbps / Up $($speed.Upload)Mbps" })" "Cyan" $isConsole
                } catch {}
            }

            # --- E. Two-Way Command Queue (Spooler Restart / On-Demand Speedtest / Diagnostics) ---
            try {
                $cmdRes = Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/commands/pending?branch_code=$branchCode&agent_uuid=$agentUuid" -Method Get -Headers $headers -TimeoutSec 8
                if ($cmdRes -and $cmdRes.commands) {
                    foreach ($cmd in $cmdRes.commands) {
                        $cmdOut  = ""
                        $cmdOk   = $true
                        $cmdCode = 0
                        $cmdErr  = $null
                        try {
                            if ($cmd.command_type -eq "restart_spooler") {
                                Write-AgentLog "[CMD] Restarting Windows Print Spooler..." "Cyan" $isConsole
                                Restart-Service -Name Spooler -Force -ErrorAction Stop
                                $svc = Get-Service -Name Spooler
                                $cmdOut = "Print Spooler restarted on $env:COMPUTERNAME. Service status: $($svc.Status)"
                            } elseif ($cmd.command_type -eq "run_speedtest") {
                                $wanNow = Run-PingCheck "84.235.57.230"
                                if (-not $wanNow.Success) { $wanNow = Run-PingCheck "8.8.8.8" }
                                $spNow = Run-MultiThreadSpeed
                                $telNow = @{
                                    branch_code   = $branchCode
                                    hostname      = $env:COMPUTERNAME
                                    latency_ms    = $wanNow.Latency
                                    jitter_ms     = $wanNow.Jitter
                                    packet_loss   = $wanNow.Loss
                                    download_mbps = $spNow.Download
                                    upload_mbps   = $spNow.Upload
                                    status        = if ($wanNow.Loss -lt 50) { "online" } else { "offline" }
                                } | ConvertTo-Json -Compress
                                try {
                                    Invoke-RestMethod -Uri "$controlPlaneUrl/api/speedtest/telemetry" -Method Post -Headers $headers -Body $telNow -TimeoutSec 8 | Out-Null
                                } catch {}
                                $cmdOut = "Speedtest on $env:COMPUTERNAME ($branchCode): Ping $($wanNow.Latency)ms | Down $($spNow.Download)Mbps | Up $($spNow.Upload)Mbps"
                            } else {
                                $prnCount = $physicalPrinters.Count
                                $diagSpecs = Send-WorkstationSpecs
                                $specSummary = if ($diagSpecs) { "$($diagSpecs.manufacturer) $($diagSpecs.model) | $($diagSpecs.processor) | $($diagSpecs.ram_summary) | $($diagSpecs.storage_summary)" } else { "OS $((Get-CimInstance Win32_OperatingSystem).Caption)" }
                                $cmdOut = "Diagnostics on $($env:COMPUTERNAME): $prnCount hardware printer(s); $specSummary"
                            }
                        } catch {
                            $cmdOk   = $false
                            $cmdCode = 1
                            $cmdErr  = $_.Exception.Message
                        }

                        $resBody = @{
                            status        = if ($cmdOk) { "completed" } else { "failed" }
                            exit_code     = $cmdCode
                            stdout        = $cmdOut
                            error_message = $cmdErr
                        } | ConvertTo-Json -Compress
                        Invoke-RestMethod -Uri "$controlPlaneUrl/api/agent/commands/$($cmd.id)/result" -Method Post -Headers $headers -Body $resBody -TimeoutSec 10 | Out-Null
                    }
                }
            } catch {}
        } catch {
            Write-AgentLog "Cycle warning: $($_.Exception.Message)" "DarkYellow" $isConsole
        }

        Start-Sleep -Seconds 5
    }
} finally {
    try { $mutex.ReleaseMutex(); $mutex.Dispose() } catch {}
}
`;
}

export function buildUnifiedBranchVbsLauncher(params: UnifiedAgentScriptParams): string {
  const branchCode = sanitizeLiteral(params.branchCode || '01');
  const customerCode = sanitizeLiteral(params.customerCode || '343');
  const psScript = buildUnifiedBranchPowerShellScript({
    ...params,
    silentByDefault: true,
  });

  const vbLines = psScript
    .split(/\r?\n/)
    .map((line) => `ts.WriteLine "${line.replace(/"/g, '""')}"`)
    .join('\n');

  return `' ==============================================================================
' Al-Mujtama IT Operations Hub 360 - 1-File ZERO-WINDOW Unified Branch Agent
' Customer: ${customerCode} | Branch: ${branchCode}
' Includes: Printers + Internet Ping/Speed + Spooler Restart + Remote Commands
' Double-click this SINGLE file: NO black box, NO PowerShell window ever shows!
' ==============================================================================
Option Explicit

Dim fso, sh, appDir, psPath, psEscaped, ts
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

appDir = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\AlMujtamaAgent"
If Not fso.FolderExists(appDir) Then
    fso.CreateFolder(appDir)
End If

psPath = appDir & "\\almujtama_agent_${branchCode.toLowerCase()}.ps1"
Set ts = fso.CreateTextFile(psPath, True, False)
${vbLines}
ts.Close

psEscaped = Replace(psPath, "'", "''")
sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""& ([scriptblock]::Create((Get-Content -LiteralPath '" & psEscaped & "' -Raw))) -SilentWorker -Replace""", 0, False
`;
}

export function buildUnifiedBranchBatchScript(params: UnifiedAgentScriptParams): string {
  const branchCode = sanitizeLiteral(params.branchCode || '01');
  const customerCode = sanitizeLiteral(params.customerCode || '343');
  const embeddedPs = buildUnifiedBranchPowerShellScript(
    { ...params, silentByDefault: false },
    { embeddable: true }
  );

  return `<# :
@echo off
setlocal
title Al-Mujtama Unified Branch Agent - Branch ${branchCode}
color 0B

echo ==============================================================================
echo   AL-MUJTAMA UNIFIED BRANCH AGENT (PRINTERS + INTERNET + NOC COMMANDS)
echo   Customer: ${customerCode} ^| Branch: ${branchCode}
echo ==============================================================================
echo.

where powershell >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Windows PowerShell is required on this system.
    echo.
    pause
    exit /b 1
)

echo [INFO] Connecting to Central Control Plane API...
echo [INFO] Keep this console open to view live Printer ^& Internet logs.
echo.
set "AGENT_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression (Get-Content -LiteralPath $env:AGENT_SELF -Raw)"
if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ALERT] Agent terminated with code %errorlevel%.
)
echo.
echo Press any key to exit...
pause >nul
exit /b %errorlevel%
: #>

${embeddedPs}`;
}
