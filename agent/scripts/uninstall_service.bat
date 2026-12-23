@echo off
setlocal enabledelayedexpansion
REM Centralized Printer Monitoring Agent — Windows Service Removal Script
REM Must be run as Administrator in elevated Command Prompt / PowerShell.

echo =========================================================================
echo Centralized Printer Monitoring Agent - Windows Service Removal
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

REM 3. Set PYTHONPATH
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

cd /d "%PROJECT_ROOT%"
echo [INFO] Stopping Windows Service 'CentralizedPrinterMonitoringAgent'...
"!PYTHON_CMD!" -m agent.src.main service stop

echo [INFO] Removing Windows Service 'CentralizedPrinterMonitoringAgent'...
"!PYTHON_CMD!" -m agent.src.main service remove

if %errorLevel% equ 0 (
    echo =========================================================================
    echo [SUCCESS] Windows Service stopped and uninstalled successfully.
    echo =========================================================================
) else (
    echo [ERROR] Removal failed.
    pause
    exit /b 1
)
