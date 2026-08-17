/**
 * ปิดบังอะไรที่หน้าตาเหมือน secret ก่อนส่งเข้าแชทและก่อนเขียน log
 *
 * เหตุผล: จุดรั่วอันดับหนึ่งคือ secret ที่หลุดมาใน output ของ Claude เอง
 * ไม่ใช่การที่ Claude ไปอ่าน .env — และ deny rule กันข้อแรกไม่ได้เลย
 */

type Rule = { name: string; re: RegExp; keep: number };

const RULES: Rule[] = [
  // bot token ของ Telegram: 123456789:AAH... (ตัวที่อันตรายที่สุดสำหรับเครื่องมือนี้)
  { name: "telegram-bot-token", re: /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g, keep: 0 },
  // Anthropic / OpenAI style
  { name: "api-key", re: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, keep: 4 },
  // GitHub token
  { name: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, keep: 4 },
  // AWS access key id
  { name: "aws-key-id", re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, keep: 4 },
  // JWT
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, keep: 0 },
  // connection string ที่มีรหัสผ่านฝังอยู่ — ปิดแค่ช่วงรหัสผ่าน
  { name: "conn-string", re: /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@]{3,})(@)/gi, keep: 0 },
  // KEY=value ใน env line
  {
    name: "env-assign",
    re: /\b([A-Z][A-Z0-9_]{2,}(?:TOKEN|SECRET|PASSWORD|PASSWD|APIKEY|API_KEY|KEY|CREDENTIAL)S?)\s*[=:]\s*(\S{6,})/g,
    keep: 0,
  },
];

const MASK = "\u2022\u2022\u2022\u2022";

function maskValue(value: string, keep: number): string {
  if (keep > 0 && value.length > keep) return MASK + value.slice(-keep);
  return MASK;
}

export type RedactResult = { text: string; hits: string[] };

/** คืนข้อความที่ปิดบังแล้ว + ชื่อกฎที่ทำงาน (เพื่อบอกผู้ใช้ว่ามีการปิดบัง) */
export function redact(input: string): RedactResult {
  let text = input;
  const hits: string[] = [];

  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    if (!rule.re.test(text)) continue;
    hits.push(rule.name);
    rule.re.lastIndex = 0;

    if (rule.name === "conn-string") {
      text = text.replace(rule.re, (_m, head: string, _pw: string, tail: string) => head + MASK + tail);
    } else if (rule.name === "env-assign") {
      text = text.replace(rule.re, (_m, key: string) => `${key}=${MASK}`);
    } else {
      text = text.replace(rule.re, (m: string) => maskValue(m, rule.keep));
    }
  }

  return { text, hits };
}
