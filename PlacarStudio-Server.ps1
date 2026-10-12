$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BundledNode = Join-Path $Root "runtime\node.exe"
$Server = Join-Path $Root "server.js"

if (Test-Path $BundledNode) { $Node = $BundledNode }
else { $Node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source }

if (-not $Node) {
    Write-Host "Runtime nao encontrado. Extraia novamente o ZIP completo." -ForegroundColor Red
    Read-Host "Pressione Enter para fechar"
    exit 1
}

Set-Location $Root
& $Node $Server
