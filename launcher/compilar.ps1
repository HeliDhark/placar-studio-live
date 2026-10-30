# Compila o "Placar Studio Live.exe" com o compilador C# que já vem no Windows (.NET Framework 4), sem baixar nada.
# Desenha o ícone (quadrado azul "PS") e, com -Atalho, cria o atalho na área de trabalho.
param([Parameter(Mandatory = $true)][string]$Saida, [switch]$Atalho)
$ErrorActionPreference = 'Stop'
$pasta = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { Write-Host 'Compilador do .NET Framework 4 nao encontrado.'; exit 1 }

# Ícone: PNG 256 px dentro de um .ico (formato aceito desde o Windows Vista).
Add-Type -AssemblyName System.Drawing
$tamanho = 256
$imagem = New-Object System.Drawing.Bitmap $tamanho, $tamanho
$g = [System.Drawing.Graphics]::FromImage($imagem)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAliasGridFit'
$caminho = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 56
$caminho.AddArc(0, 0, $r, $r, 180, 90); $caminho.AddArc($tamanho - $r, 0, $r, $r, 270, 90)
$caminho.AddArc($tamanho - $r, $tamanho - $r, $r, $r, 0, 90); $caminho.AddArc(0, $tamanho - $r, $r, $r, 90, 90)
$caminho.CloseFigure()
$g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(76, 141, 255))), $caminho)
$fonte = New-Object System.Drawing.Font 'Segoe UI', 108, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$formato = New-Object System.Drawing.StringFormat
$formato.Alignment = 'Center'; $formato.LineAlignment = 'Center'
$g.DrawString('PS', $fonte, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, 4, $tamanho, $tamanho), $formato)
$g.Dispose()
$png = New-Object System.IO.MemoryStream
$imagem.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bytes = $png.ToArray()
$ico = Join-Path ([System.IO.Path]::GetTempPath()) ('placar-icone-' + [guid]::NewGuid() + '.ico')
$saidaIco = New-Object System.IO.BinaryWriter ([System.IO.File]::Create($ico))
$saidaIco.Write([uint16]0); $saidaIco.Write([uint16]1); $saidaIco.Write([uint16]1)
$saidaIco.Write([byte]0); $saidaIco.Write([byte]0); $saidaIco.Write([byte]0); $saidaIco.Write([byte]0)
$saidaIco.Write([uint16]1); $saidaIco.Write([uint16]32); $saidaIco.Write([uint32]$bytes.Length); $saidaIco.Write([uint32]22)
$saidaIco.Write($bytes)
$saidaIco.Close()

& $csc /nologo /target:winexe /optimize+ "/out:$Saida" "/win32icon:$ico" /r:System.Windows.Forms.dll /r:System.Drawing.dll (Join-Path $pasta 'PlacarStudio.cs')
$codigo = $LASTEXITCODE
Remove-Item $ico -Force -ErrorAction SilentlyContinue
if ($codigo -ne 0) { exit $codigo }

if ($Atalho) {
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Placar Studio Live.lnk'))
  $link.TargetPath = $Saida
  $link.WorkingDirectory = Split-Path -Parent $Saida
  $link.IconLocation = $Saida + ',0'
  $link.Save()
}
exit 0
