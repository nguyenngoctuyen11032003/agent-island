import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * Thư mục dữ liệu. AGENT_ISLAND_HOME chỉ dùng để thử nghiệm và đo hiệu năng trên hồ sơ sạch (không đụng dữ liệu thật).
 * Chỉ nhận đường dẫn tuyệt đối; rỗng hoặc tương đối thì dùng mặc định. Lưu ý: nó KHÔNG đổi ~/.claude và ~/.codex
 * (đặt thêm CLAUDE_CONFIG_DIR và CODEX_HOME nếu thử cài hook).
 */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.AGENT_ISLAND_HOME?.trim();
  return v && isAbsolute(v) ? v : join(homedir(), ".agent-island");
}
export const DATA_DIR = dataDir();
export const TOKEN_FILE = join(DATA_DIR, "token");
export const CONFIG_FILE = join(DATA_DIR, "config.json");
export const SPOOL_FILE = join(DATA_DIR, "spool.ndjson");
export const SESSIONS_FILE = join(DATA_DIR, "sessions.json");
export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const CLAUDE_SETTINGS = join(CLAUDE_DIR, "settings.json");
export const CODEX_DIR = process.env.CODEX_HOME || join(homedir(), ".codex");
export const CODEX_HOOKS = join(CODEX_DIR, "hooks.json");
