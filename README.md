# ferry

แจ้งเตือนงาน **Claude Code** เข้า **Telegram** — สำหรับคนที่ไม่ได้นั่งอยู่หน้าจอตลอด และมีหลายโปรเจ็คเดินพร้อมกัน

```
⏸ [api]    Claude รอสิทธิ์อยู่
           Edit — src/login.ts
✓ [web]    Claude ทำงานเสร็จ
```

- **v1.0.0 — Phase 1: แจ้งเตือนขาออกเท่านั้น**
- binary ไฟล์เดียว ไม่ต้องลง Node ไม่ต้องลง Bun ไม่มี daemon ไม่มี process ค้างในเครื่อง
- ดีไซน์ทุกเฟสอยู่ที่ [`COMMAND-DESIGN.md`](./COMMAND-DESIGN.md)

## เริ่มเร็ว

```powershell
ferry init          # ขอ token → ผูกแชท → ติดตั้ง hook → ตรวจ
ferry doctor --test # ยิงข้อความทดสอบเข้ามือถือ
# แล้วเปิด session Claude Code ใหม่ — เท่านี้จบ
```

---

## สารบัญ

1. [ทำอะไรได้ / ยังทำไม่ได้](#ทำอะไรได้--ยังทำไม่ได้)
2. [ต้องมีอะไรก่อน](#ต้องมีอะไรก่อน)
3. [ติดตั้ง](#ติดตั้ง)
4. [ตั้งค่าครั้งแรก](#ตั้งค่าครั้งแรก)
5. [ตรวจว่าใช้งานได้จริง](#ตรวจว่าใช้งานได้จริง)
6. [ใช้งานประจำวัน](#ใช้งานประจำวัน)
7. [คำสั่งทั้งหมด](#คำสั่งทั้งหมด)
8. [แก้ปัญหา](#แก้ปัญหา)
9. [ไฟล์บนเครื่อง](#ไฟล์บนเครื่อง)
10. [ความปลอดภัย](#ความปลอดภัย)
11. [อัปเดตและถอนออก](#อัปเดตและถอนออก)

---

## ทำอะไรได้ / ยังทำไม่ได้

| ✅ ทำได้ | ❌ ยังทำไม่ได้ในเวอร์ชันนี้ |
|---|---|
| รู้ว่า Claude ติดอยู่ ตั้งแต่วินาทีที่มันติด | กด allow / deny จากมือถือ |
| รู้ว่างานเสร็จแล้ว | สั่งงานใหม่จากแชท |
| แยกออกว่าเป็นโปรเจ็คไหน (`[api]` / `[web]`) | ดูสถานะหรือหยุดงานจากมือถือ |
| ส่งข้อความเองจาก script ด้วย `ferry notify` | เห็น diff หรือผลลัพธ์ฉบับเต็มในแชท |
| ถอนออกสะอาด ไม่ทิ้งขยะไว้ใน Claude Code | |

> เวอร์ชันนี้ซื้อ **"การรู้"** ให้คุณ ไม่ใช่ **"การทำ"** — ได้แจ้งเตือนแล้วยังต้องกลับมาที่เครื่องเพื่อกด Allow
> ปุ่มอนุมัติจากมือถืออยู่ใน Phase 2

---

## ต้องมีอะไรก่อน

| ต้องมี | เช็คยังไง |
|---|---|
| **Claude Code** ติดตั้งและ login แล้ว | `claude --version` ต้องขึ้นเลขเวอร์ชัน |
| **บัญชี Telegram** บนมือถือ | — |
| Windows 10/11, Linux หรือ macOS | — |
| Bun — **เฉพาะกรณี build เอง** | `bun --version` · โหลดจาก [bun.sh](https://bun.sh) |

ไม่ต้องมี Node.js ไม่ต้องมี Docker ไม่ต้องเปิด port อะไร

---

## ติดตั้ง

**Windows** — PowerShell

```powershell
irm https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.ps1 | iex
```

**Linux / macOS**

```bash
curl -fsSL https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.sh | sh
```

installer จะโหลดไฟล์ตาม OS ของคุณ **ตรวจ SHA256 กับ `SHA256SUMS.txt` ของ release เดียวกัน**
แล้ววางไว้ที่ที่ควรอยู่พร้อมเพิ่มเข้า PATH ให้ — ไม่ต้องใช้สิทธิ์ admin และไม่แตะอะไรนอก user profile ของคุณ

เปิด terminal ใหม่แล้วตรวจ

```
ferry --version     # ต้องขึ้น: ferry 1.0.0
```

<details>
<summary><b>อยากดูก่อนว่า installer จะทำอะไร</b></summary>

```powershell
# Windows — โหลดมาอ่าน แล้วค่อยรัน
irm https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.ps1 -OutFile install.ps1
notepad install.ps1
.\install.ps1 -DryRun    # โชว์แผนโดยไม่ทำอะไรจริง
.\install.ps1
```

```bash
# Linux / macOS
curl -fsSL -O https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.sh
less install.sh
FERRY_DRY_RUN=1 sh install.sh   # โชว์แผนโดยไม่ทำอะไรจริง
sh install.sh
```

installer จะ **ปฏิเสธการติดตั้งถ้า SHA256 ไม่ตรง** หรือถ้าไม่มี `SHA256SUMS.txt` ใน release นั้น
(ข้ามได้ด้วย `-SkipChecksum` / `FERRY_SKIP_CHECKSUM=1` แต่ไม่แนะนำ)

</details>

<details>
<summary><b>ติดตั้งด้วยมือ ไม่รัน script</b></summary>

โหลดไฟล์ตาม platform จาก [releases](https://github.com/Marvel4th/ferry_notify/releases/latest)
แล้วให้ตัวมันติดตั้งตัวเอง — ขั้นตอน PATH กับการซ่อม hook อยู่ในคำสั่ง `ferry install` ทั้งหมด

```powershell
# Windows
curl.exe -L -o ferry.exe https://github.com/Marvel4th/ferry_notify/releases/latest/download/ferry-win32-x64.exe
.\ferry.exe install
```

```bash
# Linux / macOS
curl -fsSL -o ferry https://github.com/Marvel4th/ferry_notify/releases/latest/download/ferry-linux-x64
chmod +x ferry && ./ferry install
```

> **โหลดด้วย `curl` ไม่ใช่ browser** — ไฟล์ที่ browser โหลดมาจะถูกติดป้ายว่ามาจากอินเทอร์เน็ต
> แล้วเจอ SmartScreen เตือน (Windows) หรือ Gatekeeper บล็อก (macOS) ส่วน `curl` ไม่ติดป้ายให้

`ferry install` รับ `--dir <path>` เพื่อวางที่อื่น และ `--no-path` เพื่อไม่แตะ PATH

</details>

<details>
<summary><b>build จาก source</b></summary>

ต้องมี [Bun](https://bun.sh) ก่อน

```bash
git clone https://github.com/Marvel4th/ferry_notify.git
cd ferry_notify
bun install
```

```powershell
.\build.ps1          # Windows — compile แล้วติดตั้งให้เลย
.\build.ps1 -All     # ทั้ง 3 platform + SHA256SUMS.txt สำหรับทำ release
```

```bash
bun run build && ./dist/ferry.exe install   # Linux / macOS
```

ไฟล์ที่ได้ประมาณ **113 MB** เพราะฝัง runtime ของ Bun มาในตัว — ราคาของการไม่ต้องลง runtime อะไรเลย

</details>

> ⚠️ **ถ้าเคยรัน `hook install` ตอน dev** (ผ่าน `bun run src/index.ts`) hook จะชี้ไปที่ `bun.exe` กับไฟล์ source
> `ferry install` จะตรวจเจอแล้วชี้ path ใหม่ให้อัตโนมัติ — แต่ถ้าติดตั้งด้วยมือโดยไม่ผ่าน `ferry install` ต้อง `ferry hook install` ซ้ำเอง

---

## ตั้งค่าครั้งแรก

ใช้เวลาประมาณ 8 นาที ทำครั้งเดียวจบ

### ขั้นที่ 1 — สร้างบอทที่ @BotFather

บนมือถือ เปิด Telegram → ค้นหา **`@BotFather`** → กด Start แล้วทำตามนี้

| ส่งอะไร | BotFather ตอบ |
|---|---|
| `/newbot` | ถามชื่อบอทที่จะโชว์ |
| เช่น `Somchai Dev Alerts` | ถาม username ที่ต้องลงท้ายด้วย `bot` |
| เช่น `somchai_dev_bot` | ส่ง **token** กลับมา หน้าตาแบบ `8123456789:AAH...` |

**คัดลอก token เก็บไว้** และอย่าปิดแชท BotFather — วันที่ token หลุดต้องกลับมาที่นี่เพื่อ `/revoke`

> 🔑 **เปิด Two-Step Verification ในบัญชี Telegram ของคุณด้วย** (Settings → Privacy and Security)
> บัญชีนี้จะเป็นทางเข้าหาข้อความทั้งหมดจากเครื่อง dev ของคุณ ถ้าใครยึดบัญชีได้ด้วย SIM swap ก็เห็นหมด

### ขั้นที่ 2 — `ferry init`

```
$ ferry init

  ferry 1.0.0 — ตัวกลางระหว่าง Claude Code กับ Telegram
  Phase 1: แจ้งเตือนขาออกเท่านั้น — ไม่มี daemon ไม่มีปุ่มอนุมัติ
  ข้อมูลเก็บที่ C:\Users\you\AppData\Roaming\ferry

  ขั้นที่ 1/3 — ต่อกับบอท Telegram
  Bot token: ••••••••••••••••••••••
  ✓ @somchai_dev_bot พร้อม

  โค้ด: 4821   (หมดอายุใน 5 นาที)
  ไปที่ @somchai_dev_bot ใน Telegram กด Start แล้วส่ง /link 4821
  รออยู่...
```

**ตอนนี้หยิบมือถือ** — เปิด Telegram ค้นหาบอทของคุณ (`@somchai_dev_bot`) **กด Start** แล้วส่งข้อความ `/link 4821`

> บอท Telegram **ส่งข้อความหาคนที่ไม่เคยเปิดแชทกับมันไม่ได้** — คุณต้องทักมันก่อนเสมอ นี่เป็นกฎของ Telegram
> และ ferry ผูกด้วย **โค้ดสุ่ม** ไม่ผูก chat แรกที่ทักมา เพราะ username ของบอทเดาได้
> ถ้ามีคนอื่นทักบอทเข้ามาในจังหวะที่คุณผูก การแจ้งเตือนงานของคุณจะไปโผล่ที่เขาแทน

```
  ✓ ผูกกับ @somchai (telegram:123456789)
  ✓ ส่งข้อความทดสอบแล้ว — เช็คมือถือ

  ขั้นที่ 2/3 — ติดตั้ง hook เข้า Claude Code
  ติดตั้งเลย? [y/N] y
  ✓ สำรอง settings.json → settings.json.bak
  ✓ hook: Notification, Stop  ที่ C:\Users\you\.claude\settings.json
    hook ของคนอื่นในไฟล์นี้ 0 รายการ — ไม่ถูกแตะ

  ขั้นที่ 3/3 — ตรวจความพร้อม
  ✓ config      version 1/1
  ✓ claude CLI  2.1.233 (Claude Code)
  ✓ token       @somchai_dev_bot · ••••7f2a
  ✓ ปลายทาง     telegram:123456789 @somchai
  ✓ hook        Notification, Stop
  ✓ outbox      ว่าง
  ✓ เวอร์ชัน     1.0.0 ใหม่สุดแล้ว

  พร้อมใช้งาน
```

### ขั้นที่ 3 — เปิด session Claude Code ใหม่

hook มีผลกับ session ที่เปิด **หลัง** ติดตั้งเท่านั้น session ที่เปิดค้างอยู่จะยังไม่แจ้งเตือน

---

## ตรวจว่าใช้งานได้จริง

ทำ 2 ขั้นนี้ก่อนวางใจเดินออกจากโต๊ะ เพราะ **การแจ้งเตือนที่ส่งไม่ออก กับงานที่ยังไม่เสร็จ หน้าตาเหมือนกันเป๊ะจากฝั่งมือถือ**

**1. ทดสอบท่อส่ง**

```bash
ferry doctor --test
```

ต้องได้ `✓ ทดสอบส่ง  ส่งเข้าแชทได้ — เช็คมือถือ` และมือถือต้องเด้ง

**2. ทดสอบ hook จริง**

เปิด terminal ใหม่ เข้าโฟลเดอร์โปรเจ็คอะไรก็ได้ แล้วสั่งงาน Claude ให้แก้ไฟล์

```bash
cd D:\work\api
claude
> อ่านไฟล์ README.md แล้วสรุปให้ 3 บรรทัด
```

พอ Claude ทำเสร็จ มือถือต้องเด้งว่า `✓ [api] Claude ทำงานเสร็จ`
ถ้าระหว่างทางมันขอสิทธิ์อะไร จะได้ `⏸ [api] Claude รอคุณอยู่` ด้วย

---

## ใช้งานประจำวัน

หลังตั้งค่าแล้ว **ไม่มีคำสั่งอะไรให้พิมพ์อีก** — ferry ทำงานเองอยู่เบื้องหลัง Claude Code

ข้อความที่จะได้รับ ทั้งวันประมาณ 4–8 ข้อความ ไม่ใช่ 50

```
10:05  ⏸ [api]  Claude รอคุณอยู่
              Edit — src/login.ts
10:24  ✓ [api]  Claude ทำงานเสร็จ
11:40  ⏸ [web]  Claude รอคุณอยู่
              Bash — npm run build
11:52  ✓ [web]  Claude ทำงานเสร็จ
```

`[api]` กับ `[web]` มาจากชื่อ git repo ของโฟลเดอร์ที่คุณรัน Claude — เปิดหลาย session พร้อมกันก็แยกออก

### ส่งข้อความเองจาก script

```bash
ferry notify "deploy เสร็จแล้ว"
npm run build 2>&1 | tail -5 | ferry notify        # รับ stdin ได้
ferry notify --project deploy "ขึ้น production แล้ว"  # กำหนด prefix เอง
```

---

## คำสั่งทั้งหมด

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry init` | ตั้งค่าครั้งแรก · รันซ้ำได้ ไม่ทับของเดิม (`--force` = เริ่มใหม่ สำรอง `.bak`) |
| `ferry doctor` | ตรวจทุกอย่าง |
| `ferry doctor --test` | + ยิงข้อความจริงเข้าแชท |
| `ferry doctor --fix` | + ส่งข้อความที่ค้างใน outbox ออกเดี๋ยวนี้ |
| `ferry doctor --offline` | ตรวจโดยไม่แตะเน็ต |
| `ferry notify "<ข้อความ>"` | ส่งข้อความเข้าแชท (รับ stdin ได้) |
| `ferry hook install` | ติดตั้ง hook — merge ไม่ทับ + สำรอง `.bak` (`--scope project` = ลงเฉพาะโปรเจ็คนี้) |
| `ferry hook uninstall` | ถอนเฉพาะ hook ของ ferry ไม่แตะของคนอื่น |
| `ferry channel add telegram` | ต่อบอทใหม่ / เปลี่ยน token (`--stdin` รับ token ทาง pipe) |
| `ferry channel list` | ดู channel + ปลายทางที่ผูกไว้ (token ปิดบัง) |
| `ferry channel rm telegram` | ลบ token ออกจากเครื่อง |
| `ferry config list` | ดูค่าทั้งหมด |
| `ferry config set <key> <value>` | แก้ค่า |
| `ferry install` | วางตัวเองที่ที่ควรอยู่ + เพิ่มเข้า PATH + ซ่อม hook ที่ชี้ path เก่า |
| `ferry uninstall` | ตัดการเชื่อมต่อ → เคลียร์ข้อมูล → ถอนตัวเองออก ([รายละเอียด](#ถอนออก--คำสั่งเดียวจบ)) |

**flags ใช้ได้ทุกคำสั่ง** — `--json` · `-q/--quiet` · `-y/--yes` · `--no-color` · `-h/--help` · `--version`

### ค่าที่ปรับได้

| key | default | ทำอะไร |
|---|---|---|
| `notify.maxMessageChars` | `3500` | ตัดข้อความที่ยาวเกิน (เพดานของ Telegram คือ 4096) |
| `notify.prefixFromCwd` | `true` | ใส่ `[ชื่อ-repo]` นำหน้าทุกข้อความ |
| `notify.retries` | `2` | ลองส่งซ้ำกี่ครั้งก่อนเก็บลง outbox |

```bash
ferry config set notify.prefixFromCwd false
```

---

## แก้ปัญหา

**เริ่มจาก `ferry doctor` ทุกครั้ง** — มันบอกว่าพังตรงไหนและแก้ยังไง

| อาการ | สาเหตุที่พบบ่อย | แก้ |
|---|---|---|
| `ferry: command not found` | PATH ยังไม่มีโฟลเดอร์ที่วางไฟล์ หรือยังไม่เปิด terminal ใหม่ | ปิด terminal เปิดใหม่ · ถ้ายังไม่ได้ให้เพิ่ม PATH ตาม[ขั้นติดตั้ง](#ติดตั้ง) |
| **ไม่ได้รับข้อความเลยตอนใช้ Claude** | hook ยังไม่ติดตั้ง หรือ session เปิดก่อนติดตั้ง hook | `ferry doctor` ดูบรรทัด hook → `ferry hook install` → **เปิด session Claude ใหม่** |
| `init` ค้างที่ `รออยู่...` | ยังไม่ได้กด Start ที่บอท · ส่งโค้ดผิด · เกิน 5 นาที | กด Start ก่อนแล้วส่ง `/link <โค้ด>` ให้ตรง · หมดอายุแล้วรัน `ferry channel add telegram` ใหม่ |
| `token ใช้ไม่ได้ — Unauthorized` | token ผิด มีช่องว่างติดมา หรือถูก revoke แล้ว | ขอใหม่ที่ `@BotFather` (`/mybots` → API Token) แล้ว `ferry channel add telegram` |
| `Forbidden: bot was blocked by the user` | คุณบล็อกบอทไว้ หรือลบแชททิ้ง | เปิดแชทบอทแล้วกด Start ใหม่ |
| ข้อความมาช้า หรือมาเป็นชุดพร้อมป้าย `[ส่งช้า]` | ตอนนั้นเน็ตหลุด ข้อความไปรออยู่ใน outbox | ปกติ — จะตามมากับข้อความถัดไปเอง · สั่งส่งเดี๋ยวนี้ด้วย `ferry doctor --fix` |
| `doctor` บอก `มีข้อความค้างส่งไม่ออก N ชิ้น` | ส่งไม่สำเร็จซ้ำ ๆ | `ferry doctor --fix` · ถ้ายังไม่ออกให้เช็ค token กับเน็ต |
| **hook พังหลังย้าย/ลบโฟลเดอร์ source** | hook ชี้ไปที่ path เดิมที่ไม่มีแล้ว | รัน installer ซ้ำ — `ferry install` ตรวจเจอแล้วชี้ path ใหม่ให้เอง · หรือ `ferry hook install` ซ้ำจาก binary ตัวที่ใช้จริง |
| ได้ข้อความแต่ไม่มี `[ชื่อโปรเจ็ค]` | `notify.prefixFromCwd` ถูกปิด หรือโฟลเดอร์ไม่ใช่ git repo | `ferry config set notify.prefixFromCwd true` · ไม่ใช่ repo จะใช้ชื่อโฟลเดอร์แทน |
| Windows เตือน "Windows protected your PC" | ไฟล์ถูกติดป้ายว่าโหลดจากอินเทอร์เน็ต | More info → Run anyway · เลี่ยงได้ตั้งแต่ต้นด้วยการโหลดผ่าน `curl` |
| macOS ขึ้น "cannot be opened" | quarantine attribute | `xattr -d com.apple.quarantine ~/.local/bin/ferry` |
| ข้อความถูกตัดท้าย | ยาวเกิน `maxMessageChars` | ปกติ — ferry บอกจำนวนตัวอักษรจริงไว้ท้ายข้อความ ดูฉบับเต็มที่เครื่อง |
| อยากดู log ว่าเกิดอะไรขึ้น | — | เปิด `notify.log` ในโฟลเดอร์ข้อมูล ([ดูที่อยู่](#ไฟล์บนเครื่อง)) — เป็น JSON บรรทัดละรายการ |

### ทดสอบแยกส่วนเพื่อหาว่าพังตรงไหน

```bash
ferry doctor --test                 # 1) ท่อ ferry → Telegram ใช้ได้มั้ย
ferry notify "ทดสอบ"                 # 2) คำสั่ง notify ใช้ได้มั้ย
ferry doctor                        # 3) hook ติดตั้งถูกที่มั้ย
```

ถ้า 1 กับ 2 ผ่านแต่ยังไม่ได้แจ้งเตือนตอนใช้ Claude → ปัญหาอยู่ที่ hook ไม่ใช่ที่การส่ง

---

## ไฟล์บนเครื่อง

```
Windows: %APPDATA%\ferry\        Linux / macOS: ~/.config/ferry/
├── config.json      ตั้งค่า — ไม่มี secret, มี "version" สำหรับ migrate
├── secrets.json     bot token เท่านั้น — chmod 600 บน Linux/macOS
├── outbox.jsonl     ข้อความที่ส่งไม่ออก รอส่งพร้อมครั้งถัดไป
└── notify.log       หมุนเมื่อเกิน 10 MB เก็บ 5 ไฟล์
```

- ดูที่อยู่จริงได้จาก `ferry config list` บรรทัดแรก
- ตั้ง `FERRY_HOME` เพื่อย้ายที่เก็บ (สะดวกเวลาทดสอบ)
- hook อยู่ที่ `~/.claude/settings.json` ซึ่งเป็นไฟล์ของ Claude Code ไม่ใช่ของ ferry

---

## ความปลอดภัย

**bot token = สิทธิ์ทั้งหมดของบอท** เก็บไว้ที่ ferry ที่เดียว ไม่ต้องแปะไว้ใน note หรือแชทไหน
ถ้าคิดว่าหลุด: `ferry channel rm telegram` แล้วไป `/revoke` ที่ `@BotFather`

**เฟสนี้ไม่มีขาเข้าที่รันอะไรได้** จึงไม่มีทางให้ใครสั่งงานเครื่องคุณผ่านบอทนี้
ความเสี่ยงเหลือแค่ "ใครถือ token อ่านข้อความที่คุณส่งเข้าบอทได้ และส่งข้อความปลอมในนามบอทได้" ซึ่งเบากว่า shell access คนละโลก

**ferry ปิดบัง secret ก่อนส่งและก่อนเขียน log** — มองหาอะไรที่หน้าตาเหมือน bot token, API key, JWT,
`KEY=value`, connection string ที่มีรหัสผ่าน แล้วเปลี่ยนเป็น `••••`
เพราะจุดรั่วอันดับหนึ่งคือ **secret ที่หลุดมาใน output ของ Claude เอง**

**ทุกอย่างที่ส่งเข้าแชทอยู่บนเซิร์ฟเวอร์ Telegram** — แชทกับบอทเป็น cloud chat **ไม่ใช่ end-to-end encrypted**
ข้อความอยู่ที่นั่นจนคุณลบเอง

---

## อัปเดตและถอนออก

### อัปเดต

ไม่มี auto-update — เครื่องมือที่ถือ token และฝัง hook อยู่ใน Claude Code ไม่ควรเปลี่ยนตัวเองเงียบ ๆ

`ferry doctor` จะบอกถ้ามีเวอร์ชันใหม่ แล้วรัน installer ซ้ำได้เลย (config กับ token ไม่หาย)

```powershell
irm https://raw.githubusercontent.com/Marvel4th/ferry_notify/main/install.ps1 | iex
```

### ถอนออก — คำสั่งเดียวจบ

```bash
ferry uninstall
```

จะทำตามลำดับนี้ และ**บอกให้ครบก่อนลงมือ**

| # | ทำอะไร |
|---|---|
| 1 | ส่งข้อความที่ยังค้างใน outbox ออกให้หมดก่อน |
| 2 | แจ้งเข้าแชทว่ากำลังถอน ferry ออกจากเครื่องนี้ |
| 3 | ถอน hook ออกจาก Claude Code (ไม่แตะ hook ของคนอื่น) |
| 4 | **ตัดการเชื่อมต่อ** — ลบ bot token ออกจากเครื่อง |
| 5 | **เคลียร์ข้อมูลทั้งหมด** — config, secrets, outbox, log |
| 6 | เอาออกจาก PATH แล้วลบตัวโปรแกรม |

ต้องพิมพ์คำว่า `uninstall` เพื่อยืนยัน (`-y` ข้ามไม่ได้ ต้อง `--force` ถ้ารันจาก script)

| flag | ผล |
|---|---|
| `--dry-run` | โชว์แผนอย่างเดียว ไม่ทำอะไรจริง |
| `--keep-config` | เก็บ `config.json` ไว้ แต่ **token ถูกลบเสมอ** |
| `--keep-binary` | ไม่ลบไฟล์ ไม่แตะ PATH |
| `--force` | ข้ามการยืนยัน |

**สองอย่างที่ตั้งใจให้เป็นแบบนี้**

- **ถอน hook ก่อนลบไฟล์เสมอ** — ถ้าถอน hook ไม่สำเร็จ (เช่น `settings.json` พัง) ferry จะ**หยุดทันทีและไม่ลบอะไรต่อ**
  เพราะลบตัวเองทิ้งตอนที่ hook ยังค้างอยู่ = Claude Code จะเรียกคำสั่งที่ไม่มีอยู่ทุกครั้งที่ทำงานจบ
- **`--keep-config` ก็ยังลบ token** — ทิ้ง token ไว้บนเครื่องที่ถอนโปรแกรมออกแล้วคือกรณีที่แย่ที่สุด

> ⚠️ **ขั้นสุดท้ายที่ ferry ทำแทนไม่ได้** — ไป revoke token ที่ `@BotFather` → `/mybots` → เลือกบอท → API Token → Revoke
> token ที่ยังไม่ revoke ยังใช้ส่งข้อความในนามบอทได้อยู่ แม้จะลบออกจากเครื่องแล้ว

ถ้าลง ferry ผ่าน package manager ทีหลัง (npm / winget) `ferry uninstall` จะตรวจเจอว่าไม่ได้เป็นเจ้าของไฟล์
แล้ว**ข้ามขั้นที่ 6 ให้เอง** — ถอนไฟล์ด้วยเครื่องมือนั้นแทน

---

## ข้อจำกัดเรื่องการแจก

Anthropic ไม่อนุญาตให้เอา claude.ai login หรือโควต้าไปให้บุคคลที่สามใช้ผ่าน product ที่สร้างด้วย Agent SDK

ferry ออกแบบเป็น **one binary, one user, one machine** — แจกให้แต่ละคนรันบนเครื่องตัวเองด้วยบัญชี Claude Code ของตัวเอง
