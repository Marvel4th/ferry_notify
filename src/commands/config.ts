import { loadConfig, saveConfig, loadSecrets, maskToken, setByPath, flatten } from "../config.ts";
import { paths } from "../paths.ts";
import { logLine } from "../log.ts";
import * as ui from "../ui.ts";

export function configList(): number {
  const cfg = loadConfig();
  const secrets = loadSecrets();

  if (ui.isJson()) {
    ui.json({
      path: paths.config,
      config: cfg,
      tokens: Object.fromEntries(
        Object.entries(secrets.tokens).map(([k, v]) => [k, maskToken(v)]),
      ),
    });
    return 0;
  }

  ui.line(`  ${ui.dim(paths.config)}`);
  ui.line();
  const rows = flatten(cfg);
  const width = Math.max(...rows.map(([k]) => k.length));
  for (const [k, v] of rows) {
    ui.line(`  ${k.padEnd(width)}  ${ui.bold(String(v))}`);
  }

  const tokens = Object.entries(secrets.tokens);
  if (tokens.length > 0) {
    ui.line();
    for (const [k, v] of tokens) {
      ui.line(`  ${("token." + k).padEnd(width)}  ${maskToken(v)}`);
    }
  }

  const users = cfg.users;
  if (users.length > 0) {
    ui.line();
    for (const u of users) ui.line(`  ปลายทาง  ${u.id}  ${u.label ?? ""}`);
  } else {
    ui.line();
    ui.warn("ไม่มีปลายทางที่ผูกไว้ — ส่งข้อความไม่ได้ รัน ferry init");
  }
  return 0;
}

export function configSet(key: string | undefined, value: string | undefined): number {
  if (!key || value === undefined) {
    ui.errLine("ferry: ใช้แบบนี้ — ferry config set <key> <value>  (ดู key ทั้งหมดด้วย ferry config list)");
    return 2;
  }
  if (key.startsWith("token") || key.startsWith("users")) {
    ui.errLine("ferry: แก้ token หรือปลายทางทางนี้ไม่ได้ — ใช้ ferry channel add / rm");
    return 2;
  }

  const cfg = loadConfig();
  setByPath(cfg, key, value);
  saveConfig(cfg);

  ui.ok(`${key} = ${value}`);
  logLine("info", "config.set", { key });
  return 0;
}
