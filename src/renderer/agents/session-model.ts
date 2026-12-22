// Mô hình thuần của danh sách phiên (nhóm theo dự án, ghim, tên tùy đặt, ẩn phiên cũ, lọc "cần tôi"). Không React, không IPC.
import { DEFAULT_AGENTS_SETTINGS, type AgentId, type AgentsSettings } from "../../core/agent-types";
import { agentOf } from "../../core/session-insight";
import type { PermissionView, SessionView } from "../../core/types";
import { ACTIVE_ORDER } from "../format";

export type SessionPrefs = AgentsSettings["sessions"];

export const AGENT_NAMES: Record<AgentId, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini CLI", cursor: "Cursor", copilot: "Copilot", opencode: "OpenCode", aider: "Aider" };
export const HIDE_OLD_CHOICES: readonly number[] = [0, 1, 6, 12, 24];

const D = DEFAULT_AGENTS_SETTINGS.sessions;

/** Đọc `snap.settings.features.agents.sessions` (kiểu không tin cậy) → cài đặt hợp lệ; thiếu/hỏng → mặc định. */
export function readPrefs(features: Record<string, Record<string, unknown>> | undefined): SessionPrefs {
  const raw = (features?.agents as { sessions?: unknown } | undefined)?.sessions as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object") return { ...D, pinned: [], aliases: {} };
  const aliases: Record<string, string> = {};
  if (raw.aliases && typeof raw.aliases === "object") for (const [k, v] of Object.entries(raw.aliases as Record<string, unknown>)) if (typeof v === "string" && v.trim()) aliases[k] = v;
  const hours = typeof raw.hideOlderHours === "number" && Number.isFinite(raw.hideOlderHours) && raw.hideOlderHours >= 0 ? raw.hideOlderHours : D.hideOlderHours;
  return {
    pinned: Array.isArray(raw.pinned) ? raw.pinned.filter((x): x is string => typeof x === "string") : [],
    aliases,
    groupByProject: typeof raw.groupByProject === "boolean" ? raw.groupByProject : D.groupByProject,
    hideOlderHours: hours,
    onlyNeedsMe: typeof raw.onlyNeedsMe === "boolean" ? raw.onlyNeedsMe : D.onlyNeedsMe,
    sortMode: raw.sortMode === "project" || raw.sortMode === "recent" || raw.sortMode === "status" ? raw.sortMode : D.sortMode,
    nextNeedsHotkey: typeof raw.nextNeedsHotkey === "string" ? raw.nextNeedsHotkey : D.nextNeedsHotkey,
  };
}

export interface Row {
  s: SessionView;
  /** Tên hiển thị: tên người dùng đặt, không thì tên gốc. */
  name: string;
  /** Có tên do người dùng đặt. */
  renamed: boolean;
  pinned: boolean;
  agent: AgentId;
  agentName: string;
  env?: string;
  needsMe: boolean;
}

export interface Group {
  /** Khóa ổn định (cwd hoặc tên dự án; "pinned" cho nhóm ghim). */
  key: string;
  /** null = không có tiêu đề (danh sách phẳng). */
  title: string | null;
  pinnedGroup?: boolean;
  rows: Row[];
}

export interface ListModel {
  groups: Group[];
  ended: Row[];
  /** Số phiên đã kết thúc bị ẩn vì quá `hideOlderHours`. */
  hiddenOld: number;
  /** Số phiên đang cần người dùng (kể cả khi bộ lọc đang bật). */
  needsCount: number;
  liveCount: number;
  /** Có hơn một loại agent trong danh sách: khi đó mới gắn chip cho cả Claude. */
  mixedAgents: boolean;
}

const rank = (s: SessionView) => { const i = ACTIVE_ORDER.indexOf(s.state); return i < 0 ? ACTIVE_ORDER.length : i; };
const byLive = (a: Row, b: Row) => rank(a.s) - rank(b.s) || b.s.startedAt - a.s.startedAt;

export function buildList(sessions: SessionView[], prefs: SessionPrefs, permissions: PermissionView[], now: number): ListModel {
  const pinned = new Set(prefs.pinned);
  const waitingIds = new Set(permissions.map((p) => p.sessionId));
  const visible = sessions.filter((s) => !s.hidden);
  const toRow = (s: SessionView): Row => {
    const alias = prefs.aliases[s.id];
    const agent = agentOf(s);
    return { s, name: alias || s.displayName, renamed: !!alias, pinned: pinned.has(s.id), agent, agentName: AGENT_NAMES[agent] ?? agent, ...(s.envLabel ? { env: s.envLabel } : {}), needsMe: s.state === "waiting" || waitingIds.has(s.id) };
  };
  const live = visible.filter((s) => s.state !== "ended").map(toRow).sort(byLive);
  const needsCount = live.filter((r) => r.needsMe).length;
  const shown = prefs.onlyNeedsMe ? live.filter((r) => r.needsMe) : live;

  let ended = visible.filter((s) => s.state === "ended").map(toRow).sort((a, b) => (b.s.endedAt ?? 0) - (a.s.endedAt ?? 0));
  let hiddenOld = 0;
  if (prefs.hideOlderHours > 0) {
    const limit = prefs.hideOlderHours * 3_600_000;
    const keep = ended.filter((r) => r.pinned || now - (r.s.endedAt ?? r.s.lastEventAt) <= limit);
    hiddenOld = ended.length - keep.length;
    ended = keep;
  }
  if (prefs.onlyNeedsMe) ended = [];

  const groups: Group[] = [];
  const pinnedRows = shown.filter((r) => r.pinned);
  if (!prefs.groupByProject) {
    if (shown.length) groups.push({ key: "all", title: null, rows: [...pinnedRows, ...shown.filter((r) => !r.pinned)] });
  } else {
    if (pinnedRows.length) groups.push({ key: "pinned", title: null, pinnedGroup: true, rows: pinnedRows });
    const byProject = new Map<string, Group>();
    for (const r of shown.filter((x) => !x.pinned)) {
      const key = r.s.cwd || r.s.projectName || r.s.id;
      let g = byProject.get(key);
      if (!g) { g = { key, title: r.s.projectName || "—", rows: [] }; byProject.set(key, g); groups.push(g); }
      g.rows.push(r);
    }
  }
  const agents = new Set(visible.map((s) => agentOf(s)));
  return { groups, ended, hiddenOld, needsCount, liveCount: live.length, mixedAgents: agents.size > 1 };
}

// ---------------------------------------------------------------- phím tắt (thuần, để test không cần DOM)

export type RowKey = "open" | "rename" | null;
/** Phím trên chính hàng phiên (không phải nút/ô nhập bên trong): Enter/Space mở, F2 đổi tên. */
export function rowKeyAction(key: string, onRow: boolean): RowKey {
  if (key === "F2") return "rename";
  if (onRow && (key === "Enter" || key === " ")) return "open";
  return null;
}

export type RenameKey = "commit" | "cancel" | null;
export function renameKeyAction(key: string, composing = false): RenameKey {
  if (composing) return null; // đang gõ tiếng Việt bằng bộ gõ (IME): Enter là chốt chữ, chưa phải lưu
  return key === "Enter" ? "commit" : key === "Escape" ? "cancel" : null;
}

/** Tên có thay đổi so với hiện tại không (so sau khi gọn khoảng trắng). */
export function renameChanged(next: string, current: string, renamed: boolean): boolean {
  const n = next.replace(/\s+/g, " ").trim();
  return renamed ? n !== current : n !== "" && n !== current;
}

/** Khóa cho `useEffect` đồng bộ lựa chọn cục bộ với cài đặt thật. */
export const prefsKey = (p: SessionPrefs): string => JSON.stringify([p.groupByProject, p.onlyNeedsMe, p.hideOlderHours]);
