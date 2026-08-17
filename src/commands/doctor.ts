import { existsSync } from "node:fs";
import { configExists, loadConfig, loadSecrets, maskToken } from "../config.ts";
import { paths } from "../paths.ts";
import { getMe, sendMessage } from "../channels/telegram.ts";
import { outboxCount, flushOnly } from "../outbox.ts";
import { hookStatus } from "./hook.ts";
import { VERSION, REPO, CONFIG_VERSION } from "../version.ts";
import * as ui from "../ui.ts";

type Check = {
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
  fix?: string;
};

export type DoctorOpts = { test?: boolean; offline?: boolean; fix?: boolean };

async function checkClaudeCli(): Promise<Check> {
  const found = Bun.which("claude");
  if (!found) {
    return {
      name: "claude CLI",
      status: "warn",
      detail: "ไม่พบคำสั่ง claude ใน PATH",
      fix: "ferry ยังส่งข้อความได้ แต่ hook จะไม่มีอะไรมาเรียก — ติดตั้ง Claude Code ก่อน",
    };
  }
  try {
    const proc = Bun.spawnSync([found, "--version"], { stdout: "pipe", stderr: "pipe" });
    const out = new TextDecoder().decode(proc.stdout).trim() || new TextDecoder().decode(proc.stderr).trim();
    return { name: "claude CLI", status: "ok", detail: out || found };
  } catch {
    return { name: "claude CLI", status: "ok", detail: found };
  }
}

async function checkLatestRelease(): Promise<Check> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": `ferry/${VERSION}` },
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 404) {
      return { name: "เวอร์ชัน", status: "ok", detail: `${VERSION} (ยังไม่มี release บน GitHub)` };
    }
    if (!res.ok) {
      return { name: "เวอร์ชัน", status: "ok", detail: `${VERSION} (เช็คไม่ได้ — HTTP ${res.status})` };
    }
    const json = (await res.json()) as { tag_name?: string };
    const latest = (json.tag_name ?? "").replace(/^v/, "");
    if (latest && latest !== VERSION) {
      return {
        name: "เวอร์ชัน",
        status: "warn",
        detail: `ติดตั้งอยู่ ${VERSION} — มีใหม่ ${latest}`,
        fix: `โหลดจาก https://github.com/${REPO}/releases/latest แล้วทับไฟล์เดิม (ferry ไม่ auto-update)`,
      };
    }
    return { name: "เวอร์ชัน", status: "ok", detail: `${VERSION} ใหม่สุดแล้ว` };
  } catch {
    return { name: "เวอร์ชัน", status: "ok", detail: `${VERSION} (เช็คไม่ได้ — ออฟไลน์)` };
  }
}

export async function doctor(opts: DoctorOpts): Promise<number> {
  const checks: Check[] = [];

  // 1) config
  if (!configExists()) {
    checks.push({
      name: "config",
      status: "fail",
      detail: `ยังไม่มี ${paths.config}`,
      fix: "รัน ferry init",
    });
  } else {
    try {
      const cfg = loadConfig();
      checks.push({
        name: "config",
        status: "ok",
        detail: `version ${cfg.version}/${CONFIG_VERSION} · ${paths.config}`,
      });
    } catch (e) {
      checks.push({
        name: "config",
        status: "fail",
        detail: (e as Error).message,
        fix: existsSync(`${paths.config}.bak`) ? `กู้จาก ${paths.config}.bak` : "ลบไฟล์แล้วรัน ferry init ใหม่",
      });
    }
  }

  // 2) claude CLI
  checks.push(await checkClaudeCli());

  // 3) token + ปลายทาง
  const cfgSafe = configExists() ? (() => { try { return loadConfig(); } catch { return null; } })() : null;
  const token = loadSecrets().tokens.telegram;
  let chatId: string | undefined;

  if (!token) {
    checks.push({ name: "token", status: "fail", detail: "ยังไม่ได้ต่อ channel", fix: "รัน ferry init" });
  } else if (opts.offline) {
    checks.push({ name: "token", status: "ok", detail: `${maskToken(token)} (ไม่ได้เช็คกับ Telegram — offline)` });
  } else {
    const me = await getMe(token);
    if (me.ok) {
      checks.push({ name: "token", status: "ok", detail: `@${me.result.username} · ${maskToken(token)}` });
    } else {
      checks.push({
        name: "token",
        status: "fail",
        detail: `ใช้ไม่ได้ — ${me.error}`,
        fix: "ออก token ใหม่ที่ @BotFather แล้ว ferry channel add telegram อีกครั้ง",
      });
    }
  }

  const target = cfgSafe?.users.find((u) => u.id.startsWith("telegram:"));
  if (target) {
    chatId = target.id.split(":")[1];
    checks.push({ name: "ปลายทาง", status: "ok", detail: `${target.id} ${target.label ?? ""}`.trim() });
  } else {
    checks.push({
      name: "ปลายทาง",
      status: "fail",
      detail: "ไม่มีแชทที่ผูกไว้ — ส่งข้อความไม่ได้",
      fix: "รัน ferry channel add telegram แล้วส่งโค้ดให้บอท",
    });
  }

  // 4) hook
  const hs = hookStatus("user");
  if (hs.missing.length === 0) {
    checks.push({
      name: "hook",
      status: "ok",
      detail: `${hs.installed.join(", ")} · ของคนอื่นในไฟล์ ${hs.others} รายการ`,
    });
  } else if (hs.installed.length === 0) {
    checks.push({
      name: "hook",
      status: "warn",
      detail: `ยังไม่ติดตั้ง (${hs.file})`,
      fix: "รัน ferry hook install — ไม่มี hook ก็จะไม่มีอะไรแจ้งเตือนคุณอัตโนมัติ",
    });
  } else {
    checks.push({
      name: "hook",
      status: "warn",
      detail: `ติดตั้งบางส่วน — มี ${hs.installed.join(", ")} ขาด ${hs.missing.join(", ")}`,
      fix: "รัน ferry hook install ซ้ำ",
    });
  }

  // 5) outbox
  const pending = outboxCount();
  if (pending === 0) {
    checks.push({ name: "outbox", status: "ok", detail: "ว่าง" });
  } else if (opts.fix && token) {
    const r = await flushOnly(token);
    checks.push({
      name: "outbox",
      status: r.left === 0 ? "ok" : "warn",
      detail: `ส่งของค้างออก ${r.flushed} ชิ้น เหลือ ${r.left}`,
    });
  } else {
    checks.push({
      name: "outbox",
      status: "warn",
      detail: `มีข้อความค้างส่งไม่ออก ${pending} ชิ้น`,
      fix: "ferry doctor --fix เพื่อส่งออกเดี๋ยวนี้ (หรือจะไปกับ notify ครั้งถัดไปเอง)",
    });
  }

  // 6) ทดสอบส่งจริง — ต้องสั่งเอง เพราะไม่ควรยิงเข้าแชททุกครั้งที่รัน doctor
  if (opts.test && token && chatId) {
    const r = await sendMessage(token, chatId, `🔧 ferry doctor — ทดสอบส่งจาก ${process.env.COMPUTERNAME ?? process.env.HOSTNAME ?? "เครื่องนี้"}`);
    checks.push(
      r.ok
        ? { name: "ทดสอบส่ง", status: "ok", detail: "ส่งเข้าแชทได้ — เช็คมือถือ" }
        : { name: "ทดสอบส่ง", status: "fail", detail: r.error },
    );
  }

  // 7) เวอร์ชัน
  if (!opts.offline) checks.push(await checkLatestRelease());

  /* ------------------------------ output ------------------------------ */

  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;

  if (ui.isJson()) {
    ui.json({ ok: fails === 0, fails, warns, checks });
    return fails > 0 ? 5 : 0;
  }

  const width = Math.max(...checks.map((c) => c.name.length));
  for (const c of checks) {
    const label = c.name.padEnd(width);
    if (c.status === "ok") ui.ok(`${label}  ${c.detail}`);
    else if (c.status === "warn") ui.warn(`${label}  ${c.detail}`);
    else ui.bad(`${label}  ${c.detail}`);
    if (c.fix) ui.line(`      ${ui.dim("→ " + c.fix)}`);
  }

  ui.line();
  if (fails > 0) {
    ui.line(`  ${ui.red("มีปัญหาที่ต้องแก้ " + fails + " ข้อ")}${warns ? ` และเตือน ${warns} ข้อ` : ""}`);
  } else if (warns > 0) {
    ui.line(`  ${ui.yellow("ใช้งานได้ แต่มีเตือน " + warns + " ข้อ")}`);
  } else {
    ui.line(`  ${ui.green("พร้อมใช้งาน")}`);
  }

  if (!opts.test && fails === 0) {
    ui.line(`  ${ui.dim("อยากยืนยันว่าส่งเข้าแชทได้จริง: ferry doctor --test")}`);
  }

  return fails > 0 ? 5 : 0;
}
