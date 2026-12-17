/**
 * CLI `island` — tệp cấu hình `island-cli.json` (`{ "token": "...", "port": 47841 }`).
 * Không import electron; fs truyền vào. KHÔNG bao giờ đưa nội dung tệp/thông điệp của JSON.parse vào lỗi (có thể chứa token).
 */
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { CliError, EXIT, parsePort } from "./island-args";

export interface CliFs {
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string, options?: { mode?: number }): void;
  mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): unknown;
  existsSync(path: string): boolean;
}

export interface CliConfig { token?: string; port?: number; [other: string]: unknown }

export interface ConfigEnv {
  env: Record<string, string | undefined>;
  home?: string;
}

/** `ISLAND_CONFIG` (đường dẫn tệp) > `AGENT_ISLAND_HOME/island-cli.json` (tuyệt đối) > `~/.agent-island/island-cli.json`. */
export function configPath(c: ConfigEnv): string {
  const explicit = c.env.ISLAND_CONFIG?.trim();
  if (explicit) return explicit;
  const dataDir = c.env.AGENT_ISLAND_HOME?.trim();
  if (dataDir && isAbsolute(dataDir)) return join(dataDir, "island-cli.json");
  return join(c.home ?? homedir(), ".agent-island", "island-cli.json");
}

/** Tệp không có = cấu hình rỗng. Tệp hỏng/sai kiểu → lỗi cú pháp (mã 1) KHÔNG kèm nội dung. */
export function loadConfig(fs: CliFs, path: string): CliConfig {
  if (!fs.existsSync(path)) return {};
  let text: string;
  try {
    text = fs.readFileSync(path, "utf8");
  } catch {
    throw new CliError(EXIT.usage, `Không đọc được tệp cấu hình: ${path}`, "config");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new CliError(EXIT.usage, `Tệp cấu hình không phải JSON hợp lệ: ${path}\nSửa tay hoặc chạy lại \`island login\` để ghi đè.`, "config");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new CliError(EXIT.usage, `Tệp cấu hình phải là một đối tượng JSON: ${path}`, "config");
  }
  const o = raw as Record<string, unknown>;
  const cfg: CliConfig = { ...o };
  if ("token" in o) {
    if (typeof o.token === "string") cfg.token = o.token.trim() || undefined;
    else throw new CliError(EXIT.usage, `Tệp cấu hình: "token" phải là chuỗi (${path}).`, "config");
  }
  if ("port" in o && o.port !== undefined && o.port !== null) {
    if (typeof o.port !== "number" && typeof o.port !== "string") throw new CliError(EXIT.usage, `Tệp cấu hình: "port" phải là số (${path}).`, "config");
    cfg.port = parsePort(String(o.port), `tệp cấu hình ${path}`);
  }
  return cfg;
}

export interface SaveOptions {
  /** Thu hẹp quyền tệp (Windows: icacls). Trả false nếu không làm được. */
  harden?: (path: string) => boolean;
}

/**
 * Ghi cấu hình: tạo tệp RỖNG với quyền hạn chế, thu hẹp ACL, RỒI mới ghi nội dung (token không từng nằm trong tệp quyền rộng).
 * Trả `hardened=false` nếu không thu hẹp được (người gọi in cảnh báo, không in token).
 */
export function saveConfig(fs: CliFs, path: string, cfg: CliConfig, opts: SaveOptions = {}): { hardened: boolean } {
  fs.mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path, "", { mode: 0o600 });
  let hardened = true;
  if (opts.harden) {
    try {
      hardened = opts.harden(path) !== false;
    } catch {
      hardened = false;
    }
  }
  fs.writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  return { hardened };
}
