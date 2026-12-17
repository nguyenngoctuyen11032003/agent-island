/**
 * Chế độ "tập trung vào island" (M7, Prompt 11.7 ý cuối): cửa sổ island luôn `focusable:false` để không cướp focus bàn phím.
 * Khi người dùng CHỦ ĐỘNG (phím tắt toàn cục UiSettings.focusHotkey), tạm chuyển sang `focusable:true` + focus, và TRẢ LẠI
 * cửa sổ ứng dụng cũ + `focusable:false` khi Esc / bấm lại phím tắt / mất focus / hết giờ.
 *
 * File này KHÔNG import electron: mọi thứ đi qua `FocusPorts` (giả được trong test).
 *   - `decide` (THUẦN): máy trạng thái idle → entering → active → idle, trả về danh sách hiệu ứng.
 *   - `createFocusMode`: lớp mỏng chạy hiệu ứng, hẹn giờ, đọc/trả cửa sổ foreground.
 *
 * Nguyên tắc "không cướp focus":
 *   1. Chỉ vào chế độ khi có yêu cầu chủ động (`allowed`), island đang hiện, và đã qua thời gian nghỉ sau lần trước.
 *   2. Vào xong phải XÁC NHẬN island thật sự nhận focus; không nhận được thì khóa lại ngay, không đụng gì tới ứng dụng khác.
 *   3. MẤT FOCUS (blur) = người dùng đã chọn nơi khác: chỉ khóa lại, TUYỆT ĐỐI không kéo cửa sổ cũ lên đè lựa chọn mới.
 *   4. Trả focus về ứng dụng cũ chỉ khi island vẫn đang giữ focus lúc trả (nếu không thì đang có ai khác giữ rồi).
 *   5. Mọi trạng thái ≠ idle luôn có đồng hồ canh (bất biến, như island-state): im lặng quá idleMs hoặc quá maxMs thì tự trả.
 */

export type FocusPhase = "idle" | "entering" | "active";
export type ReleaseReason = "escape" | "toggle" | "ipc" | "disabled" | "hidden" | "timeout" | "blur" | "enter-failed" | "gone";

export interface FocusConfig {
  /** Chờ island nhận focus tối đa chừng này (ms). */
  enterTimeoutMs: number;
  /** Không có phím nào trong chừng này thì tự trả (giới hạn hữu hạn). */
  idleMs: number;
  /** Giới hạn cứng toàn phiên. */
  maxMs: number;
  /** Nghỉ tối thiểu giữa hai lần vào (chặn vòng lặp giành focus). */
  cooldownMs: number;
}
export const FOCUS_DEFAULTS: Readonly<FocusConfig> = { enterTimeoutMs: 700, idleMs: 45_000, maxMs: 300_000, cooldownMs: 400 };

export interface FocusState {
  readonly phase: FocusPhase;
  /** Lúc bắt đầu phiên hiện tại (đang vào / đã vào). */
  readonly since: number;
  readonly lastActivity: number;
  /** Cửa sổ ứng dụng đang dùng trước đó (HWND), null nếu không biết. */
  readonly prev: number | null;
  readonly lastReleaseAt: number;
}
export const initialFocusState = (): FocusState => ({ phase: "idle", since: 0, lastActivity: 0, prev: null, lastReleaseAt: -Infinity });

export type FocusEvent =
  | { type: "request"; now: number; prev: number | null; allowed: boolean; visible: boolean; /** Dùng khi yêu cầu đến lúc đang trong chế độ (bật/tắt). */ islandFocused?: boolean }
  | { type: "focus-result"; now: number; ok: boolean }
  | { type: "activity"; now: number }
  | { type: "release"; now: number; reason: Exclude<ReleaseReason, "blur" | "timeout" | "enter-failed" | "gone" | "toggle">; islandFocused: boolean }
  | { type: "blur"; now: number }
  | { type: "tick"; now: number; islandFocused: boolean }
  | { type: "gone"; now: number };

export type FocusEffect =
  | { type: "allow-focus" }
  | { type: "lock" }
  | { type: "restore"; hwnd: number }
  | { type: "notify"; on: boolean }
  | { type: "arm"; ms: number }
  | { type: "disarm" };

export interface FocusDecision { state: FocusState; effects: FocusEffect[]; /** Vì sao yêu cầu bị từ chối / vì sao rời (cho log). */ note?: string }

export function checkFocusInvariants(s: FocusState, timerArmed: boolean): string | null {
  if (s.phase !== "idle" && !timerArmed) return "đang giữ focus mà không có đồng hồ canh";
  if (s.phase === "idle" && timerArmed) return "đồng hồ canh thừa khi nghỉ";
  return null;
}

function leave(s: FocusState, now: number, reason: ReleaseReason, restoreOk: boolean): FocusDecision {
  const wasActive = s.phase === "active";
  const effects: FocusEffect[] = [];
  if (wasActive) effects.push({ type: "notify", on: false });
  // Chỉ trả focus khi island còn đang giữ nó (quy tắc 4) và biết cửa sổ cũ.
  if (restoreOk && s.prev !== null) effects.push({ type: "restore", hwnd: s.prev });
  effects.push({ type: "lock" }, { type: "disarm" });
  return { state: { ...initialFocusState(), lastReleaseAt: now }, effects, note: reason };
}

export function decide(s: FocusState, ev: FocusEvent, cfg: FocusConfig = FOCUS_DEFAULTS): FocusDecision {
  switch (ev.type) {
    case "request": {
      if (s.phase !== "idle") return leave(s, ev.now, "toggle", ev.islandFocused === true);
      if (!ev.allowed) return { state: s, effects: [], note: "refused:not-allowed" };
      if (!ev.visible) return { state: s, effects: [], note: "refused:hidden" };
      if (ev.now - s.lastReleaseAt < cfg.cooldownMs) return { state: s, effects: [], note: "refused:cooldown" };
      return {
        state: { phase: "entering", since: ev.now, lastActivity: ev.now, prev: ev.prev, lastReleaseAt: s.lastReleaseAt },
        effects: [{ type: "allow-focus" }, { type: "arm", ms: cfg.enterTimeoutMs }],
      };
    }
    case "focus-result": {
      if (s.phase !== "entering") return { state: s, effects: [], note: "ignored" };
      if (!ev.ok) return leave(s, ev.now, "enter-failed", false);
      return {
        state: { ...s, phase: "active", since: ev.now, lastActivity: ev.now },
        effects: [{ type: "notify", on: true }, { type: "arm", ms: cfg.idleMs }],
      };
    }
    case "activity": {
      if (s.phase !== "active") return { state: s, effects: [] };
      return { state: { ...s, lastActivity: ev.now }, effects: [] };
    }
    case "release": {
      if (s.phase === "idle") return { state: s, effects: [], note: "ignored" };
      // "hidden"/"disabled"/"gone" không trả focus: island biến mất hoặc tính năng bị tắt, không phải ý người dùng rời đi.
      const restore = ev.islandFocused && ev.reason !== "hidden";
      return leave(s, ev.now, ev.reason, restore);
    }
    case "blur": {
      if (s.phase === "idle") return { state: s, effects: [], note: "ignored" };
      return leave(s, ev.now, "blur", false);
    }
    case "tick": {
      if (s.phase === "idle") return { state: s, effects: [], note: "ignored" };
      if (s.phase === "entering") {
        if (ev.now - s.since < cfg.enterTimeoutMs) return { state: s, effects: [{ type: "arm", ms: cfg.enterTimeoutMs - (ev.now - s.since) }] };
        return leave(s, ev.now, "enter-failed", ev.islandFocused); // vào muộn: nếu đã nhận focus thì trả lại cho đúng
      }
      const idleLeft = cfg.idleMs - (ev.now - s.lastActivity);
      const maxLeft = cfg.maxMs - (ev.now - s.since);
      if (idleLeft <= 0 || maxLeft <= 0) return leave(s, ev.now, "timeout", ev.islandFocused);
      return { state: s, effects: [{ type: "arm", ms: Math.max(50, Math.min(idleLeft, maxLeft)) }] };
    }
    case "gone":
      return { state: { ...initialFocusState(), lastReleaseAt: ev.now }, effects: s.phase === "idle" ? [] : [{ type: "disarm" }], note: "gone" };
  }
}

// ---------------------------------------------------------------- Lớp mỏng chạy hiệu ứng

export interface FocusPorts {
  now(): number;
  island: {
    alive(): boolean;
    visible(): boolean;
    focused(): boolean;
    /** setFocusable(true) + focus(). */
    allowFocus(): void;
    /** setFocusable(false). */
    lock(): void;
    /** HWND của chính island (để không "trả focus" cho chính mình). */
    handle(): number | null;
  };
  foreground: {
    /** HWND của cửa sổ đang ở foreground; null nếu không đọc được. */
    current(): Promise<number | null>;
    /** Đưa cửa sổ về foreground; true nếu thành công. */
    raise(hwnd: number): Promise<boolean>;
  };
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  /** Báo renderer (kênh input:focus). */
  notify(on: boolean): void;
  log(msg: string): void;
}

export interface FocusMode {
  /** Phím tắt/IPC chủ động. Đang trong chế độ thì là bật/tắt (toggle). Trả true nếu đã vào chế độ. */
  request(opts: { allowed: boolean }): Promise<boolean>;
  release(reason: "escape" | "ipc" | "disabled" | "hidden"): Promise<void>;
  /** Có phím bấm trong island (làm mới đồng hồ nhàn rỗi). */
  activity(): void;
  /** Island mất focus (sự kiện blur của cửa sổ). */
  blur(): void;
  /** Cửa sổ island bị hủy. */
  gone(): void;
  phase(): FocusPhase;
  dispose(): void;
}

const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise((resolve) => { const h = setTimeout(() => resolve(fallback), ms); p.then((v) => { clearTimeout(h); resolve(v); }, () => { clearTimeout(h); resolve(fallback); }); });

export function createFocusMode(ports: FocusPorts, cfg: FocusConfig = FOCUS_DEFAULTS): FocusMode {
  let state = initialFocusState();
  let timer: unknown = null;
  let chain: Promise<unknown> = Promise.resolve();
  let disposed = false;

  const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
    const r = chain.then(fn, fn);
    chain = r.catch(() => undefined);
    return r;
  };
  const clear = () => { if (timer !== null) { ports.clearTimer(timer); timer = null; } };
  const arm = (ms: number) => { clear(); timer = ports.setTimer(() => { timer = null; void serial(onTick); }, Math.max(1, Math.round(ms))); };

  async function run(effects: FocusEffect[]): Promise<void> {
    for (const e of effects) {
      try {
        switch (e.type) {
          case "arm": arm(e.ms); break;
          case "disarm": clear(); break;
          case "allow-focus": if (ports.island.alive()) ports.island.allowFocus(); break;
          case "lock": if (ports.island.alive()) ports.island.lock(); break;
          case "notify": ports.notify(e.on); break;
          case "restore": {
            const ok = await withTimeout(ports.foreground.raise(e.hwnd), 1200, false);
            if (!ok) ports.log(`[focus] không trả được focus cho cửa sổ ${e.hwnd}`);
            break;
          }
        }
      } catch (err) { ports.log(`[focus] hiệu ứng ${e.type} lỗi: ${(err as Error).message}`); }
    }
  }
  async function apply(ev: FocusEvent): Promise<FocusDecision> {
    const d = decide(state, ev, cfg);
    state = d.state;
    if (d.note && !d.note.startsWith("ignored")) ports.log(`[focus] ${ev.type} → ${state.phase}${d.note ? ` (${d.note})` : ""}`);
    await run(d.effects);
    return d;
  }
  const islandFocused = () => ports.island.alive() && ports.island.focused();

  async function onTick(): Promise<void> {
    if (disposed) return;
    if (!ports.island.alive()) { await apply({ type: "gone", now: ports.now() }); return; }
    await apply({ type: "tick", now: ports.now(), islandFocused: islandFocused() });
  }

  /** Sau khi xin focus: đợi đến khi island thật sự nhận (hoặc hết hạn) rồi báo kết quả cho máy trạng thái. */
  async function confirmEntered(): Promise<boolean> {
    const deadline = ports.now() + cfg.enterTimeoutMs - 50;
    for (;;) {
      await new Promise<void>((r) => ports.setTimer(r, 40));
      if (!ports.island.alive()) { await apply({ type: "gone", now: ports.now() }); return false; }
      if (state.phase !== "entering") return state.phase === "active"; // đã bị hủy trong lúc chờ (blur, release)
      if (ports.island.focused()) { await apply({ type: "focus-result", now: ports.now(), ok: true }); return true; }
      if (ports.now() >= deadline) { await apply({ type: "focus-result", now: ports.now(), ok: false }); return false; }
    }
  }

  let busy = false;
  return {
    async request({ allowed }) {
      if (disposed || busy) return false;
      busy = true;
      try {
        return await serial(async () => {
          if (!ports.island.alive()) return false;
          if (state.phase !== "idle") { await apply({ type: "request", now: ports.now(), prev: null, allowed, visible: true, islandFocused: islandFocused() }); return false; }
          // Đọc cửa sổ foreground TRƯỚC khi đổi bất cứ thứ gì (sau khi island nhận focus thì không còn biết ai ở trước nữa).
          let prev = await withTimeout(ports.foreground.current(), 700, null);
          if (prev !== null && prev === ports.island.handle()) prev = null;
          const d = await apply({ type: "request", now: ports.now(), prev, allowed, visible: ports.island.visible() });
          if (!d.effects.some((e) => e.type === "allow-focus")) return false;
          return await confirmEntered();
        });
      } finally { busy = false; }
    },
    release: (reason) => serial(async () => { await apply({ type: "release", now: ports.now(), reason, islandFocused: islandFocused() }); }),
    activity() { if (state.phase === "active") state = decide(state, { type: "activity", now: ports.now() }, cfg).state; },
    blur() { void serial(async () => { await apply({ type: "blur", now: ports.now() }); }); },
    gone() { void serial(async () => { await apply({ type: "gone", now: ports.now() }); }); },
    phase: () => state.phase,
    dispose() { disposed = true; clear(); },
  };
}
