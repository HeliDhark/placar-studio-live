@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0PlacarStudio-Firewall.ps1"
if errorlevel 1 (
  echo.
  echo Nao foi possivel liberar o acesso remoto.
  echo Verifique a mensagem acima e tente novamente.
  pause
  exit /b 1
)
echo.
echo Acesso remoto liberado no Firewall do Windows.
echo Agora ative "Permitir alimentadores pela rede" na guia Remoto.
pause
