import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync } from "node:fs";

/**
 * ที่อยู่ของ data dir — เป็น "สัญญา" ที่ไม่ผูกกับวิธีติดตั้ง
 * เปลี่ยนช่องทางแจกทีหลังได้โดย config กับ token ไม่หาย
 */
export function dataDir(): string {
  const override = process.env.FERRY_HOME;
  if (override) return override;

  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return join(appData, "ferry");
  }

  // Linux + macOS ใช้ XDG เหมือนกัน
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg ?? join(homedir(), ".config"), "ferry");
}

export const paths = {
  get dir() {
    return dataDir();
  },
  get config() {
    return join(dataDir(), "config.json");
  },
  get secrets() {
    return join(dataDir(), "secrets.json");
  },
  get outbox() {
    return join(dataDir(), "outbox.jsonl");
  },
  get outboxLock() {
    return join(dataDir(), "outbox.lock");
  },
  get log() {
    return join(dataDir(), "notify.log");
  },
  /** settings.json ของ Claude Code ระดับ user */
  get claudeUserSettings() {
    return join(homedir(), ".claude", "settings.json");
  },
  /** settings.json ระดับ project (ถ้าสั่ง --scope project) */
  claudeProjectSettings(cwd: string) {
    return join(cwd, ".claude", "settings.json");
  },
};

/** สร้าง data dir ถ้ายังไม่มี — เรียกได้ซ้ำ */
export function ensureDataDir(): string {
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  return dir;
}
