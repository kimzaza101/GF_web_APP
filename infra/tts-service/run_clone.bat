@echo off
chcp 65001 >nul
title F5-TTS Thai Voice Cloning Studio

set SCRIPT_DIR=%~dp0
set SM120_PYTHON=D:\AML\sm120-windows\Scripts\python.exe

if not exist "%SM120_PYTHON%" (
    echo [ERROR] Python environment not found at:
    echo "%SM120_PYTHON%"
    pause
    exit /b 1
)

"%SM120_PYTHON%" "%SCRIPT_DIR%scripts\clone_voice.py" %*

pause
