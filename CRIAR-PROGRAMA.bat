@echo off
setlocal
cd /d "%~dp0"
rem Gera o "Placar Studio Live.exe" (icone na bandeja, sem janela de cmd) e o atalho na area de trabalho.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\compilar.ps1" -Saida "%~dp0Placar Studio Live.exe" -Atalho
if errorlevel 1 (
  echo.
  echo Nao foi possivel criar o programa.
  pause
  exit /b 1
)
echo.
echo Pronto: use o atalho "Placar Studio Live" na area de trabalho.
pause
