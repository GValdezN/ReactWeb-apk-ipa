# Instala la CLI en Windows desde el paquete .tgz que está junto a este script (o el que indiques).
# Uso:  powershell -ExecutionPolicy Bypass -File install.ps1 [-Package ruta\al\paquete.tgz]
param([string]$Package)
$ErrorActionPreference = 'Stop'
if (-not $Package) {
  $found = Get-ChildItem -Path $PSScriptRoot, (Join-Path $PSScriptRoot '..\dist-packages') -Filter 'universal-mobile-cli-*.tgz' -ErrorAction SilentlyContinue | Select-Object -Last 1
  if ($found) { $Package = $found.FullName }
}
if (-not $Package -or -not (Test-Path $Package)) { throw 'No encuentro universal-mobile-cli-*.tgz. Indica la ruta con -Package.' }
$Package = (Resolve-Path $Package).Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Falta Node.js 22.12 o superior (24 si usarás Capacitor): https://nodejs.org' }
npm.cmd install -g $Package
if ($LASTEXITCODE -ne 0) { throw 'npm no pudo instalar el paquete.' }
mobile.cmd --version
