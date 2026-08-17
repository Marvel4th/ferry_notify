import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { paths } from "../paths.ts";
import { logLine } from "../log.ts";
import * as ui from "../ui.ts";

/**
 * hook ที่ ferry ติดตั้ง — Phase 1 ดักแค่ 2 event ที่ไม่ถี่
 *
 * ห้ามแตะ PreToolUse / PostToolUse ในเฟสนี้ เพราะยิงทุก tool call
 * จะเพิ่มเวลาหน่วงให้ทุกการทำงานของคุณเอง แล้วไม่ได้อะไรเพิ่มตอนที่ยังไม่มีปุ่มอนุมัติ
 */
const EVENTS = ["Notification", "Stop"] as const;

/** ตัวชี้ว่า entry นี้เป็นของ ferry — ใช้ตอนถอนเพื่อไม่แตะ hook ของคนอื่น */
const MARKER = "notify --from-hook";

const HOOK_TIMEOUT_SEC = 20;

type HookEntry = { type: string; command: string; timeout?: number };
type HookGroup = { matcher?: string; hooks: HookEntry[] };
type Settings = { hooks?: Record<string, HookGroup[]>; [k: string]: unknown };

/**
 * คำสั่งที่จะเขียนลง settings.json
 * ตอน dev (รันผ่าน bun) ต้องชี้ไปที่ source ตอน build แล้วชี้ไปที่ตัว binary เอง
 */
export function ferryInvocation(): string {
  const exe = process.execPath;
  const isDev = /^bun(\.exe)?$/i.test(basename(exe));
  if (isDev) return `"${exe}" run "${Bun.main}"`;
  return `"${exe}"`;
}

function settingsPath(scope: "user" | "project"): string {
  return scope === "project" ? paths.claudeProjectSettings(process.cwd()) : paths.claudeUserSettings;
}

function readSettings(file: string): Settings {
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, "utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Settings;
  } catch (e) {
    throw new Error(
      `${file} อ่านไม่ออก (${(e as Error).message}) — แก้ไฟล์ให้เป็น JSON ที่ถูกต้องก่อน ferry จะไม่แตะไฟล์ที่พังอยู่`,
    );
  }
}

/** เขียนแบบ atomic เหมือน config ของ ferry — settings.json ของ Claude Code พังไม่ได้ */
function writeSettings(file: string, data: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.ferry.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
}

const isFerryEntry = (h: HookEntry) => typeof h.command === "string" && h.command.includes(MARKER);

export type HookOpts = { scope?: "user" | "project"; yes?: boolean };

export function hookInstall(opts: HookOpts): number {
  const scope = opts.scope ?? "user";
  const file = settingsPath(scope);
  const settings = readSettings(file);

  // สำรองก่อนแตะ — ของคนอื่นอยู่ในไฟล์เดียวกัน
  if (existsSync(file)) {
    copyFileSync(file, `${file}.bak`);
    ui.ok(`สำรอง ${basename(file)} → ${basename(file)}.bak`);
  }

  settings.hooks ??= {};
  const command = `${ferryInvocation()} ${MARKER}`;
  let added = 0;
  let updated = 0;
  let untouched = 0;

  for (const event of EVENTS) {
    const groups = (settings.hooks[event] ??= []);

    // มี entry ของ ferry อยู่แล้วหรือไม่ — ถ้ามีให้อัปเดต path ไม่ใช่เพิ่มซ้ำ
    let found = false;
    for (const group of groups) {
      if (!Array.isArray(group.hooks)) continue;
      for (const h of group.hooks) {
        if (!isFerryEntry(h)) continue;
        found = true;
        if (h.command !== command || h.timeout !== HOOK_TIMEOUT_SEC) {
          h.command = command;
          h.timeout = HOOK_TIMEOUT_SEC;
          updated++;
        } else {
          untouched++;
        }
      }
    }

    if (!found) {
      groups.push({ hooks: [{ type: "command", command, timeout: HOOK_TIMEOUT_SEC }] });
      added++;
    }
  }

  const others = Object.entries(settings.hooks)
    .flatMap(([, gs]) => gs.flatMap((g) => (Array.isArray(g.hooks) ? g.hooks : [])))
    .filter((h) => !isFerryEntry(h)).length;

  writeSettings(file, settings);

  ui.ok(`hook: ${EVENTS.join(", ")}  ที่ ${file}`);
  if (added > 0) ui.line(`    ${ui.dim(`เพิ่มใหม่ ${added} event`)}`);
  if (updated > 0) ui.line(`    ${ui.dim(`อัปเดต path ${updated} รายการ`)}`);
  if (untouched > 0) ui.line(`    ${ui.dim(`มีอยู่แล้วและตรงอยู่ ${untouched} รายการ`)}`);
  ui.line(`    ${ui.dim(`hook ของคนอื่นในไฟล์นี้ ${others} รายการ — ไม่ถูกแตะ`)}`);
  ui.line();
  ui.line(`  ${ui.yellow("เปิด session Claude Code ใหม่")} เพื่อให้ hook มีผล`);

  logLine("info", "hook.installed", { scope, file, added, updated });
  return 0;
}

export function hookUninstall(opts: HookOpts): number {
  const scope = opts.scope ?? "user";
  const file = settingsPath(scope);

  if (!existsSync(file)) {
    ui.warn(`ไม่มี ${file} — ไม่มีอะไรให้ถอน`);
    return 0;
  }

  const settings = readSettings(file);
  if (!settings.hooks) {
    ui.warn("ไม่มี hook ในไฟล์นี้");
    return 0;
  }

  copyFileSync(file, `${file}.bak`);
  let removed = 0;

  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) continue;
    const keptGroups: HookGroup[] = [];
    for (const group of groups) {
      const hooks = Array.isArray(group.hooks) ? group.hooks : [];
      const kept = hooks.filter((h) => {
        if (isFerryEntry(h)) {
          removed++;
          return false;
        }
        return true;
      });
      // ทิ้ง group ที่ว่างเปล่า ไม่ปล่อยโครงร้างไว้ในไฟล์ของคนอื่น
      if (kept.length > 0) keptGroups.push({ ...group, hooks: kept });
    }
    if (keptGroups.length > 0) settings.hooks[event] = keptGroups;
    else delete settings.hooks[event];
  }

  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
  writeSettings(file, settings);

  if (removed > 0) ui.ok(`ถอน hook ของ ferry ออก ${removed} รายการ — ของคนอื่นไม่ถูกแตะ`);
  else ui.warn("ไม่พบ hook ของ ferry ในไฟล์นี้");

  logLine("info", "hook.uninstalled", { scope, file, removed });
  return 0;
}

export type HookStatus = { file: string; installed: string[]; missing: string[]; others: number };

/** doctor ใช้ดูว่าติดตั้งครบมั้ย และ path ยังชี้ถูกที่อยู่มั้ย */
export function hookStatus(scope: "user" | "project" = "user"): HookStatus {
  const file = settingsPath(scope);
  const installed: string[] = [];
  const missing: string[] = [];
  let others = 0;

  let settings: Settings = {};
  try {
    settings = readSettings(file);
  } catch {
    return { file, installed: [], missing: [...EVENTS], others: 0 };
  }

  for (const event of EVENTS) {
    const groups = settings.hooks?.[event] ?? [];
    const has = groups.some((g) => Array.isArray(g.hooks) && g.hooks.some(isFerryEntry));
    if (has) installed.push(event);
    else missing.push(event);
  }

  for (const [, groups] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) {
      for (const h of Array.isArray(g.hooks) ? g.hooks : []) {
        if (!isFerryEntry(h)) others++;
      }
    }
  }

  return { file, installed, missing, others };
}
