/**
 * Máy trạng thái phiên điều khiển máy: off → armed → running ⇄ paused → stopped. THUẦN.
 *
 *  off      chưa có phiên (trạng thái ban đầu; không có đối tượng phiên)
 *  armed    người dùng đã giao việc, trợ lý chưa làm hành động nào
 *  running  đã có hành động; nhận hành động tiếp
 *  paused   người dùng vừa chạm chuột/bàn phím: trợ lý nhường, KHÔNG nhận hành động; người dùng ngừng tay vài giây (hoặc nói thêm) thì chạy tiếp
 *           (việc của trợ lý xong lượt thì `rest`: về lại armed, hết tạm dừng)
 *  stopped  kết thúc (người dùng, phím dừng, khóa máy…); trạng thái cuối, không đổi nữa
 * Phiên KHÔNG có hạn giờ: nó mở tới khi người dùng tắt (hoặc máy khóa/ngủ, chuyển màn hình bảo mật, tiến trình phụ chết).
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

export interface SessionInit { id: string; level: SessionLevel; now: number }

export type CanExecute = { ok: true } | { ok: false; code: "no-session" | "paused" | "stopped" };

export class CuSession {
  readonly id: string;
  /** Đổi được giữa phiên khi người dùng đổi Cài đặt. */
  level: SessionLevel;
  readonly startedAt: number;
  private _state: SessionState = "off";
  private _actions = 0;
  private _pause: PauseReason | null = null;
  private _stop: StopReason | null = null;
  /** Lịch sử chuyển trạng thái (cho test/chẩn đoán). */
  readonly history: SessionState[] = ["off"];

  constructor(init: SessionInit) {
    this.id = init.id;
    this.level = init.level;
    this.startedAt = init.now;
    this.go("start");
  }

  get state(): SessionState { return this._state; }
  get actionCount(): number { return this._actions; }
  get pauseReason(): PauseReason | null { return this._pause; }
  get stopReason(): StopReason | null { return this._stop; }
  get alive(): boolean { return this._state === "armed" || this._state === "running" || this._state === "paused"; }

  private go(e: SessionEvent): boolean {
    const n = nextState(this._state, e);
    if (n === undefined) return false;
    this._state = n;
    this.history.push(n);
    return true;
  }

  canExecute(): CanExecute {
    switch (this._state) {
      case "armed": case "running": return { ok: true };
      case "paused": return { ok: false, code: "paused" };
      case "stopped": return { ok: false, code: "stopped" };
      case "off": return { ok: false, code: "no-session" };
    }
  }

  /** Hoàn lại một hành động đã ghi nhận nhưng bị từ chối trước khi chạy gì (vd. chống kẹt): không tốn ngân sách bước. */
  refundAction(): void { if (this._actions > 0) this._actions--; }

  /** Ghi nhận một hành động được nhận (armed → running). */
  noteAction(): boolean {
    if (this._state !== "armed" && this._state !== "running") return false;
    this._actions++;
    return this.go("action");
  }

  pause(reason: PauseReason): boolean {
    if (!this.go("pause")) return false;
    this._pause = reason;
    return true;
  }

  resume(): boolean {
    if (!this.go("resume")) return false;
    this._pause = null;
    return true;
  }

  /** Việc của trợ lý vừa xong lượt: phiên còn mở nhưng không ai đang làm gì, nên thao tác của người dùng không phải "giành máy". */
  rest(): boolean {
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
}
