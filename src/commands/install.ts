/**
 * ferry install / uninstall — จัดการตัวเองบนเครื่อง
 *
 * ตรรกะทั้งหมดอยู่ที่นี่ ไม่ใช่ใน shell script เพราะ:
 *  - เขียนครั้งเดียวใช้ได้ทั้ง 3 platform (script สองภาษาจะเพี้ยนคนละทางเมื่อแก้ทีหลัง)
 *  - typecheck ได้ ทดสอบได้
 *  - install.ps1 / install.sh เหลือแค่ "โหลดไฟล์แล้วเรียก ferry install"
 */

import { existsSync, mkdirSync, copyFileSync, rmSync, chmodSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { paths, dataDir } from "../paths.ts";
import { loadConfig, loadSecrets } from "../config.ts";
import { sendMessage } from "../channels/telegram.ts";
import { flushOnly, outboxCount } from "../outbox.ts";
import { hookStatus, hookUninstall } from "./hook.ts";
import { VERSION } from "../version.ts";
import * as ui from "../ui.ts";

/* ------------------------------ ที่อยู่มาตรฐาน ------------------------------ */

/** โฟลเดอร์ที่ ferry ควรอยู่เมื่อติดตั้งด้วย installer ของตัวเอง */
export function canonicalDir(): string {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    return join(base, "Programs", "ferry");
  }
  return join(homedir(), ".local", "bin");
}

function binaryName(): string {
  return process.platform === "win32" ? "ferry.exe" : "ferry";
}

export function canonicalPath(): string {
  return join(canonicalDir(), binaryName());
}

/** รันจากไฟล์ที่คอมไพล์แล้ว ไม่ใช่ bun run src/index.ts */
function isCompiled(): boolean {
  return !/^bun(\.exe)?$/i.test(basename(process.execPath));
}

/**
 * ferry ตัวนี้ถูกติดตั้งด้วย installer ของตัวเองหรือเปล่า
 *
 * ถ้าไม่ใช่ (เช่นลงผ่าน npm หรือ winget ทีหลัง) uninstall ต้องไม่ลบไฟล์เองและไม่แตะ PATH
 * เพราะ package manager เป็นเจ้าของไฟล์นั้น ลบเองจะทำให้ระบบของมันเพี้ยน
 */
function isSelfManaged(): boolean {
  if (!isCompiled()) return false;
  return resolve(process.execPath).toLowerCase() === resolve(canonicalPath()).toLowerCase();
}

/* --------------------------------- PATH --------------------------------- */

const UNIX_MARKER = "# ferry — เพิ่มโดย ferry install";

function shellRcFile(): string {
  const shell = process.env.SHELL ?? "";
  if (shell.includes("zsh")) return join(homedir(), ".zshrc");
  if (shell.includes("fish")) return join(homedir(), ".config", "fish", "config.fish");
  return join(homedir(), ".bashrc");
}

async function runPowerShell(script: string): Promise<boolean> {
  const proc = Bun.spawn(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return (await proc.exited) === 0;
}

const psQuote = (s: string) => s.split("'").join("''");

/**
 * เพิ่มโฟลเดอร์เข้า PATH ของ user
 *
 * ต้องอ่านด้วย GetEnvironmentVariable('PATH','User') ไม่ใช่ $env:PATH
 * เพราะ $env:PATH คือ Machine + User รวมกัน — เขียนกลับลง User จะก๊อป PATH
 * ของทั้งเครื่องมายัดใน user แล้วโตขึ้นทุกครั้งที่รัน จนชนเพดานความยาว
 */
async function addToPath(dir: string): Promise<"added" | "already" | "failed"> {
  if (process.platform === "win32") {
    const current = process.env.PATH ?? "";
    const already = current
      .split(";")
      .some((p) => p && resolve(p).toLowerCase() === resolve(dir).toLowerCase());
    if (already) return "already";

    const script = [
      `$dir = '${psQuote(dir)}'`,
      `$user = [Environment]::GetEnvironmentVariable('PATH','User')`,
      `$parts = @()`,
      `if ($user) { $parts = @($user -split ';' | Where-Object { $_ }) }`,
      `if ($parts -notcontains $dir) {`,
      `  $parts += $dir`,
      `  [Environment]::SetEnvironmentVariable('PATH', ($parts -join ';'), 'User')`,
      `}`,
    ].join("\n");
    return (await runPowerShell(script)) ? "added" : "failed";
  }

  const rc = shellRcFile();
  const exportLine = rc.endsWith("config.fish")
    ? `set -gx PATH "${dir}" $PATH`
    : `export PATH="${dir}:$PATH"`;

  try {
    const existing = existsSync(rc) ? readFileSync(rc, "utf8") : "";
    if (existing.includes(UNIX_MARKER)) return "already";
    mkdirSync(dirname(rc), { recursive: true });
    const sep = existing === "" || existing.endsWith("\n") ? "" : "\n";
    writeFileSync(rc, `${existing}${sep}${UNIX_MARKER}\n${exportLine}\n`, "utf8");
    return "added";
  } catch {
    return "failed";
  }
}

async function removeFromPath(dir: string): Promise<boolean> {
  if (process.platform === "win32") {
    const script = [
      `$dir = ('${psQuote(dir)}').TrimEnd('\\')`,
      `$user = [Environment]::GetEnvironmentVariable('PATH','User')`,
      `if ($user) {`,
      `  $parts = @($user -split ';' | Where-Object { $_ -and $_.TrimEnd('\\') -ne $dir })`,
      `  [Environment]::SetEnvironmentVariable('PATH', ($parts -join ';'), 'User')`,
      `}`,
    ].join("\n");
    return runPowerShell(script);
  }

  const rc = shellRcFile();
  try {
    if (!existsSync(rc)) return true;
    const lines = readFileSync(rc, "utf8").split("\n");
    const kept: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]?.includes(UNIX_MARKER)) {
        i++; // ข้ามบรรทัด export ที่ตามมาด้วย
        continue;
      }
      kept.push(lines[i] ?? "");
    }
    writeFileSync(rc, kept.join("\n"), "utf8");
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------- install -------------------------------- */

export type InstallOpts = { dir?: string; noPath?: boolean; dryRun?: boolean };

export async function install(opts: InstallOpts): Promise<number> {
  if (!isCompiled()) {
    ui.errLine("ferry: install ใช้ได้กับ binary ที่คอมไพล์แล้วเท่านั้น (ตอน dev ใช้ .\\build.ps1)");
    return 2;
  }

  const targetDir = opts.dir ?? canonicalDir();
  const targetFile = join(targetDir, binaryName());
  const source = resolve(process.execPath);
  const alreadyThere = resolve(targetFile).toLowerCase() === source.toLowerCase();

  ui.line();
  ui.line(`  ${ui.bold("ferry " + VERSION)} — ติดตั้ง`);
  ui.line(`    ปลายทาง  ${targetFile}`);
  ui.line(`    PATH     ${opts.noPath ? "ไม่แตะ" : targetDir}`);
  ui.line();

  if (opts.dryRun) {
    ui.line("  --dry-run — ไม่ได้ทำอะไรจริง");
    return 0;
  }

  // 1) วางไฟล์
  if (alreadyThere) {
    ui.ok("ไฟล์อยู่ที่เดิมอยู่แล้ว");
  } else {
    try {
      mkdirSync(targetDir, { recursive: true });
      copyFileSync(source, targetFile);
      if (process.platform !== "win32") chmodSync(targetFile, 0o755);
      ui.ok(`วางไว้ที่ ${targetDir}`);
    } catch (e) {
      ui.bad(`วางไฟล์ไม่ได้ — ${(e as Error).message}`);
      return 1;
    }
  }

  // 2) PATH
  if (!opts.noPath) {
    const r = await addToPath(targetDir);
    if (r === "added") {
      ui.ok(
        process.platform === "win32"
          ? "เพิ่มเข้า PATH ของ user แล้ว"
          : `เพิ่มเข้า PATH ใน ${shellRcFile()} แล้ว`,
      );
      ui.line(`    ${ui.dim("terminal ที่เปิดอยู่ยังไม่เห็น — เปิดใหม่แล้วพิมพ์ ferry ได้เลย")}`);
    } else if (r === "already") {
      ui.ok("อยู่ใน PATH อยู่แล้ว");
    } else {
      ui.warn(`เพิ่ม PATH ไม่สำเร็จ — เรียกด้วย path เต็มได้: ${targetFile}`);
    }
  }

  // 3) hook เดิมต้องชี้มาที่ไฟล์ตัวใหม่ ไม่งั้นชี้ค้างไปที่ path เก่า
  const hs = hookStatus("user");
  if (hs.installed.length > 0) {
    const child = Bun.spawnSync([targetFile, "hook", "install", "-q"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (child.exitCode === 0) ui.ok("พบ hook เดิม — ชี้มาที่ไฟล์ตัวใหม่ให้แล้ว");
    else ui.warn("อัปเดต hook ไม่สำเร็จ — รัน ferry hook install เองอีกที");
  }

  ui.line();
  ui.line(`  ${ui.green("ferry " + VERSION + " พร้อม")}`);
  ui.line(`  ต่อไป:  ${ui.bold("ferry init")}`);
  return 0;
}

/* ------------------------------- uninstall ------------------------------- */

export type UninstallOpts = {
  keepConfig?: boolean;
  keepBinary?: boolean;
  force?: boolean;
  dryRun?: boolean;
};

export async function uninstall(opts: UninstallOpts): Promise<number> {
  const selfManaged = isSelfManaged();
  const dir = dataDir();
  const pending = outboxCount();
  const hs = hookStatus("user");
  const hasHook = hs.installed.length > 0;
  const token = loadSecrets().tokens.telegram;
  const target = (() => {
    try {
      return loadConfig().users.find((u) => u.id.startsWith("telegram:"));
    } catch {
      return undefined;
    }
  })();

  /* ---- บอกให้ครบก่อนว่าจะทำอะไร ไม่ใช่ลงมือแล้วค่อยเล่า ---- */

  const plan: Array<{ label: string; detail?: string }> = [];
  if (pending > 0 && token) plan.push({ label: `ส่งข้อความที่ค้างใน outbox ${pending} ชิ้นออกก่อน` });
  if (token) plan.push({ label: "แจ้งเข้าแชทว่ากำลังถอน ferry ออกจากเครื่องนี้" });
  if (hasHook) plan.push({ label: "ถอน hook ออกจาก Claude Code", detail: hs.file });
  if (token) plan.push({ label: "ตัดการเชื่อมต่อ — ลบ bot token ออกจากเครื่อง" });
  plan.push({
    label: opts.keepConfig ? "ลบ token กับ outbox เก็บ config.json ไว้" : "เคลียร์ข้อมูลทั้งหมด",
    detail: opts.keepConfig ? dir : `${dir} — config, secrets, outbox, log`,
  });
  if (selfManaged && !opts.keepBinary) {
    plan.push({ label: "เอาออกจาก PATH แล้วลบตัวโปรแกรม", detail: canonicalPath() });
  }

  ui.line();
  ui.line(`  ${ui.bold("ferry uninstall")} — จะทำตามลำดับนี้`);
  ui.line();
  plan.forEach((s, i) => {
    ui.line(`   ${i + 1}. ${s.label}`);
    if (s.detail) ui.line(`      ${ui.dim(s.detail)}`);
  });
  ui.line();

  if (isCompiled() && !selfManaged && !opts.keepBinary) {
    ui.warn("ไฟล์ ferry ไม่ได้อยู่ที่ที่ installer วางไว้ — จะไม่ลบไฟล์และไม่แตะ PATH");
    ui.line(`      ${ui.dim("ถ้าลงผ่าน package manager ให้ถอนด้วยเครื่องมือนั้น")}`);
    ui.line();
  }

  if (opts.dryRun) {
    ui.line("  --dry-run — ไม่ได้ทำอะไรจริง");
    return 0;
  }

  /* ---- ยืนยันด้วยการพิมพ์ ไม่ใช่กด y เพราะย้อนกลับไม่ได้ ---- */

  if (!opts.force) {
    if (!process.stdin.isTTY) {
      ui.errLine("ferry: ต้องยืนยันด้วยการพิมพ์ — ถ้ารันจาก script ให้ใส่ --force");
      return 2;
    }
    const answer = await ui.promptLine(`  พิมพ์ ${ui.bold("uninstall")} เพื่อยืนยัน: `);
    if (answer.trim() !== "uninstall") {
      ui.line("  ยกเลิก — ไม่ได้แตะอะไรเลย");
      return 0;
    }
    ui.line();
  }

  /* ---- 1. ส่งของค้างออกก่อนตัดการเชื่อมต่อ ---- */

  if (pending > 0 && token) {
    const r = await flushOnly(token);
    if (r.flushed > 0) ui.ok(`ส่งข้อความที่ค้างออก ${r.flushed} ชิ้น`);
    if (r.left > 0) ui.warn(`ยังส่งไม่ออก ${r.left} ชิ้น — จะหายไปพร้อมการถอน`);
  }

  /* ---- 2. แจ้งเข้าแชทเป็นครั้งสุดท้าย ก่อน token จะหายไป ---- */

  if (token && target) {
    const host = process.env.COMPUTERNAME ?? process.env.HOSTNAME ?? "เครื่องนี้";
    const chatId = target.id.split(":")[1]!;
    const r = await sendMessage(
      token,
      chatId,
      `🔌 ferry ถูกถอนออกจาก ${host} แล้ว\n\nจะไม่มีการแจ้งเตือนจากเครื่องนี้อีก\nถ้าไม่ได้เป็นคนสั่งเอง ให้ revoke token ที่ @BotFather ทันที`,
    );
    if (r.ok) ui.ok("แจ้งเข้าแชทแล้ว");
    else ui.warn(`แจ้งเข้าแชทไม่สำเร็จ — ${r.error}`);
  }

  /* ---- 3. ถอน hook ก่อนลบไฟล์เสมอ ---- */

  if (hasHook) {
    try {
      hookUninstall({ scope: "user" });
    } catch (e) {
      ui.bad(`ถอน hook ไม่สำเร็จ — ${(e as Error).message}`);
      ui.line();
      ui.line(`  ${ui.red("หยุดตรงนี้ ยังไม่ลบอะไรต่อ")}`);
      ui.line("  ถ้าลบ ferry ทิ้งตอนนี้ hook จะค้างชี้ไปที่ไฟล์ที่ไม่มีแล้ว");
      ui.line("  แล้ว Claude Code จะพยายามเรียกมันทุกครั้งที่ทำงานจบ");
      ui.line(`  แก้ ${hs.file} ให้เป็น JSON ที่ถูกต้องก่อน แล้วรันใหม่`);
      return 1;
    }
  }

  /* ---- 4-5. ตัดการเชื่อมต่อ + เคลียร์ข้อมูล ---- */

  if (opts.keepConfig) {
    // เก็บ config ไว้ก็จริง แต่ token ต้องไปเสมอ
    // ทิ้ง token ไว้บนเครื่องที่ถอนโปรแกรมออกแล้วคือกรณีที่แย่ที่สุด
    try {
      rmSync(paths.secrets, { force: true });
      rmSync(paths.outbox, { force: true });
      ui.ok("ลบ token กับ outbox แล้ว — เก็บ config.json ไว้ตาม --keep-config");
    } catch (e) {
      ui.warn(`ลบ token ไม่สำเร็จ — ${(e as Error).message}`);
    }
  } else {
    try {
      rmSync(dir, { recursive: true, force: true });
      ui.ok(`เคลียร์ข้อมูลทั้งหมดที่ ${dir}`);
    } catch (e) {
      ui.warn(`เคลียร์ข้อมูลไม่สำเร็จ — ${(e as Error).message} (ลบเองที่ ${dir})`);
    }
  }

  if (token) {
    ui.line();
    ui.line(`  ${ui.yellow("ยังเหลืออีกขั้นที่ ferry ทำแทนไม่ได้")}`);
    ui.line("  ไป revoke token ที่ @BotFather → /mybots → เลือกบอท → API Token → Revoke");
    ui.line(`  ${ui.dim("token ที่ยังไม่ revoke ยังใช้ส่งข้อความในนามบอทได้อยู่")}`);
  }

  /* ---- 6. เอาออกจาก PATH แล้วลบตัวเอง ---- */

  if (selfManaged && !opts.keepBinary) {
    ui.line();
    const removed = await removeFromPath(canonicalDir());
    if (removed) ui.ok("เอาออกจาก PATH แล้ว");
    else ui.warn("เอาออกจาก PATH ไม่สำเร็จ — ลบเองที่ตัวแปรสภาพแวดล้อมของ user");

    scheduleSelfDelete();
    ui.ok("ลบตัวโปรแกรมออกแล้ว");
  }

  ui.line();
  ui.line(`  ${ui.green("ถอน ferry ออกเรียบร้อย")}`);
  return 0;
}

/**
 * ลบไฟล์ตัวเอง
 *
 * Windows ลบ .exe ที่กำลังรันอยู่ไม่ได้ ต้องฝากให้ process อื่นลบหลังเราออกไปแล้ว
 * ส่วน Unix ลบไฟล์ที่กำลังรันได้เลย เพราะ inode ยังอยู่จนกว่า process จะจบ
 */
function scheduleSelfDelete(): void {
  const exe = canonicalPath();
  const dir = canonicalDir();

  try {
    if (process.platform === "win32") {
      const cmd = `ping 127.0.0.1 -n 3 > nul & del /f /q "${exe}" & rmdir /q "${dir}"`;
      Bun.spawn(["cmd", "/c", cmd], {
        stdout: "ignore",
        stderr: "ignore",
        stdin: "ignore",
      }).unref();
    } else {
      rmSync(exe, { force: true });
    }
  } catch {
    ui.warn(`ลบไฟล์ไม่สำเร็จ — ลบเองที่ ${exe}`);
  }
}
