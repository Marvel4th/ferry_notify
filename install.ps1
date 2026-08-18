<#
  ferry installer — Windows

    irm https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.ps1 | iex

  script นี้ทำแค่ 3 อย่าง: โหลดไฟล์ → ตรวจ SHA256 → เรียก ferry install
  งานจริงทั้งหมด (วางไฟล์, PATH, ซ่อม hook) อยู่ในตัว binary เพื่อไม่ให้ตรรกะ
  แตกเป็นสองภาษาแล้วเพี้ยนคนละทางเมื่อแก้ทีหลัง

  ไม่ต้องใช้สิทธิ์ admin — เขียนลง user-space เท่านั้น
#>

[CmdletBinding()]
param(
  [string]$Version = 'latest',
  [switch]$DryRun,
  [switch]$SkipChecksum
)

$ErrorActionPreference = 'Stop'
$repo = 'Marvel4th/ferry_notify'

function Say([string]$m, [string]$c = 'Gray') { Write-Host $m -ForegroundColor $c }

Say ''
Say '  ferry installer' Cyan
Say ''

# --- 1) ดูว่าเครื่องนี้เป็นอะไร ---

$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$asset = "ferry-win32-x64.exe"
if ($arch -eq 'arm64') {
  Say '  ! Windows ARM64 — ใช้ตัว x64 ผ่าน emulation' Yellow
}

$base = if ($Version -eq 'latest') {
  "https://github.com/$repo/releases/latest/download"
} else {
  "https://github.com/$repo/releases/download/$Version"
}

Say "  จะทำสิ่งนี้:"
Say "    1. โหลด $asset จาก $repo ($Version)"
Say "    2. ตรวจ SHA256 กับ SHA256SUMS.txt ของ release เดียวกัน"
Say "    3. เรียก ferry install — วางไฟล์ที่ %LOCALAPPDATA%\Programs\ferry แล้วเพิ่มเข้า PATH"
Say "    ไม่ต้องใช้สิทธิ์ admin และไม่แตะอะไรนอก user profile ของคุณ"
Say ''

if ($DryRun) { Say '  -DryRun — จบตรงนี้ ไม่ได้ทำอะไรจริง' Yellow; return }

# --- 2) โหลดลง temp ---

$tmpDir = Join-Path $env:TEMP "ferry-install-$([guid]::NewGuid().ToString('N').Substring(0,8))"
New-Item -ItemType Directory -Force $tmpDir | Out-Null
$tmpExe = Join-Path $tmpDir 'ferry.exe'

try {
  Say "  โหลด $asset ..."
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri "$base/$asset" -OutFile $tmpExe -UseBasicParsing
  $sizeMb = [math]::Round((Get-Item $tmpExe).Length / 1MB, 1)
  Say "  + โหลดแล้ว ($sizeMb MB)" Green

  # --- 3) ตรวจ SHA256 ---

  if ($SkipChecksum) {
    Say '  ! ข้ามการตรวจ SHA256 ตามที่สั่ง' Yellow
  } else {
    $sums = $null
    try {
      $sums = (Invoke-WebRequest -Uri "$base/SHA256SUMS.txt" -UseBasicParsing).Content
    } catch {
      Say '  x ไม่พบ SHA256SUMS.txt ใน release นี้' Red
      Say '    ตรวจความถูกต้องของไฟล์ไม่ได้ ถ้ายืนยันจะติดตั้งให้ใส่ -SkipChecksum' Red
      throw 'ยกเลิก — ไม่มี checksum ให้ตรวจ'
    }

    $line = ($sums -split "`n" | Where-Object { $_ -match [regex]::Escape($asset) } | Select-Object -First 1)
    if (-not $line) { throw "ไม่มีบรรทัดของ $asset ใน SHA256SUMS.txt" }

    $expected = ($line.Trim() -split '\s+')[0].ToLower()
    $actual = (Get-FileHash $tmpExe -Algorithm SHA256).Hash.ToLower()

    if ($expected -ne $actual) {
      Say '  x SHA256 ไม่ตรง — ไฟล์อาจโหลดไม่ครบหรือถูกแก้ระหว่างทาง' Red
      Say "    ควรได้  $expected" Red
      Say "    ได้จริง $actual" Red
      throw 'ยกเลิก — checksum ไม่ตรง'
    }
    Say '  + SHA256 ตรง' Green
  }

  # --- 4) ให้ตัว binary ติดตั้งตัวเอง ---

  Say ''
  & $tmpExe install
  if ($LASTEXITCODE -ne 0) { throw "ferry install ไม่สำเร็จ (exit $LASTEXITCODE)" }

} finally {
  Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
}
