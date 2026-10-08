@echo off
chcp 65001 >nul
title Whisper STT Dataset Transcriber

echo ========================================================
echo   Whisper Speech-to-Text Transcriber (RTX GPU / CPU)
echo ========================================================
echo.

set SCRIPT_DIR=%~dp0
set VENV_PYTHON=%SCRIPT_DIR%.venv\Scripts\python.exe

if not exist "%VENV_PYTHON%" (
    echo [ERROR] Virtual environment python not found at:
    echo "%VENV_PYTHON%"
    echo Please make sure .venv exists.
    pause
    exit /b 1
)

echo Running transcription on:
echo   Folder : %SCRIPT_DIR%voices\dataset\wavs
echo   Output : %SCRIPT_DIR%voices\dataset\metadata.csv
echo.

"%VENV_PYTHON%" "%SCRIPT_DIR%scripts\transcribe_dataset.py" %*

echo.
pause
