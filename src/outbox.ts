/**
 * ราคาที่จ่ายเพื่อไม่มี daemon
 *
 * notify เป็น process อายุสั้นที่เกิดใหม่ทุกครั้ง ไม่มีตัวกลางถือคิว จึงต้อง:
 *  1. ลองซ้ำในตัวเอง 2 ครั้งพร้อมหน่วงเพิ่มขึ้น
 *  2. ยังไม่ได้ → เก็บลง outbox.jsonl แล้ว flush ตอน notify ครั้งถัดไป
 *  3. lock + pacing เพื่อไม่ให้ hook สองตัวที่ยิงพร้อมกันชน rate limit ของ Telegram
 *
 * เครื่องมือแจ้งเตือนที่ทำข้อความหายเงียบ ๆ แย่กว่าไม่มีเลย
 * เพราะคุณจะเข้าใจผิดว่า "ไม่มีข้อความ = ยังไม่มีอะไรเกิดขึ้น"
 */

import { appendFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { paths, ensureDataDir } from "./paths.ts";
import { logLine } from "./log.ts";
import { sendMessage } from "./channels/telegram.ts";

export type OutboxItem = {
  /** เวลาที่ "เกิดเหตุ" ไม่ใช่เวลาที่ส่งสำเร็จ — ใช้ติดป้ายว่าส่งช้า */
  t: string;
  chatId: string;
  text: string;
};

const LOCK_STALE_MS = 15_000;
const MIN_GAP_MS = 1_100; // Telegram ยอมประมาณ 1 ข้อความ/วินาที/แชท
const MAX_OUTBOX_ITEMS = 200;

const paceFile = () => join(paths.dir, "last-send");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------- lock ------------------------------- */

function acquireLock(timeoutMs = 8_000): boolean {
  ensureDataDir();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      writeFileSync(paths.outboxLock, String(process.pid), { flag: "wx" });
      return true;
    } catch {
      // มีคนถืออยู่ — ถ้าค้างนานเกินไปถือว่าเจ้าของตายแล้ว ยึดมาเลย
      try {
        const age = Date.now() - statSync(paths.outboxLock).mtimeMs;
        if (age > LOCK_STALE_MS) {
          rmSync(paths.outboxLock, { force: true });
          continue;
        }
      } catch {
        continue;
      }
    }
    Bun.sleepSync(120);
  }
  return false;
}

function releaseLock(): void {
  try {
    rmSync(paths.outboxLock, { force: true });
  } catch {
    /* ไม่เป็นไร */
  }
}

/** เว้นจังหวะให้ครบ 1 วินาทีก่อนยิงครั้งถัดไป — กัน 429 ตอนหลาย session เสร็จพร้อมกัน */
async function pace(): Promise<void> {
  try {
    const f = paceFile();
    if (existsSync(f)) {
      const last = Number(readFileSync(f, "utf8").trim());
      const gap = Date.now() - last;
      if (Number.isFinite(last) && gap < MIN_GAP_MS) await sleep(MIN_GAP_MS - gap);
    }
  } catch {
    /* pacing เป็นของ best effort */
  }
}

function markSent(): void {
  try {
    ensureDataDir();
    writeFileSync(paceFile(), String(Date.now()), "utf8");
  } catch {
    /* ไม่เป็นไร */
  }
}

/* ------------------------------ outbox ------------------------------ */

export function outboxCount(): number {
  try {
    if (!existsSync(paths.outbox)) return 0;
    return readFileSync(paths.outbox, "utf8").split("\n").filter((l) => l.trim()).length;
  } catch {
    return 0;
  }
}

function readOutbox(): OutboxItem[] {
  try {
    if (!existsSync(paths.outbox)) return [];
    return readFileSync(paths.outbox, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => {
        try {
          return JSON.parse(l) as OutboxItem;
        } catch {
          return null;
        }
      })
      .filter((x): x is OutboxItem => x !== null);
  } catch {
    return [];
  }
}

function writeOutbox(items: OutboxItem[]): void {
  ensureDataDir();
  const body = items.map((i) => JSON.stringify(i)).join("\n");
  writeFileSync(paths.outbox, body ? body + "\n" : "", "utf8");
}

function appendOutbox(item: OutboxItem): void {
  ensureDataDir();
  if (outboxCount() >= MAX_OUTBOX_ITEMS) {
    // ของค้างเยอะเกินแล้ว — ทิ้งอันเก่าสุดทิ้ง ไม่ให้ไฟล์โตไม่มีเพดาน
    const items = readOutbox();
    writeOutbox([...items.slice(-(MAX_OUTBOX_ITEMS - 1)), item]);
    logLine("warn", "outbox.trimmed", { kept: MAX_OUTBOX_ITEMS });
    return;
  }
  appendFileSync(paths.outbox, JSON.stringify(item) + "\n", "utf8");
}

/* ------------------------------ delivery ------------------------------ */

async function sendOnce(token: string, chatId: string, text: string): Promise<{ ok: boolean; error?: string; retryAfterSec?: number }> {
  await pace();
  const res = await sendMessage(token, chatId, text);
  markSent();
  if (res.ok) return { ok: true };
  return { ok: false, error: res.error, retryAfterSec: res.retryAfterSec };
}

export type DeliverResult = {
  delivered: boolean;
  queued: boolean;
  flushed: number;
  stillQueued: number;
  error?: string;
};

/**
 * ส่งข้อความหนึ่งชิ้น พร้อม flush ของค้างที่เก็บไว้ก่อนหน้า
 * ของค้างส่งก่อนของใหม่เสมอ เพื่อให้ลำดับเวลาในแชทยังอ่านรู้เรื่อง
 */
export async function deliver(
  token: string,
  chatId: string,
  text: string,
  retries: number,
): Promise<DeliverResult> {
  const locked = acquireLock();
  try {
    let flushed = 0;

    // 1) flush ของค้างก่อน
    const pending = readOutbox();
    if (pending.length > 0) {
      const left: OutboxItem[] = [];
      for (const item of pending) {
        if (left.length > 0) {
          // ตัวก่อนหน้าส่งไม่ผ่าน — ไม่ต้องลองต่อ เก็บไว้รอบหน้า
          left.push(item);
          continue;
        }
        const stamped = `${item.text}\n\n[ส่งช้า — เกิดเหตุเมื่อ ${item.t}]`;
        const r = await sendOnce(token, item.chatId, stamped);
        if (r.ok) flushed++;
        else left.push(item);
      }
      writeOutbox(left);
      if (flushed > 0) logLine("info", "outbox.flushed", { flushed, left: left.length });
    }

    // 2) ส่งของใหม่ — ลองซ้ำตามจำนวนที่ตั้งไว้
    let lastError: string | undefined;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const r = await sendOnce(token, chatId, text);
      if (r.ok) {
        return { delivered: true, queued: false, flushed, stillQueued: outboxCount() };
      }
      lastError = r.error;
      if (attempt < retries) {
        const waitMs = r.retryAfterSec ? r.retryAfterSec * 1000 : 800 * (attempt + 1);
        await sleep(waitMs);
      }
    }

    // 3) ยังไม่ได้ → เก็บไว้รอบหน้า
    appendOutbox({ t: new Date().toISOString(), chatId, text });
    logLine("warn", "notify.queued", { error: lastError });
    return {
      delivered: false,
      queued: true,
      flushed,
      stillQueued: outboxCount(),
      error: lastError,
    };
  } finally {
    if (locked) releaseLock();
  }
}

/** flush เฉย ๆ ไม่ส่งของใหม่ — doctor ใช้ */
export async function flushOnly(token: string): Promise<{ flushed: number; left: number }> {
  const pending = readOutbox();
  if (pending.length === 0) return { flushed: 0, left: 0 };

  const locked = acquireLock();
  try {
    let flushed = 0;
    const left: OutboxItem[] = [];
    for (const item of pending) {
      if (left.length > 0) {
        left.push(item);
        continue;
      }
      const r = await sendOnce(token, item.chatId, `${item.text}\n\n[ส่งช้า — เกิดเหตุเมื่อ ${item.t}]`);
      if (r.ok) flushed++;
      else left.push(item);
    }
    writeOutbox(left);
    return { flushed, left: left.length };
  } finally {
    if (locked) releaseLock();
  }
}
