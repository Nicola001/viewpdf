# Builds ViewPDF on Tauri: the shared page first (npm run build in the project root),
# then tauri/dist, then the Rust app and its NSIS installer.
#   .\compila.ps1          -> installer in dist-tauri\ViewPDF Tauri Setup <version>.exe
#   .\compila.ps1 -Prove   -> exe with the test hooks, no installer (never distribute it)
param([switch]$Prove)
# npm and cargo write progress on stderr: Windows PowerShell would take it for an
# error, so failures are read from the exit codes instead
$ErrorActionPreference = 'Continue'
$here = $PSScriptRoot
$root = Split-Path $here
# C: is nearly full on this PC: the Rust build goes to A: when it is there
if(-not $env:CARGO_TARGET_DIR -and (Test-Path 'A:\build')){
  $env:CARGO_TARGET_DIR = 'A:\build\viewpdf-target'
  New-Item -ItemType Directory -Force 'A:\build\tmp' | Out-Null
  $env:TMP = 'A:\build\tmp'; $env:TEMP = 'A:\build\tmp'
}
Push-Location $root
try { npm run build; if($LASTEXITCODE){ throw "npm run build non riuscito" } } finally { Pop-Location }
node "$here\prepara.js"; if($LASTEXITCODE){ throw "prepara.js non riuscito" }
Push-Location "$here\src-tauri"
try {
  if($Prove){ cargo tauri build --features prove --no-bundle } else { cargo tauri build }
  if($LASTEXITCODE){ throw "compilazione Tauri non riuscita" }
} finally { Pop-Location }
if(-not $Prove){
  $target = if($env:CARGO_TARGET_DIR){ $env:CARGO_TARGET_DIR } else { Join-Path $here 'src-tauri\target' }
  $setup = Get-ChildItem (Join-Path $target 'release\bundle\nsis\*-setup.exe') | Sort-Object LastWriteTime | Select-Object -Last 1
  $ver = (Get-Content (Join-Path $here 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
  $out = Join-Path $root 'dist-tauri'
  New-Item -ItemType Directory -Force $out | Out-Null
  $dest = Join-Path $out "ViewPDF Tauri Setup $ver.exe"
  Copy-Item $setup.FullName $dest -Force
  "Installer: $dest"
}
