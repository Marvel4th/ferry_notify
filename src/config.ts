import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync, copyFileSync } from "node:fs";
import { paths, ensureDataDir } from "./paths.ts";
import { CONFIG_VERSION } from "./version.ts";

export type ChannelType = "telegram";

export type LinkedUser = {
  /** id มี prefix ของ channel ในตัว เช่น telegram:123456789 — allowlist เดียวใช้ได้ทุก channel */
  id: string;
  label?: string;
  linkedAt: string;
};

export type Config = {
  version: number;
  channels: Partial<Record<ChannelType, { addedAt: string; botUsername?: string }>>;
  users: LinkedUser[];
  notify: {
    maxMessageChars: number;
    /** ใส่ prefix [project] ให้ทุกข้อความ — ไม่มีอันนี้ เปิดหลาย session แล้วแยกไม่ออก */
    prefixFromCwd: boolean;
    retries: number;
  };
};

export type Secrets = {
  version: number;
  tokens: Partial<Record<ChannelType, string>>;
};

const DEFAULT_CONFIG: Config = {
  version: CONFIG_VERSION,
  channels: {},
  users: [],
  notify: {
    // เพดานของ Telegram คือ 4096 — เผื่อไว้ให้ prefix กับ footer ที่ ferry เติม
    maxMessageChars: 3500,
    prefixFromCwd: true,
    retries: 2,
  },
};

/**
 * เขียนแบบ atomic: ลงไฟล์ temp แล้ว rename ทับ
 * ถ้า process ตายกลางเขียน ไฟล์เดิมยังอยู่ครบ — ไม่งั้น start ครั้งหน้าอ่านไม่ออกเลย
 */
function writeAtomic(file: string, content: string, mode?: number): void {
  ensureDataDir();
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, content, "utf8");
  if (mode !== undefined && process.platform !== "win32") {
    // chmod บน Windows เป็น no-op — ต้องข้าม ไม่ใช่ปล่อยให้ error
    try {
      chmodSync(tmp, mode);
    } catch {
      /* ไม่เป็นไร */
    }
  }
  renameSync(tmp, file);
}

/** ยกโครง config เก่าขึ้นเวอร์ชันใหม่ — migration ทำย้อนหลังไม่ได้ จึงต้องมีตั้งแต่วันแรก */
function migrate(raw: Record<string, unknown>): Config {
  const from = typeof raw.version === "number" ? raw.version : 0;

  if (from > CONFIG_VERSION) {
    throw new Error(
      `config.json เป็นเวอร์ชัน ${from} แต่ ferry ตัวนี้รู้จักถึง ${CONFIG_VERSION} เท่านั้น — อัปเดต ferry ก่อน`,
    );
  }

  let cfg = { ...DEFAULT_CONFIG, ...raw } as Config;

  // ที่นี่คือที่ใส่ขั้นการยกเวอร์ชันในอนาคต:
  // if (from < 2) { ...แปลงโครง...; }

  cfg.version = CONFIG_VERSION;
  cfg.notify = { ...DEFAULT_CONFIG.notify, ...(raw.notify as object) };
  cfg.channels = (raw.channels as Config["channels"]) ?? {};
  cfg.users = (raw.users as LinkedUser[]) ?? [];

  if (from !== 0 && from < CONFIG_VERSION) {
    copyFileSync(paths.config, `${paths.config}.bak`);
    writeAtomic(paths.config, JSON.stringify(cfg, null, 2) + "\n");
  }

  return cfg;
}

export function configExists(): boolean {
  return existsSync(paths.config);
}

export function loadConfig(): Config {
  if (!existsSync(paths.config)) return structuredClone(DEFAULT_CONFIG);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(paths.config, "utf8"));
  } catch (e) {
    throw new Error(
      `config.json อ่านไม่ออก (${(e as Error).message}) — แก้ไฟล์ที่ ${paths.config} หรือกู้จาก .bak`,
    );
  }
  return migrate(raw);
}

export function saveConfig(cfg: Config): void {
  // key order คงที่ + indent 2 space เพื่อให้ diff อ่านได้
  writeAtomic(paths.config, JSON.stringify(cfg, null, 2) + "\n");
}

export function loadSecrets(): Secrets {
  if (!existsSync(paths.secrets)) return { version: CONFIG_VERSION, tokens: {} };
  try {
    return JSON.parse(readFileSync(paths.secrets, "utf8"));
  } catch (e) {
    throw new Error(`secrets.json อ่านไม่ออก (${(e as Error).message})`);
  }
}

export function saveSecrets(s: Secrets): void {
  writeAtomic(paths.secrets, JSON.stringify(s, null, 2) + "\n", 0o600);
}

export function getToken(channel: ChannelType): string | undefined {
  return loadSecrets().tokens[channel];
}

/** ปิดบัง token ตอนโชว์ — เห็นแค่ 4 ตัวท้ายพอให้รู้ว่าเป็นตัวเดียวกันมั้ย */
export function maskToken(token: string | undefined): string {
  if (!token) return "(ไม่มี)";
  return "•".repeat(4) + token.slice(-4);
}

/** อ่าน/เขียนค่าตาม key แบบ dot path สำหรับ config get/set */
export function setByPath(cfg: Config, path: string, value: string): void {
  const parts = path.split(".");
  const last = parts.pop();
  if (!last) throw new Error("key ว่าง");

  let node: Record<string, unknown> = cfg as unknown as Record<string, unknown>;
  for (const p of parts) {
    const next = node[p];
    if (typeof next !== "object" || next === null) {
      throw new Error(`ไม่รู้จัก key "${path}"`);
    }
    node = next as Record<string, unknown>;
  }
  if (!(last in node)) throw new Error(`ไม่รู้จัก key "${path}"`);

  const current = node[last];
  if (typeof current === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error(`"${path}" ต้องเป็นตัวเลข`);
    node[last] = n;
  } else if (typeof current === "boolean") {
    if (value !== "true" && value !== "false") throw new Error(`"${path}" ต้องเป็น true หรือ false`);
    node[last] = value === "true";
  } else {
    node[last] = value;
  }
}

export function flatten(obj: unknown, prefix = ""): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  if (typeof obj !== "object" || obj === null) return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      out.push(...flatten(v, key));
    } else {
      out.push([key, v]);
    }
  }
  return out;
}
