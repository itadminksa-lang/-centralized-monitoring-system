export interface BranchPingScriptOptions {
  branchCode: string;
  branchName: string;
  apiBaseUrl: string;
  silentByDefault?: boolean;
}

function sanitizePsLiteral(value: string): string {
  return String(value ?? '').replace(/[`$"\r\n]/g, '');
}

export function buildBranchPingPowerShellScript(options: BranchPingScriptOptions): string {
  const branchCode = sanitizePsLiteral(options.branchCode || 'PHA-107');
  const branchName = sanitizePsLiteral(options.branchName || 'Branch');
  const apiBaseUrl = sanitizePsLiteral(options.apiBaseUrl || 'https://your-domain.run.app').replace(/\/+$/, '');
  const silentFlag = options.silentByDefault !== false ? '$true' : '$false';

  return `# ==============================================================================
# Central NOC Branch Internet & Speed Agent (Single-File Silent Edition)
# Branch: ${branchCode} - ${branchName}
# Parallel Streams: 4 Concurrent Sockets | Targets: 84.235.57.230 & 8.8.8.8
# Usage:
#   Default (double-click / powershell -File): Runs silently with NO window
#   -Foreground     : Show live console ping/speed output for troubleshooting
#   -InstallStartup : Auto-start completely silently on every Windows login
#   -Uninstall      : Stop background probe and remove Startup shortcut
# ==============================================================================

param(
    [switch]$SilentWorker,
    [switch]$Foreground,
    [switch]$InstallStartup,
    [switch]$Uninstall
)

$ErrorActionPreference = "SilentlyContinue"
$ProgressPreference    = "SilentlyContinue"

$BRANCH_CODE    = "${branchCode}"
$REPORT_URL     = "${apiBaseUrl}/api/speedtest/telemetry"
$CHUNK_URL      = "${apiBaseUrl}/api/speedtest/chunk"
$UPLOAD_URL     = "${apiBaseUrl}/api/speedtest/upload"
$INTERVAL_SEC   = 30
$SILENT_DEFAULT = ${silentFlag}

$APP_DIR      = Join-Path $env:LOCALAPPDATA "MujtamaNOC"
$LOG_FILE     = Join-Path $APP_DIR ("branch-ping-" + $BRANCH_CODE.ToLower() + ".log")
$STARTUP_VBS  = Join-Path ([Environment]::GetFolderPath("Startup")) ("MujtamaNOC-" + $BRANCH_CODE.ToLower() + ".vbs")
$INSTALLED_PS = Join-Path $APP_DIR ("branch-ping-" + $BRANCH_CODE.ToLower() + ".ps1")

if (-not (Test-Path $APP_DIR)) {
    New-Item -ItemType Directory -Path $APP_DIR -Force | Out-Null
}

function Write-ProbeLog {
    param([string]$Message, [string]$Color = "Gray", [bool]$ToConsole = $true)
    $stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$stamp] $Message"
    try {
        if ((Test-Path $LOG_FILE) -and ((Get-Item $LOG_FILE).Length -gt 524288)) {
            $tail = Get-Content $LOG_FILE -Tail 200
            Set-Content -Path $LOG_FILE -Value $tail -Encoding UTF8
        }
        Add-Content -Path $LOG_FILE -Value $line -Encoding UTF8
    } catch {}
    if ($ToConsole) {
        Write-Host $line -ForegroundColor $Color
    }
}

if ($Uninstall) {
    if (Test-Path $STARTUP_VBS) { Remove-Item $STARTUP_VBS -Force }
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" |
        Where-Object { $_.CommandLine -like "*branch-ping-$($BRANCH_CODE.ToLower()).ps1*" -and $_.ProcessId -ne $PID } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Write-ProbeLog "Uninstalled silent startup and stopped background probe for $BRANCH_CODE." "Yellow" $true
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
    $launchCmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command \`"& ([scriptblock]::Create((Get-Content -LiteralPath '$escapedTarget' -Raw))) -SilentWorker\`""
    (New-Object -ComObject WScript.Shell).Run($launchCmd, 0, $false) | Out-Null
    Write-ProbeLog "Installed silent auto-start ($STARTUP_VBS) and started background probe." "Green" $true
    exit 0
}

# Re-launch completely invisibly via WScript.Shell (SW_HIDE = 0) unless -Foreground or -SilentWorker
if ($SILENT_DEFAULT -and (-not $SilentWorker) -and (-not $Foreground)) {
    $scriptToRun = $PSCommandPath
    if (-not $scriptToRun) { $scriptToRun = $MyInvocation.MyCommand.Path }
    if ($scriptToRun) {
        $escapedSelf = $scriptToRun.Replace("'", "''")
        $cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command \`"& ([scriptblock]::Create((Get-Content -LiteralPath '$escapedSelf' -Raw))) -SilentWorker\`""
        (New-Object -ComObject WScript.Shell).Run($cmd, 0, $false) | Out-Null
        exit 0
    }
}

$isConsole = [bool]$Foreground -or (-not $SilentWorker -and -not $SILENT_DEFAULT)

# Single-instance guard per branch so duplicate launches do not stack
$mutexCreated = $false
$mutex = New-Object System.Threading.Mutex($true, ("Local\\MujtamaNOC_Ping_" + $BRANCH_CODE), [ref]$mutexCreated)
if (-not $mutexCreated) {
    Write-ProbeLog "Probe already running silently in background for $BRANCH_CODE." "Yellow" $isConsole
    exit 0
}

# Ensure TLS 1.2+ and concurrent sockets on Windows PowerShell 5.1 for HTTPS endpoints
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
}
try {
    [Net.ServicePointManager]::DefaultConnectionLimit = 16
    [Net.ServicePointManager]::Expect100Continue = $false
} catch {}

if ($isConsole) {
    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "   Central NOC Multi-Threaded Internet & Speed Agent      " -ForegroundColor Yellow
    Write-Host "   Branch Code: $BRANCH_CODE | Host: $env:COMPUTERNAME    " -ForegroundColor Green
    Write-Host "==========================================================" -ForegroundColor Cyan
} else {
    Write-ProbeLog "Started silent background probe for $BRANCH_CODE on $env:COMPUTERNAME (PID $PID)." "Green" $false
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
    $downloadMbps = $null
    $uploadMbps   = $null
    $clients      = @()
    try {
        $streams = 4
        $bytesPerStream = 1048576 # 1 MB per stream = 4 MB total
        $sw = [System.Diagnostics.Stopwatch]::StartNew()

        [System.Threading.Tasks.Task[]]$tasks = 1..$streams | ForEach-Object {
            $client = New-Object System.Net.WebClient
            $client.Headers["User-Agent"] = "AlMujtama-NOC-Agent/1.0"
            $clients += $client
            $uri = [System.Uri]("$($CHUNK_URL)?bytes=$bytesPerStream&stream=$_&nocache=$([System.DateTime]::UtcNow.Ticks)")
            $client.DownloadDataTaskAsync($uri)
        }

        [System.Threading.Tasks.Task]::WaitAll($tasks)
        $sw.Stop()

        $durationSec = [math]::Max($sw.Elapsed.TotalSeconds, 0.05)
        $totalBytes = $streams * $bytesPerStream
        $downloadMbps = [math]::Round((($totalBytes * 8) / ($durationSec * 1000000)), 1)
    } catch {
        $downloadMbps = $null
    } finally {
        foreach ($c in $clients) { try { $c.Dispose() } catch {} }
    }

    try {
        $upPayload = New-Object byte[] 393216 # 384 KB
        $upSw = [System.Diagnostics.Stopwatch]::StartNew()
        $upClient = New-Object System.Net.WebClient
        try {
            $upClient.Headers["User-Agent"] = "AlMujtama-NOC-Agent/1.0"
            $upClient.Headers["Content-Type"] = "application/octet-stream"
            $upClient.UploadData("$($UPLOAD_URL)?nocache=$([System.DateTime]::UtcNow.Ticks)", $upPayload) | Out-Null
        } finally {
            $upClient.Dispose()
        }
        $upSw.Stop()
        $upDuration = [math]::Max($upSw.Elapsed.TotalSeconds, 0.05)
        $uploadMbps = [math]::Round(((393216 * 8) / ($upDuration * 1000000)), 1)
    } catch {
        $uploadMbps = $null
    }

    return @{ Download = $downloadMbps; Upload = $uploadMbps }
}

$counter = 0

try {
    while ($true) {
        $counter++

        # 1. Ping Saudi STC Gateway or Google DNS fallback
        $stcCheck = Run-PingCheck "84.235.57.230"
        if (-not $stcCheck.Success) {
            $stcCheck = Run-PingCheck "8.8.8.8"
        }

        $latency = $stcCheck.Latency
        $jitter  = $stcCheck.Jitter
        $loss    = $stcCheck.Loss

        # 2. Run multi-threaded line speed check every 15 cycles (~7.5 minutes)
        $speed = @{ Download = $null; Upload = $null }
        if ($counter % 15 -eq 1) {
            $speed = Run-MultiThreadSpeed
        }

        $down = $speed.Download
        $up   = $speed.Upload

        $summaryMsg = if ($loss -eq 0) {
            "[OK] $BRANCH_CODE Ping: $latency ms | Jitter: $jitter ms | Loss: $loss%$(if ($down) { " | Down: $down Mbps | Up: $up Mbps" })"
        } else {
            "[WARN] $BRANCH_CODE Ping: $latency ms | Loss: $loss%"
        }
        Write-ProbeLog $summaryMsg $(if ($loss -eq 0) { "Green" } else { "Yellow" }) $isConsole

        # 3. Post real telemetry payload to Central Dashboard
        $payloadObj = @{
            branch_code = $BRANCH_CODE
            hostname    = $env:COMPUTERNAME
            latency_ms  = $latency
            ping_ms     = $latency
            jitter_ms   = $jitter
            packet_loss = $loss
            status      = if ($loss -lt 50) { "online" } else { "offline" }
            timestamp   = (Get-Date).ToString("o")
        }
        if ($null -ne $down) { $payloadObj.download_mbps = $down }
        if ($null -ne $up)   { $payloadObj.upload_mbps   = $up }
        $body = $payloadObj | ConvertTo-Json

        try {
            $reqHeaders = @{ "Content-Type" = "application/json" }
            if ($env:AGENT_AUTH_TOKEN) {
                $reqHeaders["Authorization"] = "Bearer $($env:AGENT_AUTH_TOKEN)"
            }
            Invoke-RestMethod -Uri $REPORT_URL -Method Post -Headers $reqHeaders -Body $body -TimeoutSec 5 | Out-Null
        } catch {
            Write-ProbeLog "[WARN] Telemetry upload skipped/retrying..." "DarkYellow" $isConsole
        }

        Start-Sleep -Seconds $INTERVAL_SEC
    }
} finally {
    try { $mutex.ReleaseMutex(); $mutex.Dispose() } catch {}
}
`;
}

export function buildSilentOneFileVbsLauncher(options: BranchPingScriptOptions): string {
  const branchCode = sanitizePsLiteral(options.branchCode || 'PHA-107');
  const branchName = sanitizePsLiteral(options.branchName || 'Branch');
  const psScript = buildBranchPingPowerShellScript({
    ...options,
    silentByDefault: true,
  });

  const vbLines = psScript
    .split(/\r?\n/)
    .map((line) => `ts.WriteLine "${line.replace(/"/g, '""')}"`)
    .join('\n');

  return `' ==============================================================================
' Al-Mujtama NOC — 1-File ZERO-WINDOW Silent Branch Monitor (${branchCode} - ${branchName})
' Double-click this SINGLE file: NO command box, NO PowerShell window ever opens!
' Optional: Place a copy in shell:startup to auto-run silently on every Windows login.
' ==============================================================================
Option Explicit

Dim fso, sh, appDir, psPath, psEscaped, ts
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

appDir = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\MujtamaNOC"
If Not fso.FolderExists(appDir) Then
    fso.CreateFolder(appDir)
End If

psPath = appDir & "\\branch-ping-${branchCode.toLowerCase()}.ps1"
Set ts = fso.CreateTextFile(psPath, True, False)
${vbLines}
ts.Close

psEscaped = Replace(psPath, "'", "''")
' Window mode 0 = SW_HIDE (completely invisible, zero flash)
sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""& ([scriptblock]::Create((Get-Content -LiteralPath '" & psEscaped & "' -Raw))) -SilentWorker""", 0, False
`;
}

export function buildBranchPingBatchScript(options: {
  branchCode: string;
  branchName: string;
  apiBaseUrl?: string;
}): string {
  const branchCode = sanitizePsLiteral(options.branchCode || 'PHA-107');
  const branchName = sanitizePsLiteral(options.branchName || 'Branch');
  const embeddedPs = buildBranchPingPowerShellScript({
    branchCode,
    branchName,
    apiBaseUrl: options.apiBaseUrl || 'https://your-domain.run.app',
    silentByDefault: false,
  });

  return `<# :
@echo off
setlocal
:: ==============================================================================
:: Al-Mujtama NOC Branch Probe Debug Console (${branchCode} - ${branchName})
:: Works both standalone (single-file) or alongside branch-ping-${branchCode.toLowerCase()}.ps1
:: ==============================================================================
title NOC Branch Probe - ${branchCode}
color 0A

echo ==============================================================================
echo [BRANCH PING AGENT] Starting Foreground Console Probe for ${branchCode}...
echo ==============================================================================
cd /d "%~dp0"

where powershell >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Windows PowerShell is required on this system.
    echo.
    pause
    exit /b 1
)

if exist "%~dp0branch-ping-${branchCode.toLowerCase()}.ps1" (
    set "PS_TARGET=%~dp0branch-ping-${branchCode.toLowerCase()}.ps1"
) else if exist "%~dp0branch-ping.ps1" (
    set "PS_TARGET=%~dp0branch-ping.ps1"
) else (
    set "PS_TARGET=%~f0"
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((Get-Content -LiteralPath $env:PS_TARGET -Raw))) -Foreground"
if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ALERT] Probe terminated with code %errorlevel%.
)

echo.
pause
exit /b %errorlevel%
: #>

${embeddedPs}`;
}
