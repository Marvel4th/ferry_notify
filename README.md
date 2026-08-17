# ferry

แจ้งเตือนงาน **Claude Code** เข้า **Telegram** — สำหรับคนที่ไม่ได้นั่งอยู่หน้าจอตลอด และมีหลายโปรเจ็คเดินพร้อมกัน

```
⏸ [api]    Claude รอสิทธิ์อยู่
           Edit — src/login.ts
✓ [web]    Claude ทำงานเสร็จ
```

- **v1.0.0 — Phase 1: แจ้งเตือนขาออกเท่านั้น**
- ไม่มี daemon · ไม่มี process ค้างในเครื่อง · binary ไฟล์เดียว ไม่ต้องลง Node หรือ Bun
- ออกแบบครบทุกเฟสไว้ที่ [`COMMAND-DESIGN.md`](./COMMAND-DESIGN.md)

---

## ทำอะไรได้ / ยังทำไม่ได้

| ✅ ทำได้ | ❌ ยังทำไม่ได้ในเวอร์ชันนี้ |
|---|---|
| รู้ว่า Claude ติดอยู่ ตั้งแต่วินาทีที่มันติด | กด allow / deny จากมือถือ |
| รู้ว่างานเสร็จแล้ว | สั่งงานใหม่จากแชท |
| แยกออกว่าเป็นโปรเจ็คไหน (`[api]` / `[web]`) | ดูสถานะหรือหยุดงานจากมือถือ |
| ส่งข้อความเองจาก script ด้วย `ferry notify` | เห็น diff หรือผลลัพธ์ฉบับเต็มในแชท |
| ถอนออกสะอาด ไม่ทิ้งขยะไว้ใน Claude Code | |

> เวอร์ชันนี้ซื้อ **"การรู้"** ให้คุณ ไม่ใช่ **"การทำ"** — ได้ noti แล้วยังต้องกลับมาที่เครื่องเพื่อกด Allow
> ปุ่มอนุมัติจากมือถืออยู่ใน Phase 2

---

## ติดตั้ง

**โหลดด้วย `curl` หรือ `gh` ไม่ใช่ browser** — ไฟล์ที่ browser โหลดมาจะถูกติดป้ายว่ามาจากอินเทอร์เน็ต
แล้วเจอ SmartScreen (Windows) หรือ Gatekeeper บล็อก (macOS) ส่วน `curl` ไม่ติดป้ายให้

### Windows

```powershell
$dir = "$env:LOCALAPPDATA\Programs\ferry"
New-Item -ItemType Directory -Force $dir | Out-Null
curl.exe -L -o "$dir\ferry.exe" https://github.com/Marvel4th/ferry_notify/releases/latest/download/ferry-win32-x64.exe
[Environment]::SetEnvironmentVariable('PATH', "$env:PATH;$dir", 'User')
# เปิด terminal ใหม่ แล้ว
ferry --version
```

### Linux / macOS

```bash
mkdir -p ~/.local/bin
curl -L -o ~/.local/bin/ferry \
  https://github.com/Marvel4th/ferry_notify/releases/latest/download/ferry-linux-x64   # หรือ ferry-darwin-arm64
chmod +x ~/.local/bin/ferry
ferry --version
```

### build เอง

```bash
bun install
bun run build          # dist/ferry.exe สำหรับเครื่องนี้
bun run build:all      # ทั้ง 3 platform ลง dist/
```

บน Windows ใช้ `.\build.ps1` ได้ — คอมไพล์แล้ววางทับตัวที่อยู่ใน PATH ให้เลย

---

## ตั้งค่าครั้งเดียว ~8 นาที

### 1 — สร้างบอทที่ @BotFather

เปิด Telegram → หา `@BotFather` → ส่ง `/newbot` → ตั้งชื่อกับ username → เก็บ token มา

> เปิด **Two-Step Verification** ในบัญชี Telegram ของคุณด้วย — บัญชีนี้จะกลายเป็นทางเข้าหาข้อความทั้งหมดจากเครื่อง dev

### 2 — `ferry init`

```
$ ferry init

  ขั้นที่ 1/3 — ต่อกับบอท Telegram
  Bot token: ••••••••••••
  ✓ @somchai_dev_bot พร้อม

  โค้ด: 4821   (หมดอายุใน 5 นาที)
  ไปที่ @somchai_dev_bot ใน Telegram กด Start แล้วส่ง /link 4821
  รออยู่...
  ✓ ผูกกับ @somchai (telegram:123456789)
  ✓ ส่งข้อความทดสอบแล้ว — เช็คมือถือ

  ขั้นที่ 2/3 — ติดตั้ง hook เข้า Claude Code
  ✓ hook: Notification, Stop

  ขั้นที่ 3/3 — ตรวจความพร้อม
  ✓ พร้อมใช้งาน
```

**บอท Telegram ส่งข้อความหาคนที่ไม่เคยเปิดแชทกับมันไม่ได้** — คุณต้องกด Start ทักมันก่อนเสมอ
และ ferry ผูกด้วย **โค้ดสุ่ม** ไม่ผูก chat แรกที่ทักมา เพราะ username ของบอทเดาได้

### 3 — เปิด session Claude Code ใหม่

hook มีผลกับ session ที่เปิดหลังติดตั้งเท่านั้น

---

## คำสั่ง

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry init [--force]` | ตั้งค่าครั้งแรก · รันซ้ำได้ ไม่ทับของเดิม |
| `ferry doctor [--test] [--fix] [--offline]` | ตรวจทุกอย่าง · `--test` ยิงข้อความจริง · `--fix` ส่ง outbox ที่ค้าง |
| `ferry notify "<ข้อความ>"` | ส่งข้อความเข้าแชท (รับ stdin: `echo done \| ferry notify`) |
| `ferry hook install [--scope user\|project]` | ติดตั้ง hook — merge ไม่ทับ + สำรอง `.bak` |
| `ferry hook uninstall` | ถอนเฉพาะ hook ของ ferry |
| `ferry channel add telegram [--stdin]` | ต่อบอทใหม่ / เปลี่ยน token |
| `ferry channel list` | ดู channel + ปลายทาง (token ปิดบัง) |
| `ferry channel rm telegram` | ลบ token ออกจากเครื่อง |
| `ferry config list` | ดูค่าทั้งหมด |
| `ferry config set <key> <value>` | แก้ค่า |

flags ใช้ได้ทุกคำสั่ง: `--json` · `-q/--quiet` · `-y/--yes` · `--no-color` · `-h/--help` · `--version`

### ค่าที่ปรับได้

| key | default | ทำอะไร |
|---|---|---|
| `notify.maxMessageChars` | `3500` | ตัดข้อความที่ยาวเกิน (เพดาน Telegram คือ 4096) |
| `notify.prefixFromCwd` | `true` | ใส่ `[ชื่อ-repo]` นำหน้าทุกข้อความ |
| `notify.retries` | `2` | ลองส่งซ้ำกี่ครั้งก่อนเก็บลง outbox |

---

## ไฟล์บนเครื่อง

```
Windows: %APPDATA%\ferry\        Linux / macOS: ~/.config/ferry/
├── config.json      ตั้งค่า — ไม่มี secret, มี "version" สำหรับ migrate
├── secrets.json      bot token เท่านั้น — chmod 600 บน Linux/macOS
├── outbox.jsonl      ข้อความที่ส่งไม่ออก รอส่งพร้อมครั้งถัดไป
└── notify.log        หมุนเมื่อเกิน 10 MB เก็บ 5 ไฟล์
```

ตั้ง `FERRY_HOME` เพื่อย้ายที่เก็บได้ (สะดวกเวลาทดสอบ)

---

## เรื่องที่ควรรู้

**ส่งไม่สำเร็จแล้วไปไหน** — ไม่มี daemon จึงไม่มีใครส่งซ้ำให้ ferry จะลองซ้ำในตัวเอง
แล้วเก็บลง `outbox.jsonl` เพื่อส่งพร้อมข้อความครั้งถัดไป (ติดป้ายว่าส่งช้า)
`ferry doctor` บอกว่ามีของค้างกี่ชิ้น — เครื่องมือแจ้งเตือนที่ทำข้อความหายเงียบ ๆ แย่กว่าไม่มีเลย

**hook จะไม่ทำให้ session คุณพัง** — `notify --from-hook` คืน exit 0 เสมอ ไม่ว่าจะส่งได้หรือไม่
เน็ตหลุด token หมดอายุ หรือ ferry พังเอง ก็ไม่กระทบงานที่คุณกำลังทำ

**ปิดบัง secret ก่อนส่ง** — ferry มองหาอะไรที่หน้าตาเหมือน bot token, API key, JWT,
`KEY=value`, connection string ที่มีรหัสผ่าน แล้วปิดเป็น `••••` ก่อนส่งเข้าแชทและก่อนเขียน log
เพราะจุดรั่วอันดับหนึ่งคือ secret ที่หลุดมาใน output ของ Claude เอง

**เฟสนี้ไม่มีขาเข้าที่รันอะไรได้** — จึงไม่มีทางให้ใครสั่งงานเครื่องคุณผ่านบอทนี้
ความเสี่ยงเหลือแค่ "ใครถือ token อ่านข้อความที่คุณส่งเข้าบอทได้ + ส่งข้อความปลอมในนามบอทได้"

**ทุกอย่างที่ส่งเข้าแชทอยู่บนเซิร์ฟเวอร์ Telegram** — แชทกับบอทเป็น cloud chat ไม่ใช่ end-to-end encrypted

---

## ถอนออก — ลำดับสำคัญ

```bash
ferry hook uninstall       # ก่อนอื่นเสมอ
ferry channel rm telegram  # แล้ว revoke ที่ @BotFather ด้วย
# แล้วลบ binary กับโฟลเดอร์ข้อมูล
```

ลบ binary ทิ้งเฉย ๆ จะทำให้ **hook ค้างใน `settings.json`** แล้ว Claude Code จะเรียกคำสั่งที่ไม่มีอยู่ทุกครั้งที่ทำงานจบ

---

## อัปเดต

ไม่มี auto-update — เครื่องมือที่ถือ token และฝัง hook อยู่ใน Claude Code ไม่ควรเปลี่ยนตัวเองเงียบ ๆ
`ferry doctor` จะบอกถ้ามีเวอร์ชันใหม่บน GitHub Releases แล้วคุณทับไฟล์เอง

---

## ข้อจำกัดเรื่องการแจก

Anthropic ไม่อนุญาตให้เอา claude.ai login หรือโควต้าไปให้บุคคลที่สามใช้ผ่าน product ที่สร้างด้วย Agent SDK

ferry ออกแบบเป็น **one binary, one user, one machine** — แจกให้แต่ละคนรันบนเครื่องตัวเองด้วยบัญชี Claude Code ของตัวเอง
