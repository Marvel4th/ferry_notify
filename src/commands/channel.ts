import {
  loadConfig,
  saveConfig,
  loadSecrets,
  saveSecrets,
  getToken,
  maskToken,
  type ChannelType,
} from "../config.ts";
import { getMe, getUpdates, sendMessage } from "../channels/telegram.ts";
import { logLine } from "../log.ts";
import * as ui from "../ui.ts";

const SUPPORTED: ChannelType[] = ["telegram"];
const LINK_TTL_MS = 5 * 60 * 1000;

function assertSupported(type: string): ChannelType {
  if (!SUPPORTED.includes(type as ChannelType)) {
    throw new Error(`ยังไม่รองรับ channel "${type}" — Phase 1 มีแค่: ${SUPPORTED.join(", ")}`);
  }
  return type as ChannelType;
}

/** โค้ด 4 หลักที่สุ่มมา — ไม่ผูก chat แรกที่ทักมา เพราะ username ของบอทเดาได้ */
function makeLinkCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
  return String(1000 + (n % 9000));
}

export type AddOpts = { stdin?: boolean; yes?: boolean };

export async function channelAdd(type: string, opts: AddOpts): Promise<number> {
  const channel = assertSupported(type);

  // 1) รับ token — prompt แบบซ่อน หรือทาง stdin ห้ามผ่าน argv
  let token: string;
  if (opts.stdin) {
    token = (await ui.readStdin()).trim();
    if (!token) throw new Error("ไม่มี token มาทาง stdin");
  } else {
    token = (await ui.promptHidden("  Bot token: ")).trim();
    if (!token) throw new Error("ไม่ได้ใส่ token");
  }

  // 2) ยืนยันว่า token ใช้ได้จริงก่อนเก็บลงเครื่อง
  const me = await getMe(token);
  if (!me.ok) {
    ui.bad(`token ใช้ไม่ได้ — ${me.error}`);
    return 1;
  }
  ui.ok(`@${me.result.username} พร้อม`);

  // 3) ออกโค้ดแล้วรอให้ "คนที่ถือมือถือ" ส่งกลับมา
  const code = makeLinkCode();
  const issuedAt = Date.now();

  ui.line();
  ui.line(`  โค้ด: ${ui.bold(ui.yellow(code))}   (หมดอายุใน 5 นาที)`);
  ui.line(`  ไปที่ ${ui.cyan("@" + me.result.username)} ใน Telegram กด ${ui.bold("Start")} แล้วส่ง ${ui.bold("/link " + code)}`);
  ui.line(`  ${ui.dim("บอท Telegram ส่งข้อความหาคนที่ไม่เคยเปิดแชทกับมันไม่ได้ — คุณต้องทักมันก่อน")}`);
  ui.line(`  ${ui.dim("รออยู่... (Ctrl+C เพื่อยกเลิก)")}`);

  // drain ของค้างก่อน เพื่อไม่ให้ข้อความเก่าที่ค้างใน Telegram มานับเป็นการยืนยัน
  let offset: number | undefined;
  const drain = await getUpdates(token, undefined, 0);
  if (drain.ok && drain.result.length > 0) {
    offset = Math.max(...drain.result.map((u) => u.update_id)) + 1;
  }

  let linked: { id: string; label?: string } | null = null;

  while (Date.now() - issuedAt < LINK_TTL_MS) {
    const res = await getUpdates(token, offset, 10);
    if (!res.ok) {
      // 409 = มีคนอื่นดูด getUpdates อยู่ ซึ่งใน Phase 1 ไม่ควรเกิด
      ui.warn(`อ่าน update ไม่ได้ — ${res.error}`);
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }

    for (const u of res.result) {
      offset = u.update_id + 1;
      const msg = u.message;
      if (!msg?.text) continue;
      // ต้องเป็นข้อความที่ส่งหลังออกโค้ดเท่านั้น
      if (msg.date && msg.date * 1000 < issuedAt - 5000) continue;
      if (msg.text.trim() !== `/link ${code}`) continue;

      const chatId = String(msg.chat.id);
      const label = msg.from?.username ? `@${msg.from.username}` : msg.from?.first_name;
      linked = { id: `${channel}:${chatId}`, label };
      break;
    }
    if (linked) break;
  }

  if (!linked) {
    ui.bad("หมดเวลา 5 นาทีแล้วยังไม่ได้รับโค้ด — ลองใหม่ด้วย ferry channel add telegram");
    return 1;
  }

  // 4) เก็บ token แยกไฟล์ + บันทึกปลายทาง
  const secrets = loadSecrets();
  secrets.tokens[channel] = token;
  saveSecrets(secrets);

  const cfg = loadConfig();
  cfg.channels[channel] = { addedAt: new Date().toISOString(), botUsername: me.result.username };
  cfg.users = cfg.users.filter((u) => u.id !== linked.id);
  cfg.users.push({ id: linked.id, label: linked.label, linkedAt: new Date().toISOString() });
  saveConfig(cfg);

  ui.ok(`ผูกกับ ${linked.label ?? linked.id} (${linked.id})`);
  logLine("info", "channel.added", { channel, user: linked.id });

  // 5) ส่งข้อความทดสอบ — ถ้าไม่ผ่านตอนนี้ คุณจะไม่รู้เลยตอนเดินออกจากโต๊ะ
  const chatId = linked.id.split(":")[1]!;
  const test = await sendMessage(
    token,
    chatId,
    `✓ ferry ผูกเครื่องนี้เรียบร้อย\n\nเครื่อง: ${process.env.COMPUTERNAME ?? process.env.HOSTNAME ?? "unknown"}\nจากนี้จะแจ้งเตือนงาน Claude Code เข้ามาที่นี่`,
  );
  if (test.ok) ui.ok("ส่งข้อความทดสอบแล้ว — เช็คมือถือ");
  else ui.warn(`ส่งข้อความทดสอบไม่ผ่าน — ${test.error}`);

  return 0;
}

export function channelList(): number {
  const cfg = loadConfig();
  const secrets = loadSecrets();
  const entries = Object.entries(cfg.channels) as Array<[ChannelType, { addedAt: string; botUsername?: string }]>;

  if (ui.isJson()) {
    ui.json({
      channels: entries.map(([type, v]) => ({
        type,
        botUsername: v.botUsername,
        addedAt: v.addedAt,
        token: maskToken(secrets.tokens[type]),
        users: cfg.users.filter((u) => u.id.startsWith(type + ":")),
      })),
    });
    return 0;
  }

  if (entries.length === 0) {
    ui.line("  ยังไม่ได้ต่อ channel ไหนเลย — เริ่มด้วย ferry init");
    return 0;
  }

  for (const [type, v] of entries) {
    const users = cfg.users.filter((u) => u.id.startsWith(type + ":"));
    ui.line(`  ${ui.bold(type)}  @${v.botUsername ?? "?"}  token ${maskToken(secrets.tokens[type])}`);
    for (const u of users) {
      ui.line(`    ${u.id}  ${u.label ?? ""}  ${ui.dim("ผูกเมื่อ " + u.linkedAt.slice(0, 10))}`);
    }
    if (users.length === 0) ui.warn("ไม่มีปลายทางที่ผูกไว้ — ส่งข้อความไม่ได้");
  }
  return 0;
}

export async function channelRm(type: string, yes: boolean): Promise<number> {
  const channel = assertSupported(type);
  const cfg = loadConfig();

  if (!cfg.channels[channel]) {
    ui.warn(`ไม่ได้ต่อ ${channel} ไว้อยู่แล้ว`);
    return 0;
  }

  const okToGo = await ui.confirm(`  ลบ token ของ ${channel} ออกจากเครื่องนี้?`, yes);
  if (!okToGo) {
    ui.line("  ยกเลิก");
    return 0;
  }

  const secrets = loadSecrets();
  delete secrets.tokens[channel];
  saveSecrets(secrets);

  delete cfg.channels[channel];
  cfg.users = cfg.users.filter((u) => !u.id.startsWith(channel + ":"));
  saveConfig(cfg);

  ui.ok(`ลบ token ของ ${channel} ออกจากเครื่องแล้ว`);
  ui.line(`  ${ui.yellow("ยังต้องทำอีกขั้น:")} ไป revoke token ที่ @BotFather ด้วย (/revoke) ไม่งั้น token ตัวเดิมยังใช้ได้อยู่`);
  logLine("info", "channel.removed", { channel });
  return 0;
}

export { getToken };
