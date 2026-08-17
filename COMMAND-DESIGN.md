# `ferry` — Command Design

> **ตัวกลางระหว่าง Claude Code (Agent SDK) ↔ 3rd party messaging** — สั่งงาน กดอนุมัติ permission ผ่านปุ่ม และรับรายงานผล จากที่ไหนก็ได้
> Phase 1 รองรับ **Telegram** ตัวเดียว แต่ command surface ออกแบบให้เพิ่ม channel อื่น (Messenger, Slack, LINE) ได้โดยไม่ต้องแก้คำสั่ง
> เอกสารนี้คือ **การออกแบบ command surface** ยังไม่ใช่ implementation

- **สถานะ:** เคาะครบแล้ว พร้อมเริ่ม Phase 1 — Phase 1 คือ **แจ้งเตือนขาออกเท่านั้น ไม่มี daemon** และไม่แขวนอยู่กับ 2 ข้อที่ยังต้องยืนยัน
- **แจกด้วย:** GitHub Releases (ดู [ติดตั้งและอัปเดต](#14-ติดตั้งและอัปเดต))
- **อัปเดตล่าสุด:** 2026-08-17
- **Stack ที่เลือก:** TypeScript + Bun → compile เป็น single binary (Windows / Linux / macOS)

---

## สารบัญ

- [สถานการณ์ที่ออกแบบให้](#สถานการณ์ที่ออกแบบให้)
- [หลักการออกแบบ](#หลักการออกแบบ)
- [คำศัพท์และ id](#คำศัพท์และ-id)
- [สองเส้นทางการทำงาน](#สองเส้นทางการทำงาน)
- [1. Setup & Diagnostics](#1-setup--diagnostics)
- [2. `ferry channel`](#2-ferry-channel--ต่อกับ-3rd-party)
- [3. `ferry user`](#3-ferry-user--ใครสั่งได้)
- [4. `ferry project`](#4-ferry-project--ทำงานที่ไหนได้)
- [5. `ferry perm`](#5-ferry-perm--หัวใจความปลอดภัย)
- [6. Lifecycle](#6-lifecycle)
- [7. `ferry job`](#7-ferry-job--งานที่-ferry-ดูแล)
- [8. การอนุมัติ](#8-การอนุมัติ)
- [9. คำสั่งในแชท](#9-คำสั่งในแชท)
- [10. Flow B](#10-flow-b--session-ที่คุณเปิดเอง)
- [11. `ferry config`](#11-ferry-config)
- [12. `ferry service`](#12-ferry-service)
- [13. สัญญาของ channel adapter](#13-สัญญาของ-channel-adapter)
- [14. ติดตั้งและอัปเดต](#14-ติดตั้งและอัปเดต)
- [Global Flags](#global-flags)
- [Exit Codes](#exit-codes)
- [โครงไฟล์บนเครื่อง](#โครงไฟล์บนเครื่อง)
- [แบ่งเฟส](#แบ่งเฟส)
- [เคาะแล้ว](#เคาะแล้ว)
- [ต้องยืนยันก่อนเขียนโค้ด](#ต้องยืนยันก่อนเขียนโค้ด)
- [Backlog](#backlog)
- [ข้อจำกัดที่ต้องรู้ก่อนแจกให้ทีม](#ข้อจำกัดที่ต้องรู้ก่อนแจกให้ทีม)
- [ข้อกำหนดความปลอดภัยที่ตกลงไว้แล้ว](#ข้อกำหนดความปลอดภัยที่ตกลงไว้แล้ว)

---

## สถานการณ์ที่ออกแบบให้

> **ผมไม่ได้อยู่หน้าโต๊ะคอม และต้องมีหลายโปรเจ็คเดินพร้อมกัน**

ทุกการตัดสินใจในเอกสารนี้ย้อนกลับมาที่ประโยคนี้ได้ ถ้าข้อไหนย้อนไม่ได้ = ข้อนั้นไม่ควรมี

| ข้อเท็จจริงของสถานการณ์ | สิ่งที่มันบังคับ |
|---|---|
| ไม่มีใครอยู่ตอบทันที | `perm.onTimeout` = **`hold`** (พักงานไว้ ไม่ปล่อยผ่าน ไม่ฆ่า) ไม่ใช่ `deny` — ไม่งั้นกลับมาเจอทุกโปรเจ็คล้มตั้งแต่นาทีที่ 10 |
| หลายโปรเจ็คพร้อมกัน | **คิวแยกต่อ project + ขนานข้าม project** และ `--worktree` เป็นค่าบังคับสำหรับงานที่เขียนไฟล์ |
| กดปุ่มบนมือถือ ตาครึ่งเดียว | ปุ่ม "อนุญาตตลอด" เขียนกฎได้แค่ระดับ project + ต้องยืนยันสองชั้น |
| ไม่มีใครเห็น prompt injection | deny rule เป็นแนวป้องกันหลัก ไม่ใช่ตัวเสริม |
| ไม่มีใคร review งานที่เสร็จ | ห้ามออกจาก worktree — `git push` / merge อยู่ใน `ask` ตลอด ไม่มี "ตลอด" ให้กด |
| เครื่องอยู่บ้านโดยไม่มีคนดู | `doctor` ต้องเตือนเรื่อง sleep และ daemon ต้องแจ้งเมื่อเน็ตขาด-กลับมา |

---

## หลักการออกแบบ

1. **`<noun> <verb>`** — `ferry project add` ไม่ใช่ `ferry add-project` ยกเว้น lifecycle ที่ใช้บ่อยให้อยู่ top-level
   → bucket ก็เป็น noun: `ferry perm deny rm` ไม่ใช่ `ferry perm rm` เพราะ rule เดียวอยู่ได้หลาย bucket
2. **secret ไม่ผ่าน argv** — token รับทาง prompt หรือ stdin เท่านั้น กัน shell history รั่ว
3. **ทุกคำสั่งมี `--json`** — เขียน script ต่อยอดได้
4. **default ปลอดภัยเสมอ** — ไม่ตั้งอะไร = ไม่มีสิทธิ์ทำอะไร
5. **ยืนได้ด้วยตัวเอง** — ไม่พึ่ง service ภายนอก ไม่พึ่ง DB นอก ไม่พึ่ง network ตอน config
6. **คำสั่งเยอะคือหนี้** — ก่อนเพิ่มคำสั่งใหม่ต้องตอบ 4 ข้อนี้ให้ผ่านก่อน

| ถ้ามันคือ… | มันไม่ใช่คำสั่งใหม่ มันคือ… |
|---|---|
| ค่าที่ตั้งแล้วจบ | `ferry config set <key> <value>` |
| การดูสถานะ | รวมเข้า `status` / `doctor` / `<noun> list` ที่มีอยู่ |
| สิ่งที่ทำครั้งเดียวตอนติดตั้ง | ขั้นหนึ่งใน `ferry init` |
| สิ่งที่ประกอบจาก 2 คำสั่งที่มีอยู่ได้ | ไม่ต้องมี |

> ข้อ 6 เกิดเพราะร่างก่อนหน้าบวมไปถึง ~60 รูปแบบคำสั่ง จากการเอา *setting* กับ *view* มาทำเป็นคำสั่งทุกอัน

---

## คำศัพท์และ id

| คำ | หมายถึง | id |
|---|---|---|
| **channel** | ช่องทาง 3rd party ที่ต่ออยู่ | `telegram`, `messenger`, … |
| **job** | หนึ่งงานที่ ferry ดูแล — มาจากข้อความในแชท (`source: chat`) หรือจาก session ที่คุณเปิดเอง (`source: local`) | เลขเรียง `42` |
| **approval** | หนึ่งครั้งที่ job ขอสิทธิ์ใช้ tool | `42.1`, `42.2` |
| **rule** | pattern ใน bucket `allow` / `ask` / `deny` | pattern เอง เช่น `Bash(git push*)` |
| **scope** | กฎมีผลทั้งเครื่อง (`global`) หรือเฉพาะ project | — |

approval id เป็น `<job>.<n>` เพราะงานหนึ่งขอสิทธิ์หลายครั้ง — และเพราะ **session ที่คุณเปิดเองก็นับเป็น job** ด้วย `approve` / `deny` / `job show` จึงใช้ตัวเดียวกันทั้งสองเส้นทาง ไม่ต้องมีคำสั่งชุดที่สอง

`ferry approve 42` ใช้ได้เมื่อมี pending ค้างอันเดียว ถ้าค้างหลายอันต้อง **error บอกให้ระบุ** ไม่ใช่เดา

### สถานะของ job

| สถานะ | หมายถึง |
|---|---|
| `queued` | รอคิวของ project ตัวเอง |
| `running` | Claude กำลังทำ — กินสล็อต `run.maxConcurrent` |
| `waiting` | **ค้างรอคุณกดอนุมัติ** — กินสล็อต `run.maxWaiting` ไม่กิน CPU |
| `done` / `failed` / `denied` / `timeout` | จบแล้ว |

> `waiting` เป็นสถานะที่มีอยู่เพราะสถานการณ์นี้โดยเฉพาะ — เวลาไม่มีใครอยู่ "งานรออนุมัติ" ไม่ใช่ช่วงสั้น ๆ แต่เป็นสถานะปกติที่ยาวเป็นชั่วโมง ถ้านับรวมสล็อตกับ `running` งานที่รอคุณจะบล็อกงานที่ยังทำได้

---

## สองเส้นทางการทำงาน

| | **Flow A — สั่งจากแชท** (ตัวเอก) | **Flow B — session ที่คุณเปิดเอง** |
|---|---|---|
| ใครรัน Claude | ferry รันผ่าน Agent SDK | Claude Code ที่คุณเปิดใน terminal |
| กลไกขออนุมัติ | `canUseTool` callback ของ SDK | Claude Code **`PreToolUse` hook** |
| คุมคิว / เพดานได้ | ✅ | ❌ ferry ไม่รู้ว่าคุณเปิดกี่ session |
| Phase | **1** | 2 |

**Flow A เป็นตัวเอกเพราะเหตุผลทางเทคนิค ไม่ใช่รสนิยม** — "รองรับหลายโปรเจ็คพร้อมกัน" ต้องมีคนจัดคิวและบังคับเพดาน ซึ่ง hook ทำไม่ได้เลย เพราะ session เกิดจากมือคุณเปิด

Flow B ยังมีค่า (เริ่มงานไว้หน้าเครื่องแล้วเดินออก) แต่มันทำได้แค่ **แจ้ง + อนุมัติ** ไม่ใช่ **จัดการ**

---

## 1. Setup & Diagnostics

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry init` | wizard ครั้งแรก: channel → ผูกแชท → project แรก → perm preset |
| `ferry init` (ซ้ำ) | **ไม่ทับของเดิม** — ไล่ถามทีละข้อว่าจะแก้มั้ย (`--force` = เริ่มใหม่ สำรอง `.bak` ก่อน) |
| `ferry doctor [--fix]` | ตรวจทุกอย่าง + ซ่อมที่ซ่อมได้เอง |

`ferry --version` เป็น flag ไม่ใช่คำสั่ง — เวอร์ชันของ `claude` CLI และ SDK ไปโชว์ใน `doctor`

`doctor` ควรเป็นคำสั่งแรกที่คนพิมพ์เมื่อมีปัญหา — ต้องบอกให้ชัดว่าพังตรงไหนและแก้ยังไง ไม่ใช่แค่ ✅/❌

### `doctor` ต้องจับความพังเงียบ 6 อย่าง

| ตรวจ | เพราะ |
|---|---|
| มี consumer อื่นดูด `getUpdates` อยู่ (409) | Telegram ให้ poll ได้ทีละตัว — daemon สองตัว/webhook ค้าง = บอทเงียบแบบไม่มีสาเหตุ |
| PID file ค้างแต่ process ตายแล้ว | หลัง reboot เลข PID ถูกใช้ซ้ำได้ → ต้องเทียบชื่อ process ก่อนตัดสิน |
| **power plan ยอมให้เครื่อง sleep** | เครื่องอยู่บ้านไม่มีคนดู เครื่องหลับ = ไม่มีอะไรเดินเลย และคุณจะรู้ตอนกลับมา |
| **hook ติดตั้งแล้วแต่ daemon ไม่ได้รัน** | Flow B จะตกกลับไปถามในเทอร์มินอลเงียบ ๆ คุณจะไม่ได้ alert แล้วไม่รู้ตัว |
| allowlist ว่างแต่ service ติดตั้งอยู่ | บอทเปิดทุกครั้งที่บูตแต่ไม่มีใครมีสิทธิ์สั่ง = ตั้งไว้ผิดแน่ ๆ |
| `run.maxConcurrent` > 5 | กินโควต้าและ CPU เกินที่เครื่องรับได้ |

---

## 2. `ferry channel` — ต่อกับ 3rd party

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry channel add <type>` | prompt token แบบซ่อน → โชว์โค้ดให้ไปทัก → ทดสอบส่ง → จบในคำสั่งเดียว |
| `ferry channel list` | channel ที่ต่ออยู่ + ชื่อบอท + จำนวน user ที่ผูก + สถานะการเชื่อมต่อ |
| `ferry channel rm <type>` | ตัดออก + ลบ token ออกจากเครื่อง + บอกวิธี revoke ที่ต้นทาง |

`<type>` = `telegram` (Phase 1) ต่อไปคือ `messenger`, `slack`, `line`

รับ token ทาง stdin ได้: `cat t.txt | ferry channel add telegram --stdin`

> `channel add` รวม 3 ขั้นที่เคยเป็น 3 คำสั่ง (`set-token` + `link` + `test`) — เพราะมันเป็นเรื่องที่ทำครั้งเดียวติดกัน ไม่มีใครทำแยกกัน

### การผูกแชทต้องใช้โค้ด

```console
$ ferry channel add telegram
  Bot token: ••••••••••
  ✓ @yourbot พร้อม
  โค้ด: 4821   (หมดอายุใน 5 นาที)
  ส่งข้อความนี้ให้ @yourbot →  /link 4821
  รออยู่...
  ✓ ผูกกับ @somchai (telegram:123456789) — เพิ่มเข้า allowlist ให้เลย
  ✓ ส่งข้อความทดสอบแล้ว
```

> **ห้ามผูก chat แรกที่ทักมาเฉย ๆ** — bot username เดาได้ ถ้ามีคนอื่นทักเข้ามาในจังหวะที่คุณผูกอยู่ คุณจะเพิ่มคนแปลกหน้าเข้า allowlist เอง
> และ token ตัวนี้ = shell access บนเครื่องนี้

> `channel add` **ปฏิเสธถ้า daemon กำลังรัน** (exit 4 บอกให้ `ferry stop` ก่อน) เพราะจะแย่ง `getUpdates` กัน

---

## 3. `ferry user` — ใครสั่งได้

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry user add` | ไม่ใส่ id = โชว์โค้ดแล้วรอคนทัก (แบบเดียวกับใน `channel add`) |
| `ferry user add <id> [--label "@somchai"]` | ใส่มือ เมื่อรู้ id อยู่แล้ว |
| `ferry user list` | รายชื่อ + label + ใช้ล่าสุด |
| `ferry user rm <id>` | ถอดออก |

**id มี prefix ของ channel ในตัว** — allowlist เดียวใช้ได้ทุก channel ไม่ต้องมี flag `--channel`

```console
$ ferry user list
  telegram:123456789    @somchai      ใช้ล่าสุด 2 นาทีที่แล้ว
  messenger:7a3f9c21    Somchai J.    ยังไม่เคยใช้
```

> **เก็บ id เป็นตัวจริง ส่วน `@username` เก็บเป็น label เฉย ๆ** — username เปลี่ยนได้ ถ้าใช้เป็นกุญแจ วันหนึ่งมีคนมาสวมชื่อที่คุณปล่อยทิ้ง

> **allowlist ว่าง = ปฏิเสธทุกคน** ไม่ใช่ปล่อยผ่าน

### คนที่ไม่อยู่ใน allowlist ทักมา

1. **ไม่ตอบอะไรเลย** — ตอบไปคือยืนยันว่าบอทนี้มีจริงและมีคนดูแล
2. บันทึกลง log (id, username, ข้อความ)
3. **แจ้งเจ้าของว่า "มีคนแปลกหน้าทัก"** จำกัดไม่เกิน 1 ครั้ง/ชั่วโมง/คน

> ข้อ 3 ไม่ใช่ของฟุ่มเฟือย — เป็นสัญญาณเดียวที่คุณจะได้ว่าบอทหรือ token กำลังถูกสำรวจ

---

## 4. `ferry project` — ทำงานที่ไหนได้

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry project add <path> [--name <n>] [--default] [--no-worktree]` | เพิ่ม project |
| `ferry project list` | ชื่อ + path + คิว + งานที่รัน + ตัว default |
| `ferry project reset <name>` | ล้าง Claude session เริ่ม context ใหม่ |
| `ferry project rm <name> [--rm-worktree]` | ถอดออกจาก config — **ไม่ลบ worktree** เว้นแต่สั่ง |

ชื่อ project ต้องไม่ซ้ำ เพราะทุกคำสั่งอื่นอ้างด้วยชื่อ — `D:\work\api` กับ `D:\personal\api` ชนกันแน่ถ้าใช้ basename เฉย ๆ

### worktree เป็นค่าบังคับ ไม่ใช่ทางเลือก

งานที่เขียนไฟล์ได้ **รันใน git worktree แยกเสมอ** — `--no-worktree` มีไว้สำหรับ repo ที่ไม่ใช่ git หรือ project อ่านเท่านั้น และต้องยืนยัน

| เหตุผล | น้ำหนักในสถานการณ์นี้ |
|---|---|
| 3 Claude ใช้ working tree เดียวกัน = ทับกันแน่นอน | หลายโปรเจ็คพร้อมกันทำให้เรื่องนี้จากอาจจะเป็นแน่ ๆ |
| worktree ไม่มี `.env` และ credential | กัน prompt injection ตอนไม่มีใครดู |
| งานเสร็จแล้วยังไม่ออกจาก worktree | ไม่มีใคร review ก็ยังไม่แตะ main |

worktree อยู่ที่ `<data>/worktrees/<project>/` — **นอก repo** เพื่อไม่ให้ถูกสแกนหรือ commit ติดไป

> `project rm` ไม่ลบ worktree เป็น default เพราะในนั้นมีงานที่บอททำค้างไว้ ลบทิ้งเงียบ ๆ = งานหายโดยไม่มีใครสั่ง
> `--rm-worktree` ต้องตรวจ uncommitted ก่อนและปฏิเสธถ้ามี (ข้ามด้วย `--force`)

---

## 5. `ferry perm` — หัวใจความปลอดภัย

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry perm allow\|ask\|deny add <rule>` | เพิ่มกฎเข้า bucket |
| `ferry perm allow\|ask\|deny rm <rule>` | ลบกฎออกจาก bucket |
| `ferry perm list` | ทุก bucket เรียงตามลำดับที่มีผลจริง |
| `ferry perm test <tool> <input>` | 🌟 **dry-run — บอกว่าจะ allow/ask/deny และเพราะกฎข้อไหน** |
| `ferry perm preset [<name>]` | ไม่ใส่ชื่อ = โชว์ว่ามีอะไรให้เลือกและแต่ละอันมีกฎอะไร |

ทุกคำสั่งรับ `--project <name>` เพื่อทำงานกับกฎเฉพาะ project — ไม่ใส่ = `global`

`perm mode` / `timeout` / `on-timeout` เป็น **setting ไม่ใช่ verb** → อยู่ที่ `ferry config set perm.*`

### ลำดับการตัดสิน

```
deny → ask → allow → mode → ถามในแชท → หมดเวลา = hold
 ↑ ชนะเสมอ                                    ↑ ไม่ปล่อยผ่าน และไม่ทิ้งงาน
```

**bucket ชนะ scope เสมอ** — ตรวจ `deny` ของ global + project รวมกันก่อน เจอตัวใดตัวหนึ่งคือจบ แล้วค่อยไล่ `ask` แล้ว `allow`

| ถ้า | ผล |
|---|---|
| global `deny` + project `allow` ตรงกันทั้งคู่ | **DENY** — project allow ไม่เคยชนะ global deny |
| project `ask` + global `allow` | **ASK** |
| ไม่เข้ากฎไหนเลย | ตกไปที่ `mode` → ถามในแชท |

> ถ้า project allow ชนะ global deny ได้ กฎกัน `.env` ทั้งเครื่องจะถูกปลดด้วย config ระดับ project ใบเดียว

### `perm test` — ทำไมถึงสำคัญ

```console
$ ferry perm test Bash "rm -rf D:\work"
  ✗ DENY
  ← กฎ: deny "Bash(rm *)"  (global, ลำดับ 2)

$ ferry perm test Read "D:\proj\.env"
  ✗ DENY
  ← กฎ: deny "Read(**/.env)"  (global, ลำดับ 1)

$ ferry perm test Edit "src/a.ts" --project api
  ✓ ALLOW
  ← กฎ: allow "Edit(src/**)"  (project api, ลำดับ 1)

$ ferry perm test Edit "src/a.ts"
  ⚠ ASK → ส่งปุ่มเข้าแชท
  ← ไม่เข้ากฎ allow ใด ๆ (ตกมาถึง default)
```

**ต้องมีคำสั่งนี้** — ไม่งั้นคุณจะไม่มีทางรู้ว่ากฎที่ตั้งไว้ได้ผลจริงมั้ย จนกว่าจะสายไปแล้ว
และต้องรับ `--project` ไม่งั้น test ไม่ตรงกับของที่รันจริงเมื่อมีหลายโปรเจ็ค

### ข้อจำกัดของการจับคู่ pattern — รู้ไว้ก่อนไปตั้งกฎ

กฎดูที่ **รูปของข้อความ** ไม่ได้เข้าใจว่าคำสั่งจะไปทำอะไร

```
deny "Bash(rm *)"  ดัก  Bash("rm -rf D:\work")            ✓
                   หลุด  Bash("sh -c 'rm -rf D:\work'")    ✗ ไม่ขึ้นต้นด้วย rm
                   หลุด  Bash("node -e 'fs.rmSync(...)'")  ✗ ไม่มีคำว่า rm เลย
```

| ผลที่ตามมา | ต้องทำอะไร |
|---|---|
| **`Bash` กันด้วย pattern ไม่ได้จริง** | `Bash` เกือบทั้งหมดควรอยู่ใน `ask` ไม่ใช่ `allow` — ถ้าจะ allow ต้องระบุคำสั่งเจาะจง และแม้ `Bash(npm test)` ก็ยังรัน script ใน `package.json` ที่แก้ได้ |
| tool ที่อ้างด้วย path เชื่อถือได้ | `deny "Read(**/.env)"` และ `allow "Edit(src/**)"` ทำงานตามที่เขียนจริง — **นี่คือเหตุผลที่ worktree สำคัญกว่ากฎ** เพราะเอา credential ออกจากสายตาไปเลย ไม่ต้องพึ่งความแม่นของ pattern |
| อนุมัติครั้งเดียว = ยอมทั้งกล่อง | `Bash(npm install)` ที่ผ่านแล้ว รัน postinstall script อะไรก็ได้ตามมา |
| `deny` ไม่เท่ากับหยุดงาน | ปฏิเสธแล้ว Claude จะลองทางอื่นต่อ ถ้าจะหยุดจริงต้อง `/stop` หรือ `job kill` |
| **MCP tool ชื่อไม่เหมือน built-in** | ถ้ามี MCP server ต่ออยู่ ชื่อ tool จะเป็นรูปแบบอื่น **กฎที่เขียนไว้สำหรับ tool มาตรฐานไม่ครอบมัน** → `perm list` ต้องโชว์ให้เห็นว่ามี tool อะไรที่ไม่มีกฎครอบอยู่ |

### กฎเปลี่ยนตอนมีงานค้าง

กฎที่เปลี่ยนมีผลกับงาน `queued` และ `waiting` **ทันที** ไม่ใช่แค่งานใหม่ — คนที่พิมพ์ `perm deny add` ตอนเห็นอะไรผิดปกติคาดหวังว่ามันมีผลเดี๋ยวนี้
งานที่ `running` ใช้กฎ ณ ตอนที่ tool call นั้นถูกตรวจ ไม่ใช่ตอนที่งานเริ่ม

---

## 6. Lifecycle

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry start [--daemon]` | รัน foreground เห็น log สด / รัน background + PID file |
| `ferry stop [--force] [--timeout <sec>]` | รองาน current จบ (default รอ 30 วิ) แล้วหยุด |
| `ferry status [--watch]` | รันอยู่มั้ย, uptime, งานแต่ละ project, คิว, **approval ที่ค้างพร้อม id** |
| `ferry logs [-f] [-n 100]` | ดู log |
| `ferry panic [--revoke-token]` | 🔴 **ฆ่าทุกงาน + หยุดรับ + แจ้งเข้าแชท** (+ ลบ token ถ้าคิดว่าหลุด) |

**ไม่มี `pause` / `resume`** — `ferry stop` ให้ผลเดียวกันฟรี เพราะ Telegram เก็บ update ที่ยังไม่ถูกดูดไว้ **24 ชั่วโมง** ข้อความที่ส่งมาระหว่างที่ปิดจะยังอยู่
**ไม่มี `restart`** — `stop` แล้ว `start`

`panic` คือคำสั่งเดียวที่ชื่อมันสำคัญ — ต้องนึกออกตอนตกใจตอนตีสอง

### ข้อความค้างเก่าต้องไม่ถูกรันย้อนหลัง

เพราะ `stop` ทำหน้าที่ pause ไปด้วย พอ `start` อีกครั้งจะได้ update ค้างมาทั้งกอง
→ **ทิ้งข้อความที่เก่ากว่า `staleUpdateMinutes` (default 10) แล้วตอบว่า "ข้อความนี้เก่าเกินไป ไม่รันให้"**

> ไม่มีข้อนี้ = ปิดไว้ข้ามคืน เปิดเช้ามาแล้วบอทไล่รันทุกอย่างที่คุณพิมพ์เมื่อวานรวดเดียว พร้อมกันหลายโปรเจ็ค

### `start` ตอนที่มีตัวรันอยู่แล้ว

**ต้อง fail ด้วย exit 1 ไม่ใช่เกิด daemon ตัวที่สอง** — สอง process ดูด `getUpdates` เดียวกันคือบอทที่ตอบสลับกันแบบสุ่ม หา bug ไม่เจอ

| สถานะ PID file | ทำ |
|---|---|
| มีไฟล์ + process ยังอยู่ + เป็น ferry จริง | ปฏิเสธ บอกว่ารันอยู่แล้ว (pid เท่าไร) |
| มีไฟล์ + ไม่มี process | ถือว่าค้าง ลบทิ้ง start ต่อ + เขียน log |
| มีไฟล์ + มี process แต่ไม่ใช่ ferry | ถือว่าค้าง — **เทียบชื่อ process ก่อนตัดสินใจเสมอ** |

### reconcile ตอน start — สะสางงานที่ค้างจาก process ที่ตายไป

`ferry start` ต้องมีขั้นนี้ก่อนรับงานใหม่ ไม่ใช่เปิดแล้วรับเลย เพราะงานที่ค้างอยู่ใน `jobs.db` ไม่ตรงกับความจริงแล้ว

| สถานะที่ค้างใน db | ความจริง | ทำอะไร |
|---|---|---|
| `queued` | ยังไม่เริ่ม prompt อยู่ครบ | **เข้าคิวใหม่ รันต่อได้เลย** |
| `running` | subprocess ตายไปพร้อม ferry | mark `failed` + แจ้งในแชท · งานที่แก้ไปแล้วยังอยู่ใน worktree |
| `waiting` | session ที่รอคำตอบหายไปแล้ว **ปุ่มในแชทยังลอยอยู่แต่กดไปก็ไม่มีใครรับ** | mark `stale` + **edit ข้อความเดิมให้ปุ่มหาย** + แนบ prompt ให้ copy ไปสั่งใหม่ |

> `waiting` เป็นกรณีที่เจ็บที่สุด ถ้าไม่ทำข้อนี้คุณจะกดปุ่มจากมือถือแล้วเงียบ โดยไม่มีทางรู้ว่าเพราะอะไร

### งานที่ค้างเพราะ Claude ไม่ตอบ

`run.jobTimeoutMin` (default 30) — งานที่ `running` เกินเวลานี้โดยไม่มี tool call ใหม่เลย ถือว่าค้าง → ฆ่า + แจ้ง + คืนสล็อต

> ไม่มีข้อนี้ = Claude ที่ค้างแบบไม่ตายไม่คืบจะจับสล็อต `maxConcurrent` ไว้ตลอดกาล แล้วอีกสองโปรเจ็คหยุดหมดโดยไม่มีอาการอะไรให้เห็น

### เน็ตขาด / เครื่องหลับ

- reconnect + exponential backoff ไม่ใช่ตายเงียบ
- **กลับมาต่อได้แล้วต้องแจ้งเข้าแชท** ว่าขาดไปนานเท่าไร — คุณไม่ได้อยู่ดู ต้องรู้ว่ามีช่วงที่บอทไม่ทำงาน
- `ferry.log` โตเกิน `log.maxSizeMb` (10) → หมุนเป็น `ferry.log.1` เก็บไม่เกิน `log.keep` (5)

---

## 7. `ferry job` — งานที่ ferry ดูแล

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry job list [--status …] [--project …] [--limit N]` | กรองตามสถานะ/โปรเจ็ค |
| `ferry job show <id>` | prompt เต็ม + tool call ทุกตัว + ประวัติ approve + ผลลัพธ์ + token |
| `ferry job kill <id>` | ฆ่างานที่รันอยู่ **หรือถอนงานที่ยังอยู่ในคิว/รออนุมัติ** |

**ไม่มี `job clear`** — prune อัตโนมัติตาม `history.keepDays` (90) คำสั่งที่ต้องจำไปรันเองไม่มีใครรัน
**ไม่มี `job retry`** — ส่งข้อความเดิมซ้ำในแชทได้เลย และ `job show` ต้องโชว์ prompt ในรูปที่ **copy ไปใช้ต่อได้** เพราะนั่นคือทางกลับเข้าเกมหลังงานหมดเวลา

### การรันหลายโปรเจ็คพร้อมกัน

```
project api    [คิว: 2]  ────►  running  job 42
project web    [คิว: 0]  ────►  waiting  job 43  (รอคุณกด 1 ชม. 12 นาที)
project mobile [คิว: 1]  ────►  running  job 44
```

| เพดาน | default | นับอะไร |
|---|---|---|
| `run.maxConcurrent` | **3** (ตั้งได้ถึง 5) | งานที่ Claude กำลังคิดจริง — กิน CPU + โควต้า |
| `run.maxWaiting` | 10 | งานที่ค้างรอคุณกด — idle |
| `queue.maxDepth` | 50 | ต่อ project เต็มแล้วปฏิเสธพร้อมบอกผู้ส่ง |

- **ใน project เดียวกันเรียงทีละงาน** — สอง Claude แก้ไฟล์เดียวกันคือหายนะ
- **ข้าม project ขนานกันได้** — จำกัดด้วย `maxConcurrent`
- **เจอ rate limit จาก Anthropic → งานกลับเข้าคิว ไม่ใช่ fail** และแจ้งเข้าแชทครั้งเดียว ไม่ใช่ทุกครั้งที่ retry

### `job show` คือ audit trail

เก็บ **tool call ทุกตัว ไม่ใช่แค่ผลลัพธ์สุดท้าย** และแต่ละ approval บันทึก:

| ฟิลด์ | ตัวอย่าง |
|---|---|
| ตัดสินยังไง | `ALLOW` |
| ใครหรืออะไรตัดสิน | `auto` / `telegram:123456789` / `terminal` |
| **กฎข้อไหน** | `allow "Read"` (global, ลำดับ 1) — format เดียวกับ `perm test` |
| ขอบเขตที่ให้ | `ครั้งนี้` / `ทั้งงานนี้` / `เขียนกฎถาวร` |
| เวลา + เวลาที่รอ | `รอ 1:12 ก่อนได้คำตอบ` |

> ถ้าไม่บันทึก "กฎข้อไหน" ย้อนไปอ่านจะรู้แค่ว่าผ่าน แต่ไม่รู้ว่าผ่านเพราะกฎที่ตั้งไว้ดี หรือเพราะกฎกว้างเกินไป — ซึ่งเป็นคำถามเดียวที่มีค่าตอนสอบสวนย้อนหลัง

เพดาน: tool result ที่เก็บลง jobs.db 1 MB/ตัว เกินนั้นตัดตรงกลาง + บันทึกว่าตัดไปเท่าไร

---

## 8. การอนุมัติ

### ปุ่มในแชท

| ปุ่ม | ผล |
|---|---|
| ✅ **ครั้งนี้** | อนุมัติ tool call นี้ตัวเดียว |
| ✅ **ทั้งงานนี้** | อนุมัติ tool + pattern เดียวกันจนงานนี้จบ — ไม่เขียนลง config |
| ✅ **ตลอด** | เขียนกฎถาวร — **ระดับ project เท่านั้น + ยืนยันสองชั้น** |
| ❌ **ปฏิเสธ** | deny + ส่งเหตุผลกลับให้ Claude |

> **"ทั้งงานนี้" คือปุ่มที่ทำให้ทั้งระบบใช้งานได้จริง** — งานเดียวที่ Claude เรียก Bash 30 ครั้ง ถ้าไม่มีปุ่มนี้ = กดบนมือถือ 30 ครั้ง ซึ่งไม่มีใครทน แล้วคนจะไปเปิด `perm allow` กว้าง ๆ ทิ้งไว้ ซึ่งทำลาย security model ทั้งอัน

**กฎของปุ่ม "ตลอด"** — เข้มกว่าตอนนั่งหน้าเครื่อง เพราะคุณกดมันบนมือถือระหว่างทำอย่างอื่น:

1. **เขียนได้แค่ระดับ project** ห้ามเขียน `global` — กฎที่มีผลทั้งเครื่องต้องพิมพ์ CLI ตอนอยู่หน้าเครื่อง
2. **ยืนยันสองชั้น** — กดแล้วโชว์กฎที่จะเขียน + ปุ่มยืนยันอีกครั้ง
3. **ห้ามขยายกว้างกว่า tool call จริง** — กดที่ `Bash(git status)` ต้องได้ `Bash(git status*)` ไม่ใช่ `Bash(*)`
4. **ไม่มีให้กดเลย** สำหรับ tool call ที่พา code ออกจาก worktree (`git push`, merge เข้า main)

### หมดเวลาแล้วทำอะไร — `hold`

| ค่า `perm.onTimeout` | พฤติกรรม |
|---|---|
| **`hold`** ← default | ย้ายงานเป็น `waiting` **ไม่ปล่อยผ่าน ไม่ฆ่า** รอจนคุณกด สูงสุด `perm.holdMaxHours` |
| `deny` | ปฏิเสธ tool call นั้นแล้วให้ Claude เดินต่อ |
| `ask-again` | เตือนซ้ำแล้วรอต่อ |

`hold` ปลอดภัยเท่า `deny` — ไม่มีอะไรถูกอนุมัติโดยไม่มีคนกด — แต่ไม่ทิ้งงานทั้งวันของคุณ **ไม่ขัดหลักการข้อ 4**

### การเตือนระหว่าง `waiting`

`perm.holdMaxHours` = **4** (ปรับได้) เพราะแผนคือ *เกินกว่านั้นก็ remote เข้าเครื่องเอง* — ดังนั้นต้องมีจังหวะให้ตัดสินใจว่าจะ remote มั้ย

| เมื่อ | ส่งอะไร |
|---|---|
| 15 นาที | เตือนเบา ๆ |
| 1 ชั่วโมง | เตือนอีกครั้ง พร้อมสรุปว่ามีกี่งานที่ค้างรวมทุกโปรเจ็ค |
| **30 นาทีก่อนหมดอายุ** | ⚠️ "อีก 30 นาทีจะปฏิเสธอัตโนมัติ" ← สำคัญที่สุด เป็นจังหวะตัดสินใจ remote |
| หมด 4 ชั่วโมง | ปฏิเสธ tool call นั้น ปล่อยให้ Claude รายงานว่าทำอะไรไม่ได้ แล้วสรุปเข้าแชท |

> หมดเวลาแล้ว**ไม่ฆ่างาน** — ปฏิเสธเฉพาะ tool call นั้นแล้วให้ Claude เดินต่อและรายงาน คุณจะได้รู้ว่ามันทำอะไรไปแล้วและติดที่ไหน ดีกว่าได้ศพงานที่ไม่มีข้อมูลอะไรเลย

### อนุมัติจาก Terminal

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry approve <id> [--job\|--always]` | อนุมัติครั้งนี้ / ทั้งงาน / เขียนกฎถาวร |
| `ferry deny <id> [--reason "..."]` | ปฏิเสธ + บอกเหตุผลกลับให้ Claude |

**ไม่มี `pending`** — `ferry status` โชว์ approval ค้างพร้อม id อยู่แล้ว
มีไว้เผื่อ **แชทล่ม / เน็ตมือถือหลุด / คุณ remote เข้าเครื่องมาแล้ว** — ไม่ควรมีทางเดียวที่จะอนุมัติได้

> **approval ตัดสินได้ครั้งเดียว** — ตัดสินแล้ว (ทางไหนก็ตาม) ต้อง **edit ข้อความในแชทให้ปุ่มหายไป** และเขียนว่าใครตัดสินอะไรไว้แทน
> ไม่งั้นเลื่อนแชทขึ้นไปเจอปุ่มเก่า กดแล้วตัดสินซ้ำ — ต้องตอบว่า "อันนี้ตัดสินไปแล้วเมื่อ …" ไม่ใช่เงียบหรือทำซ้ำ

### ระหว่างงานรัน

ส่งข้อความ progress **หนึ่งข้อความต่อ job แล้ว edit ทับเรื่อย ๆ** ไม่ส่งใหม่รายตัว

```
🔄 [api #42] กำลังทำ (7 tool calls, 1:23)
   ล่าสุด: Bash(npm test)
   [⏹ หยุด]
```

**ความถี่ต้องลดลงเมื่อไม่มีใครตอบ** — 5 วิ → 30 วิ → สรุปทุก 5 นาที ไม่ต้องรายงานถี่ให้คนที่ไม่ได้ดู และกัน rate limit ตอนหลายโปรเจ็ครันพร้อมกัน

---

## 9. คำสั่งในแชท

CLI 30 ตัวไม่มีประโยชน์ถ้าจากมือถือทำอะไรไม่ได้

| ในแชท | ทำอะไร |
|---|---|
| ข้อความธรรมดา | = prompt ส่งเข้า project ปัจจุบัน |
| `<project>: <prompt>` | ส่งเข้า project ที่ระบุ — **ชนะ project ปัจจุบันเสมอ** |
| `/pending` | **รายการที่รอคุณกด รวมทุกโปรเจ็คในข้อความเดียว พร้อมปุ่ม** |
| `/status` | งานที่รัน + คิว + ค้างรออนุมัติ ทุก project |
| `/project [<name>]` | ดู / สลับ project ปัจจุบัน |
| `/new` | ล้าง session ของ project ปัจจุบัน (= `project reset`) |
| `/stop` | ฆ่างานที่รันอยู่ของ project ปัจจุบัน |
| `/link <code>` | ผูกเครื่อง (คู่กับ `channel add` / `user add`) |
| `/help` | รายการทั้งหมด |

### สองข้อที่มาจากสถานการณ์ตรง ๆ

**`/pending` ตัดไม่ได้** — ไม่อยู่ 3 ชั่วโมง กลับมาเจอ 200 ข้อความจาก 3 โปรเจ็ค แล้วต้องเลื่อนหาปุ่มที่ต้องกด คือฝันร้าย ต้องมีที่เดียวที่รวมทุกอย่างที่รอคุณ

**ทุกข้อความที่ส่งออกต้องมี prefix `[api #42]`** — 3 โปรเจ็คยิงเข้าแชทเดียว ถ้าไม่มี prefix จะอ่านไม่ออกว่าปุ่มไหนของใคร

**`ferry` ต้อง echo project กลับทุกครั้ง** ที่รับงานแบบไม่มี prefix:

```
คุณ:   แก้ bug ใน login
ferry: → [api #45] รับงานแล้ว
```

> การ echo ไม่ใช่ความสุภาพ — เป็นตัวกันสั่งผิดโปรเจ็ค `/project` ที่ตั้งไว้ 3 ชั่วโมงก่อนไม่มีใครจำได้ และ "project ปัจจุบัน" เป็น state ที่พลาดง่ายที่สุดเมื่อมีหลายโปรเจ็ค

---

## 10. Flow B — session ที่คุณเปิดเอง

สำหรับกรณี **เริ่มงานไว้หน้าเครื่องแล้วเดินออกไป**

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry notify "<msg>" [--file <path>]` | ส่งข้อความ/ไฟล์เข้าแชท (รับ stdin: `echo done \| ferry notify`) |
| `ferry hook install [--scope user\|project]` | ติดตั้ง Claude Code hook |
| `ferry hook uninstall` | ถอนเฉพาะ hook ที่ ferry ใส่ไว้ ไม่แตะของคนอื่น |

`hook status` ไม่มี — `doctor` บอกว่าติดตั้งไว้ที่ไหนและใช้งานได้จริงมั้ย

### hook ตัวที่ต้องใช้คือ `PreToolUse` ไม่ใช่ `Notification`

| event | ทำได้ | ใช้ทำอะไรที่นี่ |
|---|---|---|
| **`PreToolUse`** | บล็อกแล้ว**คืน decision กลับได้** | ขออนุมัติจากแชท ← หัวใจของ Flow B |
| `Stop` | แจ้งเมื่องานจบ | รายงานผลเข้าแชท |
| `Notification` | แจ้งว่ากำลังรออะไร | เสริม — **ตอบกลับไม่ได้** |

> ⚠️ `Notification` แจ้งได้แต่อนุมัติไม่ได้ — ร่างก่อนหน้าเขียนไว้ผิดตัว ถ้าใช้แค่ 2 event นี้ Flow B จะได้แค่ "รู้ว่ามันรออยู่" แต่กดอนุมัติจากมือถือไม่ได้เลย

### ข้อจำกัดที่ Flow B หนีไม่ได้

| เรื่อง | ตัดสิน |
|---|---|
| hook มี timeout ของตัวเอง (สั้นกว่า `holdMaxHours` มาก) | **`hold` ใช้กับ Flow B ไม่ได้** — Flow B รอได้แค่ในกรอบ timeout ของ hook ซึ่งต้องตั้งให้ยาวขึ้นตอน `hook install` |
| daemon ไม่ได้รัน | **fall through** — ตกกลับไปให้ Claude Code ถามในเทอร์มินอลตามปกติ ไม่ใช่ deny ทิ้ง (คุณอยู่หน้าเครื่องอยู่แล้วถ้า daemon ไม่ได้เปิด) |
| hook เป็น process อายุสั้น | ต้องคุยกับ daemon ผ่าน local socket แล้วรอคำตอบ — **daemon ต้องรันอยู่** ซึ่งเป็นเหตุผลที่ `doctor` ต้องจับกรณี "hook ติดตั้งแล้วแต่ daemon ไม่รัน" |
| ferry คุมจำนวน session ไม่ได้ | `run.maxConcurrent` **ไม่มีผลกับ Flow B** — เพดานคุมได้แค่งานที่ ferry รันเอง |
| `notify` ตอน daemon ไม่รัน | **ส่งได้เลย** เป็นการเรียก API ตรง ๆ ไม่คืน exit 4 ไม่งั้น hook พังทุกครั้งที่ไม่ได้เปิด bridge |

`hook install` ต้อง **merge เข้า settings.json ไม่ทับ** + สำรองไฟล์เดิม + ทำเครื่องหมายว่าอันไหนของ ferry เพื่อถอนออกได้สะอาด

---

## 11. `ferry config`

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry config list` | โชว์ทั้งหมด (token ปิดบังเป็น `••••1234`) |
| `ferry config set <key> <value>` | |
| `ferry config edit` | เปิดใน `$EDITOR` — **validate ตอน save** ไม่ผ่าน = ไม่เขียน + เก็บ `.bak` |

`config get` / `unset` / `path` ไม่มี — ใช้ `config list [--json]`, `config edit`, `doctor`

### รูปแบบไฟล์: JSON

```json
{
  "version": 1,
  "defaultProject": "api",
  "users": [
    { "id": "telegram:123456789", "label": "@somchai", "lastSeenAt": "2026-08-17T10:02:00Z" }
  ],
  "projects": [
    { "name": "api",    "path": "D:\\work\\api",    "worktree": true },
    { "name": "web",    "path": "D:\\work\\web",    "worktree": true },
    { "name": "mobile", "path": "D:\\work\\mobile", "worktree": true }
  ],
  "perm": {
    "mode": "default",
    "timeoutSec": 600,
    "onTimeout": "hold",
    "holdMaxHours": 4,
    "remindAt": ["15m", "1h", "-30m"],
    "global": {
      "deny":  ["Read(**/.env)", "Read(**/.ssh/**)", "Bash(rm *)"],
      "ask":   ["Bash(git push*)"],
      "allow": ["Read"]
    },
    "byProject": {
      "api": { "allow": ["Edit(src/**)"] }
    }
  },
  "run":   { "maxConcurrent": 3, "maxWaiting": 10 },
  "queue": { "maxDepth": 50, "perProject": true, "staleUpdateMinutes": 10 },
  "history": { "keepDays": 90 },
  "log":   { "maxSizeMb": 10, "keep": 5 },
  "channels": {
    "telegram": { "maxMessageChars": 3500, "progressEditSec": 5 }
  }
}
```

`secrets.json` แยกไฟล์ ถือแค่ token — `{ "version": 1, "tokens": { "telegram": "…" } }`

`remindAt` ค่าติดลบ = นับถอยหลังจากเวลาหมดอายุ (`-30m` = 30 นาทีก่อนหมด)

| ข้อกำหนดของไฟล์ config | เพราะ |
|---|---|
| `"version": 1` ที่หัวไฟล์ | วันที่โครง perm เปลี่ยน จะ migrate ได้ ถ้าไม่ใส่วันแรกจะเจ็บ |
| **atomic write** — เขียน temp แล้ว rename | daemon ตายกลาง write = config พัง = `start` ไม่ขึ้นอีกเลย (exit 3) |
| key order คงที่ + indent 2 space | diff อ่านได้ตอนเอาไปเก็บใน git |
| validate ตอน `config edit` save | JSON ไม่มี comment แลกมากับพังง่ายตอน hand-edit ต้องจับตรงนั้น ไม่ใช่ตอน start |
| path ใน JSON ต้อง escape `\\` บน Windows | `"D:\\work\\api"` — จุดที่คนแก้มือพลาดบ่อยที่สุด อีกเหตุผลที่ต้อง validate |

### `config set` ตอน daemon กำลังรัน

daemon **watch ไฟล์แล้ว reload เอง** — `perm.*`, `users`, `run.*`, `queue.*`, `log.*`, `channels.*` มีผลทันที
เปลี่ยน token ต้อง restart (ต้องต่อ `getUpdates` ใหม่) — `config set` / `channel add` ต้องบอกตรง ๆ ว่า "ต้อง `ferry stop` แล้ว `ferry start`"

> ถ้าไม่มีข้อนี้ คนจะ `perm deny add` ตอนเห็นอะไรผิดปกติ แล้วคิดว่ากันไว้แล้ว ทั้งที่ daemon ยังถือกฎเก่าอยู่

---

## 12. `ferry service`

| คำสั่ง | ทำอะไร |
|---|---|
| `ferry service install` | systemd user unit (Linux) / Task Scheduler (Windows) |
| `ferry service uninstall` | |

`service status` ไม่มี — `status` / `doctor` บอกอยู่แล้ว

> ⚠️ **เปิด auto-start = บอทมีชีวิตทุกครั้งที่เครื่องเปิด แม้คุณไม่ได้อยู่** — ต้องพิมพ์ยืนยัน ไม่ใช่กด `y`
> **ปฏิเสธถ้า allowlist ว่าง** — "เปิดเองทุกครั้งที่บูต + ไม่มีใครมีสิทธิ์สั่ง" คือตั้งไว้ผิดแน่ ๆ

สำหรับสถานการณ์นี้ `service install` มีประโยชน์จริง (เครื่องอยู่บ้าน คุณไม่อยู่) — แต่ต้องมาคู่กับ `doctor` ที่เตือนเรื่อง sleep ไม่งั้น auto-start ก็ไม่ช่วยอะไรถ้าเครื่องหลับ

---

## 13. สัญญาของ channel adapter

พอมีสัญญานี้ การเพิ่ม Messenger / Slack / LINE = เขียน adapter ตัวเดียว **ไม่ต้องแตะคำสั่งเลย**

| ความสามารถ | ใช้ทำอะไร | ถ้าทำไม่ได้ |
|---|---|---|
| รับข้อความ (poll / webhook) | รับคำสั่ง | ไม่ผ่าน — เป็น channel ไม่ได้ |
| id ผู้ส่งที่คงที่ | allowlist | ไม่ผ่าน |
| ส่งข้อความ | รายงานผล | ไม่ผ่าน |
| **แก้ข้อความเดิม** | progress bar | fallback: ส่งใหม่ทุก 30 วิ หรือไม่มี progress |
| **ปุ่ม + callback** | อนุมัติ permission | fallback: ตอบเป็นข้อความ `y`/`n` (ช้าและพลาดง่าย) |
| ส่งไฟล์แนบ | ผลลัพธ์ยาว | fallback: ตัด + `ferry job show 42` |
| เพดานความยาว + rate limit | คุมการส่ง | ต้องประกาศตัวเลข |

### Telegram — ข้อจำกัดที่กำหนดดีไซน์

| ข้อจำกัด | ผลต่อดีไซน์ |
|---|---|
| ข้อความละ **4096 ตัวอักษร** | ตัดที่ `maxMessageChars` (3500 เผื่อ prefix/footer) + **ส่งฉบับเต็มเป็นไฟล์แนบ** + บอก `ferry job show 42` |
| **~1 ข้อความ/วินาที/chat** | ส่งออกผ่านคิวเดียวมี backoff เคารพ `retry_after` — และเป็นเหตุผลที่ progress ใช้ **edit ข้อความเดิม** ไม่ส่งใหม่ ยิ่งสำคัญเมื่อ 3 โปรเจ็คยิงพร้อมกัน |
| **`getUpdates` มี consumer ได้ทีละตัว** | daemon ได้ตัวเดียว, `channel add` ห้ามรันตอน daemon รัน, `--profile` ที่ token ซ้ำต้องถูกปฏิเสธ, `doctor` ตรวจ 409 |
| **update ที่ยังไม่ดูดค้างไว้ 24 ชม.** | `stop` ทำหน้าที่ pause ได้ฟรี — แต่ต้องทิ้งข้อความเก่ากว่า `staleUpdateMinutes` ตอน start |
| ปุ่มเก่าในแชทกดได้ตลอด | approval ตัดสินได้ครั้งเดียว ตัดสินแล้ว edit ปุ่มออก |
| bot token = สิทธิ์ทั้งหมดของบอท | `secrets.json` แยกไฟล์, `panic --revoke-token`, เปิด Two-Step Verification ที่บัญชี Telegram |

### Messenger — ยังไม่ทำ แต่รู้แล้วว่าจะเจออะไร

**นโยบายหน้าต่าง 24 ชั่วโมงของ Facebook** — ส่งข้อความหาผู้ใช้ได้เฉพาะในกรอบเวลาหลังเขาทักล่าสุด
→ ขัดกับ `holdMaxHours` และการเตือนซ้ำโดยตรง: งานที่ค้างข้ามคืนอาจส่งปุ่มเตือนไม่ได้เลย
→ ต้องแก้ตอนทำ adapter ไม่ใช่ตอนออกแบบคำสั่ง

---

## 14. ติดตั้งและอัปเดต

**ช่องทางแจก: GitHub Releases** — binary ไฟล์เดียวต่อ platform ไม่มี package manager ไม่มี registry ให้ดูแล

Bun compile ฝัง runtime มาในไฟล์ ดังนั้นการติดตั้งคือ **วางไฟล์ให้ PATH มองเห็น** เท่านั้น ไม่ต้องลง Node ไม่ต้องลง Bun

### สร้าง 3 platform จากเครื่องเดียว

```bash
bun build src/index.ts --compile --minify --target=bun-windows-x64  --outfile dist/ferry-win32-x64.exe
bun build src/index.ts --compile --minify --target=bun-linux-x64    --outfile dist/ferry-linux-x64
bun build src/index.ts --compile --minify --target=bun-darwin-arm64 --outfile dist/ferry-darwin-arm64

gh release create v0.1.0 dist/* --notes-file CHANGELOG.md
```

ไม่ต้องมี CI ตั้งแต่ต้น — cross-compile ได้จากเครื่อง Windows เครื่องเดียว
ชื่อ asset ต้องเป็นรูปแบบ `ferry-<os>-<arch>` คงที่ เพื่อให้เขียน install script ประกอบ URL ได้ทีหลัง และแนบ `SHA256SUMS.txt` ไว้ด้วย

### ติดตั้ง

| OS | วาง binary ที่ | หมายเหตุ |
|---|---|---|
| Windows | `%LOCALAPPDATA%\Programs\ferry\ferry.exe` แล้วเพิ่มโฟลเดอร์เข้า PATH | SmartScreen เตือนครั้งแรก — More info → Run anyway |
| Linux | `~/.local/bin/ferry` + `chmod +x` | — |
| macOS | `~/.local/bin/ferry` + `chmod +x` | Gatekeeper บล็อกถ้าโหลดผ่าน browser |

> 🎯 **โหลดด้วย `gh release download` หรือ `curl` ไม่ใช่ browser**
> ไฟล์ที่ browser โหลดมาจะถูกติดป้าย (Zone.Identifier บน Windows, `com.apple.quarantine` บน macOS)
> แต่ `curl` กับ `gh` ไม่ติดป้ายให้ → **ไม่ต้องพิมพ์ `xattr -d` และไม่เจอ SmartScreen prompt แบบไฟล์ที่โหลดมา**
> ประหยัดค่า code signing cert (Apple ~$99/ปี, Windows EV ~$200–400/ปี) ไปได้ทั้งหมดสำหรับการใช้เองและแจกในทีม

### อัปเดต

**ไม่ทำ auto-update** — เครื่องมือที่ถือ token และฝัง hook อยู่ใน Claude Code ไม่ควรเปลี่ยนตัวเองเงียบ ๆ

| ชั้น | ทำอะไร |
|---|---|
| แจ้งว่ามีใหม่ | `ferry doctor` ยิง `api.github.com/repos/<you>/ferry/releases/latest` เทียบ tag กับเวอร์ชันตัวเอง แล้วบอก — ไม่โหลดให้ |
| เปลี่ยน binary | ทับไฟล์เอง · **Phase 1 ไม่มี daemon จึงทับได้ตรง ๆ** (Windows เขียนทับ `.exe` ที่กำลังรันไม่ได้ — เป็นปัญหาของเฟสหลังที่มี daemon) |
| `config.json` | อ่าน `"version"` ตอน start แล้ว **migrate ขึ้นทีละขั้น + สำรอง `.bak`** — ต้องมีตั้งแต่ Phase 1 เพราะทำย้อนหลังไม่ได้ |
| `jobs.db` | schema migration ใน transaction — ประวัติต้องไม่หาย (เริ่มมีของจริงตั้งแต่ Phase 3) |
| `claude` CLI | `doctor` เช็คว่าเวอร์ชัน Claude Code ที่ติดตั้งยังเข้ากับที่ ferry คาดไว้ — ถ้าสัญญาของ hook เปลี่ยน ferry จะเพี้ยนแบบเงียบ ๆ |

### ถอนออก — ลำดับสำคัญ

ferry แตะของนอกตัวเอง 3 ที่ ถอนผิดลำดับแล้วเหลือขยะ

```bash
ferry stop                 # ถ้ามี daemon (Phase 3+)
ferry hook uninstall       # ถอนแค่ hook ที่ ferry ใส่ ไม่แตะของคนอื่น
ferry service uninstall    # ถ้าติดตั้งไว้ (Phase 4)
ferry channel rm telegram  # ลบ token + บอกวิธี revoke ที่ @BotFather
# แล้วค่อยลบ binary กับโฟลเดอร์ข้อมูล
```

การลบ binary ทิ้งเฉย ๆ จะทำให้ **hook ค้างอยู่ใน `settings.json`** แล้ว Claude Code จะพยายามเรียกคำสั่งที่ไม่มีอยู่ทุกครั้งที่ทำงานจบ

### ที่ต้องยอมรับจากการเลือก GitHub Releases

| เรื่อง | ความจริง |
|---|---|
| ขนาดไฟล์ | **~113 MB ต่อ platform** (วัดจาก v1.0.0 ด้วย `--minify`) เพราะ Bun ฝัง runtime มา — ราคาของ "ไม่ต้องลง runtime อะไรเลย" |
| PATH | ต้องตั้งเอง ครั้งเดียว |
| ไม่มี `npm uninstall -g` ให้ใช้ | จึงต้องมี `ferry uninstall` ในเฟสที่ 2 ไม่ใช่ Phase 4 |
| ชื่อ `ferry` บน npm ถูกจองแล้ว | ไม่กระทบ เพราะไม่ได้ publish ที่ npm — ถ้าวันหนึ่งจะไป ใช้ scoped name (`@you/ferry`) แล้วชื่อคำสั่งยังเป็น `ferry` ได้เหมือนเดิม |

---

## Global Flags

| Flag | ผล |
|---|---|
| `--json` | output เป็น JSON — คำสั่งที่ stream (`start`, `logs -f`, `status --watch`) เป็น **JSONL บรรทัดละ event** |
| `--config <path>` | ใช้ config อื่น |
| `--profile <name>` | สลับชุดตั้งค่า — **ปฏิเสธถ้าสอง profile ใช้ token เดียวกัน** เพราะจะแย่ง `getUpdates` |
| `-v` / `--verbose`, `-q` / `--quiet`, `--no-color` | |
| `-y` / `--yes` | ข้ามการถามยืนยัน — **ยกเว้น `service install`, `perm deny rm`, `project rm --rm-worktree`, `project add --no-worktree`** |
| `--version` | เวอร์ชัน ferry |

`--project <name>` ไม่ใช่ global — มีเฉพาะคำสั่งที่ทำงานกับ project จริง (`perm *`, `job list`, `notify`)

---

## Exit Codes

| Code | ความหมาย |
|---|---|
| `0` | สำเร็จ |
| `1` | error ทั่วไป |
| `2` | ใช้คำสั่งผิด |
| `3` | ยังไม่ได้ `init` / config พัง |
| `4` | daemon ไม่ได้รันอยู่ — หรือรันอยู่ทั้งที่คำสั่งนี้ต้องการให้หยุด (`channel add`) |
| `5` | `doctor` เจอปัญหา |
| `6` | **หมดเวลารออนุมัติ — ไม่มีใครกด** |
| `7` | ถูกปฏิเสธ (กฎ `deny` หรือคนกดปฏิเสธ) |

> แยก `6` ออกจาก `7` เพราะ "กฎบอกว่าไม่" กับ "ไม่มีใครอยู่ตอบ" ต้องแก้ต่างกันคนละเรื่อง — และในสถานการณ์นี้ `6` จะเกิดบ่อย script ที่เรียก ferry ต้องแยกออกได้

---

## โครงไฟล์บนเครื่อง

```
Windows: %APPDATA%\ferry\        Linux: ~/.config/ferry/
├── config.json      # ตั้งค่าทั้งหมด — ไม่มี secret, มี "version"
├── secrets.json     # token เท่านั้น — chmod 600 (Linux)
├── jobs.db          # SQLite — job + tool call + approval history (prune ตาม history.keepDays)
├── ferry.log        # หมุนเมื่อเกิน log.maxSizeMb
├── ferry.log.1 …    # เก็บไม่เกิน log.keep ไฟล์
├── ferry.pid
├── ferry.sock       # local socket ให้ hook คุยกับ daemon (Flow B)
└── worktrees/
    ├── api/         # git worktree แยกต่อ project — นอก repo เสมอ
    ├── web/
    └── mobile/
```

ใช้ `bun:sqlite` ที่มีมากับ Bun อยู่แล้ว — เก็บ history ได้โดยไม่เพิ่ม dependency สักตัว

### Cross-platform gotcha

| เรื่อง | Windows | Linux |
|---|---|---|
| Config path | `%APPDATA%\ferry\` | `~/.config/ferry/` (XDG) |
| Token | `%APPDATA%` เป็น per-user อยู่แล้ว | ต้อง `chmod 600` |
| Daemon | ไม่มี `fork` → detached spawn + PID file | systemd user unit ได้ |
| Local socket (Flow B) | named pipe | unix socket |
| Project path ใน config | `D:\...` (escape `\\` ใน JSON) | `/home/...` → **ห้าม hardcode separator** |
| `chmod` | เป็น no-op — ต้องข้าม ไม่ใช่ error | ปกติ |
| ตรวจ PID ว่าเป็น ferry จริง | เทียบชื่อ image | อ่าน `/proc/<pid>/cmdline` |
| เครื่องหลับ | ต้องเตือนเรื่อง power plan | systemd inhibit / logind |

---

## แบ่งเฟส

> **ลำดับการสร้างไม่ใช่ลำดับความสำคัญ** — ปลายทางคือ Flow A เพราะเป็นทางเดียวที่คุมคิวและเพดานของหลายโปรเจ็คได้
> แต่เริ่มจากครึ่งแรกของ Flow B (แจ้งเตือน) เพราะมันใช้ได้จริงในสัปดาห์แรก
> และ **ไม่แขวนอยู่กับ 2 ข้อที่ยังยืนยันไม่ได้** จึงเริ่มเขียนได้ทันทีโดยไม่ต้องรออะไร

| Phase | ได้อะไร | คุณค่าที่ได้ |
|---|---|---|
| **1** | รู้ว่า Claude ติดหรือเสร็จ จากมือถือ | รู้ — แต่ยังทำอะไรไม่ได้ |
| **2** | กด allow / deny จากมือถือให้ session ที่คุณเปิดเอง | ไม่ต้องเดินกลับมาที่โต๊ะ |
| **3** | สั่งงานใหม่จากแชท หลายโปรเจ็คพร้อมกัน | ไม่ต้องอยู่บ้านเลย |
| **4** | ขัดเงาให้แจกทีมได้ | — |

### Phase 1 — แจ้งเตือนขาออกเท่านั้น · ไม่มี daemon

```
CLI (8)
  init  doctor
  channel add / list / rm
  notify
  hook install / uninstall
  config list / set
```

**พฤติกรรมที่นับเป็น Phase 1 ไม่ใช่ของแถม:**

- ผูกแชทด้วย **โค้ดสุ่ม** (`/link 4821`) ไม่ผูก chat แรกที่ทักมา
- hook แค่ **`Notification` + `Stop`** — ห้ามแตะ `PreToolUse` / `PostToolUse` เพราะยิงทุก tool call แล้วถ่วง session ของคุณเองโดยไม่ได้อะไรเพิ่ม
- **`notify --from-hook` คืน exit 0 เสมอ** ไม่ว่าจะส่งได้หรือไม่ — session ของคุณต้องไม่สะดุดเพราะเน็ตหลุด
- **prefix `[api]` จาก cwd ที่ hook ส่งมา** — ไม่มีอันนี้ = เปิด 3 session แล้วแยกไม่ออกว่าอันไหน = ไร้ประโยชน์
- ตัดข้อความที่ 3,500 ตัวอักษร (เพดาน Telegram คือ 4,096)
- **`outbox.jsonl`** — ส่งไม่สำเร็จให้ retry 2 ครั้ง แล้วเก็บไว้ flush ตอน `notify` ครั้งถัดไป · `doctor` บอกว่ามีของค้างกี่ชิ้น
- migrate `config.json` ตาม `"version"` ตอน start + atomic write
- `doctor` เทียบเวอร์ชันกับ GitHub Releases แล้วบอกว่ามีใหม่

**ไม่มีในเฟสนี้เลย:** daemon · `jobs.db` · perm engine · ปุ่มอนุมัติ · คิว · worktree · คำสั่งในแชท · allowlist ในความหมายเดิม

> ⭐ ผลพลอยได้ด้านความปลอดภัย: **ไม่มีขาเข้าที่รันอะไรได้ = ไม่มีทางให้ใครสั่งงานเครื่องคุณ**
> ความเสี่ยงเหลือแค่ "ใครถือ token อ่านข้อความที่คุณส่งเข้าบอทได้ + ส่งข้อความปลอมในนามบอทได้" ซึ่งเบากว่า shell access คนละโลก
>
> ⚠️ ข้อจำกัดที่ต้องยอมรับ: ได้ noti แล้วยังต้อง **เดินกลับมาที่เครื่อง** เพื่อกด Allow — ประมาณ 30% ของคุณค่าปลายทาง

### Phase 2 — อนุมัติจากมือถือ (Flow B)

```
+ hook PreToolUse         + ferry.sock (hook ↔ daemon เบา ๆ)
+ perm allow|ask|deny add / rm,  perm list,  perm test,  perm preset
+ approve  deny           + jobs.db (job source: local)
+ ปุ่ม 4 ตัวในแชท + กฎ 4 ข้อของปุ่ม "ตลอด"
+ notify --file           + ferry uninstall
```

- `hold` **ใช้กับ Flow B ไม่ได้** — hook มี timeout ของตัวเอง ต้องตั้งให้ยาวขึ้นตอน `hook install` และรอได้แค่ในกรอบนั้น
- daemon ไม่รัน → **fall through** ให้ Claude Code ถามในเทอร์มินอลตามปกติ ไม่ใช่ deny ทิ้ง
- `doctor` ต้องจับ "hook ติดตั้งแล้วแต่ daemon ไม่รัน" ให้ได้ เพราะเป็นความพังแบบเงียบ
- **redaction** ก่อนส่งออกและก่อนเขียน log — ปิดบังอะไรที่หน้าตาเหมือน token / key / connection string

### Phase 3 — สั่งงานจากแชท (Flow A)

```
+ start  stop  status  logs  panic
+ user add / list / rm     + project add / list / reset / rm
+ job list / show / kill
+ คำสั่งในแชท (9): ข้อความธรรมดา · <project>: <prompt> · /pending /status /project /new /stop /link /help
```

- คิวแยกต่อ project + ขนานข้าม project + `run.maxConcurrent` 3 (ถึง 5) / `run.maxWaiting` 10
- `onTimeout: hold` + `holdMaxHours` 4 ชม. + เตือน 3 จังหวะ (15 นาที · 1 ชม. · 30 นาทีก่อนหมด)
- worktree **บังคับ** สำหรับงานที่เขียนไฟล์
- prefix `[api #42]` + echo project กลับตอนรับงาน
- progress ที่ edit ทับตัวเอง + ปุ่ม ⏹ + ลดความถี่เมื่อไม่มีใครตอบ
- ทิ้งข้อความเก่ากว่า `staleUpdateMinutes` ตอน start
- เงียบกับคนนอก allowlist + แจ้งเจ้าของ
- แจ้งเข้าแชทเมื่อเน็ตขาด-กลับมา
- **reconcile ตอน start** + `run.jobTimeoutMin` (ดู [Lifecycle](#6-lifecycle))
- log rotation + prune ประวัติอัตโนมัติ

### Phase 4 — ขัดเงา

```
service install / uninstall    --profile    status --watch
doctor --fix    config export / import    Telegram Topics (1 topic ต่อ project)
```

**Phase 1 = 8 คำสั่ง** ใช้ได้จริงตั้งแต่สัปดาห์แรก · ปลายทางรวมทุกเฟส ≈ 30 CLI + 9 ในแชท

---

## เคาะแล้ว

| เรื่อง | สรุป |
|---|---|
| **ชื่อ binary** | **`ferry`** — 5 ตัวพิมพ์ลื่น ไม่ชนคำสั่งที่มีอยู่ทั้ง 3 platform สื่อ "รับส่งสองทาง" ตรงกับที่ binary ตัวเดียวทำทั้ง notify และ bridge · *(ชื่อ `ferry` บน npm ถูกจองไว้ตั้งแต่ 2015 แต่ไม่กระทบ เพราะแจกผ่าน GitHub Releases)* |
| **ช่องทางแจก** | **GitHub Releases** — binary ต่อ platform, cross-compile จากเครื่องเดียว, ไม่มี registry ให้ดูแล · โหลดด้วย `gh` / `curl` เพื่อเลี่ยง quarantine กับ SmartScreen แทนการซื้อ cert |
| **ลำดับการสร้าง** | เริ่มจากครึ่งแรกของ Flow B (แจ้งเตือน) ไม่ใช่ Flow A ที่เป็นปลายทาง — เพราะใช้ได้จริงในสัปดาห์แรกและไม่แขวนกับ 2 ข้อที่ยังยืนยันไม่ได้ |
| **Config format** | **JSON** — ไฟล์นี้เครื่องเขียนบ่อยกว่าคนเขียน comment ของ TOML หายอยู่ดีตอนเครื่อง rewrite และ TOML writer ที่รักษา comment ได้ต้องพึ่ง dep ก้อนใหญ่ ขัดหลักการข้อ 5 |
| **`bot` → `channel`** | โปรแกรมคือตัวกลางกับ 3rd party หลายเจ้า ชื่อคำสั่งต้องไม่ผูกกับ Telegram — id ผู้ใช้มี prefix channel ในตัว (`telegram:123`) ใช้ allowlist เดียว |
| **จำนวนคำสั่ง** | ตัดจาก ~60 → 30 CLI ด้วยหลักการข้อ 6 — setting ไป `config set`, view ไปรวมกับ `status`/`doctor`, ของที่ทำครั้งเดียวไปอยู่ใน `init` |
| **Flow A เป็นตัวเอก** | "หลายโปรเจ็คพร้อมกัน" ต้องมีคนจัดคิวและบังคับเพดาน ซึ่ง hook ทำไม่ได้เพราะ session เกิดจากมือคุณเปิด — Flow B ลงไป Phase 2 |
| **คิว** | **แยกต่อ project ขนานข้าม project** (พลิกจาก "คิวเดียว" ที่ร่างไว้ก่อนรู้สถานการณ์) — `maxConcurrent` 3 ตั้งได้ถึง 5 |
| **`onTimeout`** | **`hold`** เป็น default ไม่ใช่ `deny` — `deny` ทำให้กลับมาเจอทุกโปรเจ็คล้มตั้งแต่นาทีที่ 10 ส่วน `hold` ปลอดภัยเท่ากันแต่ไม่ทิ้งงาน |
| **`holdMaxHours`** | **4 ชั่วโมง ปรับได้** — เกินกว่านั้นแผนคือ remote เข้าเครื่องเอง จึงต้องเตือน 30 นาทีก่อนหมดอายุเพื่อให้มีจังหวะตัดสินใจ |
| **id ของ approval** | `<job>.<n>` — และ session ที่คุณเปิดเองก็นับเป็น job (`source: local`) ทำให้ `approve`/`deny`/`job show` ใช้ชุดเดียวได้ทั้งสอง flow |
| **`ferry deny` vs `perm deny`** | เก็บทั้งคู่ — `perm deny` มี noun นำหน้าเสมอ และ approval id (`42.1`) ต่างจาก rule pattern ชัดเจน |

ชื่อที่ตัดออก: `relay` (ชนกับ Relay GraphQL ของ Meta + ชื่อ npm ถูกจอง), `courier` (ชน Courier MTA และ courier.com ที่เป็น SaaS ส่ง notification), `alerthelper` (ยาวเกินสำหรับของที่พิมพ์วันละหลายสิบครั้ง)

---

## ต้องยืนยันก่อนเขียนโค้ด

สองข้อนี้ **เปลี่ยนดีไซน์ได้ถ้าผลไม่เป็นอย่างที่คาด** ต้องตรวจกับของจริงก่อน ไม่ใช่เดา

> ✅ **Phase 1 ไม่ใช้ทั้งสองข้อ** — ไม่มีการอนุมัติ และ ferry ไม่ได้รัน Claude เอง
> เริ่มเขียน Phase 1 ได้ทันทีโดยไม่ต้องรอ แล้วไปตรวจสองข้อนี้ตอนจะขึ้น Phase 2

| # | ต้องตรวจ | ถ้าไม่เป็นอย่างที่คาดต้องแก้อะไร |
|---|---|---|
| **1** | `PreToolUse` hook ของ Claude Code เวอร์ชันที่ติดตั้ง **คืน decision (allow/deny) กลับเข้า session ได้จริงมั้ย** และ timeout ตั้งยาวได้เท่าไร | Flow B ทั้งอันต้องออกแบบใหม่ — อาจเหลือแค่ "แจ้งเตือน" ไม่มีอนุมัติ |
| **2** | ตอน `canUseTool` callback บล็อกรออยู่ **Agent SDK ต้องคง process ไว้มั้ย** หรือ serialize session ทิ้งไว้แล้ว resume ทีหลังได้ | ถ้าต้องคง process ไว้ งาน `waiting` กิน RAM ตัวละก้อน → `maxWaiting` 10 อาจสูงเกิน ต้องตั้งตามแรมเครื่อง |

---

## Backlog

รู้ว่าอยู่ตรงไหน แต่ยังไม่ทำ:

- `channel add` ให้ daemon ช่วยผูก (ไม่ต้อง `stop` ก่อน)
- `job retry <id>` — ตอนนี้ใช้ส่งข้อความซ้ำในแชท + copy prompt จาก `job show`
- `restart`, `pause` / `resume` — `stop`/`start` ทำได้ครบแล้ว
- install script (`irm | iex` / `curl | sh`) ที่ตั้ง PATH ให้ — ตอนนี้วางไฟล์เองครั้งเดียวจบ
- `ferry update` ที่โหลดและสลับไฟล์ให้เอง — ตอนนี้ `doctor` แค่บอกว่ามีเวอร์ชันใหม่
- publish ขึ้น npm ด้วย scoped name ถ้าวันหนึ่งต้องแจกให้คนที่ไม่อยากตั้ง PATH เอง
- `VACUUM` sqlite หลัง prune
- นับ token ต่อ project + เตือนเมื่อใกล้โควต้า (สำคัญขึ้นเมื่อรัน 3–5 ตัวขนาน)
- เก็บ token ด้วย DPAPI (Windows) / keyring (Linux) แทนไฟล์ธรรมดา
- `job show --watch` ดูงานที่กำลังรันจาก terminal

---

## ข้อจำกัดที่ต้องรู้ก่อนแจกให้ทีม

Anthropic ไม่อนุญาตให้เอา claude.ai login/โควต้าไปให้บุคคลที่สามใช้ผ่าน product ที่สร้างด้วย Agent SDK

- ✅ **แจก binary ให้แต่ละคนรันบนเครื่องตัวเอง ด้วยบัญชี Claude Code ของตัวเอง** — อยู่ในกรอบ ไม่ต้องจ่ายเพิ่ม
- ⚠️ **เปิดบอทตัวเดียวให้หลายคนสั่ง** — คนอื่นกินโควต้าแพ็กเกจคุณ เข้าข่ายที่ห้าม + log แยกคนไม่ออก
- ถ้าจะทำแบบหลังจริง ๆ ต้องเปลี่ยนไปใช้ `ANTHROPIC_API_KEY` (จ่ายรายโทเค็น)

**`ferry` ถูกออกแบบมาให้เป็นแบบแรก** — one binary, one user, one machine, หลาย project

---

## ข้อกำหนดความปลอดภัยที่ตกลงไว้แล้ว

- ❌ ห้ามใช้ `--dangerously-skip-permissions` บนช่องทางที่รับข้อความจากภายนอก
- ✅ บังคับ allowlist เสมอ — allowlist ว่าง = ปฏิเสธทุกคน
- 🔗 ผูกแชทด้วยโค้ดที่สุ่มมา **ไม่ใช่ผูก chat แรกที่ทักมา**
- 🤐 คนนอก allowlist = เงียบ + log + แจ้งเจ้าของ (จำกัด 1 ครั้ง/ชั่วโมง/คน)
- 🔑 **bot token = shell access บนเครื่องนี้** — เปิด Two-Step Verification กัน SIM swap
- 🚫 deny rule กัน `.env`, `~/.ssh`, secrets — **deny ชนะทุกกฎและทุก scope เสมอ**
- 🎯 ปุ่ม "ตลอด" เขียนกฎได้แค่ **ระดับ project** + ยืนยันสองชั้น + ห้ามกว้างกว่า tool call จริง
- 🚪 **ห้ามออกจาก worktree โดยไม่มีคนกด** — `git push` / merge เข้า main อยู่ใน `ask` ตลอด ไม่มี "ตลอด" ให้กด
- ⏳ หมดเวลา = `hold` ไม่ใช่ปล่อยผ่าน — และหมด `holdMaxHours` = ปฏิเสธ ไม่ใช่อนุมัติ
- 🌱 ไม่ส่ง environment ทั้งก้อนเข้า subprocess — ส่งเท่าที่จำเป็น
- 💉 **prompt injection ตอนไม่มีใครดูคือความเสี่ยงหลักของสถานการณ์นี้** ไม่ใช่ความเสี่ยงรอง
- 🔌 auto-start ต้องตั้งใจ + `service install` ปฏิเสธถ้า allowlist ว่าง
- 🌳 งานที่เขียนไฟล์ได้ รันใน git worktree แยกที่ไม่มี `.env` และ credential — **บังคับ ไม่ใช่ทางเลือก**
- 🙈 **redaction ก่อนส่งออกและก่อนเขียน log** — ปิดบังอะไรที่หน้าตาเหมือน token / API key / connection string เป็น `••••` เพราะ **จุดรั่วอันดับหนึ่งคือ secret ที่หลุดมาใน output ของ Claude เอง** ไม่ใช่การที่ Claude ไปอ่าน `.env` และ deny rule กันข้อแรกไม่ได้เลย
- ☁️ ทุกอย่างที่ส่งเข้าแชทไปอยู่บนเซิร์ฟเวอร์ Telegram — chat กับบอทเป็น cloud chat **ไม่ใช่ end-to-end encrypted** และไฟล์แนบอยู่ที่นั่นจนคุณลบเอง
