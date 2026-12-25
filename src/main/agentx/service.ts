import type { AgentsSettings, SessionInsight, TurnSummary } from "../../core/agent-types";
import { waitingBackground } from "../../core/agent-roster";
import { detectInsights, turnSummary } from "../../core/session-insight";
import type { AgentEvent, Session } from "../../core/types";
import type { UsageInfo } from "../../core/usage";

/**
 * Dịch vụ "trải nghiệm phiên" (M6, 10.5): tóm tắt khi xong lượt, cảnh báo phiên, ghim/đổi tên/ẩn phiên cũ.
 * Thuần Node (không Electron): mọi thứ bên ngoài đi qua `deps`, đồng hồ do người gọi đưa vào. KHÔNG tạo bộ hẹn giờ:
 * người tích hợp gọi `tick()` từ vòng tick sẵn có của app.
 */

/** Tối đa số tóm tắt giữ trong bộ nhớ (mỗi phiên một cái, bỏ cái cũ nhất khi vượt). */
export const MAX_SUMMARIES = 50;
export const MAX_PINNED = 100;
export const MAX_ALIASES = 200;
export const MAX_ALIAS_LEN = 60;
export const MAX_HIDE_HOURS = 24 * 30;
/** Điều kiện cảnh báo phải biến mất liên tục chừng này (ms) thì mới coi là "hết" (bỏ trạng thái đã bỏ qua): chống nhấp nháy quanh ngưỡng. */
export const CLEAR_AFTER_MS = 60_000;
/** Phiên vắng khỏi lịch sử liên tục chừng này (ms) thì dọn ghim/tên của nó (không dọn ngay lúc app mới mở, khi danh sách phiên chưa nạp). */
export const GC_GRACE_MS = 10 * 60_000;

export type AgentxNotice = { type: "insight"; insight: SessionInsight } | { type: "summary"; summary: TurnSummary };
export type SessionsSettings = AgentsSettings["sessions"];

export interface AgentxDeps {
  settings(): AgentsSettings;
  /** Mọi phiên trong kho (kể cả đã kết thúc còn trong lịch sử). */
  sessions(): Session[];
  /** % ngữ cảnh của phiên từ status line. Trả thêm `at` (lúc status line báo) để cảnh báo nói đúng độ trễ. */
  contextOf(sessionId: string): number | { pct: number; at: number } | undefined;
  usage(): UsageInfo[];
  /** Gọi khi có cảnh báo MỚI (chưa bị bỏ qua) hoặc tóm tắt mới; người tích hợp đẩy thông báo/đẩy snapshot. */
  notify(n: AgentxNotice): void;
  /** Ghi `features.agents.sessions` (thay cả đối tượng `sessions`). */
  setSettings(patch: { sessions: SessionsSettings }): void;
  now(): number;
  /** Số yêu cầu quyền/câu hỏi đang chờ của phiên (PermissionBroker); thiếu = không biết. */
  pendingPermissions?(sessionId: string): number;
}

interface Known { lastSeen: number; dismissed: boolean }

export interface AgentxService {
  tick(): SessionInsight[];
  onTurnStop(next: Session, ev: AgentEvent, prev?: Session): TurnSummary | null;
  insights(): SessionInsight[];
  summaries(): TurnSummary[];
  dismiss(id: string): boolean;
  pin(sessionId: string, on: boolean): boolean;
  rename(sessionId: string, name: string): boolean;
  hideOld(hours: number): boolean;
  /** Lưu lựa chọn hiển thị của danh sách (nhóm theo dự án, chỉ "cần tôi"). */
  setView(patch: { groupByProject?: boolean; onlyNeedsMe?: boolean; sortMode?: SessionsSettings["sortMode"] }): boolean;
}

/** Tên phiên do người dùng đặt: bỏ ký tự điều khiển, gộp khoảng trắng, cắt ≤ 60 ký tự (không cắt đôi cặp thay thế). */
export function cleanAlias(name: unknown): string {
  if (typeof name !== "string") return "";
  const flat = name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(flat).slice(0, MAX_ALIAS_LEN).join("").trim();
}

const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

export function createAgentxService(deps: AgentxDeps): AgentxService {
  const known = new Map<string, Known>();
  let current: SessionInsight[] = [];
  const summaryBy = new Map<string, TurnSummary>();
  const missingSince = new Map<string, number>();

  const sess = (): SessionsSettings => deps.settings().sessions;
  const write = (next: SessionsSettings) => deps.setSettings({ sessions: next });

  function detectAll(now: number): SessionInsight[] {
    const settings = deps.settings();
    const byId = new Map<string, { insight: SessionInsight; at: number }>();
    for (const s of deps.sessions()) {
      if (s.hidden || s.state === "ended") continue;
      const c = deps.contextOf(s.id);
      const contextPct = typeof c === "number" ? c : c?.pct;
      const contextAt = typeof c === "object" ? c.at : undefined;
      const list = detectInsights(s, { now, usage: deps.usage(), settings: settings.insight, ...(contextPct !== undefined ? { contextPct } : {}), ...(contextAt !== undefined ? { contextAt } : {}) });
      for (const insight of list) {
        // Hạn mức là của TÀI KHOẢN, không của phiên: nhiều phiên cùng agent cho cùng một khóa → chỉ giữ phiên hoạt động gần nhất.
        const prior = byId.get(insight.id);
        if (!prior || s.lastEventAt > prior.at) byId.set(insight.id, { insight, at: s.lastEventAt });
      }
    }
    return [...byId.values()].map((v) => v.insight);
  }

  function gc(now: number) {
    const cur = sess();
    const alive = new Set(deps.sessions().map((s) => s.id));
    const gone = (id: string): boolean => {
      if (alive.has(id)) { missingSince.delete(id); return false; }
      const since = missingSince.get(id) ?? now;
      missingSince.set(id, since);
      return now - since >= GC_GRACE_MS;
    };
    const pinned = cur.pinned.filter((id) => !gone(id));
    const aliasIds = Object.keys(cur.aliases).filter((id) => !gone(id));
    const tracked = new Set([...cur.pinned, ...Object.keys(cur.aliases)]);
    for (const id of [...missingSince.keys()]) if (!tracked.has(id)) missingSince.delete(id);
    if (pinned.length === cur.pinned.length && aliasIds.length === Object.keys(cur.aliases).length) return;
    write({ ...cur, pinned, aliases: Object.fromEntries(aliasIds.map((k) => [k, cur.aliases[k]!])) });
  }

  const svc: AgentxService = {
    tick() {
      const now = deps.now();
      const list = detectAll(now);
      const seen = new Set<string>();
      for (const insight of list) {
        seen.add(insight.id);
        const k = known.get(insight.id);
        if (k) { k.lastSeen = now; continue; }
        known.set(insight.id, { lastSeen: now, dismissed: false });
        deps.notify({ type: "insight", insight });
      }
      // Điều kiện đã hết đủ lâu → quên (lần sau tái diễn là cảnh báo mới, kể cả đã bỏ qua lần trước).
      for (const [id, k] of known) if (!seen.has(id) && now - k.lastSeen >= CLEAR_AFTER_MS) known.delete(id);
      current = list;

      // Tóm tắt của phiên không còn trong kho thì bỏ.
      const ids = new Set(deps.sessions().map((s) => s.id));
      for (const id of [...summaryBy.keys()]) if (!ids.has(id)) summaryBy.delete(id);
      gc(now);
      return svc.insights();
    },

    onTurnStop(next, ev, prev) {
      if (!deps.settings().insight.completionSummary) return null;
      const pending = deps.pendingPermissions?.(next.id);
      const sum = turnSummary(prev, next, ev, pending !== undefined ? { pendingPermissions: pending } : {});
      if (!sum) return null;
      summaryBy.delete(next.id);
      summaryBy.set(next.id, sum); // chèn lại để thứ tự Map = thứ tự mới nhất
      while (summaryBy.size > MAX_SUMMARIES) summaryBy.delete(summaryBy.keys().next().value as string);
      deps.notify({ type: "summary", summary: sum });
      return sum;
    },

    insights() {
      return current.filter((i) => !known.get(i.id)?.dismissed);
    },

    summaries() {
      if (!deps.settings().insight.completionSummary) return [];
      const byId = new Map(deps.sessions().map((s) => [s.id, s]));
      // Lượt mới đã bắt đầu sau tóm tắt: tóm tắt cũ không còn mô tả phiên (không hiện nó trên phiên đang chạy).
      return [...summaryBy.values()].filter((m) => {
        const s = byId.get(m.sessionId);
        if (!s || (s.turnStartedAt !== undefined && s.turnStartedAt > m.at)) return false;
        // Việc nền còn chạy: chưa tổng kết "xong" (câu hỏi/lỗi thì vẫn hiện).
        return !!s.followUp || !!s.failure || !waitingBackground(s);
      });
    },

    dismiss(id) {
      const k = typeof id === "string" ? known.get(id) : undefined;
      if (!k) return false;
      k.dismissed = true;
      return true;
    },

    pin(sessionId, on) {
      if (!validId(sessionId) || typeof on !== "boolean") return false;
      const cur = sess();
      const has = cur.pinned.includes(sessionId);
      if (on === has) return true;
      if (on && cur.pinned.length >= MAX_PINNED) return false;
      write({ ...cur, pinned: on ? [...cur.pinned, sessionId] : cur.pinned.filter((x) => x !== sessionId) });
      return true;
    },

    rename(sessionId, name) {
      if (!validId(sessionId) || typeof name !== "string") return false;
      const cur = sess();
      const clean = cleanAlias(name);
      if (!clean) {
        if (!(sessionId in cur.aliases)) return true;
        const { [sessionId]: _drop, ...rest } = cur.aliases;
        write({ ...cur, aliases: rest });
        return true;
      }
      if (!(sessionId in cur.aliases) && Object.keys(cur.aliases).length >= MAX_ALIASES) return false;
      if (cur.aliases[sessionId] === clean) return true;
      write({ ...cur, aliases: { ...cur.aliases, [sessionId]: clean } });
      return true;
    },

    hideOld(hours) {
      if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) return false;
      const h = hours === 0 ? 0 : Math.min(MAX_HIDE_HOURS, Math.max(1, Math.round(hours)));
      const cur = sess();
      if (cur.hideOlderHours !== h) write({ ...cur, hideOlderHours: h });
      return true;
    },

    setView(patch) {
      if (!patch || typeof patch !== "object") return false;
      const next: Partial<SessionsSettings> = {};
      if (typeof patch.groupByProject === "boolean") next.groupByProject = patch.groupByProject;
      if (typeof patch.onlyNeedsMe === "boolean") next.onlyNeedsMe = patch.onlyNeedsMe;
      if (patch.sortMode === "status" || patch.sortMode === "project" || patch.sortMode === "recent") next.sortMode = patch.sortMode;
      if (Object.keys(next).length === 0) return false;
      const cur = sess();
      if (Object.entries(next).some(([k, v]) => cur[k as keyof SessionsSettings] !== v)) write({ ...cur, ...next });
      return true;
    },
  };
  return svc;
}
