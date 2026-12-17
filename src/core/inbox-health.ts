/**
 * Sức khỏe nguồn (Prompt 6.3 #1, #3, #5; NOTES/inbox-design.md mục 3 "Sức khỏe nguồn", 11, P19). Thuần:
 * reduceHealth(state, event, policy, rand) → state mới; PRNG tiêm vào để test xác định. Không I/O, không đồng hồ.
 * Bộ đếm "X vào = X ra" (HealthCounters) + verifyCounters kiểm bất biến I1–I3.
 */
import type { InboxHealthView } from "./inbox-ipc";
import type { HealthCounters, HealthReason, Reliability, SourceHealth, SourceStatus } from "./inbox-types";
import { shorten } from "./redact";

/** Tập con cấu trúc của BackoffPolicy (src/main/inbox/source.ts) — core không import main. */
export interface BackoffLike { baseMs: number; capMs: number; honorRetryAfter: boolean }

export const NO_DATA_MS = 24 * 3600_000;
const ESCALATE_AFTER = 3;

/**
 * Kiểu hỏng → trạng thái. retry=false: chờ người dùng sửa (đăng nhập lại, sửa cấu hình) thay vì gọi lại theo lịch.
 * escalate: số lỗi liên tiếp để chuyển degraded → failing.
 */
export const FAILURE_TABLE: Record<HealthReason, { status: SourceStatus; retry: boolean; escalate?: number }> = {
  "permission-revoked": { status: "needs-auth", retry: true },
  "token-expired": { status: "needs-auth", retry: false },
  "app-notifications-off": { status: "degraded", retry: true },
  "source-app-not-running": { status: "degraded", retry: true },
  offline: { status: "degraded", retry: true },
  "rate-limited": { status: "degraded", retry: true },
  "helper-died": { status: "degraded", retry: true, escalate: ESCALATE_AFTER },
  "sync-stalled": { status: "degraded", retry: true, escalate: ESCALATE_AFTER },
  unknown: { status: "degraded", retry: true, escalate: ESCALATE_AFTER },
  "unsupported-os": { status: "failing", retry: false },
  "bad-config": { status: "failing", retry: false },
  "no-data-24h": { status: "degraded", retry: false },
};

/** Full jitter: số nguyên trong [0, min(cap, base·2^attempt)]; Retry-After lớn hơn thì dùng nó (nếu policy cho phép). */
export function backoffDelay(attempt: number, p: BackoffLike, rand: () => number, retryAfterMs?: number): number {
  const ceiling = Math.min(p.capMs, p.baseMs * 2 ** Math.min(Math.max(0, attempt), 52));
  const d = Math.min(ceiling, Math.floor(rand() * (ceiling + 1)));
  return p.honorRetryAfter && retryAfterMs !== undefined && retryAfterMs > d ? Math.ceil(retryAfterMs) : d;
}

export function emptyCounters(day: string): HealthCounters {
  return {
    day, received: 0, storedNew: 0, merged: 0, replayed: 0, rejected: 0, decidedShow: 0, decidedHold: 0, decidedInboxOnly: 0, decidedSilent: 0,
    released: 0, expired: 0, expiredUnseen: 0, purgedByUser: 0,
  };
}
export type CounterMetric = Exclude<keyof HealthCounters, "day">;

/** Tăng một số đo; sang ngày khác thì bắt đầu bộ đếm mới (bộ đếm cũ do store lưu theo ngày). */
export function bumpCounter(c: HealthCounters, metric: CounterMetric, day: string, n = 1): HealthCounters {
  const base = c.day === day ? c : emptyCounters(day);
  return { ...base, [metric]: base[metric] + n };
}

/** "YYYY-MM-DD" theo giờ địa phương. offsetMin = phút lệch so với UTC (UTC+7 = 420); mặc định lấy của máy. */
export function localDay(at: number, offsetMin = -new Date(at).getTimezoneOffset()): string {
  return new Date(at + offsetMin * 60_000).toISOString().slice(0, 10);
}

/**
 * Bất biến (inbox-types.ts): I1 received = storedNew + merged + replayed + rejected;
 * I2 storedNew = Σ decided* + pendingToday; I3 itemsToday = storedNew − removedToday. I2/I3 chỉ kiểm khi có số quan sát từ DB.
 */
export function verifyCounters(c: HealthCounters, obs?: { pendingToday?: number; itemsToday?: number; removedToday?: number }): Array<"I1" | "I2" | "I3"> {
  const bad: Array<"I1" | "I2" | "I3"> = [];
  if (c.received !== c.storedNew + c.merged + c.replayed + c.rejected) bad.push("I1");
  if (obs?.pendingToday !== undefined && c.storedNew !== c.decidedShow + c.decidedHold + c.decidedInboxOnly + c.decidedSilent + obs.pendingToday) bad.push("I2");
  if (obs?.itemsToday !== undefined && obs.itemsToday !== c.storedNew - (obs.removedToday ?? 0)) bad.push("I3");
  return bad;
}

// ---------------------------------------------------------------- máy trạng thái
export interface HealthState { health: SourceHealth; /** Lúc start gần nhất: mốc cho no-data-24h khi chưa từng có tin. */ startedAt?: number }
export type HealthEvent =
  | { type: "start"; at: number }
  | { type: "success"; at: number }
  | { type: "data"; at: number }
  | { type: "failure"; at: number; reason: HealthReason; detail?: string; retryAfterMs?: number }
  | { type: "disable"; at: number }
  | { type: "enable"; at: number }
  | { type: "tick"; at: number };

export function initialHealth(sourceId: string, connectionMode: string, reliability: Reliability, day: string): SourceHealth {
  return { sourceId, status: "starting", connectionMode, reliability, consecutiveFailures: 0, counters: emptyCounters(day) };
}

function clearProblem(h: SourceHealth): SourceHealth {
  const { reason: _r, detail: _d, nextRetryAt: _n, ...rest } = h;
  return rest;
}
function noDataCheck(s: HealthState, at: number): HealthState {
  const h = s.health;
  if (h.status !== "ok") return s;
  const since = h.lastEventAt ?? s.startedAt;
  if (since === undefined || at - since < NO_DATA_MS) return s;
  return { ...s, health: { ...h, status: "degraded", reason: "no-data-24h" } };
}

export function reduceHealth(s: HealthState, e: HealthEvent, p: BackoffLike, rand: () => number): HealthState {
  const h = s.health;
  if (h.status === "disabled" && e.type !== "enable") return s;
  switch (e.type) {
    case "enable":
    case "start":
      return { health: { ...clearProblem(h), status: "starting", consecutiveFailures: 0 }, startedAt: e.at };
    case "disable":
      return { ...s, health: { ...clearProblem(h), status: "disabled", consecutiveFailures: 0 } };
    case "data":
      return { ...s, health: { ...clearProblem(h), status: "ok", consecutiveFailures: 0, lastEventAt: e.at, lastSuccessAt: e.at } };
    case "success":
      return noDataCheck({ ...s, health: { ...clearProblem(h), status: "ok", consecutiveFailures: 0, lastSuccessAt: e.at } }, e.at);
    case "tick":
      return noDataCheck(s, e.at);
    case "failure": {
      const rule = FAILURE_TABLE[e.reason];
      const n = h.consecutiveFailures + 1;
      const status: SourceStatus = rule.escalate !== undefined && n >= rule.escalate ? "failing" : rule.status;
      const next: SourceHealth = { ...clearProblem(h), status, reason: e.reason, consecutiveFailures: n, lastErrorAt: e.at };
      if (e.detail) next.detail = shorten(e.detail, 160);
      if (rule.retry) next.nextRetryAt = e.at + backoffDelay(n - 1, p, rand, e.retryAfterMs);
      return { ...s, health: next };
    }
  }
}

// ---------------------------------------------------------------- bản xem cho người dùng
const FIX: Partial<Record<HealthReason, string>> = {
  "app-notifications-off": "ms-settings:notifications", "permission-revoked": "ms-settings:privacy-notifications", offline: "ms-settings:network-status",
};
function message(reason: HealthReason | undefined, label: string): string | undefined {
  switch (reason) {
    case "permission-revoked": return `Agent Island mất quyền đọc thông báo, sẽ không thấy tin ${label}. Cấp lại quyền?`;
    case "app-notifications-off": return `${label} đang tắt thông báo trong Windows, island sẽ không thấy tin ${label}. Sửa ngay?`;
    case "source-app-not-running": return `${label} không chạy, tin mới có thể không tới.`;
    case "token-expired": return `${label}: phiên đăng nhập hết hạn, hãy đăng nhập lại.`;
    case "offline": return `${label}: mất mạng, sẽ tự thử lại.`;
    case "rate-limited": return `${label}: nhà cung cấp tạm giới hạn, sẽ tự thử lại.`;
    case "helper-died": return `${label}: tiến trình đọc tin bị dừng, đang khởi động lại.`;
    case "unsupported-os": return `${label} chưa hỗ trợ trên phiên bản Windows này.`;
    case "sync-stalled": return `${label}: đồng bộ đang bị kẹt.`;
    case "no-data-24h": return `${label}: không có tin nào trong 24 giờ, hãy kiểm tra kết nối.`;
    case "bad-config": return `${label}: cấu hình chưa đúng.`;
    case "unknown": return `${label}: gặp lỗi, đang thử lại.`;
    default: return undefined;
  }
}
export function toHealthView(h: SourceHealth, label: string): InboxHealthView {
  const v: InboxHealthView = { sourceId: h.sourceId, label, status: h.status, reliability: h.reliability };
  if (h.reason) v.reason = h.reason;
  if (h.lastEventAt !== undefined) v.lastEventAt = h.lastEventAt;
  if (h.lastSuccessAt !== undefined) v.lastSuccessAt = h.lastSuccessAt;
  const m = message(h.reason, label);
  if (m) v.message = m;
  const fix = h.reason ? FIX[h.reason] : undefined;
  if (fix) v.fixUri = fix;
  return v;
}
