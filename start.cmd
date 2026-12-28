@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
    echo Please run setup.cmd first. See README.md for requirements.
    pause
    exit /b 1
)
start "" /b "%~dp0.venv\Scripts\pythonw.exe" -B -X utf8 "%~dp0studio\launch.pyw"
endlocal
