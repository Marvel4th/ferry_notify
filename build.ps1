# build.ps1 — compile ferry เป็น binary
#
#   .\build.ps1              คอมไพล์สำหรับเครื่องนี้ แล้ววางทับตัวที่อยู่ใน PATH
#   .\build.ps1 -All         คอมไพล์ทั้ง 3 platform ลง dist\ สำหรับ GitHub Release
#
# Phase 1 ไม่มี daemon จึงทับไฟล์ .exe ได้ตรง ๆ ทุกครั้ง
# (Windows เขียนทับ exe ที่กำลังรันไม่ได้ — เป็นปัญหาของเฟสหลังที่มี daemon)

param(
  [switch]$All,
  [switch]$NoInstall
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  Write-Error "ไม่พบ bun ใน PATH — ติดตั้งจาก https://bun.sh ก่อน"
}

New-Item -ItemType Directory -Force dist | Out-Null

if ($All) {
  Write-Host "==> คอมไพล์ 3 platform สำหรับ release" -ForegroundColor Cyan
  bun run build:win
  if ($?) { bun run build:linux }
  if ($?) { bun run build:mac }

  Write-Host "`n==> คำนวณ checksum" -ForegroundColor Cyan
  $lines = Get-ChildItem dist -File | Where-Object { $_.Name -notlike "*.txt" } | ForEach-Object {
    $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    "$h  $($_.Name)"
  }
  $lines | Out-File -FilePath dist\SHA256SUMS.txt -Encoding utf8
  $lines | ForEach-Object { Write-Host "    $_" }

  Write-Host "`nขึ้น GitHub Release ด้วย:" -ForegroundColor Yellow
  Write-Host "    gh release create v1.0.0 dist\* --notes-file CHANGELOG.md"
  exit 0
}

Write-Host "==> คอมไพล์สำหรับเครื่องนี้" -ForegroundColor Cyan
bun run build
if (-not $?) { Write-Error "คอมไพล์ไม่ผ่าน" }

$size = [math]::Round((Get-Item dist\ferry.exe).Length / 1MB, 1)
Write-Host "    dist\ferry.exe  ($size MB)"

if (-not $NoInstall) {
  $target = Join-Path $env:LOCALAPPDATA "Programs\ferry"
  New-Item -ItemType Directory -Force $target | Out-Null
  Copy-Item dist\ferry.exe (Join-Path $target "ferry.exe") -Force
  Write-Host "    วางไว้ที่ $target" -ForegroundColor Green

  $inPath = ($env:PATH -split ';') -contains $target
  if (-not $inPath) {
    Write-Host "`nโฟลเดอร์นี้ยังไม่อยู่ใน PATH — เพิ่มด้วย (ครั้งเดียวจบ):" -ForegroundColor Yellow
    Write-Host "    [Environment]::SetEnvironmentVariable('PATH', `"`$env:PATH;$target`", 'User')"
    Write-Host "  แล้วเปิด terminal ใหม่"
  }
}
