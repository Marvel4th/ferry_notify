import { copyFileSync, existsSync } from "node:fs";
import { configExists, loadConfig, loadSecrets, saveConfig } from "../config.ts";
import { ensureDataDir, paths } from "../paths.ts";
import { channelAdd } from "./channel.ts";
import { hookInstall, hookStatus } from "./hook.ts";
import { doctor } from "./doctor.ts";
import { VERSION } from "../version.ts";
import * as ui from "../ui.ts";

export type InitOpts = { force?: boolean; yes?: boolean };

/**
 * wizard ครั้งแรก — และเรียกซ้ำได้โดยไม่ทับของเดิม
 * รันซ้ำจะไล่ถามทีละข้อว่าจะแก้มั้ย ไม่ใช่เริ่มใหม่หมด (นั่นคือหน้าที่ของ --force)
 */
export async function init(opts: InitOpts): Promise<number> {
  ensureDataDir();

  ui.line();
  ui.line(`  ${ui.bold("ferry " + VERSION)} — ตัวกลางระหว่าง Claude Code กับ Telegram`);
  ui.line(`  ${ui.dim("Phase 1: แจ้งเตือนขาออกเท่านั้น — ไม่มี daemon ไม่มีปุ่มอนุมัติ")}`);
  ui.line(`  ${ui.dim("ข้อมูลเก็บที่ " + paths.dir)}`);
  ui.line();

  if (opts.force && configExists()) {
    copyFileSync(paths.config, `${paths.config}.bak`);
    if (existsSync(paths.secrets)) copyFileSync(paths.secrets, `${paths.secrets}.bak`);
    ui.ok("สำรอง config เดิมเป็น .bak แล้ว — เริ่มใหม่");
    saveConfig({ ...loadConfig(), channels: {}, users: [] });
  }

  const already = configExists();
  const hasChannel = already && Boolean(loadSecrets().tokens.telegram);
  const hasTarget = already && loadConfig().users.some((u) => u.id.startsWith("telegram:"));

  /* ---------- ขั้นที่ 1: ต่อ channel ---------- */

  if (hasChannel && hasTarget && !opts.force) {
    const cfg = loadConfig();
    const bot = cfg.channels.telegram?.botUsername;
    ui.ok(`ต่อ Telegram ไว้แล้ว (@${bot ?? "?"}) — ปลายทาง ${cfg.users.length} รายการ`);
    const again = await ui.confirm("  ต่อใหม่ / เปลี่ยน token?", false);
    if (again) {
      const code = await channelAdd("telegram", { yes: opts.yes });
      if (code !== 0) return code;
    }
  } else {
    ui.line(`  ${ui.bold("ขั้นที่ 1/3")} — ต่อกับบอท Telegram`);
    ui.line(`  ${ui.dim("ยังไม่มีบอท? เปิด Telegram หา @BotFather ส่ง /newbot แล้วเก็บ token มา")}`);
    ui.line();
    const code = await channelAdd("telegram", { yes: opts.yes });
    if (code !== 0) return code;
  }

  /* ---------- ขั้นที่ 2: hook ---------- */

  ui.line();
  ui.line(`  ${ui.bold("ขั้นที่ 2/3")} — ติดตั้ง hook เข้า Claude Code`);
  const hs = hookStatus("user");
  if (hs.missing.length === 0) {
    ui.ok(`hook ติดตั้งไว้แล้ว: ${hs.installed.join(", ")}`);
  } else {
    ui.line(`  ${ui.dim("hook คือจุดที่ Claude Code เรียก ferry ให้ส่งข้อความ — ดัก 2 event: Notification, Stop")}`);
    const go = await ui.confirm("  ติดตั้งเลย?", opts.yes ?? false);
    if (go) hookInstall({ scope: "user" });
    else ui.warn("ข้ามไป — ติดตั้งภายหลังด้วย ferry hook install");
  }

  /* ---------- ขั้นที่ 3: ตรวจ ---------- */

  ui.line();
  ui.line(`  ${ui.bold("ขั้นที่ 3/3")} — ตรวจความพร้อม`);
  ui.line();
  const rc = await doctor({});

  ui.line();
  if (rc === 0) {
    ui.line(`  ${ui.green("เสร็จแล้ว")} — เปิด session Claude Code ใหม่ แล้วลองสั่งงานอะไรก็ได้`);
    ui.line(`  ${ui.dim("ทดสอบส่งด้วยมือ: ferry notify \"ทดสอบ\"")}`);
  }
  return rc;
}
