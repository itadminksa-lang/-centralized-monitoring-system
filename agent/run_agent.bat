@echo off
setlocal enabledelayedexpansion

:: ============================================================================
:: Centralized Printer Monitoring Agent Runner
:: Designed for Windows 10, 11, and Windows Server
:: ============================================================================

title Centralized Printer Monitoring Agent
color 0B

echo.
echo ==================================================================
echo   CENTRALIZED PRINTER MONITORING AGENT
echo ==================================================================
echo.

cd /d "%~dp0"

:: 1. Check Python installation (check both 'python' and 'py')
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
    echo.
    echo Masla: Aapke computer par Python install nahi hai ya PATH mein add nahi hai.
    echo Hal:
    echo  1. https://www.python.org/downloads/ par jayein aur Python 3.10+ download karein.
    echo  2. Setup chalate waqt "Add python.exe to PATH" checkbox ko lazmi TICK karein!
    echo.
    pause
    exit /b 1
)

echo [OK] Using Python: %PYTHON_CMD%
%PYTHON_CMD% --version

:: 2. Auto-install required lightweight packages if missing
echo.
echo [1/3] Checking dependencies (requests, python-dotenv)...
%PYTHON_CMD% -c "import dotenv, requests" >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Installing required libraries (requests, python-dotenv)...
    %PYTHON_CMD% -m pip install requests python-dotenv
    if %errorlevel% neq 0 (
        color 0C
        echo [ERROR] Failed to install dependencies via pip.
        echo Please ensure you have internet access and run: pip install requests python-dotenv
        echo.
        pause
        exit /b 1
    )
)
echo [OK] Dependencies are ready.

:: 3. Check for .env file
if not exist ".env" (
    color 0E
    echo [WARNING] .env file not found in current folder!
    echo Please make sure .env is placed inside this folder with your CUSTOMER_CODE and BRANCH_CODE.
    echo.
    pause
    exit /b 1
)

echo.
echo [2/3] Validating configuration and site association...
%PYTHON_CMD% -c "from src.config import load_config_from_env; c = load_config_from_env(); print(f'Customer: {c.customer_code} | Branch: {c.branch_code} | URL: {c.control_plane_url}')"
if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ERROR] .env file configuration failed!
    echo Check that CUSTOMER_CODE, BRANCH_CODE, and API_BASE_URL are set correctly.
    echo.
    pause
    exit /b 1
)

:: 4. Start Monitoring Loop
echo.
echo ==================================================================
echo [3/3] Starting Background Agent (Zebra, BIXOLON, HP USB/LAN)...
echo Press Ctrl+C anytime to stop.
echo ==================================================================
echo.

%PYTHON_CMD% -m src.main

:: Keep window open if the python script exits or crashes
if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ALERT] Agent exited with exit code %errorlevel%.
)

echo.
echo Agent stopped. Window kept open so you can read any logs.
pause
