@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto :failed
)
".venv\Scripts\python.exe" -m pip install -r agent\requirements.txt
if errorlevel 1 goto :failed
".venv\Scripts\python.exe" agent\agent.py %*
pause
exit /b
:failed
echo Install Python 3.12 with the Windows py launcher and check package access.
pause
exit /b 1
