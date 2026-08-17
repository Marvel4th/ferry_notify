import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { loadConfig, getToken } from "../config.ts";
import { truncate } from "../channels/telegram.ts";
import { deliver, outboxCount } from "../outbox.ts";
import { redact } from "../redact.ts";
import { logLine } from "../log.ts";
import * as ui from "../ui.ts";

export type NotifyOpts = {
  fromHook?: boolean;
  project?: string;
  stdin?: boolean;
};

/** payload ที่ Claude Code ส่งมาทาง stdin — ชื่อฟิลด์อาจต่างตามเวอร์ชัน จึงรับหลายชื่อ */
type HookPayload = {
  hook_event_name?: string;
  hookEventName?: string;
  cwd?: string;
  session_id?: string;
  sessionId?: string;
  message?: string;
  transcript_path?: string;
};

/**
 * หาชื่อ project จาก cwd — เดินขึ้นไปหา .git แล้วใช้ชื่อโฟลเดอร์นั้น
 * ถ้าไม่ใช่ repo ก็ใช้ชื่อโฟลเดอร์ปัจจุบัน
 *
 * ข้อนี้ขาดไม่ได้: เปิด 3 session แล้วได้ข้อความว่า "Claude รออยู่" ลอยมา
 * โดยไม่รู้ว่าอันไหน = เท่ากับไม่ได้อะไรเลย
 */
function projectLabel(cwd: string): string {
  let dir = cwd;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, ".git"))) return basename(dir);
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return basename(cwd) || "unknown";
}

function describeEvent(payload: HookPayload, label: string): string {
  const event = payload.hook_event_name ?? payload.hookEventName ?? "";
  const detail = payload.message?.trim();

  if (event === "Notification") {
    return detail ? `⏸ [${label}] Claude รอคุณอยู่\n${detail}` : `⏸ [${label}] Claude รอคุณอยู่`;
  }
  if (event === "Stop") {
    return `✓ [${label}] Claude ทำงานเสร็จ`;
  }
  if (event) {
    return detail ? `• [${label}] ${event}\n${detail}` : `• [${label}] ${event}`;
  }
  return detail ? `• [${label}] ${detail}` : `• [${label}] มีเหตุจาก Claude Code`;
}

export async function notify(args: string[], opts: NotifyOpts): Promise<number> {
  const cfg = loadConfig();
  const token = getToken("telegram");
  const target = cfg.users.find((u) => u.id.startsWith("telegram:"));

  // ยังตั้งค่าไม่เสร็จ — เรียกจาก hook ต้องไม่ทำให้ session สะดุด
  if (!token || !target) {
    const why = !token ? "ยังไม่ได้ต่อ channel" : "ยังไม่มีปลายทางที่ผูกไว้";
    logLine("warn", "notify.not-configured", { why });
    if (opts.fromHook) return 0;
    ui.errLine(`ferry: ${why} — รัน ferry init ก่อน`);
    return 3;
  }

  // ประกอบข้อความ
  let text: string;
  let label = opts.project;

  if (opts.fromHook) {
    const raw = await ui.readStdin();
    let payload: HookPayload = {};
    try {
      payload = raw.trim() ? (JSON.parse(raw) as HookPayload) : {};
    } catch {
      logLine("warn", "hook.payload-unparsable", { bytes: raw.length });
    }
    const cwd = payload.cwd ?? process.cwd();
    label = label ?? (cfg.notify.prefixFromCwd ? projectLabel(cwd) : undefined);
    text = describeEvent(payload, label ?? "ferry");
  } else {
    const fromArgs = args.join(" ").trim();
    const fromStdin = opts.stdin || !fromArgs ? (await ui.readStdin()).trim() : "";
    const body = fromArgs || fromStdin;
    if (!body) {
      ui.errLine("ferry: ไม่มีข้อความให้ส่ง — ferry notify \"ข้อความ\" หรือ pipe ทาง stdin");
      return 2;
    }
    label = label ?? (cfg.notify.prefixFromCwd ? projectLabel(process.cwd()) : undefined);
    text = label ? `[${label}] ${body}` : body;
  }

  // ปิดบัง secret ก่อนออกจากเครื่องเสมอ
  const { text: safe, hits } = redact(text);
  if (hits.length > 0) logLine("info", "notify.redacted", { rules: hits });

  const { text: finalText, truncated } = truncate(safe, cfg.notify.maxMessageChars);

  const chatId = target.id.split(":")[1]!;

  // เรียกจาก hook ให้ลองซ้ำน้อยลง เพราะ Claude Code นั่งรอ hook อยู่
  // ของที่ส่งไม่ได้จะไปอยู่ใน outbox แล้วตามไปกับ event ถัดไปเอง
  const retries = opts.fromHook ? Math.min(1, cfg.notify.retries) : cfg.notify.retries;
  const result = await deliver(token, chatId, finalText, retries);

  logLine(result.delivered ? "info" : "warn", "notify.sent", {
    delivered: result.delivered,
    queued: result.queued,
    flushed: result.flushed,
    truncated,
    redacted: hits.length > 0,
    chars: finalText.length,
  });

  if (ui.isJson()) {
    ui.json({
      delivered: result.delivered,
      queued: result.queued,
      flushed: result.flushed,
      stillQueued: result.stillQueued,
      truncated,
      redacted: hits,
      error: result.error,
    });
  } else if (result.delivered) {
    if (result.flushed > 0) ui.ok(`ส่งแล้ว (พร้อมของค้าง ${result.flushed} ชิ้น)`);
    else ui.ok("ส่งแล้ว");
    if (truncated) ui.warn(`ข้อความยาวเกิน ${cfg.notify.maxMessageChars} ตัวอักษร — ตัดให้แล้ว`);
    if (hits.length > 0) ui.warn(`ปิดบังข้อมูลที่เหมือน secret: ${hits.join(", ")}`);
  } else {
    ui.warn(`ส่งไม่สำเร็จ (${result.error}) — เก็บไว้ใน outbox แล้ว ${outboxCount()} ชิ้น จะส่งพร้อมครั้งถัดไป`);
  }

  // เรียกจาก hook คืน 0 เสมอ — session ของคุณต้องไม่สะดุดเพราะเน็ตหลุด
  if (opts.fromHook) return 0;
  return result.delivered ? 0 : 1;
}
