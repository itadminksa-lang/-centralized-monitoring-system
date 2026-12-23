@echo off
setlocal enabledelayedexpansion
REM Centralized Printer Monitoring Agent — Windows Service Installation Script
REM Must be run as Administrator in elevated Command Prompt / PowerShell.

echo =========================================================================
echo Centralized Printer Monitoring Agent - Windows Service Installation
echo =========================================================================

REM 1. Check for administrative privileges
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [ERROR] This script requires Administrator privileges.
    echo Please right-click and select "Run as Administrator".
    pause
    exit /b 1
)

REM 2. Determine project root and agent directory relative to script
set "SCRIPT_DIR=%~dp0"
pushd "%SCRIPT_DIR%.."
set "AGENT_DIR=%CD%"
pushd "%AGENT_DIR%\.."
set "PROJECT_ROOT=%CD%"
popd
popd

REM 3. Set PYTHONPATH to include project root so agent package is always importable
set "PYTHONPATH=%PROJECT_ROOT%;%AGENT_DIR%;%PYTHONPATH%"

REM 4. Detect intended Python interpreter
set "PYTHON_CMD="
if defined PYTHON_EXE if exist "%PYTHON_EXE%" (
    set "PYTHON_CMD=%PYTHON_EXE%"
)
if not defined PYTHON_CMD if defined VIRTUAL_ENV if exist "%VIRTUAL_ENV%\Scripts\python.exe" (
    set "PYTHON_CMD=%VIRTUAL_ENV%\Scripts\python.exe"
)
if not defined PYTHON_CMD if exist "%AGENT_DIR%\venv\Scripts\python.exe" (
    set "PYTHON_CMD=%AGENT_DIR%\venv\Scripts\python.exe"
)
if not defined PYTHON_CMD if exist "%PROJECT_ROOT%\venv\Scripts\python.exe" (
    set "PYTHON_CMD=%PROJECT_ROOT%\venv\Scripts\python.exe"
)
if not defined PYTHON_CMD (
    for /f "delims=" %%I in ('where python.exe 2^>nul') do (
        if not defined PYTHON_CMD set "PYTHON_CMD=%%I"
    )
)
if not defined PYTHON_CMD (
    set "PYTHON_CMD=python"
)

echo [INFO] Target Python interpreter: !PYTHON_CMD!

REM 5. Verify pywin32 availability in the target environment
"!PYTHON_CMD!" -c "import win32service, win32serviceutil" >nul 2>&1
if %errorLevel% neq 0 (
    echo [WARNING] pywin32 is not installed in the target Python environment.
    echo [INFO] Installing required dependencies from %AGENT_DIR%\requirements.txt...
    "!PYTHON_CMD!" -m pip install -r "%AGENT_DIR%\requirements.txt"
    if !errorLevel% neq 0 (
        echo [ERROR] Failed to install requirements. Please run:
        echo   "!PYTHON_CMD!" -m pip install -r "%AGENT_DIR%\requirements.txt"
        pause
        exit /b 1
    )
)

echo [INFO] Installing Windows Service 'CentralizedPrinterMonitoringAgent'...
cd /d "%PROJECT_ROOT%"
"!PYTHON_CMD!" -m agent.src.main service install --startup auto

if %errorLevel% equ 0 (
    echo [INFO] Starting Windows Service...
    "!PYTHON_CMD!" -m agent.src.main service start
    echo =========================================================================
    echo [SUCCESS] Windows Service installed and started successfully.
    echo =========================================================================
) else (
    echo [ERROR] Installation failed. Please check the logs in %%LOCALAPPDATA%%\CentralizedPrinterMonitoring\logs.
    pause
    exit /b 1
)
