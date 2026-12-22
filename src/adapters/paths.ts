import { isAbsolute, join } from "node:path";
import type { AdapterPaths } from "./agent-adapter";

/**
 * Đường dẫn cấu hình của từng công cụ, tính từ `homeDir` truyền vào (KHÔNG gọi os.homedir()) để test dùng thư mục tạm.
 * `env` chỉ để áp biến ghi đè đã có tài liệu (CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME, AGENT_ISLAND_HOME);
 * thử nghiệm truyền `{}` để không bị ảnh hưởng môi trường thật.
 */
export function resolveAdapterPaths(homeDir: string, env: NodeJS.ProcessEnv = {}): AdapterPaths {
  const abs = (v: string | undefined): string | undefined => { const t = v?.trim(); return t && isAbsolute(t) ? t : undefined; };
  return {
    homeDir,
    dataDir: abs(env.AGENT_ISLAND_HOME) ?? join(homeDir, ".agent-island"),
    claudeDir: abs(env.CLAUDE_CONFIG_DIR) ?? join(homeDir, ".claude"),
    codexDir: abs(env.CODEX_HOME) ?? join(homeDir, ".codex"),
    geminiDir: join(homeDir, ".gemini"),
    cursorDir: join(homeDir, ".cursor"),
    copilotDir: abs(env.COPILOT_HOME) ?? join(homeDir, ".copilot"),
  };
}

/** Che đường dẫn nhạy cảm trong thông báo lỗi: thư mục home → "~". */
export function maskPaths(text: string, homeDir: string, caseInsensitive: boolean = process.platform === "win32"): string {
  if (!text) return text;
  let out = text;
  for (const v of new Set([homeDir, homeDir.replace(/\\/g, "/"), homeDir.replace(/\//g, "\\")])) {
    const h = v.replace(/[\\/]+$/, ""); // bỏ dấu phân tách ở cuối: "C:\Users\a\" → "C:\Users\a"
    if (h.length <= 1) continue;
    // Chỉ che khi ngay sau tiền tố là dấu phân tách/hết chuỗi/dấu câu: "C:\Users\TUYEN2" (thư mục anh em) và "TUYEN.bak" giữ nguyên.
    const re = new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[\\\\/\\s'\"`()\\[\\]{}<>,;:!?]|\\.(?![\\p{L}\\d_-]))", caseInsensitive ? "giu" : "gu");
    out = out.replace(re, "~");
  }
  return out;
}
