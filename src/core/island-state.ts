import type { Priority } from "./activity";

/**
 * Máy trạng thái hình thức cho hiển thị island (hàm thuần, không import electron / renderer, không timer thật).
 *
 *   transition(state, event, now, config?) => { state, effects }
 *
 * - Mọi chuyển trạng thái đi qua đây; `state.mode` luôn được TÍNH LẠI từ các yếu tố (deriveMode) nên không thể rơi vào
 *   tổ hợp vô lý. Nơi gọi chỉ việc thực thi `effects` (arm/cancel timer, đặt vùng nhận chuột, báo renderer...).
 * - Bộ hẹn giờ cũng nằm TRONG state (`timers[id] = hạn chót`). Nhờ vậy: (1) timeout đến sớm thì hẹn lại; (2) nếu nơi gọi làm mất
 *   setTimeout thì sự kiện bất kỳ tiếp theo vẫn xử lý các hạn đã qua; (3) đồng hồ lùi thì tự dời hạn (rebase).
 * - Chống "kẹt ở trạng thái bung" (lỗi đã từng xảy ra: pointer-leave bị Windows nuốt vì cửa sổ không focus + xuyên chuột):
 *   a) `pointer-out` do tiến trình chính báo thay cho leave bị nuốt;
 *   b) watchdog cứng: expanded/full (không ghim) quá `watchdogMs` mà không có bằng chứng người dùng (pointer-move, click,
 *      heartbeat, focus...) thì tự thu; có focus thì được `focusIdleMs` (hữu hạn, phòng blur cũng bị nuốt).
 *   Bất biến `open !== null  ⇒  timers.watchdog tồn tại` được cưỡng chế trong reconcile(), và kiểm được bằng checkInvariants().
 *
 * Trạng thái: pinned > hidden(toàn màn hình) > expanded/full(đang mở) > alert(mức 4 chưa xử lý) > compact > idle.
 * Mức 4 trong toàn màn hình vẫn có đường lên: mode vẫn "hidden" nhưng phát effect `show-urgent-chip`.
 *
 * Đồng hồ `now`: nên là đồng hồ đơn điệu (performance.now / process.hrtime). Nếu vẫn nhận được `now` lùi, máy tự dời hạn.
 * Trạng thái: THUẦN, ĐÃ TEST; CHƯA NỐI VÀO APP (xem NOTES/island-state.md).
 */

export type IslandMode = "hidden" | "idle" | "compact" | "expanded" | "full" | "alert" | "pinned";
export const ISLAND_MODES: readonly IslandMode[] = ["hidden", "idle", "compact", "expanded", "full", "alert", "pinned"];

/** Lý do đang mở: hover/click đóng khi chuột rời; notice (bung ngắn mức 2) đóng theo bộ hẹn `notice`. */
export type OpenKind = "hover" | "click" | "notice";
/** Vùng cửa sổ cần nhận chuột (để nơi gọi đặt setShape / setIgnoreMouseEvents). */
export type HitRegion = "none" | "dot" | "pill" | "panel" | "full";

/** Id các bộ hẹn mà máy yêu cầu nơi gọi tạo (ngoài `act:<key>` cho TTL của hoạt động tạm). */
export const TIMER = { hoverIn: "hover-in", hoverOut: "hover-out", watchdog: "watchdog", notice: "notice" } as const;
const ACT_PREFIX = "act:";
/** Số hoạt động tối đa giữ trong máy (chặn rò bộ nhớ nếu nơi gọi quên activity-clear). */
export const MAX_ACTIVITIES = 64;
/** timeout đến sớm hơn hạn tối đa chừng này thì coi như đúng hạn (setTimeout của Node có thể sớm ~1 ms). */
const EARLY_TOLERANCE_MS = 100;

export interface IslandConfig {
  /** Rê chuột để bung (mặc định) hay phải bấm. */
  openOnHover: boolean;
  /** Trễ vào hover. Xuyên chuột (passThrough) nên dùng 400. */
  enterDelayMs: number;
  /** Trễ thoát sau khi chuột rời. */
  leaveDelayMs: number;
  /** Thời gian "bung ngắn" của hoạt động mức 2 không bền. */
  noticeMs: number;
  /** Watchdog: expanded/full không có bằng chứng người dùng quá chừng này thì tự thu. */
  watchdogMs: number;
  /** Như trên nhưng khi đang có focus bàn phím trong island (giới hạn trên, hữu hạn). */
  focusIdleMs: number;
  /** TTL mặc định của hoạt động không bền khi sự kiện không kèm ttlMs. */
  transientTtlMs: number;
}

export const DEFAULT_ISLAND_CONFIG: Readonly<IslandConfig> = Object.freeze({
  openOnHover: true,
  enterDelayMs: 120,
  leaveDelayMs: 600,
  noticeMs: 6000,
  watchdogMs: 45_000,
  focusIdleMs: 300_000,
  transientTtlMs: 30_000,
});

/** Số hold tối đa (chặn rò nếu nơi gọi quên `release`). */
export const MAX_HOLDS = 16;

export interface ActivityRec { key: string; priority: Priority; persistent: boolean }

export interface IslandState {
  readonly mode: IslandMode;
  /** Đang mở (expanded/full) vì lý do gì; null = không mở. */
  readonly open: OpenKind | null;
  /** Nội dung đang xem cần khung cao (trợ lý...): expanded → full. */
  readonly full: boolean;
  readonly pinned: boolean;
  /** Niềm tin hiện tại: chuột đang trong island. */
  readonly pointer: boolean;
  readonly focused: boolean;
  /** Người dùng đang giữ nút chuột kéo thả (ở bất cứ đâu): không bung trừ mức 4. */
  readonly dragging: boolean;
  readonly fullscreen: boolean;
  /** Sau Esc / phím tắt thu: không bung lại cho tới khi chuột ra rồi vào lại. */
  readonly suppressHover: boolean;
  /** Key việc mức 4 đang hiện bằng chip trong toàn màn hình (null = chưa hiện). */
  readonly urgentChip: string | null;
  readonly activities: readonly ActivityRec[];
  /**
   * Hoạt động người dùng ĐANG THAM GIA (Live, đang trả lời, đang gõ, kéo thả...: core/activity-holds.ts). Còn hold thì mọi cách TỰ ĐỘNG đóng
   * (hover-out, watchdog, notice-end) bị bỏ qua; chỉ Esc / phím tắt / ghim / toàn màn hình (có chủ ý hoặc hệ thống buộc) mới đóng.
   */
  readonly holds: readonly string[];
  /** id bộ hẹn → hạn chót (cùng hệ quy chiếu với `now`). */
  readonly timers: Readonly<Record<string, number>>;
  /** Lần cuối có bằng chứng người dùng còn đó (cho watchdog). */
  readonly lastLifeAt: number;
  readonly lastNow: number;
  readonly modeSince: number;
}

export type IslandEvent =
  | { type: "pointer-enter" }
  | { type: "pointer-leave" }
  /** Tiến trình chính: cửa sổ không còn thấy chuột (thay cho leave bị nuốt). */
  | { type: "pointer-out" }
  /** Chuột di chuyển trong island (renderer, nên tiết lưu ≤ vài lần/giây): vừa là "vào" tự phục hồi vừa là bằng chứng sống. */
  | { type: "pointer-move" }
  | { type: "click" }
  | { type: "esc" }
  | { type: "activity"; key: string; priority: Priority; persistent: boolean; ttlMs?: number }
  | { type: "activity-clear"; key?: string }
  /** Không kèm id: xử lý mọi hạn đã qua. */
  | { type: "timeout"; id?: string }
  | { type: "fullscreen-on" }
  | { type: "fullscreen-off" }
  | { type: "display-change" }
  | { type: "hotkey-toggle" }
  | { type: "pin" }
  | { type: "unpin" }
  | { type: "drag-start" }
  | { type: "drag-end" }
  /** Focus bàn phím vào / ra island. */
  | { type: "focus" }
  | { type: "blur" }
  /** Bằng chứng người dùng đang dùng panel mà không đổi niềm tin về chuột (gõ phím, cuộn...). */
  | { type: "heartbeat" }
  | { type: "expand-full" }
  | { type: "shrink-full" }
  /** Bắt đầu / kết thúc một hoạt động cần giữ island mở (theo khóa, idempotent). `release` có thể đến kèm `error`: giống nhau, luôn thả. */
  | { type: "hold"; key: string }
  | { type: "release"; key?: string };

export type IslandEffect =
  | { type: "arm-timer"; id: string; ms: number }
  | { type: "cancel-timer"; id: string }
  | { type: "set-hit-region"; region: HitRegion; mode: IslandMode }
  | { type: "notify-renderer"; mode: IslandMode; prev: IslandMode; full: boolean; reason: string }
  /** Trả focus bàn phím (island:keyboard false) khi rời trạng thái mở. */
  | { type: "release-keyboard" }
  | { type: "show-urgent-chip"; key: string }
  | { type: "hide-urgent-chip" }
  /** display-change: tính lại vị trí / kích thước cửa sổ. */
  | { type: "reposition" };

export interface TransitionResult { state: IslandState; effects: IslandEffect[] }

export function createIslandState(now = 0): IslandState {
  return {
    mode: "idle", open: null, full: false, pinned: false, pointer: false, focused: false, dragging: false, fullscreen: false,
    suppressHover: false, urgentChip: null, activities: [], holds: [], timers: {}, lastLifeAt: now, lastNow: now, modeSince: now,
  };
}

type Facts = Pick<IslandState, "pinned" | "fullscreen" | "open" | "full" | "activities">;
const isUrgent = (a: ActivityRec) => a.priority === 4;

/** Chế độ hiển thị suy ra từ các yếu tố; nguồn sự thật duy nhất của `state.mode`. */
export function deriveMode(s: Facts): IslandMode {
  if (s.pinned) return "pinned";
  if (s.fullscreen) return "hidden";
  if (s.open !== null) return s.full ? "full" : "expanded";
  if (s.activities.some(isUrgent)) return "alert";
  if (s.activities.some((a) => a.priority >= 1)) return "compact";
  return "idle";
}

export function hitRegionOf(s: Pick<IslandState, "mode" | "full">): HitRegion {
  switch (s.mode) {
    case "hidden": return "none";
    case "idle": return "dot";
    case "compact": return "pill";
    case "alert": return "panel";
    case "expanded": return "panel";
    case "full": return "full";
    case "pinned": return s.full ? "full" : "panel";
  }
}

const isOpenMode = (m: IslandMode) => m === "expanded" || m === "full" || m === "pinned";

/** Kiểm các bất biến của state; trả mô tả lỗi đầu tiên hoặc null nếu hợp lệ. Dùng trong test / debug. */
export function checkInvariants(s: IslandState, cfgIn: Partial<IslandConfig> = {}): string | null {
  const cfg = { ...DEFAULT_ISLAND_CONFIG, ...cfgIn };
  if (!ISLAND_MODES.includes(s.mode)) return `mode lạ: ${String(s.mode)}`;
  if (s.mode !== deriveMode(s)) return `mode ${s.mode} không khớp deriveMode=${deriveMode(s)}`;
  if (s.pinned && s.open !== null) return "pinned mà vẫn open";
  if (s.fullscreen && s.open !== null) return "fullscreen mà vẫn open";
  if (s.open === null && !s.pinned && s.full) return "full khi không mở";
  if (s.mode === "hidden" && (!s.fullscreen || s.pinned)) return "hidden không do fullscreen";
  if (s.mode === "alert" && !s.activities.some(isUrgent)) return "alert không có việc mức 4";
  if (s.mode === "compact" && !s.activities.some((a) => a.priority >= 1)) return "compact không có hoạt động";
  if (s.open !== null && s.timers[TIMER.watchdog] === undefined) return "đang mở mà không có watchdog";
  if (s.open === null && s.timers[TIMER.watchdog] !== undefined) return "watchdog thừa khi không mở";
  if (s.open !== null && s.open !== "notice" && !s.pointer && s.holds.length === 0 && s.timers[TIMER.hoverOut] === undefined) return "mở theo chuột nhưng chuột không ở trong và không có hẹn thoát";
  if (s.open !== "notice" && s.timers[TIMER.notice] !== undefined) return "bộ hẹn notice thừa";
  if (s.holds.length > MAX_HOLDS) return "quá nhiều hold";
  if (new Set(s.holds).size !== s.holds.length) return "trùng hold";
  if (s.open !== null || s.pinned || s.fullscreen) { if (s.timers[TIMER.hoverIn] !== undefined) return "hover-in thừa"; }
  if (s.activities.length > MAX_ACTIVITIES) return "quá nhiều hoạt động";
  const keys = new Set<string>();
  for (const a of s.activities) {
    if (keys.has(a.key)) return `trùng key ${a.key}`;
    keys.add(a.key);
    if (a.priority < 1 || a.priority > 4) return `priority ngoài khoảng: ${a.key}`;
    if (!a.persistent && a.priority !== 4 && s.timers[ACT_PREFIX + a.key] === undefined) return `hoạt động tạm ${a.key} thiếu TTL`;
  }
  for (const [id, at] of Object.entries(s.timers)) {
    if (!Number.isFinite(at)) return `hạn ${id} không hữu hạn`;
    if (id.startsWith(ACT_PREFIX) && !keys.has(id.slice(ACT_PREFIX.length))) return `TTL mồ côi ${id}`;
  }
  if (s.urgentChip !== null && !(s.fullscreen && !s.pinned && s.activities.some((a) => a.key === s.urgentChip && isUrgent(a)))) return "urgentChip sai";
  if (s.open !== null && cfg.watchdogMs <= 0) return "cấu hình watchdog không hợp lệ";
  return null;
}

/** Bản nháp có thể sửa, chỉ tồn tại trong một lần transition. */
type Draft = { -readonly [K in Exclude<keyof IslandState, "activities" | "timers" | "holds">]: IslandState[K] } & { activities: ActivityRec[]; holds: string[]; timers: Record<string, number> };

class Run {
  s: Draft;
  effects: IslandEffect[] = [];
  reason: string;
  constructor(prev: IslandState, public now: number, public cfg: IslandConfig, reason: string) {
    this.s = { ...prev, activities: [...prev.activities], holds: [...prev.holds], timers: { ...prev.timers } };
    this.reason = reason;
  }

  has(id: string): boolean { return this.s.timers[id] !== undefined; }
  arm(id: string, ms: number): void {
    const d = Math.max(0, ms);
    this.s.timers[id] = this.now + d;
    this.effects.push({ type: "arm-timer", id, ms: d });
  }
  cancel(id: string): void {
    if (this.s.timers[id] === undefined) return;
    delete this.s.timers[id];
    this.effects.push({ type: "cancel-timer", id });
  }
  life(): void { this.s.lastLifeAt = this.now; }
  canOpen(): boolean { return !this.s.pinned && !this.s.fullscreen; }
  held(): boolean { return this.s.holds.length > 0; }
  hasUrgent(): boolean { return this.s.activities.some(isUrgent); }

  close(reason: string): void { this.s.open = null; this.s.full = false; this.s.focused = false; this.reason = reason; }
  open(kind: OpenKind): void { if (this.canOpen()) { this.s.open = kind; this.life(); } }

  removeActivity(key: string): void {
    const i = this.s.activities.findIndex((a) => a.key === key);
    if (i >= 0) this.s.activities.splice(i, 1);
    this.cancel(ACT_PREFIX + key);
  }

  /** Chuột (được cho là) đang trong island. Dùng cho pointer-enter, pointer-move, click. */
  enter(): void {
    const s = this.s;
    const wasIn = s.pointer;
    s.pointer = true;
    this.life();
    if (!wasIn) s.suppressHover = false;
    this.cancel(TIMER.hoverOut);
    if (!this.canOpen()) return;
    if (s.open !== null) { if (s.open === "notice") { s.open = "hover"; this.cancel(TIMER.notice); } return; }
    if (this.cfg.openOnHover && !s.dragging && !s.suppressHover && !this.has(TIMER.hoverIn)) this.arm(TIMER.hoverIn, this.cfg.enterDelayMs);
  }

  /** Chuột rời (leave hoặc pointer-out). Không kéo dài hẹn thoát đã có. */
  leave(): void {
    const s = this.s;
    s.pointer = false;
    s.suppressHover = false;
    this.cancel(TIMER.hoverIn);
    if (s.open !== null && s.open !== "notice" && !this.has(TIMER.hoverOut)) this.arm(TIMER.hoverOut, this.cfg.leaveDelayMs);
  }

  fire(id: string): void {
    const s = this.s, c = this.cfg;
    if (id === TIMER.hoverIn) {
      if (s.pointer && c.openOnHover && !s.dragging && s.open === null && this.canOpen()) { this.open("hover"); this.reason = "hover"; }
    } else if (id === TIMER.hoverOut) {
      if (s.open !== null && !s.pointer && !s.pinned && !this.held()) this.close("hover-out");
    } else if (id === TIMER.watchdog) {
      if (s.open === null || s.pinned) return;
      const limit = s.focused ? c.focusIdleMs : c.watchdogMs;
      const idle = this.now - s.lastLifeAt;
      // Đang giữ hoạt động: người dùng đang tham gia (nói chuyện, đọc...) dù không chạm chuột/phím: watchdog không đóng, chỉ hẹn lại.
      if (this.held()) { this.life(); this.arm(TIMER.watchdog, c.watchdogMs); }
      else if (idle >= limit) { this.close("watchdog"); s.pointer = false; s.suppressHover = false; } // không còn bằng chứng: coi như chuột đã mất
      else this.arm(TIMER.watchdog, limit - idle);
    } else if (id === TIMER.notice) {
      if (s.open === "notice" && !this.held()) this.close("notice-end");
    } else if (id.startsWith(ACT_PREFIX)) {
      this.removeActivity(id.slice(ACT_PREFIX.length)); this.reason = "activity-expired";
    }
  }

  /** Xử lý mọi hạn đã qua theo thứ tự hạn chót, mỗi hạn tại thời điểm của chính nó (để chuỗi hệ quả đúng dòng thời gian). */
  runDue(quiet: (id: string) => boolean): void {
    const real = this.now;
    for (let guard = 0; guard < 2000; guard++) {
      let id: string | undefined, at = Infinity;
      for (const [k, v] of Object.entries(this.s.timers)) if (v <= real && (v < at || (v === at && (id === undefined || k < id)))) { id = k; at = v; }
      if (id === undefined) break;
      delete this.s.timers[id];
      if (!quiet(id)) this.effects.push({ type: "cancel-timer", id });
      this.now = Math.max(at, this.s.lastNow);
      this.fire(id);
      this.reconcile();
    }
    this.now = real;
  }

  /** Cưỡng chế các bất biến giữa yếu tố và bộ hẹn (điểm bảo đảm "không kẹt bung"). */
  reconcile(): void {
    const s = this.s;
    if (s.pinned || s.fullscreen) s.open = null;
    if (s.open === null) {
      if (!s.pinned) s.full = false;
      this.cancel(TIMER.hoverOut); this.cancel(TIMER.watchdog); this.cancel(TIMER.notice);
      s.focused = s.pinned ? s.focused : false;
    } else {
      if (s.open !== "notice") this.cancel(TIMER.notice);
      if (!this.has(TIMER.watchdog)) this.arm(TIMER.watchdog, this.cfg.watchdogMs);
      if (s.open !== "notice" && !s.pointer && !this.held() && !this.has(TIMER.hoverOut)) this.arm(TIMER.hoverOut, this.cfg.leaveDelayMs);
      // Hold vừa thả: bộ hẹn "notice" đã bị bỏ qua lúc đang giữ thì hẹn lại để notice không kẹt mở.
      if (s.open === "notice" && !this.held() && !this.has(TIMER.notice)) this.arm(TIMER.notice, this.cfg.noticeMs);
    }
    if (s.open !== null || s.pinned || s.fullscreen) this.cancel(TIMER.hoverIn);
    // Giữ thứ tự: pinned thì không có watchdog (đã cancel ở nhánh open === null).
    s.mode = deriveMode(s);
  }
}

export function transition(prev: IslandState, event: IslandEvent, nowIn: number, cfgIn: Partial<IslandConfig> = {}): TransitionResult {
  const cfg: IslandConfig = { ...DEFAULT_ISLAND_CONFIG, ...cfgIn };
  const run = new Run(prev, nowIn, cfg, event.type);
  const s = run.s;

  // Đồng hồ lùi: dời mọi hạn để thời gian còn lại giữ nguyên, báo nơi gọi hẹn lại.
  if (nowIn < prev.lastNow) {
    const delta = prev.lastNow - nowIn;
    for (const id of Object.keys(s.timers)) {
      s.timers[id] = s.timers[id]! - delta;
      run.effects.push({ type: "arm-timer", id, ms: Math.max(0, s.timers[id]! - nowIn) });
    }
    s.lastLifeAt = Math.min(s.lastLifeAt - delta, nowIn);
    s.modeSince = Math.min(s.modeSince - delta, nowIn);
    s.lastNow = nowIn;
  }

  const prevMode = prev.mode, prevFull = prev.full, prevRegion = hitRegionOf(prev);

  // Hạn đã qua (kể cả khi nơi gọi làm mất setTimeout) được xử lý trước sự kiện.
  run.runDue((id) => event.type === "timeout" && (event.id === undefined || event.id === id));
  run.now = nowIn;
  s.lastNow = Math.max(s.lastNow, nowIn);

  switch (event.type) {
    case "pointer-enter":
    case "pointer-move":
      run.enter();
      break;
    case "pointer-leave":
    case "pointer-out":
      run.leave();
      break;
    case "click":
      if (s.fullscreen && !s.pinned) break;
      run.enter();
      if (s.pinned) break;
      if (s.open === null) { s.suppressHover = false; run.cancel(TIMER.hoverIn); run.open("click"); run.reason = "click"; }
      else if (s.open === "notice") { s.open = "click"; run.cancel(TIMER.notice); }
      break;
    case "esc":
      if (s.pinned || s.open !== null) { s.pinned = false; run.close("esc"); s.suppressHover = s.pointer; }
      break;
    case "hotkey-toggle":
      if (s.pinned || s.open !== null) { s.pinned = false; run.close("hotkey"); s.suppressHover = s.pointer; }
      else { s.pinned = true; run.life(); run.reason = "hotkey"; }
      break;
    case "pin":
      if (!s.pinned) { s.pinned = true; run.life(); run.reason = "pin"; }
      break;
    case "unpin":
      if (s.pinned) {
        s.pinned = false; run.reason = "unpin";
        if (s.pointer && !s.fullscreen) { s.open = cfg.openOnHover ? "hover" : "click"; run.life(); } else run.close("unpin");
      }
      break;
    case "activity": {
      const prio = event.priority;
      run.removeActivity(event.key);
      if (prio >= 1 && prio <= 4) {
        const persistent = event.persistent || prio === 4;
        s.activities.push({ key: event.key, priority: prio, persistent });
        if (!persistent) run.arm(ACT_PREFIX + event.key, event.ttlMs !== undefined && event.ttlMs > 0 ? event.ttlMs : cfg.transientTtlMs);
        while (s.activities.length > MAX_ACTIVITIES) {
          const victim = s.activities.find((a) => !isUrgent(a)) ?? s.activities[0]!;
          run.removeActivity(victim.key);
        }
        // Mức 2 không bền: bung ngắn (không khi kéo thả, toàn màn hình, đã ghim, hoặc đang có việc mức 4 giữ chỗ).
        if (prio === 2 && !persistent && !s.dragging && run.canOpen() && !run.hasUrgent()) {
          if (s.open === null) { run.open("notice"); run.arm(TIMER.notice, cfg.noticeMs); run.reason = "notice"; }
          else if (s.open === "notice") run.arm(TIMER.notice, cfg.noticeMs);
        }
      }
      break;
    }
    case "activity-clear":
      if (event.key === undefined) { for (const a of [...s.activities]) run.removeActivity(a.key); }
      else run.removeActivity(event.key);
      break;
    case "timeout":
      if (event.id !== undefined) {
        const at = s.timers[event.id];
        if (at === undefined) break; // hạn cũ / đã hủy
        if (at - nowIn > EARLY_TOLERANCE_MS) { run.arm(event.id, at - nowIn); break; } // đến sớm: hẹn lại phần còn lại
        delete s.timers[event.id];
        run.fire(event.id);
      }
      break;
    case "fullscreen-on":
      s.fullscreen = true; run.reason = "fullscreen";
      break;
    case "fullscreen-off":
      s.fullscreen = false; run.reason = "fullscreen-off";
      break;
    case "display-change":
      // Vị trí cửa sổ đổi: không còn tin vào vị trí chuột đã biết; nếu đang mở theo chuột thì để hẹn thoát lo.
      s.pointer = false; s.suppressHover = false; run.cancel(TIMER.hoverIn);
      if (s.open !== null && s.open !== "notice") run.arm(TIMER.hoverOut, cfg.leaveDelayMs);
      run.effects.push({ type: "reposition" });
      break;
    case "drag-start":
      s.dragging = true; run.cancel(TIMER.hoverIn);
      break;
    case "drag-end":
      s.dragging = false;
      if (s.pointer && s.open === null && run.canOpen() && cfg.openOnHover && !s.suppressHover && !run.has(TIMER.hoverIn)) run.arm(TIMER.hoverIn, cfg.enterDelayMs);
      break;
    case "focus": s.focused = true; run.life(); break;
    case "blur": s.focused = false; run.life(); break;
    case "heartbeat": run.life(); break;
    case "expand-full":
      if (s.open !== null || s.pinned) { s.full = true; run.life(); }
      break;
    case "shrink-full":
      s.full = false; run.life();
      break;
    case "hold":
      if (!s.holds.includes(event.key)) { s.holds.push(event.key); while (s.holds.length > MAX_HOLDS) s.holds.shift(); }
      run.life();
      break;
    case "release":
      // Không kèm khóa: thả hết (hoạt động kết thúc / lỗi / hệ thống buộc dừng). Luôn thả được, không bao giờ kẹt.
      if (event.key === undefined) s.holds.length = 0; else { const i = s.holds.indexOf(event.key); if (i >= 0) s.holds.splice(i, 1); }
      run.life();
      // Thả hold cuối khi chuột không còn trong island: bắt đầu đếm thoát như bình thường (không đóng đột ngột ngay lúc xong việc).
      if (s.open !== null && s.open !== "notice" && !s.pointer && !s.holds.length) run.arm(TIMER.hoverOut, cfg.leaveDelayMs);
      break;
  }

  run.reconcile();

  // Chip khẩn trong toàn màn hình: mode vẫn "hidden" nhưng việc mức 4 phải có đường lên.
  const urgents = s.activities.filter(isUrgent);
  const wantChip = s.fullscreen && !s.pinned && urgents.length > 0 ? urgents[urgents.length - 1]!.key : null;
  if (wantChip !== s.urgentChip) {
    if (wantChip !== null) run.effects.push({ type: "show-urgent-chip", key: wantChip });
    else run.effects.push({ type: "hide-urgent-chip" });
    s.urgentChip = wantChip;
  }

  if (s.mode !== prevMode) s.modeSince = nowIn;
  const next = s as IslandState;
  if (next.mode !== prevMode || s.full !== prevFull) run.effects.push({ type: "notify-renderer", mode: next.mode, prev: prevMode, full: s.full, reason: run.reason });
  const region = hitRegionOf(next);
  if (region !== prevRegion) run.effects.push({ type: "set-hit-region", region, mode: next.mode });
  if (isOpenMode(prevMode) && !isOpenMode(next.mode)) run.effects.push({ type: "release-keyboard" });

  return { state: next, effects: run.effects };
}
