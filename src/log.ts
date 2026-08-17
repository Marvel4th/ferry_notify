import { appendFileSync, existsSync, renameSync, rmSync, statSync } from "node:fs";
import { paths, ensureDataDir } from "./paths.ts";
import { redact } from "./redact.ts";

const MAX_SIZE_MB = 10;
const KEEP = 5;

type Level = "info" | "warn" | "error";

/** หมุน log เมื่อโตเกินเพดาน — ไม่มีข้อนี้ไฟล์จะโตไม่มีที่สิ้นสุด */
function rotateIfNeeded(): void {
  try {
    if (!existsSync(paths.log)) return;
    const sizeMb = statSync(paths.log).size / (1024 * 1024);
    if (sizeMb < MAX_SIZE_MB) return;

    // ทิ้งไฟล์ที่เก่าที่สุดก่อน แล้วเลื่อนเลขขึ้นทีละอัน
    const oldest = `${paths.log}.${KEEP}`;
    if (existsSync(oldest)) rmSync(oldest, { force: true });
    for (let i = KEEP - 1; i >= 1; i--) {
      const from = `${paths.log}.${i}`;
      if (existsSync(from)) renameSync(from, `${paths.log}.${i + 1}`);
    }
    renameSync(paths.log, `${paths.log}.1`);
  } catch {
    // การหมุน log ล้มเหลวต้องไม่ทำให้คำสั่งพัง
  }
}

/** เขียน log — ผ่าน redact เสมอ เพราะ argument ของคำสั่งอาจมี secret ติดมา */
export function logLine(level: Level, event: string, detail?: unknown): void {
  try {
    ensureDataDir();
    rotateIfNeeded();
    const payload = {
      t: new Date().toISOString(),
      level,
      event,
      ...(detail !== undefined ? { detail } : {}),
    };
    const line = redact(JSON.stringify(payload)).text;
    appendFileSync(paths.log, line + "\n", "utf8");
  } catch {
    // ห้าม throw — log พังไม่ควรทำให้ hook พัง
  }
}
