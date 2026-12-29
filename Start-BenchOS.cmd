@echo off
setlocal
cd /d "%~dp0"
where docker >nul 2>&1 || goto :docker
docker info >nul 2>&1 || goto :docker
if not exist .env (
  powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; function New-BenchValue { [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N') }; $lines=@(('ADMIN_PASSWORD='+(New-BenchValue)),('POSTGRES_PASSWORD='+(New-BenchValue)),('SIM_KEY='+(New-BenchValue))); [IO.File]::WriteAllLines((Join-Path (Get-Location) '.env'),$lines,[Text.Encoding]::ASCII)"
  if errorlevel 1 goto :failed
)
echo Starting BenchOS. The first build downloads Docker images and dependencies.
docker compose up --build -d --wait
if errorlevel 1 goto :failed
echo Open the demo or sign in as admin with the ADMIN_PASSWORD value in .env.
start "" "http://127.0.0.1:8080"
pause
exit /b 0
:docker
echo Install and start Docker Desktop with Linux containers, then run this file again.
:failed
pause
exit /b 1
