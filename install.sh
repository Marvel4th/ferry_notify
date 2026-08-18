#!/bin/sh
# ferry installer — Linux / macOS
#
#   curl -fsSL https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.sh | sh
#
# script นี้ทำแค่ 3 อย่าง: โหลดไฟล์ → ตรวจ SHA256 → เรียก ferry install
# งานจริงทั้งหมด (วางไฟล์, PATH, ซ่อม hook) อยู่ในตัว binary
#
# ไม่ต้องใช้ sudo — เขียนลง $HOME เท่านั้น

set -eu

REPO="Marvel4th/ferry_notify"
VERSION="${FERRY_VERSION:-latest}"
DRY_RUN="${FERRY_DRY_RUN:-0}"
SKIP_CHECKSUM="${FERRY_SKIP_CHECKSUM:-0}"

say()  { printf '%s\n' "$1"; }
ok()   { printf '  + %s\n' "$1"; }
warn() { printf '  ! %s\n' "$1"; }
die()  { printf '  x %s\n' "$1" >&2; exit 1; }

say ''
say '  ferry installer'
say ''

# --- 1) ดูว่าเครื่องนี้เป็นอะไร ---

os="$(uname -s)"
machine="$(uname -m)"

case "$os" in
  Linux)  os_tag="linux" ;;
  Darwin) os_tag="darwin" ;;
  *) die "ยังไม่รองรับ $os — ติดตั้งด้วยมือจาก https://github.com/$REPO/releases" ;;
esac

case "$machine" in
  x86_64|amd64)  arch_tag="x64" ;;
  arm64|aarch64) arch_tag="arm64" ;;
  *) die "ยังไม่รองรับสถาปัตยกรรม $machine" ;;
esac

# ตอนนี้ build ไว้แค่ linux-x64 กับ darwin-arm64
if [ "$os_tag" = "linux" ] && [ "$arch_tag" = "arm64" ]; then
  die "ยังไม่มีไฟล์สำหรับ linux-arm64 — build เองด้วย bun run build"
fi
if [ "$os_tag" = "darwin" ] && [ "$arch_tag" = "x64" ]; then
  warn "ยังไม่มีไฟล์สำหรับ macOS Intel — ใช้ตัว arm64 ผ่าน Rosetta"
  arch_tag="arm64"
fi

ASSET="ferry-${os_tag}-${arch_tag}"

if [ "$VERSION" = "latest" ]; then
  BASE="https://github.com/$REPO/releases/latest/download"
else
  BASE="https://github.com/$REPO/releases/download/$VERSION"
fi

say "  จะทำสิ่งนี้:"
say "    1. โหลด $ASSET จาก $REPO ($VERSION)"
say "    2. ตรวจ SHA256 กับ SHA256SUMS.txt ของ release เดียวกัน"
say "    3. เรียก ferry install — วางไฟล์ที่ ~/.local/bin แล้วเพิ่มเข้า PATH"
say "    ไม่ต้องใช้ sudo และไม่แตะอะไรนอก \$HOME"
say ''

[ "$DRY_RUN" = "1" ] && { warn "FERRY_DRY_RUN=1 — จบตรงนี้ ไม่ได้ทำอะไรจริง"; exit 0; }

command -v curl >/dev/null 2>&1 || die "ต้องมี curl ก่อน"

# --- 2) โหลดลง temp ---

TMPDIR_FERRY="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_FERRY"' EXIT
TMPBIN="$TMPDIR_FERRY/ferry"

say "  โหลด $ASSET ..."
curl -fsSL -o "$TMPBIN" "$BASE/$ASSET" || die "โหลดไม่สำเร็จ — เช็คว่ามี release อยู่จริงมั้ย"
chmod +x "$TMPBIN"
ok "โหลดแล้ว ($(du -h "$TMPBIN" | cut -f1))"

# --- 3) ตรวจ SHA256 ---

if [ "$SKIP_CHECKSUM" = "1" ]; then
  warn "ข้าม SHA256 ตามที่สั่ง"
else
  SUMS="$TMPDIR_FERRY/SHA256SUMS.txt"
  if ! curl -fsSL -o "$SUMS" "$BASE/SHA256SUMS.txt" 2>/dev/null; then
    say '  x ไม่พบ SHA256SUMS.txt ใน release นี้' >&2
    die "ตรวจความถูกต้องของไฟล์ไม่ได้ — ถ้ายืนยันให้ตั้ง FERRY_SKIP_CHECKSUM=1"
  fi

  expected="$(grep -F "$ASSET" "$SUMS" | head -1 | awk '{print $1}' | tr 'A-Z' 'a-z')"
  [ -n "$expected" ] || die "ไม่มีบรรทัดของ $ASSET ใน SHA256SUMS.txt"

  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$TMPBIN" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$TMPBIN" | awk '{print $1}')"
  else
    die "ไม่มี sha256sum หรือ shasum ให้ใช้ — ตั้ง FERRY_SKIP_CHECKSUM=1 ถ้ายืนยัน"
  fi

  if [ "$expected" != "$actual" ]; then
    say '  x SHA256 ไม่ตรง — ไฟล์อาจโหลดไม่ครบหรือถูกแก้ระหว่างทาง' >&2
    say "    ควรได้  $expected" >&2
    say "    ได้จริง $actual" >&2
    exit 1
  fi
  ok "SHA256 ตรง"
fi

# --- 4) ให้ตัว binary ติดตั้งตัวเอง ---

say ''
"$TMPBIN" install
