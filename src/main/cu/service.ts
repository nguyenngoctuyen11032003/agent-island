/**
 * ĐIỀU PHỐI PHIÊN: gắn lõi (máy trạng thái, nhật ký, giới hạn) với phần cứng/hệ điều hành qua `ServiceDeps` (nên kiểm được bằng đối tượng giả).
 * Chịu trách nhiệm cho các cam kết an toàn với người dùng:
 *  - phiên chỉ mở do NGƯỜI DÙNG: họ bấm (start) hoặc chính đơn của họ cần thao tác máy (startForUser: đơn là sự đồng ý, không hỏi thêm);
 *    chữ của mô hình và dữ liệu không tin cậy không bao giờ tự mở được phiên; họ đã tắt sau lúc giao đơn thì đơn đó không mở lại (hỏng thì đóng);
 *  - KHÔNG bắt đầu nếu không đăng ký được phím dừng khẩn cấp toàn cục; dừng giữa lúc đang mở thì việc mở bị huỷ;
 *  - không có hạn giờ: phiên mở tới khi người dùng tắt; khóa máy/ngủ/desktop bảo mật/tiến trình phụ chết → dừng;
 *  - người dùng chạm chuột/bàn phím → trợ lý NHƯỜNG (nhả phím/chuột), tự chạy tiếp khi họ ngừng tay; thẻ duyệt việc rủi ro cao hết giờ = TỪ CHỐI;
 *  - dọn sạch mọi thứ khi dừng (helper, máy chủ, phím tắt, bảo vệ chụp màn hình).
 */
import { checkStopHotkey, CuSession, pointerVerb, type BudgetLimits, DEFAULT_STOP_HOTKEY, RateLimiter, sanitizeLine, type CuAuditRecord, type CuPromptView, type CuSessionView, type CuStartResult, type CuStatusView, type Lang, type SessionLevel, type StopReason } from "../../core/cu";
import { CURSOR } from "./executor";
import { createGuard, type CuExecutor, type Guard, type GuardDeps, type UserState, type Verdict } from "./guard";
import type { HelperClient } from "./helper";
import type { PointerPort } from "./pointer";
import type { CuServer } from "./server";

export interface CuSettingsView { enabled: boolean; level: SessionLevel; hotkey: string; maxActionsPerMin: number; yieldToUser?: boolean }

/**
 * Cửa sổ của app đang nổi trên màn hình (island + bong bóng) không được hứng cú bấm của trợ lý: trước mỗi điểm nó sắp chạm, `arm` cho cửa sổ
 * đó nhận chuột xuyên qua nếu điểm nằm trong khung; xong việc (hoặc chờ người dùng duyệt) thì `release`.
 */
export interface ShieldPort {
  /** Điểm pixel vật lý sắp chạm; null = tại con trỏ hiện tại. */
  arm(p: { x: number; y: number } | null): void;
  release(): void;
}

export interface ServiceDeps {
  platform: NodeJS.Platform;
  settings(): CuSettingsView;
  lang(): Lang;
  now(): number;
  sleep(ms: number): Promise<void>;
  newId(): string;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  setInterval: typeof setInterval;
  clearInterval: typeof clearInterval;
  /** Mở helper (spawn + ready + init); ném khi lỗi. */
  openHelper(): Promise<HelperClient>;
  makeExecutor(helper: HelperClient, alive: () => boolean, avoid: (x: number, y: number) => void, sent: () => void, yields: () => boolean): CuExecutor;
  /** Trần ngân sách phiên (bước/ảnh) để báo cho model còn bao nhiêu (D-F9). Không có → không báo. */
  budget?(): BudgetLimits;
  startServer(handle: Guard["handle"], info: Guard["info"]): Promise<CuServer>;
  registerHotkey(accelerator: string, onPress: () => void): boolean;
  unregisterHotkey(accelerator: string): void;
  /** Con trỏ riêng của trợ lý ở điểm sắp thao tác. Chỉ để người dùng nhìn; không có → không vẽ. */
  pointer?: PointerPort;
  shield?: ShieldPort;
  /** Chuột của người dùng đang nằm trên bong bóng chat (họ sắp bấm dừng): đừng chạy tiếp dưới tay họ. */
  pointerOnBubble?(): boolean;
  /** Bỏ tiêu điểm bàn phím khỏi cửa sổ của app: phím trợ lý gõ phải tới ứng dụng đích. */
  dropKeyboard?(): void;
  /** Người dùng bấm phím dừng khẩn cấp hoặc Esc hai lần: phiên đã dừng, việc của trợ lý và câu trả lời cũng phải dừng. */
  onUserStop?(): void;
  /** Trợ lý đang điều khiển máy (đang khởi động, thao tác, nhường hay chờ duyệt)? Không có → coi là có. */
  controlling?(): boolean;
  audit(rec: CuAuditRecord): void;
  /** Khóa máy / ngủ / tắt máy: gọi cb(reason); trả hàm hủy. */
  onPower(cb: (reason: "lock" | "suspend" | "shutdown") => void): () => void;
  /** Helper chết đột ngột khi có thể còn giữ phím/chuột (mã VK): nhả giúp. Không có → bỏ qua. */
  releaseLeftHeld?(vks: number[]): Promise<void>;
  /** Bật/tắt bảo vệ khỏi ảnh chụp cho mọi cửa sổ của app (trong suốt phiên). */
  protect(on: boolean): void;
  emit(status: CuStatusView): void;
  log(msg: string): void;
}

export const PROMPT_TIMEOUT_MS = 60_000;
export const POLL_MS = 150;
/** Số lần `state` liên tiếp quá hạn KHI helper rảnh thì mới kết luận helper treo (một lần chậm đơn lẻ không giết phiên). */
export const POLL_FAIL_LIMIT = 3;
/** Đang nhường người dùng: họ ngừng tay chừng này (và không giữ nút chuột) thì trợ lý làm tiếp. */
export const RESUME_IDLE_MS = 5000;
/** Vừa bấm Cho phép trên thẻ (hay vừa gõ/nói thêm), bàn tay còn đẩy chuột ra chỗ khác: trong khoảng này di chuột không bị coi là giành máy (nhấn nút chuột hay gõ phím thì vẫn có). */
export const HAND_OFF_MS = 1200;

interface Pending { view: CuPromptView; resolve(v: Verdict): void; timer: ReturnType<typeof setTimeout> }
/** Một lần mở phiên đang dở: bị dừng giữa chừng thì mọi bước đang đợi bị bỏ. */
interface Attempt { cancelled: boolean; aborts: Set<() => void>; result: Promise<CuStartResult> | null }
const CANCELLED = Symbol("cancelled");

export type CuUserStartFail = Extract<CuStartResult, { ok: false }>["reason"] | "declined";

export interface CuService {
  status(): CuStatusView;
  /** NGƯỜI DÙNG bấm bắt đầu (Cài đặt, hộp Làm việc có đánh dấu điều khiển máy, đường API). */
  start(o?: { level?: unknown }): Promise<CuStartResult>;
  stop(reason?: StopReason): CuStatusView;
  /** Người dùng trả lời thẻ đang chờ (id phải khớp). */
  approve(id: unknown, decision: unknown): Promise<boolean>;
  /** Cửa sổ trợ lý đang nghe câu trả lời cho thẻ `id` (on) hay thôi nghe: chỉ đổi dòng gợi ý trên thẻ, không duyệt gì. false nếu id không phải thẻ đang chờ. */
  voiceHint(id: unknown, on: unknown): boolean;
  /** NGƯỜI DÙNG vừa gõ/nói thêm yêu cầu cho việc đang chạy trong lúc trợ lý đang nhường họ: làm tiếp luôn. true nếu đã làm tiếp. */
  resume(): boolean;
  /**
   * Việc của trợ lý vừa xong lượt: phiên về trạng thái chờ (armed). Người dùng chạm máy lúc này không tạm dừng gì,
   * nên đơn kế tiếp chạy ngay; lời gọi còn bị giữ của việc cũ bị hủy, không chạy.
   */
  rest(): void;
  /** Cài đặt vừa đổi giữa phiên (phiên không có hạn nên không đợi lần mở sau): phím dừng, mức hỏi, trần thao tác mỗi phút. */
  reconfigure(): void;
  /**
   * CHỈ cho đơn trực tiếp của người dùng (app tự đặt cờ, không bao giờ từ chữ của mô hình): đơn là sự đồng ý, mở phiên luôn (đủ mọi điều kiện của start).
   * `askedAt`: lúc họ giao việc — nếu sau đó họ đã tắt điều khiển máy thì đơn này không mở lại ("declined").
   */
  startForUser(askedAt?: number): Promise<{ ok: true } | { ok: false; reason: CuUserStartFail }>;
  /** Cho tích hợp trợ lý: cổng + token của phiên đang chạy (null nếu không có). */
  connection(): { port: number; token: string } | null;
  /** Sau một thao tác thật của người dùng trên giao diện của app: bỏ qua nó khi dò "người dùng chạm máy". */
  absorbUserInput(): void;
  dispose(): void;
}

export function createCuService(d: ServiceDeps): CuService {
  let session: CuSession | null = null;
  let helper: HelperClient | null = null;
  let server: CuServer | null = null;
  let executor: CuExecutor | null = null;
  let hotkey: string | null = null;
  let current: string | null = null;
  let pending: Pending | null = null;
  /** Thẻ đang được nghe câu trả lời bằng giọng nói. */
  let hinted: string | null = null;
  let attempt: Attempt | null = null;
  let lastStop: { reason: StopReason; at: number } | null = null;
  /** Lần gần nhất CHÍNH người dùng dừng (bong bóng chat, phím dừng, Esc hai lần), kể cả khi chưa có phiên. */
  let userStopAt = -Infinity;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let offPower: (() => void) | null = null;
  let polling = false;
  let pollFails = 0;
  let guardBusy: () => boolean = () => false;
  /** Đơn mới: đếm lại ngân sách bước/ảnh báo cho model. */
  let newBudget: () => void = () => undefined;
  /** Mức trong Cài đặt lúc mở phiên (hay lần áp gần nhất): chỉ đổi mức của phiên khi người dùng đổi nó, không đè mức họ chọn lúc bắt đầu. */
  let cfgLevel: SessionLevel | null = null;
  let limiter = new RateLimiter();
  let finalized: CuSession | null = null;
  /** Lời gọi của trợ lý đang được giữ trong lúc nhường người dùng. */
  let waiting: Array<(v: "resumed" | "ended") => void> = [];
  let handOffUntil = 0;
  const wake = (v: "resumed" | "ended") => { const w = waiting; waiting = []; for (const f of w) f(v); };
  function resumed(signal?: AbortSignal): Promise<"resumed" | "ended"> {
    const s = session;
    if (!s?.alive || signal?.aborted) return Promise.resolve("ended");
    if (s.state !== "paused") return Promise.resolve("resumed");
    return new Promise((resolve) => {
      const done = (v: "resumed" | "ended") => { signal?.removeEventListener("abort", quit); resolve(v); };
      const quit = () => { waiting = waiting.filter((f) => f !== done); resolve("ended"); };
      signal?.addEventListener("abort", quit, { once: true });
      waiting.push(done);
    });
  }
  const yields = (): boolean => d.settings().yieldToUser !== false;
  /** Trạng thái chạm máy, bỏ qua đà tay ngay sau khi bấm thẻ: neo lại mốc và báo "chưa rõ" để người gác đợi chuột đứng yên rồi mới làm. */
  async function userState(ex: CuExecutor): Promise<UserState> {
    const us = await ex.userState();
    // Tắt nhường: thao tác của người dùng không tính; desktop bảo mật vẫn dừng như cũ.
    if (!yields()) return { ...us, user: false, maybe: false };
    if (!us.user || us.secure || us.by !== "move" || d.now() >= handOffUntil) return us;
    await ex.mark();
    return { user: false, secure: false, maybe: true };
  }

  const supported = d.platform === "win32";
  const live = () => !!session?.alive;

  // ------------------------------------------------------------------ nhìn
  const hint = (v: CuPromptView | undefined): CuPromptView | null => (!v ? null : v.id === hinted ? { ...v, voiceHint: true } : v);
  function sessionView(): CuSessionView | null {
    const s = session;
    if (!s) return null;
    return {
      id: s.id, state: s.state === "off" ? "armed" : s.state, level: s.level, startedAt: s.startedAt,
      actionCount: s.actionCount, current: s.alive ? current : null, pauseReason: s.pauseReason, stopReason: s.stopReason, prompt: hint(pending?.view),
    };
  }
  function shownHotkey(configured: string): string {
    const hk = checkStopHotkey(configured);
    if (hotkey && !(hk.ok && hk.accelerator === hotkey)) return hotkey;
    return hk.ok ? configured : DEFAULT_STOP_HOTKEY;
  }
  function status(): CuStatusView {
    const set = d.settings();
    const blocker = !supported ? "unsupported" : !set.enabled ? "disabled" : null;
    return {
      supported, enabled: set.enabled, canStart: blocker === null && !live() && !attempt, blocker, session: sessionView(),
      // Đang giữ phím nào thì báo đúng phím đó (đổi phím mà phím mới bị chiếm thì phím cũ vẫn là phím dừng).
      hotkey: shownHotkey(set.hotkey), prompt: hint(pending?.view), lastStop,
    };
  }
  const push = () => { try { d.emit(status()); } catch { /* không có cửa sổ */ } };

  function sessionAudit(summary: string, code?: string, ok = true) {
    d.audit({ ts: d.now(), sid: (session?.id ?? "-").slice(0, 8), seq: 0, type: "session", risk: "low", decision: "session", ok, summary, sensitive: false, ...(code ? { code } : {}) });
  }

  // ------------------------------------------------------------------ thẻ
  function ask(view: Omit<CuPromptView, "id" | "expiresAt">, signal?: AbortSignal): Promise<Verdict> {
    return new Promise<Verdict>((resolve) => {
      if (signal?.aborted) { resolve("cancelled"); return; }
      const id = `p-${d.newId()}`;
      const full: CuPromptView = { ...view, id, expiresAt: d.now() + PROMPT_TIMEOUT_MS };
      const onAbort = () => settle(entry, "cancelled");
      const entry: Pending = {
        view: full, resolve: (v) => { signal?.removeEventListener("abort", onAbort); resolve(v); },
        // Hết giờ = TỪ CHỐI, không bao giờ tự duyệt.
        timer: d.setTimeout(() => settle(entry, "timeout"), PROMPT_TIMEOUT_MS),
      };
      // Bên gọi (CLI/MCP) hủy hoặc chết trong lúc chờ: rút thẻ NGAY (không để thẻ ma còn bấm Cho phép được).
      signal?.addEventListener("abort", onAbort, { once: true });
      if (pending) settle(pending, "deny");
      pending = entry;
      push();
    });
  }
  function settle(e: Pending, v: Verdict) {
    if (pending !== e) return;
    d.clearTimeout(e.timer);
    pending = null;
    e.resolve(v);
    push();
  }

  async function approve(id: unknown, decision: unknown): Promise<boolean> {
    if (typeof id !== "string" || (decision !== "allow" && decision !== "deny")) return false;
    const e = pending;
    if (!e || e.view.id !== id) return false;
    // Một thao tác thật của người dùng (nhấp vào thẻ) KHÔNG được coi là "chạm máy trong lúc trợ lý chạy".
    if (decision === "allow") { handOffUntil = d.now() + HAND_OFF_MS; try { await executor?.mark(); } catch { /* helper chết: poll sẽ báo */ } }
    settle(e, decision);
    return true;
  }

  function voiceHint(id: unknown, on: unknown): boolean {
    if (typeof id !== "string" || typeof on !== "boolean" || pending?.view.id !== id) return false;
    const next = on ? id : hinted === id ? null : hinted;
    if (next !== hinted) { hinted = next; push(); }
    return true;
  }

  // ------------------------------------------------------------------ dừng / nhường
  function finish(s: CuSession, reason: StopReason, why: string) {
    if (finalized === s) return;
    finalized = s;
    lastStop = { reason, at: d.now() };
    wake("ended");
    sessionAudit(why, reason);
    cleanup();
    push();
  }

  /** Dừng giữa lúc đang mở phiên: bỏ mọi bước đang đợi và dọn phần đã dựng ngay lập tức. */
  function abortStart(a: Attempt, reason: StopReason) {
    a.cancelled = true;
    attempt = null;
    lastStop = { reason, at: d.now() };
    sessionAudit("Huỷ lúc đang mở phiên", reason);
    cleanup();
    session = null;
    for (const f of [...a.aborts]) f();
    a.aborts.clear();
    push();
  }

  function stop(reason: StopReason = "user"): CuStatusView {
    if (reason === "user" || reason === "hotkey" || reason === "escape") userStopAt = d.now();
    if (attempt) abortStart(attempt, reason);
    else {
      const s = session;
      if (s && s.alive && s.stop(reason)) finish(s, reason, `Kết thúc phiên: ${reason}`);
    }
    return status();
  }
  /** Phím dừng khẩn cấp / Esc hai lần: dừng phiên rồi dừng luôn việc của trợ lý. */
  function emergency(reason: "hotkey" | "escape") {
    // Phiên mở không hạn giờ, còn Esc hai lần thì dễ bấm trong ứng dụng khác (vim, game): phiên chỉ đang chờ đơn thì chỉ đóng phiên. Đo TRƯỚC khi dừng.
    const all = reason === "hotkey" || (d.controlling?.() ?? true);
    stop(reason);
    if (!all) return;
    try { d.onUserStop?.(); } catch (e) { d.log(`dừng việc của trợ lý lỗi: ${(e as Error).message}`); }
  }

  const perMin = (n: number) => Math.max(1, Math.min(120, n));
  function reconfigure(): void {
    const set = d.settings(), hk = checkStopHotkey(set.hotkey), old = hotkey;
    // Đăng ký phím mới TRƯỚC rồi mới bỏ phím cũ: không lúc nào phiên thiếu phím dừng.
    if (old && hk.ok && hk.accelerator !== old) {
      if (d.registerHotkey(hk.accelerator, () => emergency("hotkey"))) { hotkey = hk.accelerator; try { d.unregisterHotkey(old); } catch { /* bỏ qua */ } }
      else d.log(`phím dừng ${hk.accelerator} đang bị chiếm: vẫn giữ ${old}`);
    }
    if (session?.alive && set.level !== cfgLevel) session.level = cfgLevel = set.level;
    limiter.configure({ maxPerMin: perMin(set.maxActionsPerMin) });
    push();
  }

  /** Tín hiệu của người gác → dấu chỉ. Vẽ: `avoid` cho biết điểm đầu từng nét. */
  let drawing = false;
  const point = (ex: CuExecutor): NonNullable<GuardDeps["pointer"]> => (phase, c) => {
    drawing = false;
    // Sắp thao tác: bàn phím phải thuộc ứng dụng đích. Xong hoặc đang chờ người dùng duyệt: cửa sổ của app nhận chuột lại.
    if (phase === "go" || phase === "act") d.dropKeyboard?.(); else d.shield?.release();
    const p = d.pointer;
    if (!p) return;
    const verb = phase === "rest" || !c ? null : pointerVerb(c.action), spot = verb && c ? ex.locate?.(c.action) : null;
    if (phase === "rest" || !verb || !spot || !c) { p.rest(); return; }
    drawing = phase === "act" && c.action.type === "draw";
    p.show({ phase, verb, name: c.name, at: spot.at, ...(spot.to ? { to: spot.to } : {}), ...(c.step ? { step: c.step } : {}) });
  };

  function cleanup() {
    // TRƯỚC HẾT: dừng khẩn, đi NGOÀI hàng đợi của helper: ngừng ngay chữ đang gõ/cú kéo dở, nhả hết phím/chuột, chặn mọi đầu vào còn xếp hàng.
    try { helper?.halt?.(); } catch { /* đã thoát */ }
    drawing = false;
    try { d.pointer?.close(); } catch { /* bỏ qua */ }
    try { d.shield?.release(); } catch { /* bỏ qua */ }
    if (pollTimer) { d.clearInterval(pollTimer); pollTimer = null; }
    if (offPower) { try { offPower(); } catch { /* bỏ qua */ } offPower = null; }
    if (pending) settle(pending, "deny");
    if (hotkey) { try { d.unregisterHotkey(hotkey); } catch { /* bỏ qua */ } hotkey = null; }
    const h = helper, sv = server, ex = executor;
    helper = null; server = null; executor = null; current = null; guardBusy = () => false; newBudget = () => undefined;
    // Nhả chuột/phím còn giữ (left_mouse_down dở dang) TRƯỚC khi đóng helper: không bao giờ để chuột kẹt.
    const closeHelper = () => { try { h?.close(); } catch { /* đã thoát */ } };
    if (ex?.release) void ex.release().then(closeHelper, closeHelper); else closeHelper();
    void sv?.close().catch(() => undefined);
    try { d.protect(false); } catch { /* bỏ qua */ }
  }

  function userInput() {
    const s = session;
    if (!s?.alive || s.state === "paused") return;
    if (!s.pause("user-input")) return;
    sessionAudit("Tạm dừng: người dùng chạm chuột/bàn phím", "user-input");
    if (pending) settle(pending, "deny");
    try { d.pointer?.rest(true); } catch { /* bỏ qua */ } // trả màn hình cho người dùng
    try { d.shield?.release(); } catch { /* bỏ qua */ }
    // Đang giữ nút chuột (left_mouse_down) hay phím mà người dùng giành máy: NHẢ ngay, không thì mọi cú di chuột của họ thành kéo thả.
    void executor?.release?.().catch(() => undefined);
    push();
  }
  /** Hết nhường: đặt lại mốc đầu vào rồi cho lời gọi đang giữ chạy tiếp. */
  function carryOn(s: CuSession, why: string) {
    void executor?.mark().catch(() => undefined); // xếp hàng trước mọi lệnh `state` kế tiếp của helper
    s.resume();
    sessionAudit(why);
    push();
    wake("resumed");
  }

  /** Helper đang chạy một lệnh hợp lệ (người gác xử lý hành động, hoặc lệnh nền như warm/uia còn chờ trả lời)? Khi đó `state` chỉ xếp hàng sau nó. */
  const helperBusy = (): boolean => guardBusy() || (helper?.inflight ?? 0) > 0;

  async function poll() {
    const s = session, ex = executor;
    if (polling || !s?.alive || !ex || pending) return;
    const paused = s.state === "paused";
    // D-F1: helper xử lý tuần tự; đừng xếp `state` sau lệnh dài (hold_key 10 s, UIA 3,5 s, warm ~2 s) rồi báo chết oan.
    // Đang nhường thì người gác bận là vì đang giữ lời gọi, không phải vì helper: chỉ xét lệnh còn chờ trả lời.
    if (paused ? (helper?.inflight ?? 0) > 0 : helperBusy()) { pollFails = 0; return; }
    polling = true;
    try {
      const us = await userState(ex);
      pollFails = 0;
      if (!session?.alive || session !== s) return;
      if (us.secure) { stop("secure-desktop"); return; }
      if (s.state === "paused") {
        if ((us.idle ?? 0) >= RESUME_IDLE_MS && !us.down && !d.pointerOnBubble?.()) carryOn(s, "Tiếp tục: người dùng đã ngừng tay");
        return;
      }
      if (s.state === "armed") { await ex.mark(); return; } // chưa có hành động nào: bám theo thao tác của người dùng, không coi là xen vào
      if (us.user && !pending) userInput();
    } catch (e) {
      if (session !== s || !s.alive) return;
      // Quá hạn lúc VỪA có lệnh khác bắt đầu chạy: không phải dấu hiệu chết. Helper đã đóng thì onExit/close lo; ở đây chỉ kết luận sau nhiều lần quá hạn liên tiếp khi helper rảnh.
      if (helperBusy() && s.state !== "paused") { pollFails = 0; return; }
      const closed = helper?.alive === false;
      if (closed || ++pollFails >= POLL_FAIL_LIMIT) { d.log(`helper lỗi khi dò: ${(e as Error).message}`); stop("helper-died"); }
    } finally { polling = false; }
  }

  // ------------------------------------------------------------------ bắt đầu
  const failed = (reason: Extract<CuStartResult, { ok: false }>["reason"], message: string): CuStartResult => ({ ok: false, reason, message });

  function start(o: { level?: unknown } = {}): Promise<CuStartResult> {
    const set = d.settings();
    const no = (...a: Parameters<typeof failed>) => Promise.resolve(failed(...a));
    if (!supported) return no("unsupported", "Computer control is only supported on Windows.");
    if (!set.enabled) return no("disabled", "Computer control is turned off in Settings.");
    if (live() || attempt) return no("already-running", "A session is already running.");
    const hk = checkStopHotkey(set.hotkey);
    if (!hk.ok) return no("hotkey-unavailable", "The emergency-stop shortcut in Settings is not valid.");
    const level: SessionLevel = o.level === "ask-high" || o.level === "ask-medium" ? o.level : set.level;
    if (o.level !== undefined && o.level !== "ask-high" && o.level !== "ask-medium") return no("invalid", "Unknown session level.");
    const a: Attempt = { cancelled: false, aborts: new Set(), result: null };
    attempt = a;
    cfgLevel = set.level;
    a.result = open(a, hk.accelerator, level);
    return a.result;
  }

  /** Đợi một bước mở phiên; bị dừng giữa chừng thì bỏ ngay, thứ tới muộn (helper, máy chủ) được `discard` đóng lại. */
  function step<T>(a: Attempt, p: Promise<T>, discard?: (v: T) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let done = false;
      const abort = () => { done = true; reject(CANCELLED); };
      a.aborts.add(abort);
      p.then((v) => {
        a.aborts.delete(abort);
        if (done || a.cancelled) { discard?.(v); reject(CANCELLED); } else resolve(v);
      }, (e) => { a.aborts.delete(abort); reject(a.cancelled ? CANCELLED : e); });
    });
  }

  async function open(a: Attempt, accelerator: string, level: SessionLevel): Promise<CuStartResult> {
    session = null; finalized = null;
    /** Mở không thành (không phải do người dùng dừng): dọn phần đã dựng. */
    const rollback = () => { attempt = null; cleanup(); session = null; };
    const cancelledResult = () => failed("cancelled", "Computer control was stopped while it was starting.");
    try {
      // Phím dừng khẩn cấp là điều kiện CẦN: không đăng ký được thì không cho bắt đầu.
      if (!d.registerHotkey(accelerator, () => emergency("hotkey"))) { rollback(); return failed("hotkey-unavailable", `The emergency-stop shortcut ${accelerator} is already used by another program. Choose a different one in Settings.`); }
      hotkey = accelerator;
      let h: HelperClient;
      try { h = await step(a, d.openHelper(), (late) => late.close()); }
      catch (e) { if (e === CANCELLED) throw e; rollback(); d.log(`helper không mở được: ${(e as Error).message}`); return failed("helper-failed", "Could not start the input helper (PowerShell)."); }
      helper = h;
      const desk = await step(a, h.call("desktop", [], 4000).catch(() => null));
      if (!desk || desk.secure === true) { rollback(); return failed(desk ? "secure-desktop" : "helper-failed", desk ? "A secure screen (lock screen or permission prompt) is showing." : "The input helper did not respond."); }
      limiter = new RateLimiter({ maxPerMin: perMin(d.settings().maxActionsPerMin), minGapMs: 80 });
      const sess = new CuSession({ id: d.newId(), level, now: d.now() });
      session = sess;
      const ex = d.makeExecutor(h, () => !!session?.alive, (x, y) => {
        d.shield?.arm(x === CURSOR ? null : { x, y });
        if (drawing && x !== CURSOR) d.pointer?.follow({ x, y });
      // Đã gửi xong chuột/phím: trả chuột cho bong bóng ngay, không đợi ổn định và chụp ảnh (người dùng bấm dừng đúng lúc đó).
      }, () => d.shield?.release(), yields);
      executor = ex; handOffUntil = 0;
      const guard = createGuard({
        session: () => session, executor: { ...ex, userState: () => userState(ex) }, limiter,
        approve: (p, signal) => ask(p, signal),
        audit: (r) => d.audit(r), now: d.now, sleep: d.sleep, lang: d.lang,
        current: (t) => { current = t ? sanitizeLine(t, 160) : null; push(); },
        pointer: point(ex),
        userInput: () => userInput(),
        resumed: (signal) => resumed(signal),
        stop: (r) => { stop(r); },
        accepted: () => { session?.noteAction(); },
        refund: () => { session?.refundAction(); },
        budget: () => d.budget?.() ?? null,
      });
      guardBusy = () => guard.busy();
      newBudget = () => guard.newBudget();
      pollFails = 0;
      server = await step(a, d.startServer((tool, args, signal) => guard.handle(tool, args, signal), () => guard.info()), (late) => { void late.close().catch(() => undefined); });
      h.onExit(() => {
        const left = h.leftHeld;
        if (left) void d.releaseLeftHeld?.(left).catch((e) => d.log(`không nhả được phím/chuột helper cũ còn giữ: ${(e as Error).message}`));
        if (session === sess && sess.alive) stop("helper-died");
      });
      // Người dùng nhấn Esc hai lần liền: helper đã tự ngừng, ở đây kết thúc phiên.
      h.onEvent?.((name) => { if (name === "escape" && session === sess && sess.alive) emergency("escape"); });
      offPower = d.onPower((why) => { stop(why === "lock" ? "lock" : why === "suspend" ? "suspend" : "shutdown"); });
      // Dựng dấu chỉ TRƯỚC khi bật bảo vệ chụp: cửa sổ mới xuất hiện sau đó làm ảnh đầu tiên phải đợi thêm một nhịp (native.protectWindows).
      try { d.pointer?.open(); } catch (e) { d.log(`dấu chỉ lỗi: ${(e as Error).message}`); }
      push();
      d.protect(true);
      await step(a, h.call("mark", [], 3000).catch(() => undefined));
      // Biên dịch sẵn đường chụp nhanh (GDI) ở nền để ảnh đầu tiên không phải chờ.
      void h.call("warm", [], 20_000).catch(() => undefined);
      pollTimer = d.setInterval(() => { void poll(); }, POLL_MS);
      attempt = null;
      sessionAudit(`Bắt đầu phiên (${level})`);
      push();
      return { ok: true, status: status() };
    } catch (e) {
      if (e === CANCELLED || a.cancelled) return cancelledResult(); // abortStart đã dọn
      d.log(`bắt đầu phiên lỗi: ${(e as Error).message}`);
      rollback();
      return failed("helper-failed", "Could not start the computer-control session.");
    }
  }

  async function startForUser(askedAt = d.now()): ReturnType<CuService["startForUser"]> {
    if (!supported) return { ok: false, reason: "unsupported" };
    if (!d.settings().enabled) return { ok: false, reason: "disabled" };
    // Họ đã tắt sau khi giao việc này: việc đang xếp hàng không được tự giành lại máy.
    const declined = (): boolean => userStopAt >= askedAt;
    if (declined()) return { ok: false, reason: "declined" };
    if (live() && !attempt) return { ok: true };
    const r = await (attempt?.result ?? start());
    if (declined()) return { ok: false, reason: "declined" };
    return r.ok ? { ok: true } : { ok: false, reason: r.reason };
  }

  return {
    status,
    start,
    startForUser,
    stop: (r = "user") => stop(r),
    approve,
    voiceHint,
    reconfigure,
    resume() {
      newBudget(); // người dùng vừa giao thêm: bộ chạy tính lại trần của lượt, dòng ngân sách cũng vậy
      const s = session;
      if (!s?.alive || s.state !== "paused") return false;
      handOffUntil = d.now() + HAND_OFF_MS;
      carryOn(s, "Tiếp tục: người dùng nói thêm");
      return true;
    },
    rest() {
      const s = session;
      if (!s?.alive) return;
      newBudget();
      // Phiên còn mở vô hạn: thôi che cửa sổ app khỏi ảnh chụp và chia sẻ màn hình (lần chụp kế của trợ lý tự bật lại trước khi chụp).
      try { d.protect(false); } catch { /* cửa sổ đang đóng */ }
      if (!s.rest()) return;
      wake("ended");
      current = null;
      sessionAudit("Việc đã xong: phiên chờ đơn kế tiếp");
      push();
    },
    connection: () => (live() && server ? { port: server.port, token: server.token } : null),
    absorbUserInput() { void executor?.mark().catch(() => undefined); },
    dispose() { if (live() || attempt) stop("shutdown"); try { d.pointer?.close(); } catch { /* bỏ qua */ } },
  };
}
