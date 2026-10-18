@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" (
  for /f "delims=" %%N in ('where node.exe 2^>nul') do if not defined NODE_ENCONTRADO set "NODE_ENCONTRADO=%%N"
  if defined NODE_ENCONTRADO set "NODE_EXE=%NODE_ENCONTRADO%"
)

if not exist "%NODE_EXE%" (
  echo.
  echo ERRO: o runtime do Placar Studio Live nao foi encontrado.
  echo Extraia novamente o ZIP completo e tente de novo.
  echo.
  pause
  exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$pidFile = Join-Path (Get-Location) 'data\server.pid'; if (Test-Path $pidFile) { $serverPid = 0; if ([int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$serverPid)) { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $serverPid) -ErrorAction SilentlyContinue; $expected = (Join-Path (Get-Location) 'server.js').ToLowerInvariant(); if ($p -and $p.CommandLine.ToLowerInvariant().Contains($expected)) { Start-Process 'http://127.0.0.1:4567/control.html'; exit 0 } } }; exit 1"
if %errorlevel%==0 exit /b 0

set "NO_OPEN=1"
start "Placar Studio Live 1.0.40" /min "%NODE_EXE%" "%~dp0server.js"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ok = $false; 1..20 | ForEach-Object { if (-not $ok) { try { $r = Invoke-WebRequest 'http://127.0.0.1:4567/api/state' -UseBasicParsing -TimeoutSec 1; $ok = $r.StatusCode -eq 200 } catch { Start-Sleep -Milliseconds 150 } } }; if ($ok) { Start-Process 'http://127.0.0.1:4567/control.html'; exit 0 } else { exit 1 }"
if not %errorlevel%==0 (
  echo.
  echo Nao foi possivel iniciar o Placar Studio Live na porta 4567.
  echo Verifique se outro programa esta usando a porta e tente novamente.
  echo.
  pause
  exit /b 1
)
endlocal
