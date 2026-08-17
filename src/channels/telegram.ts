/**
 * Telegram adapter — Phase 1 ใช้แค่ 3 อย่าง: getMe, sendMessage, getUpdates (ตอนผูกแชทเท่านั้น)
 *
 * ข้อจำกัดที่กำหนดดีไซน์:
 *  - ข้อความละ 4096 ตัวอักษร  → ตัดที่ maxMessageChars
 *  - ~1 ข้อความ/วินาที/แชท     → ส่งผ่านคิวเดียวมี pacing (ดู outbox.ts)
 *  - getUpdates มี consumer ได้ทีละตัว → Phase 1 อ่านตอนผูกแชทเท่านั้น แล้วเลิก
 *  - บอทส่งหาคนที่ไม่เคยเปิดแชทกับมันไม่ได้ → คุณต้องทักบอทก่อนเสมอ
 */

const API = "https://api.telegram.org";

export type ApiOk<T> = { ok: true; result: T };
export type ApiErr = { ok: false; error: string; status?: number; retryAfterSec?: number };
export type ApiResult<T> = ApiOk<T> | ApiErr;

async function call<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const json = (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      parameters?: { retry_after?: number };
    };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.description ?? `HTTP ${res.status}`,
        retryAfterSec: json.parameters?.retry_after,
      };
    }
    return { ok: true, result: json.result as T };
  } catch (e) {
    const err = e as Error;
    const reason = err.name === "TimeoutError" ? "หมดเวลารอ Telegram" : err.message;
    return { ok: false, error: reason };
  }
}

export type BotInfo = { id: number; username: string; first_name: string };

export function getMe(token: string): Promise<ApiResult<BotInfo>> {
  return call<BotInfo>(token, "getMe");
}

/**
 * ส่งเป็น plain text ไม่ใช้ parse_mode
 * เพราะ output ของ Claude มี backtick, underscore, ตัวหนอนเต็มไปหมด
 * ถ้าเปิด Markdown ไว้ ข้อความจะส่งไม่ออกหรือเพี้ยนเป็นระยะ
 */
export function sendMessage(token: string, chatId: string, text: string): Promise<ApiResult<unknown>> {
  return call(token, "sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  });
}

export type Update = {
  update_id: number;
  message?: {
    text?: string;
    /** unix seconds — ใช้ทิ้งข้อความที่เก่ากว่าจังหวะที่เพิ่งออกโค้ด */
    date?: number;
    chat: { id: number; type: string };
    from?: { id: number; username?: string; first_name?: string };
  };
};

export function getUpdates(
  token: string,
  offset?: number,
  longPollSec = 5,
): Promise<ApiResult<Update[]>> {
  return call<Update[]>(
    token,
    "getUpdates",
    { offset, timeout: longPollSec, allowed_updates: ["message"] },
    (longPollSec + 10) * 1000,
  );
}

/** ตัดข้อความให้อยู่ในเพดาน แล้วบอกให้ชัดว่าตัดไปเท่าไร ไม่ตัดเงียบ ๆ */
export function truncate(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const notice = "\n\n[... ตัดที่ %N% ตัวอักษร — ดูฉบับเต็มที่เครื่อง]";
  const room = max - notice.length - 8;
  const cut = text.slice(0, Math.max(0, room));
  return {
    text: cut + notice.replace("%N%", String(text.length)),
    truncated: true,
  };
}
