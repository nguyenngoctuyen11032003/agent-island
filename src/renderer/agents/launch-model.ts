// Mô hình thuần của thanh giao việc: từ danh sách main trả về + lựa chọn → những gì hiện trên chip và trong menu. Không React.
import type { LaunchFolder, LaunchOptions, LaunchSession, LaunchTargets } from "../../core/agent-types";
import type { ModelInfo } from "../../core/provider-types";

export type LaunchAgentId = "claude" | "codex";
export interface LaunchChoice { agent: LaunchAgentId; /** "" = theo mặc định (thư mục dùng gần nhất). */ folder: string; /** "" = phiên mới. */ session: string; /** "" = model mặc định của CLI. */ model: string }

/** Không tin mù dữ liệu qua IPC. */
export function sanitizeTargets(x: unknown): LaunchTargets | null {
  const o = x as Partial<LaunchTargets> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.folders) || !Array.isArray(o.sessions) || typeof o.home !== "string") return null;
  return {
    home: o.home,
    folders: o.folders.filter((f) => f && typeof f.path === "string" && typeof f.name === "string" && !!f.last && typeof f.last === "object"),
    sessions: o.sessions.filter((s) => s && typeof s.id === "string" && typeof s.folder === "string" && typeof s.name === "string"),
  };
}

/** Thư mục theo thứ tự cho agent: vừa chọn bằng hộp thoại, rồi nơi agent đó chạy gần nhất, rồi nơi agent kia chạy. */
export function foldersFor(t: LaunchTargets, agent: LaunchAgentId): LaunchFolder[] {
  const other = agent === "claude" ? "codex" : "claude";
  return [...t.folders].sort((a, b) => (b.last[agent] ?? 0) - (a.last[agent] ?? 0) || (b.last[other] ?? 0) - (a.last[other] ?? 0));
}

/** Thư mục sẽ thật sự dùng: lựa chọn còn trong danh sách, không thì nơi agent đó chạy gần nhất, không nữa thì thư mục cá nhân. */
export function folderOf(t: LaunchTargets | null, c: LaunchChoice): { path: string; name: string; home: boolean } | null {
  if (!t) return null;
  const hit = c.folder ? t.folders.find((f) => f.path === c.folder) : undefined;
  if (hit) return { path: hit.path, name: hit.name, home: false };
  const best = c.folder !== t.home ? foldersFor(t, c.agent).find((f) => f.last[c.agent]) : undefined;
  return best ? { path: best.path, name: best.name, home: false } : { path: t.home, name: "", home: true };
}

export function sessionsFor(t: LaunchTargets | null, c: LaunchChoice): LaunchSession[] {
  const f = folderOf(t, c);
  return t && f ? t.sessions.filter((s) => s.agent === c.agent && s.folder.toLowerCase() === f.path.toLowerCase()) : [];
}

export const modelsFor = (models: readonly ModelInfo[], agent: LaunchAgentId): ModelInfo[] => models.filter((m) => m.provider === agent && m.id !== "").slice(0, 10);

/** Tùy chọn gửi đi: luôn ghi rõ thư mục đang HIỆN trên chip, để thứ nhìn thấy đúng là thứ được dùng. */
export function optionsOf(t: LaunchTargets | null, c: LaunchChoice, models: readonly ModelInfo[]): LaunchOptions {
  const f = folderOf(t, c);
  const s = sessionsFor(t, c).find((x) => x.id === c.session);
  const m = modelsFor(models, c.agent).find((x) => x.id === c.model);
  return { ...(f ? { folder: f.path } : {}), ...(s ? { sessionId: s.id } : {}), ...(m ? { model: m.id } : {}) };
}

/** "C:\\Users\\a\\code\\shop" → "…\\code\\shop". */
export function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length <= 3 ? p : `…\\${parts.slice(-2).join("\\")}`;
}

const KEY = "launch-pick";
/** Nhớ agent và model của từng agent; thư mục/phiên thì không (mỗi việc một nơi, nhớ lại dễ giao nhầm dự án). */
export function loadPick(): { agent: LaunchAgentId; models: Record<LaunchAgentId, string> } {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { agent?: unknown; models?: Record<string, unknown> };
    const m = (a: LaunchAgentId) => (typeof o.models?.[a] === "string" ? (o.models[a] as string) : "");
    return { agent: o.agent === "codex" ? "codex" : "claude", models: { claude: m("claude"), codex: m("codex") } };
  } catch { return { agent: "claude", models: { claude: "", codex: "" } }; }
}
export function savePick(agent: LaunchAgentId, models: Record<LaunchAgentId, string>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ agent, models })); } catch { /* không lưu được: bỏ qua */ }
}
