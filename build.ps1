# build.ps1 — compile ferry
#
#   .\build.ps1              คอมไพล์สำหรับเครื่องนี้ แล้วให้มันติดตั้งตัวเอง
#   .\build.ps1 -NoInstall   คอมไพล์อย่างเดียว ไม่แตะ PATH
#   .\build.ps1 -All         คอมไพล์ทั้ง 3 platform + SHA256SUMS.txt สำหรับ release
#
# Phase 1 ไม่มี daemon จึงทับไฟล์ .exe ได้ตรง ๆ ทุกครั้ง
# (Windows เขียนทับ exe ที่กำลังรันไม่ได้ — เป็นปัญหาของเฟสหลังที่มี daemon)

param(
  [switch]$All,
  [switch]$NoInstall
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  Write-Error 'ไม่พบ bun ใน PATH — ติดตั้งจาก https://bun.sh ก่อน'
}

New-Item -ItemType Directory -Force dist | Out-Null

if ($All) {
  Write-Host '==> คอมไพล์ 3 platform สำหรับ release' -ForegroundColor Cyan
  bun run build:win
  if (-not $?) { Write-Error 'build:win ไม่ผ่าน' }
  bun run build:linux
  if (-not $?) { Write-Error 'build:linux ไม่ผ่าน' }
  bun run build:mac
  if (-not $?) { Write-Error 'build:mac ไม่ผ่าน' }

  Write-Host ''
  Write-Host '==> คำนวณ SHA256' -ForegroundColor Cyan

  # installer จะโหลดไฟล์นี้มาเทียบก่อนติดตั้ง — ต้องอยู่ใน release เดียวกันเสมอ
  $lines = Get-ChildItem dist -File |
    Where-Object { $_.Name -ne 'SHA256SUMS.txt' } |
    ForEach-Object {
      $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
      "$h  $($_.Name)"
    }
  $lines | Out-File -FilePath dist\SHA256SUMS.txt -Encoding utf8
  $lines | ForEach-Object { Write-Host "    $_" }

  Write-Host ''
  Write-Host 'ขึ้น GitHub Release ด้วย:' -ForegroundColor Yellow
  Write-Host '    gh release create v1.0.0 dist\* --notes-file CHANGELOG.md'
  Write-Host ''
  Write-Host 'อย่าลืม push install.ps1 กับ install.sh ขึ้น main ด้วย' -ForegroundColor Yellow
  Write-Host '(installer ถูกอ้างด้วย URL ที่ผูกกับ main ไม่ใช่ tag)'
  exit 0
}

Write-Host '==> คอมไพล์สำหรับเครื่องนี้' -ForegroundColor Cyan
bun run build
if (-not $?) { Write-Error 'คอมไพล์ไม่ผ่าน' }

$size = [math]::Round((Get-Item dist\ferry.exe).Length / 1MB, 1)
Write-Host "    dist\ferry.exe  ($size MB)"

if ($NoInstall) { exit 0 }

# ให้ตัว binary ติดตั้งตัวเอง — ตรรกะเรื่อง PATH กับการซ่อม hook อยู่ในนั้นที่เดียว
Write-Host ''
& .\dist\ferry.exe install
