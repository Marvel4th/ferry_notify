#!/usr/bin/env bun
/**
 * ferry — ตัวกลางระหว่าง Claude Code (Agent SDK) กับ 3rd party messaging
 *
 * Phase 1: แจ้งเตือนขาออกเท่านั้น
 *   ไม่มี daemon · ไม่มี jobs.db · ไม่มี perm engine · ไม่มีปุ่มอนุมัติ
 *   ไม่มีขาเข้าที่รันอะไรได้ = ไม่มีทางให้ใครสั่งงานเครื่องนี้
 */

import { VERSION } from "./version.ts";
import * as ui from "./ui.ts";
import { init } from "./commands/init.ts";
import { doctor } from "./commands/doctor.ts";
import { channelAdd, channelList, channelRm } from "./commands/channel.ts";
import { notify } from "./commands/notify.ts";
import { hookInstall, hookUninstall } from "./commands/hook.ts";
import { configList, configSet } from "./commands/config.ts";
import { install, uninstall } from "./commands/install.ts";
import { logLine } from "./log.ts";

/* ------------------------------ exit codes ------------------------------ */
// 0 สำเร็จ · 1 error ทั่วไป · 2 ใช้คำสั่งผิด · 3 ยังไม่ได้ init / config พัง · 5 doctor เจอปัญหา

const HELP = `
ferry ${VERSION} — แจ้งเตือนงาน Claude Code เข้า Telegram

  ferry init                        ตั้งค่าครั้งแรก (token → ผูกแชท → hook → ตรวจ)
  ferry doctor [--test] [--fix]     ตรวจทุกอย่าง · --test ยิงข้อความจริง · --fix ส่ง outbox ที่ค้าง
  ferry notify "<ข้อความ>"           ส่งข้อความเข้าแชท (รับ stdin ได้)
  ferry hook install [--scope ..]   ติดตั้ง hook เข้า Claude Code (Notification, Stop)
  ferry hook uninstall              ถอน hook ของ ferry ออก ไม่แตะของคนอื่น
  ferry channel add telegram        ต่อบอทใหม่ / เปลี่ยน token
  ferry channel list                ดู channel + ปลายทางที่ผูกไว้
  ferry channel rm telegram         ลบ token ออกจากเครื่อง
  ferry config list                 ดูค่าทั้งหมด (token ปิดบัง)
  ferry config set <key> <value>    แก้ค่า
  ferry install                     วางตัวเองที่ที่ควรอยู่ + เพิ่มเข้า PATH
  ferry uninstall                   ตัดการเชื่อมต่อ → เคลียร์ข้อมูล → ถอนตัวเองออก

flags ที่ใช้ได้ทุกคำสั่ง
  --json          output เป็น JSON
  -q, --quiet     เงียบ
  -y, --yes       ข้ามการถามยืนยัน
  --no-color      ไม่ใส่สี
  -h, --help      ช่วยเหลือ
  --version       เวอร์ชัน

ข้อมูลเก็บที่  %APPDATA%\\ferry\\  (Windows)  ·  ~/.config/ferry/  (Linux, macOS)
`.trimStart();

type Parsed = {
  positional: string[];
  flags: Set<string>;
  values: Map<string, string>;
};

const FLAGS_WITH_VALUE = new Set(["--scope", "--project", "--config", "--dir"]);

function parse(argv: string[]): Parsed {
  const positional: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string>();

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("-")) {
      positional.push(a);
      continue;
    }
    // --key=value
    const eq = a.indexOf("=");
    if (a.startsWith("--") && eq > 2) {
      values.set(a.slice(0, eq), a.slice(eq + 1));
      continue;
    }
    if (FLAGS_WITH_VALUE.has(a)) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        values.set(a, next);
        i++;
        continue;
      }
    }
    flags.add(a);
  }

  return { positional, flags, values };
}

async function run(argv: string[]): Promise<number> {
  const { positional, flags, values } = parse(argv);

  ui.setOutputMode({
    json: flags.has("--json"),
    quiet: flags.has("-q") || flags.has("--quiet"),
  });

  if (flags.has("--version")) {
    if (ui.isJson()) ui.json({ version: VERSION });
    else process.stdout.write(`ferry ${VERSION}\n`);
    return 0;
  }

  const [cmd, sub, ...rest] = positional;

  if (!cmd || flags.has("-h") || flags.has("--help")) {
    process.stdout.write(HELP);
    return cmd ? 0 : 2;
  }

  const yes = flags.has("-y") || flags.has("--yes");

  switch (cmd) {
    case "init":
      return init({ force: flags.has("--force"), yes });

    case "doctor":
      return doctor({
        test: flags.has("--test"),
        offline: flags.has("--offline"),
        fix: flags.has("--fix"),
      });

    case "notify":
      return notify(positional.slice(1), {
        fromHook: flags.has("--from-hook"),
        project: values.get("--project"),
        stdin: flags.has("--stdin"),
      });

    case "channel": {
      if (sub === "add") {
        if (!rest[0]) {
          ui.errLine("ferry: ระบุชนิดด้วย — ferry channel add telegram");
          return 2;
        }
        return channelAdd(rest[0], { stdin: flags.has("--stdin"), yes });
      }
      if (sub === "list" || sub === undefined) return channelList();
      if (sub === "rm") {
        if (!rest[0]) {
          ui.errLine("ferry: ระบุชนิดด้วย — ferry channel rm telegram");
          return 2;
        }
        return channelRm(rest[0], yes);
      }
      ui.errLine(`ferry: ไม่รู้จัก "channel ${sub}" — มี add, list, rm`);
      return 2;
    }

    case "hook": {
      const scope = values.get("--scope") === "project" ? "project" : "user";
      if (sub === "install") return hookInstall({ scope, yes });
      if (sub === "uninstall") return hookUninstall({ scope, yes });
      ui.errLine(`ferry: ไม่รู้จัก "hook ${sub ?? ""}" — มี install, uninstall`);
      return 2;
    }

    case "config": {
      if (sub === "list" || sub === undefined) return configList();
      if (sub === "set") return configSet(rest[0], rest.slice(1).join(" ") || undefined);
      ui.errLine(`ferry: ไม่รู้จัก "config ${sub}" — มี list, set`);
      return 2;
    }

    case "install":
      return install({
        dir: values.get("--dir"),
        noPath: flags.has("--no-path"),
        dryRun: flags.has("--dry-run"),
      });

    case "uninstall":
      return uninstall({
        keepConfig: flags.has("--keep-config"),
        keepBinary: flags.has("--keep-binary"),
        // -y ข้ามไม่ได้ ต้อง --force เพราะย้อนกลับไม่ได้
        force: flags.has("--force"),
        dryRun: flags.has("--dry-run"),
      });

    default:
      ui.errLine(`ferry: ไม่รู้จักคำสั่ง "${cmd}"`);
      process.stdout.write(HELP);
      return 2;
  }
}

/* ------------------------------ entry ------------------------------ */

const argv = process.argv.slice(2);

// เรียกจาก hook ต้องคืน 0 เสมอ ไม่ว่าเกิดอะไรขึ้น
// session ของผู้ใช้ต้องไม่สะดุดเพราะ ferry พัง เน็ตหลุด หรือ config เพี้ยน
const fromHook = argv.includes("--from-hook");

try {
  process.exitCode = await run(argv);
} catch (e) {
  const err = e as Error;
  logLine("error", "unhandled", { message: err.message, stack: err.stack?.split("\n")[1]?.trim() });
  if (!fromHook) {
    ui.errLine(`ferry: ${err.message}`);
    process.exitCode = 1;
  }
} finally {
  if (fromHook) process.exitCode = 0;
}
