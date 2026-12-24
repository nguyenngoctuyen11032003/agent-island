/**
 * NGƯỜI GÁC: điểm DUY NHẤT mọi hành động của trợ lý đi qua.
 *   phiên đang chạy? → kiểm tra đầu vào → rủi ro (theo ô đang focus) → (mức Hỏi: thẻ duyệt, hết giờ = TỪ CHỐI) → giới hạn tần suất →
 *   người dùng đang chạm máy? / desktop bảo mật? → thực thi → nhật ký.
 * Hành động chạy TUẦN TỰ (hàng đợi một chỗ). Mọi phụ thuộc (phiên, thực thi, thẻ duyệt, nhật ký, đồng hồ) được truyền vào để kiểm được không cần Electron.
 */
import type { CuAction, CuAuditRecord, CuErrorCode, CuImage, CuPromptView, CuResult, FocusInfo, PauseReason, Risk, SessionLevel, StopReason, TargetInfo } from "../../core/cu";
import { appLabel, isAddressBar, editsBeforeSend, isMessageField, onlineService, budgetStatus, classifyAction, describeAction, describeStepLine, drawCost, narrateAction, needsApproval, normalizeLabel, parseToolCall, pointerVerb, previewText, RATE_WAIT_MAX_MS, typedTextOf, RateLimiter, sanitizeLine, stepCost, targetWords, type BudgetLimits, type CuSession, type Lang } from "../../core/cu";

export type ExecOutcome = { text: string; image?: CuImage };

export class ExecError extends Error {
  constructor(readonly code: CuErrorCode, message: string) { super(message); }
}

/** `user`: người dùng rõ ràng giành máy. `maybe`: vừa có đầu vào nhưng chưa rõ (một phím tắt lẻ, vd. gọi trợ lý nói): đợi ngắn rồi hỏi lại. */
export interface UserState {
  user: boolean; secure: boolean; maybe?: boolean; /** Dấu hiệu nào: kéo chuột, nhấn nút chuột, hay gõ phím. */ by?: "move" | "button" | "keys";
  /** Số ms người dùng chưa chạm chuột/phím, và có nút chuột nào đang được giữ: để biết lúc nào hết nhường họ. */
  idle?: number; down?: boolean;
}

/** Nơi một hành động sẽ chạm tới, pixel VẬT LÝ. `at: null` = tại con trỏ chuột. */
export interface PointSpot { at: { x: number; y: number } | null; to?: { x: number; y: number } }

/** `image: false` = bước giữa của một lô (batch): đợi màn hình ổn định nhưng không mã hoá/trả ảnh. `signal`: bên gọi hủy → việc dài (bản vẽ) ngừng giữa chừng. */
export interface ExecOpts { image?: boolean; signal?: AbortSignal }

export interface CuExecutor {
  /** Chạy một hành động ĐÃ được duyệt. Ném ExecError cho lỗi đã biết. */
  execute(a: CuAction, o?: ExecOpts): Promise<ExecOutcome>;
  /**
   * Ô đang focus + cửa sổ trước nhất (để phân loại rủi ro). Không đọc được/quá hạn → `{ unknown: true, … }` (KHÔNG phải "an toàn": người gác coi gõ/phím/nhấp là rủi ro cao).
   * null = không có thông tin đặc biệt (chỉ giả lập). Phải có hạn chót ngắn.
   */
  focusInfo(): Promise<FocusInfo | null>;
  /** Điều khiển + cửa sổ nằm dưới điểm sắp nhấp (hoặc phần tử sắp kích hoạt); null = không áp dụng/không đọc được. Ném ExecError khi hành động chắc chắn không chạy được (toạ độ sai, cửa sổ quyền quản trị): báo ngay, khỏi hỏi người dùng. */
  targetInfo?(a: CuAction): Promise<TargetInfo | null>;
  /** Điểm sẽ chạm tới, chỉ để VẼ dấu chỉ: không gọi helper, không dời lớp phủ, không ném; null = không có vị trí/chưa biết. */
  locate?(a: CuAction): PointSpot | null;
  /** Ứng dụng (exe chữ thường) dưới một điểm; null = không biết. Không ném lỗi. */
  exeAt?(x: number | null, y: number | null): Promise<string | null>;
  /** Nội dung sắp gửi (ô đang soạn) hoặc lời của hộp xác nhận xóa, để người dùng xem trước. null = không đọc được. Chuỗi thô: người gác làm sạch và che bí mật. */
  outgoing?(intent: "high:send" | "high:delete", hwnd?: number): Promise<string | null>;
  /** Người dùng có vừa chạm chuột/bàn phím không (so với lần giả lập cuối) + desktop bảo mật. */
  userState(): Promise<UserState>;
  /** Đặt lại mốc "đầu vào cuối là của chúng ta" (sau khi người dùng bấm duyệt/tiếp tục). */
  mark(): Promise<void>;
  /** Kích thước ẢNH mà model sẽ thấy (không gian toạ độ) của màn hình chính; null nếu chưa biết. */
  info?(): { width: number; height: number } | null;
  /** Nhả nút chuột/phím còn giữ (khi phiên kết thúc). */
  release?(): Promise<void>;
}

/** cancelled = bên gọi (CLI/MCP) đã hủy/chết trong lúc chờ: thẻ bị rút, KHÔNG thực thi. */
export type Verdict = "allow" | "deny" | "timeout" | "cancelled";

export interface GuardDeps {
  session(): CuSession | null;
  executor: CuExecutor;
  limiter: RateLimiter;
  /** Hiện thẻ duyệt, trả quyết định của người dùng; phải tự từ chối khi hết giờ/phiên dừng. */
  approve(prompt: Omit<CuPromptView, "id" | "expiresAt">, signal?: AbortSignal): Promise<Verdict>;
  audit(rec: CuAuditRecord): void;
  now(): number;
  sleep(ms: number): Promise<void>;
  lang(): Lang;
  /** Lời dẫn bước đang làm (overlay). */
  current(text: string | null): void;
  /** Dấu chỉ vị trí: go = đang tới điểm, wait = thẻ duyệt đang chờ, act = thực thi ngay sau lời gọi này, rest = xong/không làm nữa. Trả ngay, không ai đợi. `name` đã làm sạch, "" khi nhạy cảm. */
  pointer?(phase: "go" | "wait" | "act" | "rest", c?: { action: CuAction; name: string; step?: BatchStep }): void;
  /** Người dùng chạm máy: người điều khiển phiên tạm dừng (trợ lý nhường). */
  userInput(reason: PauseReason): void;
  /** Đợi khi phiên đang nhường người dùng: "resumed" (họ ngừng tay hoặc nói thêm) hay "ended" (đã dừng/phiên kết thúc). Hủy `signal` thì trả ngay. Không có → trả "paused" cho model như cũ. */
  resumed?(signal?: AbortSignal): Promise<"resumed" | "ended">;
  /** Dừng cả phiên (desktop bảo mật…). */
  stop(reason: StopReason): void;
  /** Sau mỗi hành động được nhận (đếm, chuyển armed → running, thông báo UI). */
  accepted(): void;
  /** Hoàn lại bước vừa `accepted()` khi hành động bị từ chối trước khi chạy gì (vd. chống kẹt): không tốn ngân sách. Tuỳ chọn. */
  refund?(): void;
  /** Trần ngân sách (bước/ảnh) của phiên cho dòng báo "còn bao nhiêu" trong kết quả (D-F9). Không có → không thêm dòng. */
  budget?(): BudgetLimits | null;
}

interface ActOpts { image: boolean; blanket: boolean; baseline?: Baseline; step?: BatchStep; signal?: AbortSignal }
/** Bước thứ `i` trong lô `n` bước. */
export interface BatchStep { i: number; n: number }

export interface Guard {
  /** `signal`: bên gọi hủy/chết → rút thẻ duyệt đang chờ, bỏ hành động xếp hàng, không thực thi bước nào nữa (D-G). */
  handle(tool: unknown, args: unknown, signal?: AbortSignal): Promise<CuResult>;
  /** Thông tin cho máy chủ MCP lúc liệt kê công cụ: kích thước ảnh model sẽ thấy. */
  info(): { display: { width: number; height: number } } | null;
  /** Đang có hành động nào được xử lý (đang chạy hoặc xếp hàng) không: bên dò (poll) không được coi helper bận lệnh dài hợp lệ là "chết". */
  busy(): boolean;
  /** Đơn mới (hay người dùng vừa giao thêm): ngân sách bước/ảnh báo cho model đếm lại từ đầu. */
  newBudget(): void;
}

const fail = (code: CuErrorCode, message: string, extra: { retryAfterMs?: number } = {}): CuResult => ({ ok: false, code, message, ...extra });

/** Đọc ô đang focus; lỗi = KHÔNG BIẾT (D-F5). Nếu không biết thì chờ ngắn và thử lại ĐÚNG MỘT lần (UIA của Chromium hay chậm lần đầu), vẫn không biết thì báo unknown. */
async function readFocus(ex: CuExecutor, sleep: (ms: number) => Promise<void>): Promise<FocusInfo | null> {
  const once = async (): Promise<FocusInfo | null> => { try { return await ex.focusInfo(); } catch { return { unknown: true }; } };
  const f = await once();
  if (!f?.unknown) return f;
  await sleep(150);
  const g = await once();
  return g?.unknown ? { ...f, ...g, unknown: true } : g;
}

/** Thẻ duyệt lô hiện tối đa ngần này bước; chữ gõ hiện tối đa ngần này ký tự. Duyệt gộp CHỈ áp cho các bước hiện ĐỦ trên thẻ (D-F3). */
export const BATCH_SHOWN_STEPS = 6;
export const BATCH_STEP_TEXT_SHOWN = 200;
/** Xem trước chữ gõ trên thẻ duyệt đơn: ≥ 200 ký tự (thẻ cao hơn khi dài). */
export const PROMPT_PREVIEW_MAX = 600;

const RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2, blocked: 3 };
const exeOf = (f: FocusInfo | null): string => (f?.processName ?? "").toLowerCase();
/** Cùng một cửa sổ đích? So tiến trình (exe); thiếu exe thì so tiêu đề. Tiêu đề đổi trong cùng ứng dụng (tài liệu, trang) không tính là đổi. */
function sameTarget(a: FocusInfo | null, b: FocusInfo | null): boolean {
  const ea = exeOf(a), eb = exeOf(b);
  if (ea && eb) return ea === eb;
  return (a?.windowTitle ?? "") === (b?.windowTitle ?? "");
}
/** Mốc cửa sổ đích của một lô đã được duyệt gộp; exe=null → lấy cửa sổ ở bước đọc focus kế tiếp làm mốc (lúc duyệt chưa đọc được exe). Lô chỉ gồm hành động của `computer` nên không có open_app/focus_window. */
interface Baseline { exe: string | null }

/** Khóa của một ứng dụng để nhớ phép theo phiên. Ứng dụng Store chung một tiến trình khung thì phân biệt bằng tên cửa sổ. "" = không biết ứng dụng nào. */
function appKey(exe: string, title: string): string {
  const e = exe.toLowerCase();
  if (e.replace(/\.exe$/, "") === "applicationframehost") return `${e}|${title}`;
  // Cho phép trình duyệt để tra cứu không có nghĩa là cho phép nhắn tin trong Zalo Web hay Gmail mở ở cùng trình duyệt đó.
  const site = onlineService(e, title);
  return site ? `${e}|${site}` : e;
}

/** Việc khó rút lại: người dùng duyệt đúng một người nhận, một nội dung, nên phải còn nguyên như lúc họ xem. */
const EXACT = new Set(["high:send", "high:delete", "high:purchase", "high:drop"]);
/** Thứ người dùng nhìn thấy khi duyệt: cửa sổ, tiêu đề, ô soạn (thường có tên người nhận) và nội dung sắp đi. */
interface Scene { hwnd: number; targetHwnd: number; title: string; targetTitle: string; field: string; text: string | null }
/** Số tin chưa đọc "(3)" và dấu chấm báo mới ở đầu tiêu đề đổi liên tục mà không đổi cuộc trò chuyện. */
const steadyTitle = (s: string | undefined): string => (s ?? "").normalize("NFC").replace(/^(?:\(\d+\+?\)|[●•*]|\s)+/, "").trim();
const sceneOf = (f: FocusInfo | null, t: TargetInfo | null, text: string | null): Scene => ({
  hwnd: f?.hwnd ?? 0, targetHwnd: t?.hwnd ?? 0, title: steadyTitle(f?.windowTitle), targetTitle: steadyTitle(t?.windowTitle), field: (f?.name ?? "").normalize("NFC").trim(), text: text === null ? null : text.replace(/\s+/g, " ").trim(),
});
const sameHwnd = (a: number, b: number): boolean => !a || !b || a === b;
const sameScene = (a: Scene, b: Scene): boolean => sameHwnd(a.hwnd, b.hwnd) && sameHwnd(a.targetHwnd, b.targetHwnd) && a.title === b.title && a.targetTitle === b.targetTitle && a.field === b.field && a.text === b.text;
/** Dòng "ứng dụng, cửa sổ" trên thẻ duyệt; chữ do ứng dụng đặt nên phải làm sạch. */
function appView(exe: string, title: string): { app?: { name: string; window: string } } {
  const name = appLabel(exe), window = previewText(title, false, 80) ?? "";
  return name || window ? { app: { name, window } } : {};
}

const MUTATING = new Set(["move", "click", "mouse_button", "drag", "draw", "scroll", "type_text", "key", "hold_key", "open_app", "focus_window", "ui_invoke", "ui_set_value", "clipboard"]);
/** Dấu hiệu "có thể là người dùng" được đợi tối đa ngần này; vẫn chưa rõ thì coi là can thiệp (đóng cửa). */
const MAYBE_STEP_MS = 120, MAYBE_MAX_MS = 1500;
const CANCELLED_MSG = "The request was cancelled (the client disconnected or gave up), so the action was NOT performed.";
const HOLD_ALT = "Use left_click, left_click_drag or draw, or put left_mouse_down, mouse_move and left_mouse_up together in one batch.";
const HOLD_MSG = `Holding the mouse button cannot wait for the user's approval between steps (clicking the approval prompt would drop the drag in the wrong place). Nothing was done. ${HOLD_ALT}`;
const PAUSE_MSG = "The user is using the mouse or keyboard, so computer control is yielding to them: this action was NOT performed. It resumes by itself once they have been idle for a few seconds. Do not work around it and do not retry right away.";
const RESUMED_MSG = "The user used the mouse or keyboard for a moment, so you yielded to them; they are now idle (or sent you new instructions) and you may carry on without asking. The action that was interrupted was NOT performed. They may have changed something on screen: take a screenshot first, follow anything new they said, then continue from what you see.";
/** Chỉ đọc màn hình/cửa sổ: sau khi hết nhường người dùng thì chạy luôn được (chưa từng dựa vào trạng thái trước lúc tạm dừng). */
const READ_ONLY = new Set<CuAction["type"]>(["screenshot", "cursor_position", "zoom", "list_windows", "ui_elements", "read_text", "wait_for", "wait"]);
const GONE_MSG: Record<string, string> = {
  "no-session": "No computer-control session is active (it was stopped, or was never opened). Do not retry; tell the user in one sentence. Asking again opens a new one, or they can start it in Agent Island.",
  stopped: "The computer-control session was stopped by the user or by a safety rule. Do not retry; tell the user.",
  paused: PAUSE_MSG,
};

export function createGuard(d: GuardDeps): Guard {
  let tail: Promise<unknown> = Promise.resolve();
  let seq = 0;
  let active = 0;
  /** Trợ lý đang giữ nút chuột (left_mouse_down đã chạy, chưa nhả). */
  let holding = false;
  /** Ứng dụng nơi nút chuột được nhấn giữ. */
  let heldIn = "";
  /**
   * Ứng dụng người dùng đã cho trợ lý thao tác trong phiên này. Lần đầu nhấp/gõ vào một ứng dụng luôn phải hỏi, kể cả ở mức chỉ hỏi việc rủi ro cao:
   * mô hình có thể chọn nhầm cửa sổ (từng gõ và gửi tin trong Zalo thật khi đích là ứng dụng khác). Phiên mới thì xin lại từ đầu.
   */
  let granted: { sid: string; apps: Set<string> } | null = null;
  /** Chữ đã gõ vào thanh địa chỉ mà chưa Enter: địa chỉ mang dữ liệu có thể được gõ rời từng mảnh, mỗi mảnh trông vô hại. */
  let bar: { sid: string; hwnd: number; text: string } | null = null;
  const inBar = (sess: CuSession, action: CuAction, f: FocusInfo | null): FocusInfo | null =>
    action.type === "type_text" && f && isAddressBar(f) && bar && bar.sid === sess.id && bar.hwnd === (f.hwnd ?? 0) ? { ...f, typedBefore: bar.text } : f;
  /** Sau một hành động đã chạy. Enter, Esc, chọn lại cả ô, đổi thẻ hay nhấp chỗ khác thì ô không còn là chuỗi đang dở. */
  const noteBar = (sess: CuSession, action: CuAction, f: FocusInfo | null): void => {
    if (action.type === "type_text") {
      const text = f && isAddressBar(f) ? ((f.typedBefore ?? "") + action.text).split(/\r?\n/).at(-1)!.slice(-2000) : "";
      bar = text ? { sid: sess.id!, hwnd: f!.hwnd ?? 0, text } : null;
    } else if (action.type === "key" || action.type === "hold_key") {
      const combos = action.type === "key" ? [action.keys, ...action.then] : [action.keys];
      if (combos.some((c) => c.some((k) => k === "enter" || k === "esc" || k === "tab" || k === "f6") || ((c.includes("ctrl") || c.includes("alt")) && c.some((k) => ["a", "l", "d", "t", "w", "tab"].includes(k))))) bar = null;
    } else if (action.type === "click" || action.type === "drag" || action.type === "mouse_button" || action.type === "ui_invoke" || action.type === "ui_set_value" || action.type === "focus_window" || action.type === "open_app") bar = null;
  };
  const apps = (sess: CuSession): Set<string> => { if (granted?.sid !== sess.id) granted = { sid: sess.id, apps: new Set() }; return granted!.apps; };

  /** Cổng phiên: null nếu được chạy tiếp, ngược lại là kết quả lỗi. */
  function sessionGate(sess: CuSession | null, label: string, base: () => Pick<CuAuditRecord, "ts" | "sid" | "seq">): CuResult | null {
    if (!sess) return fail("no-session", GONE_MSG["no-session"]!);
    const gate = sess.canExecute();
    if (!gate.ok) {
      d.audit({ sensitive: false, ...base(), type: "session", risk: "low", decision: "paused", ok: false, summary: `${label}: ${gate.code}`, code: gate.code });
      return fail(gate.code === "no-session" ? "no-session" : gate.code, GONE_MSG[gate.code]!);
    }
    return null;
  }

  /**
   * MỘT hành động đơn: rủi ro (theo ô đang focus ngay lúc này) → (hỏi) → tần suất → người dùng chạm máy? → thực thi → nhật ký.
   * `o.image=false`: bước giữa của lô. `o.blanket`: người dùng đã duyệt CẢ LÔ ở mức vừa — bước vừa chạy thẳng; cao/chặn vẫn xử lý riêng như thường.
   */
  async function runAction(sess: CuSession, action: CuAction, o: ActOpts): Promise<CuResult> {
    // Mọi lối thoát (xong, từ chối, lỗi, hủy) đều cho dấu chỉ nghỉ.
    try { return await act(sess, action, o); } finally { cue("rest"); }
  }
  /** Dấu chỉ chỉ để nhìn: hỏng thì thôi, không bao giờ chạm tới việc đang làm. */
  const cue = (phase: "go" | "wait" | "act" | "rest", c?: { action: CuAction; name: string; step?: BatchStep }): void => { try { d.pointer?.(phase, c); } catch { /* bỏ qua */ } };

  async function act(sess: CuSession, action: CuAction, o: ActOpts): Promise<CuResult> {
    const base = (): Pick<CuAuditRecord, "ts" | "sid" | "seq"> => ({ ts: d.now(), sid: (sess.id ?? "-").slice(0, 8), seq: ++seq });
    const log = (r: Partial<CuAuditRecord> & Pick<CuAuditRecord, "type" | "risk" | "decision" | "ok" | "summary">) => d.audit({ sensitive: false, ...base(), ...r });
    const lang = d.lang();
    const cancelled = (): CuResult => { d.current(null); return fail("cancelled", CANCELLED_MSG); };
    if (o.signal?.aborted) return cancelled();
    let label = "";
    const show = (phase: "go" | "wait" | "act"): void => cue(phase, { action, name: label, ...(o.step ? { step: o.step } : {}) });

    // 3. Rủi ro (cần biết ô đang focus khi gõ/nhấn phím/nhấp)
    const needsFocus = action.type === "type_text" || action.type === "key" || action.type === "hold_key" || action.type === "click" || action.type === "mouse_button" || action.type === "drag" || action.type === "draw" || action.type === "ui_invoke" || action.type === "ui_set_value";
    let focus: FocusInfo | null = null;
    show("go"); // dấu chỉ đi trước trong lúc còn đọc ô đang chọn và xét rủi ro
    if (needsFocus) focus = inBar(sess, action, await readFocus(d.executor, d.sleep));
    if (focus?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing. Computer control cannot and must not operate it; the session was stopped. Tell the user."); }
    const typed = typedTextOf(action);
    const textLength = typed !== null ? Array.from(typed).length : undefined;
    let target: TargetInfo | null = null;
    const readTarget = async (): Promise<TargetInfo | null> => { try { return await d.executor.targetInfo?.(action) ?? null; } catch (e) { if (e instanceof ExecError) throw e; return null; } };
    const assess = (f: FocusInfo | null) => {
      const risk = classifyAction(action, f, target);
      const place = target ?? ((action.type === "key" || action.type === "type_text") && f?.processName ? { name: "", role: "", exe: f.processName, windowTitle: f.windowTitle ?? "" } : null);
      const words = { lang, hideText: risk.sensitive, target: place };
      label = risk.sensitive ? "" : targetWords(target, lang === "vi").name;
      return { risk, hide: risk.sensitive, summary: describeAction(action, words), now: narrateAction(action, words) + (o.step ? ` (${lang === "vi" ? "bước" : "step"} ${o.step.i}/${o.step.n})` : "") };
    };
    let a = assess(focus);
    const audit = (decision: CuAuditRecord["decision"], ok: boolean, code?: string) => log({ type: action.type, risk: a.risk.risk, decision, ok, summary: a.summary, sensitive: a.hide, ...(textLength !== undefined ? { textLength } : {}), ...(code ? { code } : {}) });
    const changed = (from: string, to: string): CuResult => { audit("blocked", false, "focus-changed"); d.current(null); return fail("focus-changed", `The foreground window changed from ${from || "another window"} to ${to || "another window"} after the user approved this, so it was NOT performed (acting on a different application than the one approved is unsafe). Take a screenshot, check which window is in front, and continue only if it is the right one.`); };

    // Lô đã duyệt gộp: cửa sổ đích phải còn là ứng dụng lúc duyệt (D-F3).
    if (o.baseline && needsFocus) {
      const now = exeOf(focus);
      if (o.baseline.exe === null) o.baseline.exe = now || null;
      else if (now && now !== o.baseline.exe) return changed(o.baseline.exe, now);
    }

    // Có gì dưới điểm sắp nhấp: nâng mức hỏi khi là nút gửi/xóa/trả tiền hoặc cửa sổ bảo mật, và nói tên nút thay cho toạ độ.
    if (a.risk.risk !== "blocked") {
      try { target = await readTarget(); } catch (e) { const x = e as ExecError; audit("error", false, x.code); d.current(null); return fail(x.code, x.message); }
      if (target) a = assess(focus);
      show("go"); // đã biết tên nút (và vị trí của phần tử tìm theo tên)
    }

    // Ứng dụng sẽ nhận thao tác: cửa sổ dưới điểm nhấp nếu biết, không thì cửa sổ đang nhận phím. Không biết ô nào nhận phím đã là rủi ro cao (luôn hỏi).
    const place = (): { exe: string; title: string } => target?.drop ? { exe: target.drop.exe, title: target.drop.windowTitle } : (target?.exe ? { exe: target.exe, title: target.windowTitle } : { exe: exeOf(focus), title: focus?.windowTitle ?? "" });
    const key = (): string => { const p = place(); return p.exe ? appKey(p.exe, p.title) : ""; };
    // Thẻ "ứng dụng mới" chỉ còn ở mức hỏi từng việc (giữ duyệt gộp trong đúng ứng dụng). Mức chỉ hỏi việc cao không hỏi, kể cả ứng dụng chat: chủ máy chỉ muốn
    // hỏi việc nguy hiểm. Gửi (nút Gửi, Enter trong ô chat, nút không tên, kéo tệp sang) vẫn là high:send/high:drop và thẻ nêu người nhận.
    const newApp = (): boolean => sess.level === "ask-medium" && needsFocus && a.risk.risk === "medium" && key() !== "" && !apps(sess).has(key());
    let decision = needsApproval(a.risk.risk, sess.level as SessionLevel);
    if (decision === "ask" && o.blanket && a.risk.risk === "medium") decision = "run";
    let first = decision === "run" && newApp();
    if (first) decision = "ask";
    if (decision === "block") { audit("blocked", false, a.risk.reasons[0]); return fail("blocked", `This action is blocked for safety (${a.risk.reasons[0] ?? "blocked"}) and cannot be approved. Choose another way or ask the user to do it themselves.`); }

    if (a.risk.reasons.includes("high:send") && editsBeforeSend(action)) {
      audit("blocked", false, "unsupported"); d.current(null);
      return fail("unsupported", "One key call must not both edit the field (paste, delete, type) and press the key that sends it, because the user could not see what would be sent. Nothing was done. Make the edit first, then press the sending key in a separate call.");
    }
    const exact = (): boolean => a.risk.reasons.some((x) => EXACT.has(x));
    const intentNow = (): "high:send" | "high:delete" | undefined => a.risk.reasons.find((x): x is "high:send" | "high:delete" => x === "high:send" || x === "high:delete");
    const readOutgoing = async (): Promise<string | null> => { const i = intentNow(); return i && !a.hide ? await d.executor.outgoing?.(i, target?.hwnd ?? focus?.hwnd).catch(() => null) ?? null : null; };
    let approvedScene: Scene | null = null;

    // 4. Hỏi người dùng. Sau khi duyệt, đọc lại ô focus: đích đổi sang ứng dụng khác hoặc rủi ro tăng thì hỏi LẠI một lần (F13); đổi nữa thì từ chối.
    let how: "auto" | "approved" = o.blanket && a.risk.risk === "medium" ? "approved" : "auto";
    let reasked = false;
    // Không bao giờ hiện thẻ trong lúc nút chuột đang bị giữ: cú bấm của người dùng lên thẻ sẽ thả thứ đang kéo xuống đó.
    if (decision === "ask" && holding) {
      holding = false; await d.executor.release?.().catch(() => { /* helper đã chết */ });
      audit("blocked", false, "button-held"); d.current(null);
      return fail("blocked", `This step needs the user's approval, but the mouse button was being held, so the button was released where it was and the step was NOT performed. ${HOLD_ALT} Take a screenshot first.`);
    }
    if (decision === "ask" && action.type === "mouse_button" && action.down) { audit("blocked", false, "unsupported"); d.current(null); return fail("unsupported", HOLD_MSG); }
    while (decision === "ask") {
      d.current(a.now);
      const outgoing = await readOutgoing();
      // Gõ chữ có xuống dòng vào ô đã có nháp: cả nháp lẫn chữ mới cùng được gửi.
      const draft = typed !== null && intentNow() === "high:send" && !!outgoing;
      const intent = typed === null || draft ? intentNow() : undefined;
      const preview = typed !== null ? previewText(draft ? `${outgoing} ${typed}` : typed, a.hide, PROMPT_PREVIEW_MAX) : outgoing ? previewText(outgoing, false, PROMPT_PREVIEW_MAX) : null;
      const to = place(), seen = exact() ? sceneOf(focus, target, outgoing) : null;
      // Người nhận chỉ đọc được từ ô soạn của chính cửa sổ chứa nút gửi.
      const field = focus && isMessageField(focus) && sameHwnd(focus.hwnd ?? 0, target?.hwnd ?? 0) && (!target?.exe || target.exe.toLowerCase() === exeOf(focus)) ? previewText(focus.name ?? "", false, 120) ?? "" : "";
      show("wait"); // người dùng thấy mình đang duyệt cho chỗ nào
      const verdict = await d.approve({ kind: "action", risk: a.risk.risk as Risk, title: a.summary, reasons: first ? ["medium:new-app"] : a.risk.reasons, preview, textLength: textLength ?? null, ...(needsFocus ? appView(to.exe, to.title) : {}), ...(intentNow() === "high:send" ? { to: field } : {}), ...(intent ? { previewOf: intent === "high:send" ? "send" as const : "delete" as const } : {}) }, o.signal);
      if (verdict === "cancelled" || o.signal?.aborted) { audit("denied", false, "cancelled"); return cancelled(); }
      if (verdict !== "allow") {
        audit(verdict === "timeout" ? "approval-timeout" : "denied", false, verdict === "timeout" ? "approval-timeout" : "denied");
        d.current(null);
        // Phiên có thể đã dừng/tạm dừng trong lúc chờ.
        return verdict === "timeout" ? fail("approval-timeout", "The user did not answer in time, so the action was NOT performed (no answer counts as a refusal). Ask the user before trying again.") : fail("denied", "The user denied this action. Do not repeat it; ask the user what to do instead.");
      }
      const again = sess.canExecute();
      if (!again.ok) { audit("paused", false, again.code); return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!); }
      how = "approved";
      await d.executor.mark().catch(() => { /* helper chết: userState báo sau */ });
      if (!needsFocus) break;
      const f2 = await readFocus(d.executor, d.sleep);
      if (f2?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing; the session was stopped. Tell the user."); }
      const was = target;
      const seenNow = inBar(sess, action, f2);
      try { target = await readTarget(); } catch (e) { const x = e as ExecError; audit("error", false, x.code); d.current(null); return fail(x.code, x.message); }
      // Nút dưới điểm nhấp đã thành nút khác trong lúc chờ duyệt (danh sách dồn lên, hộp thoại hiện ra): người dùng chưa duyệt cho nút này.
      const high = a.risk.risk === "high";
      const differs = (): boolean => !!was && (target ? was.exe !== target.exe || was.drop?.exe !== target.drop?.exe || (high && normalizeLabel(was.name) !== normalizeLabel(target.name)) : high && was.name !== "");
      if (differs()) { await d.sleep(150); target = await readTarget().catch(() => target); } // ứng dụng bận trả tên chậm một nhịp: đọc lại một lần trước khi kết luận
      const na = assess(seenNow);
      let now: Scene | null = null;
      if (seen) { const was2 = focus; focus = f2; now = sceneOf(f2, target, await readOutgoing()); focus = was2; }
      const swapped = differs() || (!!seen && !!now && !sameScene(seen, now));
      if (swapped && RANK[na.risk.risk] < RANK[a.risk.risk]) { audit("blocked", false, "focus-changed"); d.current(null); return fail("focus-changed", "What is under that point is no longer the control the user approved (the page or window changed while they were deciding), so it was NOT performed. Take a screenshot and look again."); }
      if (!swapped && sameTarget(focus, f2) && RANK[na.risk.risk] <= RANK[a.risk.risk] && (!na.hide || a.hide)) { approvedScene = now; break; }
      if (reasked) return changed(exeOf(focus) || (focus?.windowTitle ?? ""), exeOf(f2) || (f2?.windowTitle ?? ""));
      reasked = true; focus = seenNow; a = na;
      if (a.risk.risk === "blocked") { audit("blocked", false, a.risk.reasons[0]); return fail("blocked", `This action is blocked for safety (${a.risk.reasons[0] ?? "blocked"}) and cannot be approved. Choose another way or ask the user to do it themselves.`); }
      decision = needsApproval(a.risk.risk, sess.level as SessionLevel);
      first = decision === "run" && newApp();
      if (first) decision = "ask";
      if (decision === "run") break;
    }
    // Chỉ thẻ "ứng dụng mới" mới mở quyền cho cả phiên; duyệt riêng một việc rủi ro cao (một lần gửi, một lần thả tệp) không kéo theo quyền gõ ở đó.
    if (how === "approved" && first) apps(sess).add(key());
    // Nhấn giữ rồi di sang ứng dụng khác là kéo thả nhưng không thể hỏi giữa chừng: nhả tại chỗ và chỉ cách khác (left_click_drag hỏi được trước khi kéo).
    if (holding && heldIn && d.executor.exeAt && (action.type === "move" || (action.type === "mouse_button" && !action.down && action.x !== null))) {
      const over = await d.executor.exeAt(action.x, action.y);
      if (over && over !== heldIn) {
        holding = false; await d.executor.release?.().catch(() => { /* helper đã chết */ });
        audit("blocked", false, "button-held"); d.current(null);
        return fail("blocked", `The mouse button was being held in ${heldIn} and this step would carry the drag into ${over}, which needs the user's approval first. The button was released where it was and the step was NOT performed. Use left_click_drag for drags between applications. Take a screenshot first.`);
      }
    }

    if (o.signal?.aborted) return cancelled();
    // 5. Tần suất. Thiếu suất chỉ chốc lát (≤ RATE_WAIT_MAX_MS) thì ĐỢI rồi xin lại (D-F6): trước đây lô đứt giữa chừng; thiếu lâu hơn thì từ chối kèm thời gian chờ.
    const cost = drawCost(action);
    let slot = d.limiter.acquire(d.now(), cost);
    if (!slot.ok && slot.retryAfterMs <= RATE_WAIT_MAX_MS) {
      d.current(a.now);
      await d.sleep(slot.retryAfterMs + 5);
      const again = sess.canExecute();
      if (!again.ok) { audit("paused", false, again.code); d.current(null); return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!); }
      if (o.signal?.aborted) return cancelled();
      slot = d.limiter.acquire(d.now(), cost);
    }
    if (!slot.ok) { audit("rate-limited", false, "rate-limited"); d.current(null); return fail("rate-limited", `Too many actions per minute. Wait about ${Math.ceil(slot.retryAfterMs / 1000)} s (retryAfterMs), then retry ONCE; if it is still limited, tell the user. This is not a refusal by the user.`, { retryAfterMs: slot.retryAfterMs }); }
    const wait = slot.at - d.now();
    if (wait > 0) await d.sleep(wait);

    // 6. Người dùng chạm máy / desktop bảo mật (chỉ trước hành động có tác dụng lên máy)
    if (MUTATING.has(action.type)) {
      let us: UserState;
      const read = async (): Promise<UserState> => { try { return await d.executor.userState(); } catch { return { user: false, secure: false }; } };
      us = await read();
      for (let waited = 0; us.maybe && !us.user && !us.secure; waited += MAYBE_STEP_MS) {
        if (waited >= MAYBE_MAX_MS) { us = { ...us, user: true }; break; }
        await d.sleep(MAYBE_STEP_MS);
        us = await read();
      }
      const still = sess.canExecute();
      if (!still.ok) { d.limiter.release(slot.at, cost); audit("paused", false, still.code); d.current(null); return fail(still.code, GONE_MSG[still.code]!); }
      if (us.secure) { d.limiter.release(slot.at, cost); d.stop("secure-desktop"); audit("blocked", false, "secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing; the session was stopped. Tell the user."); }
      if (us.user) { holding = false; d.limiter.release(slot.at, cost); audit("paused", false, "user-input"); d.userInput("user-input"); d.current(null); return fail("paused", PAUSE_MSG); }
    }

    // Kiểm lần cuối cho việc khó rút lại: từ lúc duyệt tới đây còn đợi tần suất và người dùng rảnh tay, cuộc trò chuyện vẫn có thể đổi.
    if (approvedScene) {
      const f3 = await readFocus(d.executor, d.sleep);
      try { target = await readTarget(); } catch { target = null; }
      if (f3?.secureDesktop || !sameTarget(focus, f3) || !sameScene(approvedScene, sceneOf(f3, target, await readOutgoing()))) { d.limiter.release(slot.at, cost); return changed(focus?.windowTitle ?? "", f3?.windowTitle ?? ""); }
    }

    // 7. Thực thi
    if (o.signal?.aborted) { d.limiter.release(slot.at, cost); return cancelled(); }
    d.current(a.now);
    show("act");
    d.accepted();
    try {
      const out = await d.executor.execute(action, o.image && !o.signal ? undefined : { ...(o.image ? {} : { image: false }), ...(o.signal ? { signal: o.signal } : {}) });
      audit(how, true);
      noteBar(sess, action, focus);
      if (action.type === "mouse_button") { holding = action.down; heldIn = action.down ? target?.exe || exeOf(focus) : ""; } else if (action.type === "click" || action.type === "drag" || action.type === "draw") holding = false;
      return { ok: true, text: out.text, ...(out.image ? { image: out.image } : {}) };
    } catch (e) {
      const code: CuErrorCode = e instanceof ExecError ? e.code : "failed";
      const msg = e instanceof ExecError ? e.message : `The action failed: ${sanitizeLine((e as Error)?.message ?? String(e), 160)}`;
      audit(code === "paused" ? "paused" : "error", false, code);
      holding = false;
      // Người dùng giành chuột giữa một việc dài (bản vẽ): tạm dừng cả phiên như khi phát hiện trước hành động.
      if (code === "paused") { d.userInput("user-input"); return fail("paused", `${msg} ${PAUSE_MSG}`); }
      // Từ chối vì kẹt vòng lặp: chưa gửi gì cho máy → trả lại suất tần suất và bước (D-F8).
      if (code === "stuck") { d.limiter.release(slot.at, cost); d.refund?.(); }
      if (code === "secure-desktop") d.stop("secure-desktop");
      return fail(code, msg);
    } finally {
      d.current(null);
    }
  }

  /**
   * LÔ hành động: nhiều bước trong một lời gọi (ít lượt model hơn, chỉ MỘT ảnh cuối). An toàn không đổi: mỗi bước đi qua đủ runAction (rủi ro tính ngay trước bước đó,
   * tần suất, người dùng chạm máy, nhật ký). Ở mức ask-medium người dùng duyệt CẢ LÔ một lần khi mọi bước đều thấp/vừa (thẻ liệt kê đủ các bước); có bước cao
   * thì bước đó hỏi riêng như thường, có bước bị chặn thì cả lô bị từ chối TRƯỚC khi chạy bất cứ gì.
   */
  async function runBatch(sess: CuSession, steps: CuAction[], base: () => Pick<CuAuditRecord, "ts" | "sid" | "seq">, signal?: AbortSignal): Promise<CuResult> {
    const lang = d.lang();
    let blanket = new Set<number>();
    let baseline: Baseline | undefined;
    if (steps.some((st) => st.type === "type_text" || st.type === "key" || st.type === "click" || st.type === "mouse_button" || st.type === "drag" || st.type === "draw")) {
      let focus = await readFocus(d.executor, d.sleep);
      if (focus?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing. Computer control cannot and must not operate it; the session was stopped. Tell the user."); }
      const risks = steps.map((st) => classifyAction(st, focus));
      const blocked = risks.findIndex((r) => r.risk === "blocked");
      if (blocked >= 0) {
        d.audit({ sensitive: false, ...base(), type: steps[blocked]!.type, risk: "blocked", decision: "blocked", ok: false, summary: describeAction(steps[blocked]!, { lang, hideText: true }), code: risks[blocked]!.reasons[0] });
        return fail("blocked", `Step ${blocked + 1} of the batch is blocked for safety (${risks[blocked]!.reasons[0] ?? "blocked"}); nothing was done. Choose another way or ask the user to do it themselves.`);
      }
      const anyMedium = risks.some((r) => r.risk === "medium");
      if (sess.level === "ask-medium" && anyMedium && risks.every((r) => r.risk !== "high")) {
        // Duyệt GỘP một lần, nhưng thẻ liệt kê từng bước và CHỈ các bước hiện đủ trên thẻ nằm trong duyệt này; phần còn lại hỏi riêng (D-F3).
        const hide = risks.some((r) => r.sensitive);
        const shown = steps.slice(0, BATCH_SHOWN_STEPS);
        const stepLines = shown.map((st) => describeStepLine(st, { lang, hideText: hide, textMax: BATCH_STEP_TEXT_SHOWN }));
        const moreSteps = steps.length - shown.length;
        const title = lang === "vi" ? `Làm ${steps.length} thao tác liền` : `Do ${steps.length} actions in a row`;
        const summary = sanitizeLine(describeAction({ type: "batch", steps }, { lang, hideText: hide }), 400);
        const spot = steps.findIndex((st) => pointerVerb(st) !== null);
        const covered = new Set<number>();
        shown.forEach((st, i) => { if (st.type !== "type_text" || Array.from(st.text).length <= BATCH_STEP_TEXT_SHOWN) covered.add(i); });
        for (let round = 0; ; round++) {
          d.current(title);
          // Thẻ duyệt cả lô: khoanh bước đầu tiên có chỗ trên màn hình, kèm số bước.
          if (spot >= 0) cue("wait", { action: steps[spot]!, name: "", step: { i: spot + 1, n: steps.length } });
          const verdict = await d.approve({ kind: "action", risk: "medium", title, reasons: ["medium"], preview: null, textLength: null, steps: stepLines, moreSteps, ...appView(exeOf(focus), focus?.windowTitle ?? "") }, signal);
          if (verdict !== "allow") cue("rest");
          d.current(null);
          if (verdict === "cancelled" || signal?.aborted) { d.audit({ sensitive: false, ...base(), type: "batch", risk: "medium", decision: "denied", ok: false, summary, code: "cancelled" }); return fail("cancelled", CANCELLED_MSG); }
          if (verdict !== "allow") {
            d.audit({ sensitive: false, ...base(), type: "batch", risk: "medium", decision: verdict === "timeout" ? "approval-timeout" : "denied", ok: false, summary, code: verdict === "timeout" ? "approval-timeout" : "denied" });
            return verdict === "timeout" ? fail("approval-timeout", "The user did not answer in time, so NOTHING was done (no answer counts as a refusal). Ask the user before trying again.") : fail("denied", "The user denied this batch of actions; nothing was done. Do not repeat it; ask the user what to do instead.");
          }
          const again = sess.canExecute();
          if (!again.ok) return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!);
          await d.executor.mark().catch(() => { /* helper chết */ });
          // F13: đọc lại cửa sổ đích sau khi duyệt; đổi sang ứng dụng khác thì hỏi lại một lần.
          const f2 = await readFocus(d.executor, d.sleep);
          if (f2?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing; the session was stopped. Tell the user."); }
          if (!sameTarget(focus, f2)) {
            if (round >= 1) { d.audit({ sensitive: false, ...base(), type: "batch", risk: "medium", decision: "blocked", ok: false, summary, code: "focus-changed" }); return fail("focus-changed", "The foreground window keeps changing, so the batch was NOT performed. Take a screenshot, check which window is in front, and try again only if it is the right one."); }
            focus = f2;
            continue;
          }
          baseline = { exe: exeOf(f2) || null };
          if (baseline.exe) apps(sess).add(appKey(baseline.exe, f2?.windowTitle ?? "")); // thẻ vừa duyệt đã nêu ứng dụng này
          break;
        }
        blanket = covered;
      }
    }
    const lines: string[] = [];
    for (let i = 0; i < steps.length; i++) {
      if (signal?.aborted) return fail("cancelled", i === 0 ? CANCELLED_MSG : `${CANCELLED_MSG} Steps 1-${i} were done.`);
      const gate = i === 0 ? null : sessionGate(d.session(), "batch", base);
      if (gate) return gate.ok ? gate : fail(gate.code, `Batch stopped before step ${i + 1} of ${steps.length}: ${gate.message} Steps 1-${i} were done.`);
      const r = await runAction(sess, steps[i]!, { image: i === steps.length - 1, blanket: blanket.has(i), step: { i: i + 1, n: steps.length }, ...(baseline ? { baseline } : {}), ...(signal ? { signal } : {}) });
      if (!r.ok) return fail(r.code, `Batch stopped at step ${i + 1} of ${steps.length} (${describeAction(steps[i]!, { lang: "en", hideText: true })}): ${r.message} Steps 1-${i} were done, so the screen state is uncertain: take a screenshot before continuing.`, r.retryAfterMs ? { retryAfterMs: r.retryAfterMs } : {});
      lines.push(`${i + 1}. ${r.text.replace(/ The screenshot below shows the result \(\d+x\d+\)\./, "")}`);
      if (i === steps.length - 1) return { ok: true, text: `Batch of ${steps.length} actions done.\n${lines.join("\n")}`, ...(r.image ? { image: r.image } : {}) };
    }
    return fail("failed", "Empty batch.");
  }

  /** D-F9: đếm bước/ảnh của MỘT đơn (phiên mở mãi nên đơn kế đếm lại: `newBudget`) và gắn dòng ngân sách vào kết quả. Bị từ chối vì kẹt/hủy/không phiên thì không tốn bước. */
  let used: { sid: string; steps: number; images: number } | null = null;
  function withBudget(tool: unknown, args: unknown, res: CuResult): CuResult {
    const limits = d.budget?.();
    const sess = d.session();
    if (!limits || !sess) return res;
    if (!used || used.sid !== sess.id) used = { sid: sess.id, steps: 0, images: 0 };
    const free = !res.ok && (res.code === "stuck" || res.code === "cancelled" || res.code === "no-session");
    if (!free) used.steps += stepCost(tool, args);
    if (res.ok && res.image) used.images++;
    const line = budgetStatus({ steps: used.steps, images: used.images }, limits).line;
    return res.ok ? { ...res, text: `${res.text}\n${line}` } : { ...res, message: `${res.message} ${line}` };
  }

  async function run(tool: unknown, rawArgs: unknown, signal?: AbortSignal): Promise<CuResult> {
    if (signal?.aborted) return fail("cancelled", CANCELLED_MSG);
    const sess = d.session();
    const base = (): Pick<CuAuditRecord, "ts" | "sid" | "seq"> => ({ ts: d.now(), sid: (sess?.id ?? "-").slice(0, 8), seq: ++seq });

    // 1. Phiên. Đang tạm dừng: GIỮ lời gọi tới khi người dùng ngừng tay, để trợ lý làm tiếp được (trả lỗi ngay thì model kết thúc việc).
    let afterPause = false;
    if (sess && d.resumed && !sess.canExecute().ok && sess.state === "paused") {
      const v = await d.resumed(signal);
      // "ended" mà phiên vẫn mở và hết tạm dừng = việc đã giao lời gọi này đã xong (phiên nghỉ): không được chạy nó nữa.
      if (signal?.aborted || (v === "ended" && sess.canExecute().ok)) return fail("cancelled", CANCELLED_MSG);
      afterPause = v === "resumed";
    }
    if (afterPause) holding = false; // lúc tạm dừng mọi nút đã được nhả
    const gone = sessionGate(sess, String(tool).slice(0, 30), base);
    if (gone || !sess) return gone ?? fail("no-session", GONE_MSG["no-session"]!);

    // 2. Đầu vào
    const parsed = parseToolCall(tool, rawArgs);
    if (!parsed.ok) { d.audit({ sensitive: false, ...base(), type: "session", risk: "low", decision: "invalid", ok: false, summary: `${sanitizeLine(String(tool), 30)}: ${parsed.message}`, code: "invalid" }); return fail("invalid", parsed.message); }
    if (afterPause && !READ_ONLY.has(parsed.action.type)) {
      d.audit({ sensitive: false, ...base(), type: parsed.action.type, risk: "low", decision: "paused", ok: false, summary: describeAction(parsed.action, { lang: d.lang(), hideText: true }), code: "resumed" });
      return fail("resumed", RESUMED_MSG);
    }
    const res = parsed.action.type === "batch" ? await runBatch(sess, parsed.action.steps, base, signal) : await runAction(sess, parsed.action, { image: true, blanket: false, ...(signal ? { signal } : {}) });
    // Người dùng giành máy giữa chừng: đợi họ ngừng tay rồi mới trả lời, cùng lý do như trên.
    if (res.ok || res.code !== "paused" || !d.resumed) return res;
    const v = await d.resumed(signal);
    if (signal?.aborted) return fail("cancelled", CANCELLED_MSG);
    if (v === "resumed") return fail("resumed", res.message.replace(PAUSE_MSG, RESUMED_MSG));
    const end = sess.canExecute();
    return end.ok || end.code === "no-session" || end.code === "paused" ? fail("stopped", res.message.replace(PAUSE_MSG, GONE_MSG.stopped!)) : fail(end.code, res.message.replace(PAUSE_MSG, GONE_MSG[end.code]!));
  }

  return {
    info() { const i = d.executor.info?.(); return i ? { display: { width: i.width, height: i.height } } : null; },
    busy: () => active > 0,
    newBudget() { used = null; },
    handle(tool, args, signal) {
      active++;
      const go = () => run(tool, args, signal).then((res) => withBudget(tool, args, res));
      const p = tail.then(go, go);
      tail = p.catch(() => undefined);
      return p.catch((e) => fail("failed", `Internal error: ${sanitizeLine((e as Error)?.message ?? String(e), 160)}`)).finally(() => { active--; });
    },
  };
}
