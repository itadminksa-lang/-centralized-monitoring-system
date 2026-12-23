@echo off
setlocal enabledelayedexpansion

:: ============================================================================
:: Centralized Printer Monitoring — 1-Click Agent for IT Backup PC
:: Customer: 343 | Branch: 01 (IT Branch)
:: ============================================================================

title Centralized Printer Monitoring Agent - IT Backup PC
color 0B

echo.
echo  ==================================================================
echo   CENTRALIZED PRINTER MONITORING AGENT (IT BACKUP WORKSTATION)
echo  ==================================================================
echo.
echo   Branch: 01 (IT Riyadh HQ)
echo   Customer: 343 (Qasim)
echo   Target: Auto-detecting connected BIXOLON ^& Zebra USB/Network Printers
echo.

cd /d "%~dp0"

:: Step 1: Check Python installation (check both 'python' and 'py')
set PYTHON_CMD=
python --version >nul 2>&1
if %errorlevel% equ 0 (
    set PYTHON_CMD=python
) else (
    py --version >nul 2>&1
    if %errorlevel% equ 0 (
        set PYTHON_CMD=py
    )
)

if "%PYTHON_CMD%"=="" (
    color 0C
    echo [ERROR] Python is not installed or not in system PATH!
    echo Please install Python 3.10+ from python.org and check "Add python.exe to PATH".
    echo.
    pause
    exit /b 1
)

echo [OK] Using Python: %PYTHON_CMD%

:: Step 2: Prompt for Control Plane URL if .env does not exist
if not exist ".env" (
    set "TARGET_API_URL=%API_BASE_URL%"
    if "!TARGET_API_URL!"=="" (
        set /p TARGET_API_URL="Enter Control Plane URL (e.g. https://your-hub-domain.run.app): "
    )
    if "!TARGET_API_URL!"=="" (
        color 0C
        echo [ERROR] Control Plane URL is required to generate .env!
        pause
        exit /b 1
    )

    echo [INFO] Generating .env file for IT Backup PC...
    (
        echo # Al-Mujtama IT Operations Hub 360 - Monitoring Agent Configuration
        echo AGENT_VERSION=1.0.0
        echo AGENT_LOG_LEVEL=INFO
        echo AGENT_POLL_INTERVAL_SECONDS=10
        echo AGENT_DISCOVERY_INTERVAL_SECONDS=30
        echo AGENT_HEARTBEAT_INTERVAL_SECONDS=20
        echo.
        echo # Tenant and Site
        echo CUSTOMER_CODE=343
        echo BRANCH_CODE=01
        echo.
        echo # Control Plane API
        echo API_BASE_URL=!TARGET_API_URL!
        echo # Optional: set only if AGENT_AUTH_TOKEN is enabled on the Control Plane server
        echo AGENT_AUTH_TOKEN=
        echo.
        echo HP_SNMP_ENABLED=false
    ) > .env
    echo [SUCCESS] .env configured successfully.
)

:: Step 3: Install required dependencies if missing
echo [INFO] Checking dependencies (requests, python-dotenv, pywin32, wmi)...
%PYTHON_CMD% -c "import dotenv, requests" >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Installing dependencies from requirements.txt...
    %PYTHON_CMD% -m pip install -r requirements.txt
    if !errorlevel! neq 0 (
        color 0C
        echo [ERROR] Failed to install agent requirements. Verify Python/pip and internet connectivity.
        pause
        exit /b 1
    )
)

:: Step 4: Run pre-flight check
echo.
echo [INFO] Performing pre-flight hardware scan...
%PYTHON_CMD% -m src.main --check
if %errorlevel% neq 0 (
    color 0E
    echo [WARNING] Pre-flight check reported issues. Review output above before continuing.
)

echo.
echo ==================================================================
echo [INFO] Starting Live Background Monitoring Loop...
echo [INFO] Connect your BIXOLON or Zebra USB cable now.
echo [INFO] Press Ctrl+C anytime to stop.
echo ==================================================================
echo.

%PYTHON_CMD% -m src.main

if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ALERT] Agent process exited with code %errorlevel%.
)

pause

