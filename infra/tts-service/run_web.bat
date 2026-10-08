@echo off
chcp 65001 >nul
title Whisper STT Studio - Web Interface

echo ========================================================
echo   🎙️ Whisper STT Studio Web Interface
echo ========================================================
echo.

set SCRIPT_DIR=%~dp0
set VENV_PYTHON=%SCRIPT_DIR%.venv\Scripts\python.exe
set SM120_PYTHON=D:\AML\sm120-windows\Scripts\python.exe

if not exist "%VENV_PYTHON%" (
    echo [ERROR] Virtual environment python not found at:
    echo "%VENV_PYTHON%"
    echo Please make sure .venv exists.
    pause
    exit /b 1
)

echo Starting F5-TTS Thai Warm Engine on RTX 5060 Ti...
if exist "%SM120_PYTHON%" (
    start /min "F5-TTS Warm Engine" "%SM120_PYTHON%" "%SCRIPT_DIR%scripts\f5_service.py"
)

echo Starting STT Web Studio on http://127.0.0.1:8090/stt ...
echo Opening web browser...
start "" "http://127.0.0.1:8090/stt"

echo.
echo Press Ctrl+C in this terminal window to stop the server.
echo.

"%VENV_PYTHON%" -m uvicorn app.main:app --host 127.0.0.1 --port 8090 --reload

echo.
pause
