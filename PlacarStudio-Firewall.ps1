$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodeExe = Join-Path $projectRoot 'runtime\node.exe'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)

if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', ('"{0}"' -f $MyInvocation.MyCommand.Path)
  )
  exit $LASTEXITCODE
}

if (-not (Test-Path $nodeExe)) {
  throw "Runtime do Placar Studio nao encontrado: $nodeExe"
}

$rules = @(
  @{ Name = 'Placar Studio Live - Alimentadores'; Protocol = 'TCP'; Port = 4567 },
  @{ Name = 'Placar Studio Live - Descoberta'; Protocol = 'UDP'; Port = 4568 }
)

foreach ($rule in $rules) {
  Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule `
    -DisplayName $rule.Name `
    -Direction Inbound `
    -Action Allow `
    -Program $nodeExe `
    -Protocol $rule.Protocol `
    -LocalPort $rule.Port `
    -Profile Any | Out-Null
}
