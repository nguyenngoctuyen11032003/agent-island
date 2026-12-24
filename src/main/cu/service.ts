/**
 * ĐIỀU PHỐI PHIÊN: gắn lõi (máy trạng thái, nhật ký, giới hạn) với phần cứng/hệ điều hành qua `ServiceDeps` (nên kiểm được bằng đối tượng giả).
 * Chịu trách nhiệm cho các cam kết an toàn với người dùng:
 *  - phiên chỉ bắt đầu do NGƯỜI DÙNG: gọi start(), xác nhận đề xuất, hoặc chính yêu cầu của họ cần thao tác máy khi autoStart bật (startForUser);
 *    mô hình và dữ liệu không tin cậy không mở được phiên (chỉ đề xuất qua propose(), luôn hỏi);
 *  - KHÔNG bắt đầu nếu không đăng ký được phím dừng khẩn cấp toàn cục;
 *  - hạn giờ; gia hạn chỉ do người dùng; khóa máy/ngủ/desktop bảo mật → dừng;
 *  - người dùng chạm chuột/bàn phím → TẠM DỪNG + hỏi Tiếp tục/Dừng; thẻ duyệt hết giờ = TỪ CHỐI;
 *  - dọn sạch mọi thứ khi dừng (helper, máy chủ, phím tắt, bảo vệ chụp màn hình).
 */
import { checkStopHotkey, CuSession, pointerVerb, type BudgetLimits, DEFAULT_STOP_HOTKEY, RateLimiter, sanitizeLine, sessionDurationMs, type CuAuditRecord, type CuPromptView, type CuSessionView, type CuStartResult, type CuStatusView, type Lang, type SessionLevel, type StopReason } from "../../core/cu";
import { createGuard, type CuExecutor, type Guard, type GuardDeps, type UserState, type Verdict } from "./guard";
import type { HelperClient } from "./helper";
import type { PointerPort } from "./pointer";
import type { CuServer } from "./server";

export interface CuSettingsView {
  enabled: boolean; level: SessionLevel; maxMinutes: number; hotkey: string; maxActionsPerMin: number;
  /** Thời gian chờ người dùng trả lời thẻ ĐỀ XUẤT phiên (giây; cấu hình chung của chế độ làm việc). Không có → 60. Hết giờ = từ chối. */
  approvalSec?: number;
  /** Bật → đơn của chính người dùng cần thao tác máy thì mở phiên luôn (startForUser). Không có/tắt → hỏi bằng thẻ. */
  autoStart?: boolean;
}

export interface OverlayPort {
  /** Cập nhật nội dung/vị trí; view=null → ẩn. */
  render(status: CuStatusView): void;
  avoid(x: number, y: number): void;
  dispose(): void;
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
  makeExecutor(helper: HelperClient, alive: () => boolean, avoid: (x: number, y: number) => void): CuExecutor;
  /** Trần ngân sách phiên (bước/ảnh) để báo cho model còn bao nhiêu (D-F9). Không có → không báo. */
  budget?(): BudgetLimits;
  startServer(handle: Guard["handle"], info: Guard["info"]): Promise<CuServer>;
  registerHotkey(accelerator: string, onPress: () => void): boolean;
  unregisterHotkey(accelerator: string): void;
  overlay: OverlayPort;
  /** Con trỏ riêng của trợ lý ở điểm sắp thao tác. Chỉ để người dùng nhìn; không có → không vẽ. */
  pointer?: PointerPort;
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
export const STOPPED_LINGER_MS = 3500;
/** Vừa bấm Cho phép/Tiếp tục trên thẻ, bàn tay còn đẩy chuột ra chỗ khác: trong khoảng này di chuột không bị coi là giành máy (nhấn nút chuột hay gõ phím thì vẫn có). */
export const HAND_OFF_MS = 1200;

interface Pending { view: CuPromptView; resolve(v: Verdict): void; timer: ReturnType<typeof setTimeout> }

export type CuUserStartFail = Extract<CuStartResult, { ok: false }>["reason"] | "declined";

export interface CuService {
  status(): CuStatusView;
  start(o?: { level?: unknown; minutes?: unknown }): Promise<CuStartResult>;
  stop(reason?: StopReason): CuStatusView;
  extend(minutes: unknown): CuStatusView;
  /** Người dùng trả lời thẻ đang chờ (id phải khớp). */
  approve(id: unknown, decision: unknown): Promise<boolean>;
  /** Cửa sổ trợ lý đang nghe câu trả lời cho thẻ `id` (on) hay thôi nghe: chỉ đổi dòng gợi ý trên thẻ, không duyệt gì. false nếu id không phải thẻ đang chờ. */
  voiceHint(id: unknown, on: unknown): boolean;
  /** NGƯỜI DÙNG vừa gõ/nói thêm yêu cầu cho việc đang chạy trong lúc phiên tạm dừng vì họ chạm máy: như bấm Tiếp tục. true nếu đã làm tiếp. */
  resume(): boolean;
  /**
   * Việc của trợ lý vừa xong lượt: phiên về trạng thái chờ (armed). Người dùng chạm máy lúc này không tạm dừng và không hiện thẻ Tiếp tục,
   * nên đơn kế tiếp chạy ngay; lời gọi còn bị giữ của việc cũ bị hủy, không chạy.
   */
  rest(): void;
  /** Trợ lý đề xuất một phiên: hiện thẻ "Cho phép trợ lý điều khiển máy trong N phút?"; true nếu người dùng đồng ý và phiên đã bắt đầu. */
  propose(minutes?: number): Promise<boolean>;
  /**
   * CHỈ cho đơn trực tiếp của người dùng (app tự đặt cờ, không bao giờ từ chữ của mô hình): autoStart bật thì gọi thẳng start() (đủ mọi điều kiện của nó),
   * không thì hỏi như propose(). `askedAt`: lúc họ giao việc — nếu sau đó họ đã bấm dừng phiên thì không tự mở lại mà hỏi.
   */
  startForUser(minutes?: number, askedAt?: number): Promise<{ ok: true } | { ok: false; reason: CuUserStartFail }>;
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
  let proposal: Pending | null = null;
  /** Thẻ đang được nghe câu trả lời bằng giọng nói. */
  let hinted: string | null = null;
  let starting = false;
  let lastStop: { reason: StopReason; at: number } | null = null;
  /** Lần gần nhất CHÍNH người dùng dừng phiên (nút, phím dừng, Esc, không cho tiếp tục). */
  let userStopAt = -Infinity;
  let expiryTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let beat: ReturnType<typeof setInterval> | null = null;
  let offPower: (() => void) | null = null;
  let polling = false;
  let pollFails = 0;
  let guardBusy: () => boolean = () => false;
  let limiter = new RateLimiter();
  let finalized: CuSession | null = null;
  /** Lời gọi của trợ lý đang được giữ trong lúc tạm dừng. */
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
  /** Trạng thái chạm máy, bỏ qua đà tay ngay sau khi bấm thẻ: neo lại mốc và báo "chưa rõ" để người gác đợi chuột đứng yên rồi mới làm. */
  async function userState(ex: CuExecutor): Promise<UserState> {
    const us = await ex.userState();
    if (!us.user || us.secure || us.by !== "move" || d.now() >= handOffUntil) return us;
    await ex.mark();
    return { user: false, secure: false, maybe: true };
  }

  const supported = d.platform === "win32";
  const live = () => !!session?.alive;

  // ------------------------------------------------------------------ nhìn
  const hint = (v: CuPromptView | undefined): CuPromptView | null => (!v ? null : v.id === hinted ? { ...v, voiceHint: true } : v);
  const promptView = (): CuPromptView | null => hint(pending?.view ?? proposal?.view);
  function sessionView(): CuSessionView | null {
    const s = session;
    if (!s) return null;
    const now = d.now();
    return {
      id: s.id, state: s.state === "off" ? "armed" : s.state, level: s.level, startedAt: s.startedAt, expiresAt: s.expiresAt, remainingMs: s.remainingMs(now),
      actionCount: s.actionCount, current: s.alive ? current : null, pauseReason: s.pauseReason, stopReason: s.stopReason, prompt: hint(pending?.view),
    };
  }
  function status(): CuStatusView {
    const set = d.settings();
    const blocker = !supported ? "unsupported" : !set.enabled ? "disabled" : null;
    return {
      supported, enabled: set.enabled, canStart: blocker === null && !live() && !starting, blocker, session: sessionView(),
      hotkey: checkStopHotkey(set.hotkey).ok ? set.hotkey : DEFAULT_STOP_HOTKEY, prompt: promptView(), lastStop,
    };
  }
  const push = () => { const s = status(); try { d.overlay.render(s); } catch (e) { d.log(`overlay lỗi: ${(e as Error).message}`); } try { d.emit(s); } catch { /* không có cửa sổ */ } };

  function sessionAudit(summary: string, code?: string, ok = true) {
    d.audit({ ts: d.now(), sid: (session?.id ?? "-").slice(0, 8), seq: 0, type: "session", risk: "low", decision: "session", ok, summary, sensitive: false, ...(code ? { code } : {}) });
  }

  // ------------------------------------------------------------------ thẻ
  function ask(view: Omit<CuPromptView, "id" | "expiresAt">, slot: "pending" | "proposal", o: { signal?: AbortSignal; ms?: number } = {}): Promise<Verdict> {
    return new Promise<Verdict>((resolve) => {
      if (o.signal?.aborted) { resolve("cancelled"); return; }
      const id = `p-${d.newId()}`;
      const ms = o.ms ?? PROMPT_TIMEOUT_MS;
      const full: CuPromptView = { ...view, id, expiresAt: d.now() + ms };
      const onAbort = () => settle(slot, entry, "cancelled");
      const entry: Pending = {
        view: full, resolve: (v) => { o.signal?.removeEventListener("abort", onAbort); resolve(v); },
        // Hết giờ = TỪ CHỐI, không bao giờ tự duyệt.
        timer: d.setTimeout(() => settle(slot, entry, "timeout"), ms),
      };
      // Bên gọi (CLI/MCP) hủy hoặc chết trong lúc chờ: rút thẻ NGAY (không để thẻ ma còn bấm Cho phép được).
      o.signal?.addEventListener("abort", onAbort, { once: true });
      if (slot === "pending") { if (pending) settle("pending", pending, "deny"); pending = entry; } else { if (proposal) settle("proposal", proposal, "deny"); proposal = entry; }
      push();
    });
  }
  function settle(slot: "pending" | "proposal", e: Pending, v: Verdict) {
    if ((slot === "pending" ? pending : proposal) !== e) return;
    d.clearTimeout(e.timer);
    if (slot === "pending") pending = null; else proposal = null;
    e.resolve(v);
    push();
  }

  async function approve(id: unknown, decision: unknown): Promise<boolean> {
    if (typeof id !== "string" || (decision !== "allow" && decision !== "deny")) return false;
    const slot: "pending" | "proposal" | null = pending?.view.id === id ? "pending" : proposal?.view.id === id ? "proposal" : null;
    if (!slot) return false;
    const e = (slot === "pending" ? pending : proposal)!;
    // Một thao tác thật của người dùng (nhấp vào thẻ) KHÔNG được coi là "chạm máy trong lúc trợ lý chạy".
    if (decision === "allow" && slot === "pending") { handOffUntil = d.now() + HAND_OFF_MS; try { await executor?.mark(); } catch { /* helper chết: poll sẽ báo */ } }
    settle(slot, e, decision);
    return true;
  }

  function voiceHint(id: unknown, on: unknown): boolean {
    if (typeof id !== "string" || typeof on !== "boolean" || (pending?.view.id !== id && proposal?.view.id !== id)) return false;
    const next = on ? id : hinted === id ? null : hinted;
    if (next !== hinted) { hinted = next; push(); }
    return true;
  }

  // ------------------------------------------------------------------ dừng / tạm dừng
  function finish(s: CuSession, reason: StopReason, why: string) {
    if (finalized === s) return;
    finalized = s;
    lastStop = { reason, at: d.now() };
    if (reason === "user" || reason === "hotkey" || reason === "escape" || reason === "denied-resume") userStopAt = lastStop.at;
    wake("ended");
    sessionAudit(why, reason);
    cleanup();
    // Giữ thẻ "đã dừng" ngắn trên overlay rồi ẩn.
    if (hideTimer) d.clearTimeout(hideTimer);
    hideTimer = d.setTimeout(() => { hideTimer = null; if (session === s) session = null; push(); }, STOPPED_LINGER_MS);
    push();
  }

  function stop(reason: StopReason = "user"): CuStatusView {
    const s = session;
    if (s && s.alive && s.stop(reason)) finish(s, reason, `Kết thúc phiên: ${reason}`);
    return status();
  }

  /** Tín hiệu của người gác → dấu chỉ. Vẽ: `avoid` cho biết điểm đầu từng nét. */
  let drawing = false;
  const point = (ex: CuExecutor): NonNullable<GuardDeps["pointer"]> => (phase, c) => {
    drawing = false;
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
    if (expiryTimer) { d.clearTimeout(expiryTimer); expiryTimer = null; }
    if (pollTimer) { d.clearInterval(pollTimer); pollTimer = null; }
    if (beat) { d.clearInterval(beat); beat = null; }
    if (offPower) { try { offPower(); } catch { /* bỏ qua */ } offPower = null; }
    if (pending) settle("pending", pending, "deny");
    if (hotkey) { try { d.unregisterHotkey(hotkey); } catch { /* bỏ qua */ } hotkey = null; }
    const h = helper, sv = server, ex = executor;
    helper = null; server = null; executor = null; current = null; guardBusy = () => false;
    // Nhả chuột/phím còn giữ (left_mouse_down dở dang) TRƯỚC khi đóng helper: không bao giờ để chuột kẹt.
    const closeHelper = () => { try { h?.close(); } catch { /* đã thoát */ } };
    if (ex?.release) void ex.release().then(closeHelper, closeHelper); else closeHelper();
    void sv?.close().catch(() => undefined);
    try { d.protect(false); } catch { /* bỏ qua */ }
  }

  /** Hết hạn có thể do hàng đợi của người gác phát hiện trước (canExecute → tick): vẫn phải dọn dẹp ở đây. */
  function checkExpired(): boolean {
    const s = session;
    if (!s) return false;
    s.tick(d.now());
    if (!s.alive && s.stopReason === "expired") { finish(s, "expired", "Kết thúc phiên: expired"); return true; }
    return !s.alive;
  }
  function armExpiry() {
    if (expiryTimer) d.clearTimeout(expiryTimer);
    const s = session; if (!s?.alive) return;
    // setTimeout tối đa ~24,8 ngày; phiên ≤ 120 phút nên an toàn.
    expiryTimer = d.setTimeout(() => { if (!checkExpired()) armExpiry(); }, Math.max(1, s.expiresAt - d.now()) + 5);
  }

  function userInput() {
    const s = session;
    if (!s?.alive || s.state === "paused") return;
    if (!s.pause("user-input", d.now())) return;
    sessionAudit("Tạm dừng: người dùng chạm chuột/bàn phím", "user-input");
    if (pending) settle("pending", pending, "deny");
    try { d.pointer?.rest(true); } catch { /* bỏ qua */ } // trả màn hình cho người dùng
    // Đang giữ nút chuột (left_mouse_down) hay phím mà người dùng giành máy: NHẢ ngay, không thì mọi cú di chuột của họ thành kéo thả.
    void executor?.release?.().catch(() => undefined);
    push();
    // Hỏi Tiếp tục / Dừng. Không trả lời / từ chối → dừng phiên.
    void ask({ kind: "resume", risk: "low", title: d.lang() === "vi" ? "Tiếp tục điều khiển máy?" : "Continue computer control?", reasons: [], preview: null, textLength: null }, "pending").then(async (v) => {
      if (!session?.alive || session !== s || s.state !== "paused") return;
      if (v === "allow") { try { await executor?.mark(); } catch { /* bỏ qua */ } s.resume(d.now()); sessionAudit("Tiếp tục phiên"); push(); wake("resumed"); }
      else stop("denied-resume");
    });
  }

  /** Helper đang chạy một lệnh hợp lệ (người gác xử lý hành động, hoặc lệnh nền như warm/uia còn chờ trả lời)? Khi đó `state` chỉ xếp hàng sau nó. */
  const helperBusy = (): boolean => guardBusy() || (helper?.inflight ?? 0) > 0;

  async function poll() {
    const s = session, ex = executor;
    if (polling || !s?.alive || !ex || s.state === "paused" || pending) return;
    // D-F1: helper xử lý tuần tự; đừng xếp `state` sau lệnh dài (hold_key 10 s, UIA 3,5 s, warm ~2 s) rồi báo chết oan.
    if (helperBusy()) { pollFails = 0; return; }
    polling = true;
    try {
      if (checkExpired()) return;
      const us = await userState(ex);
      pollFails = 0;
      if (!session?.alive || session !== s) return;
      if (us.secure) { stop("secure-desktop"); return; }
      if (s.state === "armed") { await ex.mark(); return; } // chưa có hành động nào: bám theo thao tác của người dùng, không coi là xen vào
      if (us.user && !pending) userInput();
    } catch (e) {
      if (session !== s || !s.alive) return;
      // Quá hạn lúc VỪA có lệnh khác bắt đầu chạy: không phải dấu hiệu chết. Helper đã đóng thì onExit/close lo; ở đây chỉ kết luận sau nhiều lần quá hạn liên tiếp khi helper rảnh.
      if (helperBusy()) { pollFails = 0; return; }
      const closed = helper?.alive === false;
      if (closed || ++pollFails >= POLL_FAIL_LIMIT) { d.log(`helper lỗi khi dò: ${(e as Error).message}`); stop("helper-died"); }
    } finally { polling = false; }
  }

  // ------------------------------------------------------------------ bắt đầu
  async function start(o: { level?: unknown; minutes?: unknown } = {}): Promise<CuStartResult> {
    const set = d.settings();
    const fail = (reason: Extract<CuStartResult, { ok: false }>["reason"], message: string): CuStartResult => ({ ok: false, reason, message });
    if (!supported) return fail("unsupported", "Computer control is only supported on Windows.");
    if (!set.enabled) return fail("disabled", "Computer control is turned off in Settings.");
    if (live() || starting) return fail("already-running", "A session is already running.");
    const hk = checkStopHotkey(set.hotkey);
    if (!hk.ok) return fail("hotkey-unavailable", "The emergency-stop shortcut in Settings is not valid.");
    const level: SessionLevel = o.level === "ask-high" || o.level === "ask-medium" ? o.level : set.level;
    if (o.level !== undefined && o.level !== "ask-high" && o.level !== "ask-medium") return fail("invalid", "Unknown session level.");
    starting = true;
    if (hideTimer) { d.clearTimeout(hideTimer); hideTimer = null; }
    session = null; finalized = null;
    let registered = false;
    const rollback = () => {
      starting = false;
      if (registered) { try { d.unregisterHotkey(hk.accelerator); } catch { /* bỏ qua */ } }
      try { d.pointer?.close(); } catch { /* bỏ qua */ }
      try { helper?.close(); } catch { /* bỏ qua */ }
      void server?.close().catch(() => undefined);
      helper = null; server = null; executor = null; hotkey = null; session = null;
      try { d.protect(false); } catch { /* bỏ qua */ }
    };
    try {
      // Phím dừng khẩn cấp là điều kiện CẦN: không đăng ký được thì không cho bắt đầu.
      registered = d.registerHotkey(hk.accelerator, () => { if (live()) stop("hotkey"); });
      if (!registered) { starting = false; return fail("hotkey-unavailable", `The emergency-stop shortcut ${hk.accelerator} is already used by another program. Choose a different one in Settings.`); }
      hotkey = hk.accelerator;
      try { helper = await d.openHelper(); } catch (e) { rollback(); d.log(`helper không mở được: ${(e as Error).message}`); return fail("helper-failed", "Could not start the input helper (PowerShell)."); }
      const desk = await helper.call("desktop", [], 4000).catch(() => null);
      if (!desk || desk.secure === true) { rollback(); return fail(desk ? "secure-desktop" : "helper-failed", desk ? "A secure screen (lock screen or permission prompt) is showing." : "The input helper did not respond."); }
      limiter = new RateLimiter({ maxPerMin: Math.max(1, Math.min(120, set.maxActionsPerMin)), minGapMs: 80 });
      const h = helper;
      const sess = new CuSession({ id: d.newId(), level, now: d.now(), durationMs: sessionDurationMs(o.minutes, set.maxMinutes) });
      session = sess;
      const ex = d.makeExecutor(h, () => !!session?.alive, (x, y) => { d.overlay.avoid(x, y); if (drawing) d.pointer?.follow({ x, y }); });
      executor = ex; handOffUntil = 0;
      const guard = createGuard({
        session: () => session, executor: { ...ex, userState: () => userState(ex) }, limiter,
        approve: (p, signal) => ask(p, "pending", { signal }),
        audit: (r) => d.audit(r), now: d.now, sleep: d.sleep, lang: d.lang,
        current: (t) => { current = t ? sanitizeLine(t, 160) : null; push(); },
        pointer: point(ex),
        userInput: () => userInput(),
        resumed: (signal) => resumed(signal),
        stop: (r) => { stop(r); },
        accepted: () => { session?.noteAction(d.now()); },
        refund: () => { session?.refundAction(); },
        budget: () => d.budget?.() ?? null,
      });
      guardBusy = () => guard.busy();
      pollFails = 0;
      server = await d.startServer((tool, args, signal) => guard.handle(tool, args, signal), () => guard.info());
      h.onExit(() => {
        const left = h.leftHeld;
        if (left) void d.releaseLeftHeld?.(left).catch((e) => d.log(`không nhả được phím/chuột helper cũ còn giữ: ${(e as Error).message}`));
        if (session === sess && sess.alive) stop("helper-died");
      });
      // Người dùng nhấn Esc hai lần liền: helper đã tự ngừng, ở đây kết thúc phiên.
      h.onEvent?.((name) => { if (name === "escape" && session === sess && sess.alive) stop("escape"); });
      offPower = d.onPower((why) => { if (live()) stop(why === "lock" ? "lock" : why === "suspend" ? "suspend" : "shutdown"); });
      // Dựng thẻ phiên và dấu chỉ TRƯỚC khi bật bảo vệ chụp: cửa sổ mới xuất hiện sau đó làm ảnh đầu tiên phải đợi thêm một nhịp (native.protectWindows).
      try { d.pointer?.open(); } catch (e) { d.log(`dấu chỉ lỗi: ${(e as Error).message}`); }
      push();
      d.protect(true);
      await h.call("mark", [], 3000).catch(() => undefined);
      // Biên dịch sẵn đường chụp nhanh (GDI) ở nền để ảnh đầu tiên không phải chờ.
      void h.call("warm", [], 20_000).catch(() => undefined);
      armExpiry();
      pollTimer = d.setInterval(() => { void poll(); }, POLL_MS);
      beat = d.setInterval(() => { if (live()) push(); }, 5000);
      starting = false;
      sessionAudit(`Bắt đầu phiên (${level}, ${Math.round((sess.expiresAt - sess.startedAt) / 60_000)} phút)`);
      push();
      return { ok: true, status: status() };
    } catch (e) {
      d.log(`bắt đầu phiên lỗi: ${(e as Error).message}`);
      rollback();
      return fail("helper-failed", "Could not start the computer-control session.");
    }
  }

  const clampMinutes = (m: number) => Math.min(120, Math.max(1, Math.round(m)));
  async function propose(minutes = 30): Promise<boolean> {
    if (!supported || !d.settings().enabled || live() || starting || proposal) return false;
    const m = clampMinutes(minutes);
    const sec = d.settings().approvalSec;
    const ms = typeof sec === "number" && Number.isFinite(sec) ? Math.min(590, Math.max(15, Math.round(sec))) * 1000 : PROMPT_TIMEOUT_MS;
    const v = await ask({ kind: "propose", risk: "low", title: d.lang() === "vi" ? `Cho phép trợ lý điều khiển máy trong ${m} phút?` : `Let the assistant control this computer for ${m} minutes?`, reasons: [], preview: null, textLength: null, minutes: m }, "proposal", { ms });
    if (v !== "allow") return false;
    const r = await start({ minutes: m });
    return r.ok;
  }

  async function startForUser(minutes = 30, askedAt = d.now()): ReturnType<CuService["startForUser"]> {
    if (!supported) return { ok: false, reason: "unsupported" };
    if (!d.settings().enabled) return { ok: false, reason: "disabled" };
    if (live()) return { ok: true };
    // Tắt tự mở, hoặc họ vừa bấm dừng sau khi giao việc này (việc đang xếp hàng không được tự giành lại máy): hỏi bằng thẻ.
    if (d.settings().autoStart !== true || userStopAt >= askedAt) return (await propose(minutes)) ? { ok: true } : { ok: false, reason: "declined" };
    if (proposal) settle("proposal", proposal, "cancelled");
    const r = await start({ minutes: clampMinutes(minutes) });
    return r.ok ? { ok: true } : { ok: false, reason: r.reason };
  }

  return {
    status,
    start,
    startForUser,
    stop: (r = "user") => stop(r),
    extend(minutes) {
      const m = typeof minutes === "number" && Number.isFinite(minutes) ? Math.min(120, Math.max(1, Math.round(minutes))) : 0;
      if (m > 0 && session?.alive && session.extend(m * 60_000, d.now()) !== null) { armExpiry(); sessionAudit(`Gia hạn thêm ${m} phút`); push(); }
      return status();
    },
    approve,
    voiceHint,
    resume() {
      const p = pending;
      if (!session?.alive || session.state !== "paused" || p?.view.kind !== "resume") return false;
      handOffUntil = d.now() + HAND_OFF_MS;
      settle("pending", p, "allow");
      return true;
    },
    rest() {
      const s = session, p = pending;
      if (!s?.alive || !s.rest(d.now())) return;
      if (p?.view.kind === "resume") settle("pending", p, "cancelled");
      wake("ended");
      current = null;
      sessionAudit("Việc đã xong: phiên chờ đơn kế tiếp");
      push();
    },
    propose,
    connection: () => (live() && server ? { port: server.port, token: server.token } : null),
    absorbUserInput() { void executor?.mark().catch(() => undefined); },
    dispose() { if (live()) stop("shutdown"); if (proposal) settle("proposal", proposal, "deny"); if (hideTimer) d.clearTimeout(hideTimer); try { d.pointer?.close(); } catch { /* bỏ qua */ } try { d.overlay.dispose(); } catch { /* bỏ qua */ } },
  };
}
