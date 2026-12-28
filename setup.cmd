@echo off
setlocal
cd /d "%~dp0"
where ffmpeg.exe >nul 2>&1 || goto tools
where ffprobe.exe >nul 2>&1 || goto tools
if exist ".venv\Scripts\python.exe" goto packages
py -3.12 -m venv .venv 2>nul
if exist ".venv\Scripts\python.exe" goto packages
python -c "import sys; assert sys.version_info[:2] == (3,12)" || goto python
python -m venv .venv || goto failed
:packages
".venv\Scripts\python.exe" -X utf8 -m pip install -r requirements.txt || goto failed
".venv\Scripts\python.exe" -X utf8 -c "import cv2, tkinter, PIL, numpy, requests, onnxruntime, tokenizers;print('Video Workflow is ready. Double-click start.cmd.')" || goto failed
pause
exit /b 0
:tools
echo FFmpeg and FFprobe are required on PATH. See README.md.
goto failed
:python
echo Install Python 3.12 x64 with Tk first. See README.md.
:failed
echo Setup did not finish.
pause
exit /b 1
