/**
 * NGƯỜI GÁC: điểm DUY NHẤT mọi hành động của trợ lý đi qua.
 *   phiên đang chạy? → kiểm tra đầu vào → rủi ro (theo ô đang focus) → (mức Hỏi: thẻ duyệt, hết giờ = TỪ CHỐI) → giới hạn tần suất →
 *   người dùng đang chạm máy? / desktop bảo mật? → thực thi → nhật ký.
 * Hành động chạy TUẦN TỰ (hàng đợi một chỗ). Mọi phụ thuộc (phiên, thực thi, thẻ duyệt, nhật ký, đồng hồ) được truyền vào để kiểm được không cần Electron.
 */
import type { CuAction, CuAuditRecord, CuErrorCode, CuImage, CuPromptView, CuResult, FocusInfo, PauseReason, Risk, SessionLevel, StopReason } from "../../core/cu";
import { classifyAction, describeAction, needsApproval, parseToolCall, previewText, RATE_WAIT_MAX_MS, RateLimiter, sanitizeLine, type CuSession, type Lang } from "../../core/cu";

export type ExecOutcome = { text: string; image?: CuImage };

export class ExecError extends Error {
  constructor(readonly code: CuErrorCode, message: string) { super(message); }
}

export interface UserState { user: boolean; secure: boolean }

/** `image: false` = bước giữa của một lô (batch): đợi màn hình ổn định nhưng không mã hoá/trả ảnh. */
export interface ExecOpts { image?: boolean }

export interface CuExecutor {
  /** Chạy một hành động ĐÃ được duyệt. Ném ExecError cho lỗi đã biết. */
  execute(a: CuAction, o?: ExecOpts): Promise<ExecOutcome>;
  /**
   * Ô đang focus + cửa sổ trước nhất (để phân loại rủi ro). Không đọc được/quá hạn → `{ unknown: true, … }` (KHÔNG phải "an toàn": người gác coi gõ/phím/nhấp là rủi ro cao).
   * null = không có thông tin đặc biệt (chỉ giả lập). Phải có hạn chót ngắn.
   */
  focusInfo(): Promise<FocusInfo | null>;
  /** Người dùng có vừa chạm chuột/bàn phím không (so với lần giả lập cuối) + desktop bảo mật. */
  userState(): Promise<UserState>;
  /** Đặt lại mốc "đầu vào cuối là của chúng ta" (sau khi người dùng bấm duyệt/tiếp tục). */
  mark(): Promise<void>;
  /** Kích thước ẢNH mà model sẽ thấy (không gian toạ độ) của màn hình chính; null nếu chưa biết. */
  info?(): { width: number; height: number } | null;
  /** Nhả nút chuột/phím còn giữ (khi phiên kết thúc). */
  release?(): Promise<void>;
}

export type Verdict = "allow" | "deny" | "timeout";

export interface GuardDeps {
  session(): CuSession | null;
  executor: CuExecutor;
  limiter: RateLimiter;
  /** Hiện thẻ duyệt, trả quyết định của người dùng; phải tự từ chối khi hết giờ/phiên dừng. */
  approve(prompt: Omit<CuPromptView, "id" | "expiresAt">): Promise<Verdict>;
  audit(rec: CuAuditRecord): void;
  now(): number;
  sleep(ms: number): Promise<void>;
  lang(): Lang;
  /** Mô tả hành động đang làm (overlay). */
  current(text: string | null): void;
  /** Người dùng chạm máy: người điều khiển phiên tạm dừng + hỏi Tiếp tục/Dừng. */
  userInput(reason: PauseReason): void;
  /** Dừng cả phiên (desktop bảo mật…). */
  stop(reason: StopReason): void;
  /** Sau mỗi hành động được nhận (đếm, chuyển armed → running, thông báo UI). */
  accepted(): void;
}

export interface Guard {
  handle(tool: unknown, args: unknown): Promise<CuResult>;
  /** Thông tin cho máy chủ MCP lúc liệt kê công cụ: kích thước ảnh model sẽ thấy. */
  info(): { display: { width: number; height: number } } | null;
  /** Đang có hành động nào được xử lý (đang chạy hoặc xếp hàng) không: bên dò (poll) không được coi helper bận lệnh dài hợp lệ là "chết". */
  busy(): boolean;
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

const MUTATING = new Set(["move", "click", "mouse_button", "drag", "scroll", "type_text", "key", "hold_key", "open_app", "focus_window"]);
const PAUSE_MSG = "The user touched the mouse or keyboard, so the session is paused until they choose Continue or Stop. Do not retry; tell the user you are waiting for them.";
const GONE_MSG: Record<string, string> = {
  "no-session": "No computer-control session is active. The user has to start one in Agent Island. Do not retry.",
  stopped: "The computer-control session was stopped by the user or by a safety rule. Do not retry; tell the user.",
  expired: "The computer-control session has expired. Do not retry; tell the user (they can start a new session).",
  paused: PAUSE_MSG,
};

export function createGuard(d: GuardDeps): Guard {
  let tail: Promise<unknown> = Promise.resolve();
  let seq = 0;
  let active = 0;

  /** Cổng phiên: null nếu được chạy tiếp, ngược lại là kết quả lỗi. */
  function sessionGate(sess: CuSession | null, label: string, base: () => Pick<CuAuditRecord, "ts" | "sid" | "seq">): CuResult | null {
    if (!sess) return fail("no-session", GONE_MSG["no-session"]!);
    const gate = sess.canExecute(d.now());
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
  async function runAction(sess: CuSession, action: CuAction, o: { image: boolean; blanket: boolean }): Promise<CuResult> {
    const base = (): Pick<CuAuditRecord, "ts" | "sid" | "seq"> => ({ ts: d.now(), sid: (sess.id ?? "-").slice(0, 8), seq: ++seq });
    const log = (r: Partial<CuAuditRecord> & Pick<CuAuditRecord, "type" | "risk" | "decision" | "ok" | "summary">) => d.audit({ sensitive: false, ...base(), ...r });
    const lang = d.lang();

    // 3. Rủi ro (cần biết ô đang focus khi gõ/nhấn phím/nhấp)
    const needsFocus = action.type === "type_text" || action.type === "key" || action.type === "hold_key" || action.type === "click" || action.type === "mouse_button" || action.type === "drag";
    let focus: FocusInfo | null = null;
    if (needsFocus) focus = await readFocus(d.executor, d.sleep);
    if (focus?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing. Computer control cannot and must not operate it; the session was stopped. Tell the user."); }
    const risk = classifyAction(action, focus);
    const hide = risk.sensitive;
    const summary = describeAction(action, { lang, hideText: hide });
    const textLength = action.type === "type_text" ? Array.from(action.text).length : undefined;
    const audit = (decision: CuAuditRecord["decision"], ok: boolean, code?: string) => log({ type: action.type, risk: risk.risk, decision, ok, summary, sensitive: hide, ...(textLength !== undefined ? { textLength } : {}), ...(code ? { code } : {}) });

    let decision = needsApproval(risk.risk, sess.level as SessionLevel);
    if (decision === "ask" && o.blanket && risk.risk === "medium") decision = "run";
    if (decision === "block") { audit("blocked", false, risk.reasons[0]); return fail("blocked", `This action is blocked for safety (${risk.reasons[0] ?? "blocked"}) and cannot be approved. Choose another way or ask the user to do it themselves.`); }

    // 4. Hỏi người dùng
    let how: "auto" | "approved" = o.blanket && risk.risk === "medium" ? "approved" : "auto";
    if (decision === "ask") {
      d.current(summary);
      const verdict = await d.approve({ kind: "action", risk: risk.risk as Risk, title: summary, reasons: risk.reasons, preview: action.type === "type_text" ? previewText(action.text, hide) : null, textLength: textLength ?? null });
      if (verdict !== "allow") {
        audit(verdict === "timeout" ? "approval-timeout" : "denied", false, verdict === "timeout" ? "approval-timeout" : "denied");
        d.current(null);
        // Phiên có thể đã dừng/tạm dừng trong lúc chờ.
        return verdict === "timeout" ? fail("approval-timeout", "The user did not answer in time, so the action was NOT performed (no answer counts as a refusal). Ask the user before trying again.") : fail("denied", "The user denied this action. Do not repeat it; ask the user what to do instead.");
      }
      const again = sess.canExecute(d.now());
      if (!again.ok) { audit("paused", false, again.code); return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!); }
      how = "approved";
      await d.executor.mark().catch(() => { /* helper chết: userState báo sau */ });
    }

    // 5. Tần suất. Thiếu suất chỉ chốc lát (≤ RATE_WAIT_MAX_MS) thì ĐỢI rồi xin lại (D-F6): trước đây lô đứt giữa chừng; thiếu lâu hơn thì từ chối kèm thời gian chờ.
    let slot = d.limiter.acquire(d.now());
    if (!slot.ok && slot.retryAfterMs <= RATE_WAIT_MAX_MS) {
      d.current(summary);
      await d.sleep(slot.retryAfterMs + 5);
      const again = sess.canExecute(d.now());
      if (!again.ok) { audit("paused", false, again.code); d.current(null); return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!); }
      slot = d.limiter.acquire(d.now());
    }
    if (!slot.ok) { audit("rate-limited", false, "rate-limited"); d.current(null); return fail("rate-limited", `Too many actions per minute. Wait about ${Math.ceil(slot.retryAfterMs / 1000)} s (retryAfterMs), then retry ONCE; if it is still limited, tell the user. This is not a refusal by the user.`, { retryAfterMs: slot.retryAfterMs }); }
    const wait = slot.at - d.now();
    if (wait > 0) await d.sleep(wait);

    // 6. Người dùng chạm máy / desktop bảo mật (chỉ trước hành động có tác dụng lên máy)
    if (MUTATING.has(action.type)) {
      let us: UserState;
      try { us = await d.executor.userState(); } catch { us = { user: false, secure: false }; }
      if (us.secure) { d.limiter.release(slot.at); d.stop("secure-desktop"); audit("blocked", false, "secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing; the session was stopped. Tell the user."); }
      if (us.user) { d.limiter.release(slot.at); audit("paused", false, "user-input"); d.userInput("user-input"); d.current(null); return fail("paused", PAUSE_MSG); }
    }

    // 7. Thực thi
    d.current(summary);
    d.accepted();
    try {
      const out = await d.executor.execute(action, o.image ? undefined : { image: false });
      audit(how, true);
      return { ok: true, text: out.text, ...(out.image ? { image: out.image } : {}) };
    } catch (e) {
      const code: CuErrorCode = e instanceof ExecError ? e.code : "failed";
      const msg = e instanceof ExecError ? e.message : `The action failed: ${sanitizeLine((e as Error)?.message ?? String(e), 160)}`;
      audit("error", false, code);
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
  async function runBatch(sess: CuSession, steps: CuAction[], base: () => Pick<CuAuditRecord, "ts" | "sid" | "seq">): Promise<CuResult> {
    const lang = d.lang();
    let blanket = false;
    if (steps.some((st) => st.type === "type_text" || st.type === "key" || st.type === "click" || st.type === "drag")) {
      const focus = await readFocus(d.executor, d.sleep);
      if (focus?.secureDesktop) { d.stop("secure-desktop"); return fail("secure-desktop", "A secure desktop (UAC / lock screen) is showing. Computer control cannot and must not operate it; the session was stopped. Tell the user."); }
      const risks = steps.map((st) => classifyAction(st, focus));
      const blocked = risks.findIndex((r) => r.risk === "blocked");
      if (blocked >= 0) {
        d.audit({ sensitive: false, ...base(), type: steps[blocked]!.type, risk: "blocked", decision: "blocked", ok: false, summary: describeAction(steps[blocked]!, { lang, hideText: true }), code: risks[blocked]!.reasons[0] });
        return fail("blocked", `Step ${blocked + 1} of the batch is blocked for safety (${risks[blocked]!.reasons[0] ?? "blocked"}); nothing was done. Choose another way or ask the user to do it themselves.`);
      }
      const anyMedium = risks.some((r) => r.risk === "medium");
      if (sess.level === "ask-medium" && anyMedium && risks.every((r) => r.risk !== "high")) {
        const title = sanitizeLine(describeAction({ type: "batch", steps }, { lang, hideText: risks.some((r) => r.sensitive) }), 220);
        d.current(title);
        const verdict = await d.approve({ kind: "action", risk: "medium", title, reasons: ["medium"], preview: null, textLength: null });
        d.current(null);
        if (verdict !== "allow") {
          d.audit({ sensitive: false, ...base(), type: "batch", risk: "medium", decision: verdict === "timeout" ? "approval-timeout" : "denied", ok: false, summary: title, code: verdict === "timeout" ? "approval-timeout" : "denied" });
          return verdict === "timeout" ? fail("approval-timeout", "The user did not answer in time, so NOTHING was done (no answer counts as a refusal). Ask the user before trying again.") : fail("denied", "The user denied this batch of actions; nothing was done. Do not repeat it; ask the user what to do instead.");
        }
        const again = sess.canExecute(d.now());
        if (!again.ok) return fail(again.code === "no-session" ? "no-session" : again.code, GONE_MSG[again.code]!);
        await d.executor.mark().catch(() => { /* helper chết */ });
        blanket = true;
      }
    }
    const lines: string[] = [];
    for (let i = 0; i < steps.length; i++) {
      const gate = i === 0 ? null : sessionGate(d.session(), "batch", base);
      if (gate) return gate.ok ? gate : fail(gate.code, `Batch stopped before step ${i + 1} of ${steps.length}: ${gate.message} Steps 1-${i} were done.`);
      const r = await runAction(sess, steps[i]!, { image: i === steps.length - 1, blanket });
      if (!r.ok) return fail(r.code, `Batch stopped at step ${i + 1} of ${steps.length} (${describeAction(steps[i]!, { lang: "en", hideText: true })}): ${r.message} Steps 1-${i} were done, so the screen state is uncertain: take a screenshot before continuing.`, r.retryAfterMs ? { retryAfterMs: r.retryAfterMs } : {});
      lines.push(`${i + 1}. ${r.text.replace(/ The screenshot below shows the result \(\d+x\d+\)\./, "")}`);
      if (i === steps.length - 1) return { ok: true, text: `Batch of ${steps.length} actions done.\n${lines.join("\n")}`, ...(r.image ? { image: r.image } : {}) };
    }
    return fail("failed", "Empty batch.");
  }

  async function run(tool: unknown, rawArgs: unknown): Promise<CuResult> {
    const sess = d.session();
    const base = (): Pick<CuAuditRecord, "ts" | "sid" | "seq"> => ({ ts: d.now(), sid: (sess?.id ?? "-").slice(0, 8), seq: ++seq });

    // 1. Phiên
    const gone = sessionGate(sess, String(tool).slice(0, 30), base);
    if (gone || !sess) return gone ?? fail("no-session", GONE_MSG["no-session"]!);

    // 2. Đầu vào
    const parsed = parseToolCall(tool, rawArgs);
    if (!parsed.ok) { d.audit({ sensitive: false, ...base(), type: "session", risk: "low", decision: "invalid", ok: false, summary: `${sanitizeLine(String(tool), 30)}: ${parsed.message}`, code: "invalid" }); return fail("invalid", parsed.message); }
    if (parsed.action.type === "batch") return runBatch(sess, parsed.action.steps, base);
    return runAction(sess, parsed.action, { image: true, blanket: false });
  }

  return {
    info() { const i = d.executor.info?.(); return i ? { display: { width: i.width, height: i.height } } : null; },
    busy: () => active > 0,
    handle(tool, args) {
      active++;
      const p = tail.then(() => run(tool, args), () => run(tool, args));
      tail = p.catch(() => undefined);
      return p.catch((e) => fail("failed", `Internal error: ${sanitizeLine((e as Error)?.message ?? String(e), 160)}`)).finally(() => { active--; });
    },
  };
}
