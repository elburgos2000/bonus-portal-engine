@echo off
title BonusEngine - Sistema Web de Modelos y Bonos Kestrel Telecom
color 0A

echo ======================================================================
echo          PayoutHub NC - Kestrel Telecom PERFORMANCE BONUS SYSTEM
echo       Motor Web de Modelos, Metricas y Liquidacion en Vivo
echo ======================================================================
echo.

set PYTHON_PATH=C:\Users\YOUR_USER\.gemini\antigravity\scratch\.venv\Scripts\python.exe

if not exist "%PYTHON_PATH%" (
    echo [ERROR] No se encontro el interprete portable de Python en:
    echo %PYTHON_PATH%
    pause
    exit /b 1
)

echo [INFO] Iniciando servidor web local portable en http://localhost:8000 ...
cd /d "%~dp0\webapp"

start "" http://localhost:8000

"%PYTHON_PATH%" -m uvicorn app:app --host 127.0.0.1 --port 8000

pause
