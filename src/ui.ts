/** helper สำหรับ output และการถามผู้ใช้ — ไม่มี dependency ภายนอก */

let jsonMode = false;
let quiet = false;

export function setOutputMode(opts: { json?: boolean; quiet?: boolean }): void {
  jsonMode = opts.json ?? false;
  quiet = opts.quiet ?? false;
}

export const isJson = () => jsonMode;

const useColor = process.stdout.isTTY && !process.env.NO_COLOR && !process.argv.includes("--no-color");
const c = (code: string, s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

export const dim = (s: string) => c("2", s);
export const bold = (s: string) => c("1", s);
export const green = (s: string) => c("32", s);
export const yellow = (s: string) => c("33", s);
export const red = (s: string) => c("31", s);
export const cyan = (s: string) => c("36", s);

export function line(s = ""): void {
  if (jsonMode || quiet) return;
  process.stdout.write(s + "\n");
}

export function ok(s: string): void {
  line(`  ${green("✓")} ${s}`);
}

export function warn(s: string): void {
  line(`  ${yellow("⚠")} ${s}`);
}

export function bad(s: string): void {
  line(`  ${red("✗")} ${s}`);
}

/** error ออก stderr เสมอ แม้อยู่ใน json mode หรือ quiet */
export function errLine(s: string): void {
  process.stderr.write(s + "\n");
}

export function json(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

/** อ่าน stdin ทั้งก้อน — ใช้กับ --stdin และกับ payload ที่ hook ส่งมา */
export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Uint8Array[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Uint8Array);
  return Buffer.concat(chunks).toString("utf8");
}

export async function promptLine(label: string): Promise<string> {
  process.stdout.write(label);
  const reader = process.stdin;
  return new Promise((resolve) => {
    const onData = (chunk: Buffer) => {
      reader.off("data", onData);
      reader.pause();
      resolve(chunk.toString("utf8").replace(/[\r\n]+$/, ""));
    };
    reader.resume();
    reader.on("data", onData);
  });
}

/**
 * รับ secret แบบไม่ echo — token ต้องไม่ผ่าน argv เพราะจะติดใน shell history
 * ถ้าไม่ใช่ terminal ให้ผู้ใช้ใช้ --stdin แทน
 */
export async function promptHidden(label: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error("ไม่ได้รันบน terminal — ส่ง token ทาง stdin ด้วย: cat token.txt | ferry channel add telegram --stdin");
  }

  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise<string>((resolve, reject) => {
    let buf = "";

    const cleanup = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };

    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString("utf8")) {
        const code = ch.charCodeAt(0);
        if (code === 13 || code === 10) {
          cleanup();
          process.stdout.write("\n");
          resolve(buf);
          return;
        }
        if (code === 3) {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("ยกเลิกแล้ว"));
          return;
        }
        if (code === 127 || code === 8) {
          if (buf.length > 0) {
            buf = buf.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (code < 32) continue;
        buf += ch;
        process.stdout.write("•");
      }
    };

    process.stdin.on("data", onData);
  });
}

export async function confirm(question: string, assumeYes: boolean): Promise<boolean> {
  if (assumeYes) return true;
  const ans = (await promptLine(`${question} [y/N] `)).trim().toLowerCase();
  return ans === "y" || ans === "yes";
}
