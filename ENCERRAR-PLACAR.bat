@echo off
setlocal EnableExtensions
cd /d "%~dp0"

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$pidFile = Join-Path (Get-Location) 'data\server.pid'; if (-not (Test-Path $pidFile)) { Write-Host 'O Placar Studio Live ja esta encerrado.'; exit 0 }; $serverPid = 0; if (-not [int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$serverPid)) { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue; exit 0 }; $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $serverPid) -ErrorAction SilentlyContinue; $expected = (Join-Path (Get-Location) 'server.js').ToLowerInvariant(); if ($p -and $p.CommandLine.ToLowerInvariant().Contains($expected)) { try { Invoke-WebRequest 'http://127.0.0.1:4567/api/remote-panel/stop' -Method Post -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Sleep -Milliseconds 500 } catch {}; Stop-Process -Id $serverPid -Force -ErrorAction Stop; Write-Host 'Placar Studio Live encerrado.' }; Remove-Item $pidFile -Force -ErrorAction SilentlyContinue"

endlocal
