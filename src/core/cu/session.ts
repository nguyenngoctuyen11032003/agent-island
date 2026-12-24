/**
 * Máy trạng thái phiên điều khiển máy: off → armed → running ⇄ paused → stopped. THUẦN (đồng hồ truyền vào).
 *
 *  off      chưa có phiên (trạng thái ban đầu; không có đối tượng phiên)
 *  armed    người dùng đã bắt đầu, trợ lý chưa làm hành động nào
 *  running  đã có hành động; nhận hành động tiếp
 *  paused   người dùng vừa chạm chuột/bàn phím: KHÔNG nhận hành động cho tới khi người dùng chọn Tiếp tục
 *           (việc của trợ lý xong lượt thì `rest`: về lại armed, hết tạm dừng)
 *  stopped  kết thúc (người dùng, phím dừng, hết hạn, khóa máy…); trạng thái cuối, không đổi nữa
 * Hết hạn được kiểm ở mọi lần `tick`/`canExecute`. Gia hạn chỉ do người dùng (extend), có trần tổng thời gian.
 */
import type { PauseReason, SessionLevel, SessionState, StopReason } from "./types";

export type SessionEvent = "start" | "action" | "pause" | "resume" | "rest" | "stop";

/** Bảng chuyển trạng thái; undefined = không hợp lệ. */
export function nextState(s: SessionState, e: SessionEvent): SessionState | undefined {
  switch (s) {
    case "off": return e === "start" ? "armed" : undefined;
    case "armed": return e === "rest" ? "armed" : e === "action" ? "running" : e === "stop" ? "stopped" : e === "pause" ? "paused" : undefined;
    case "running": return e === "rest" ? "armed" : e === "action" ? "running" : e === "pause" ? "paused" : e === "stop" ? "stopped" : undefined;
    case "paused": return e === "rest" ? "armed" : e === "resume" ? "running" : e === "stop" ? "stopped" : undefined;
    case "stopped": return undefined;
  }
}

export const DEFAULT_MAX_MINUTES = 30;
export const MAX_SESSION_MINUTES = 120;
/** Trần thời gian còn lại sau khi gia hạn. */
export const EXTEND_CAP_MS = MAX_SESSION_MINUTES * 60_000;

export interface SessionInit { id: string; level: SessionLevel; now: number; durationMs: number }

export type CanExecute = { ok: true } | { ok: false; code: "no-session" | "paused" | "stopped" | "expired" };

export class CuSession {
  readonly id: string;
  readonly level: SessionLevel;
  readonly startedAt: number;
  private _state: SessionState = "off";
  private _expiresAt: number;
  private _actions = 0;
  private _pause: PauseReason | null = null;
  private _stop: StopReason | null = null;
  /** Lịch sử chuyển trạng thái (cho test/chẩn đoán). */
  readonly history: SessionState[] = ["off"];

  constructor(init: SessionInit) {
    this.id = init.id;
    this.level = init.level;
    this.startedAt = init.now;
    this._expiresAt = init.now + Math.max(1, init.durationMs);
    this.go("start");
  }

  get state(): SessionState { return this._state; }
  get expiresAt(): number { return this._expiresAt; }
  get actionCount(): number { return this._actions; }
  get pauseReason(): PauseReason | null { return this._pause; }
  get stopReason(): StopReason | null { return this._stop; }
  get alive(): boolean { return this._state === "armed" || this._state === "running" || this._state === "paused"; }
  remainingMs(now: number): number { return this.alive ? Math.max(0, this._expiresAt - now) : 0; }

  private go(e: SessionEvent): boolean {
    const n = nextState(this._state, e);
    if (n === undefined) return false;
    this._state = n;
    this.history.push(n);
    return true;
  }

  /** Kiểm hết hạn; hết thì dừng (lý do expired). Trả true nếu vừa dừng. */
  tick(now: number): boolean {
    if (this.alive && now >= this._expiresAt) return this.stop("expired");
    return false;
  }

  canExecute(now: number): CanExecute {
    this.tick(now);
    switch (this._state) {
      case "armed": case "running": return { ok: true };
      case "paused": return { ok: false, code: "paused" };
      case "stopped": return { ok: false, code: this._stop === "expired" ? "expired" : "stopped" };
      case "off": return { ok: false, code: "no-session" };
    }
  }

  /** Hoàn lại một hành động đã ghi nhận nhưng bị từ chối trước khi chạy gì (vd. chống kẹt): không tốn ngân sách bước. */
  refundAction(): void { if (this._actions > 0) this._actions--; }

  /** Ghi nhận một hành động được nhận (armed → running). */
  noteAction(now: number): boolean {
    this.tick(now);
    if (this._state !== "armed" && this._state !== "running") return false;
    this._actions++;
    return this.go("action");
  }

  pause(reason: PauseReason, now: number): boolean {
    this.tick(now);
    if (!this.go("pause")) return false;
    this._pause = reason;
    return true;
  }

  resume(now: number): boolean {
    this.tick(now);
    if (!this.go("resume")) return false;
    this._pause = null;
    return true;
  }

  /** Việc của trợ lý vừa xong lượt: phiên còn mở nhưng không ai đang làm gì, nên thao tác của người dùng không phải "giành máy". */
  rest(now: number): boolean {
    this.tick(now);
    if (this._state === "armed") return false;
    if (!this.go("rest")) return false;
    this._pause = null;
    return true;
  }

  stop(reason: StopReason): boolean {
    if (!this.go("stop")) return false;
    this._stop = reason;
    this._pause = null;
    return true;
  }

  /** Người dùng gia hạn thêm `ms`; tổng thời gian còn lại không vượt EXTEND_CAP_MS. Trả thời điểm hết hạn mới, hoặc null nếu phiên đã kết thúc. */
  extend(ms: number, now: number): number | null {
    this.tick(now);
    if (!this.alive || !(ms > 0)) return null;
    this._expiresAt = Math.min(Math.max(this._expiresAt, now) + ms, now + EXTEND_CAP_MS);
    return this._expiresAt;
  }
}

/** Thời lượng phiên (ms) từ số phút người dùng chọn, kẹp trong [1, min(max, 120)] phút. */
export function sessionDurationMs(minutes: unknown, maxMinutes: number): number {
  const cap = Math.min(MAX_SESSION_MINUTES, Math.max(1, Math.round(maxMinutes)));
  const m = typeof minutes === "number" && Number.isFinite(minutes) ? Math.round(minutes) : cap;
  return Math.min(cap, Math.max(1, m)) * 60_000;
}
