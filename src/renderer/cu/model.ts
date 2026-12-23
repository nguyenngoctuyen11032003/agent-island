// Hàm THUẦN của giao diện "Điều khiển máy" (gói h-cu): định dạng, ánh xạ mã → khóa i18n, chọn chế độ hiển thị overlay.
// Không import react/electron: test trực tiếp ở tests/cu-ui/model.test.ts.
import type { CuAuditRecord, CuPromptView, CuSessionView, CuStatusView, Risk, SessionLevel, StopReason } from "../../core/cu/types";

/** Nút Cho phép chỉ bật sau khoảng này kể từ lúc thẻ duyệt mới xuất hiện (chống bấm nhầm / bấm trượt). */
export const APPROVE_DELAY_MS = 700;

/** Thay {n}/{t}/{s}… trong chuỗi i18n. */
export function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** mm:ss (hoặc h:mm:ss khi từ 1 giờ), làm tròn LÊN theo giây để không hiện 0:00 khi còn mili giây. */
export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** Còn lại tính theo đồng hồ cục bộ (đếm ngược mượt giữa hai lần main gửi trạng thái). */
export function remainingOf(session: Pick<CuSessionView, "expiresAt"> | null, now: number): number {
  return session ? Math.max(0, session.expiresAt - now) : 0;
}

const norm = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "_");
export const stopKey = (r: StopReason): string => `cu.stop_${norm(r)}`;
export const startFailKey = (reason: string | undefined): string => {
  const k = reason ? norm(reason) : "";
  return KNOWN_START_FAIL.has(k) ? `cu.startFail_${k}` : "cu.startFail_unknown";
};
const KNOWN_START_FAIL = new Set(["disabled", "unsupported", "already_running", "hotkey_unavailable", "helper_failed", "secure_desktop", "invalid"]);

const ACT = new Set(["screenshot", "move", "click", "drag", "draw", "scroll", "type_text", "key", "open_app", "list_windows", "focus_window", "wait", "ui_elements", "clipboard", "wait_for", "ui_invoke", "ui_set_value", "read_text", "session"]);
export const actionKey = (type: string): string => `cu.act_${ACT.has(type) ? type : "session"}`;
const DEC = new Set(["auto", "approved", "denied", "approval_timeout", "blocked", "error", "rate_limited", "invalid", "paused", "session"]);
export const decisionKey = (d: CuAuditRecord["decision"] | string): string => { const k = norm(d); return DEC.has(k) ? `cu.dec_${k}` : "cu.dec_session"; };
export const riskKey = (r: Risk | string): string => (r === "low" || r === "medium" || r === "high" || r === "blocked" ? `cu.risk_${r}` : "cu.risk_low");
export const riskTone = (r: Risk | string): "success" | "warning" | "danger" => (r === "low" ? "success" : r === "medium" ? "warning" : "danger");

/** Mã lý do hỏi ("medium", "high:hotkey", "high:shell"…) → khóa; mã lạ rơi về câu chung theo nhóm (high → reason_high). */
export function reasonKey(code: string): string {
  const parts = String(code).toLowerCase().split(":");
  const last = norm(parts[parts.length - 1] ?? "");
  const known: Record<string, string> = {
    medium: "reason_medium", high: "reason_high", send: "reason_send", delete: "reason_delete", purchase: "reason_purchase", hotkey: "reason_hotkey", shell: "reason_shell", password: "reason_password", focus_unknown: "reason_focus", link: "reason_link", command: "reason_command", uac: "reason_uac", security: "reason_uac",
    new_app: "reason_newapp", drop: "reason_drop", danger_text: "reason_danger", exec: "reason_exec", executable: "reason_exec", dataloss: "reason_dataloss", data_loss: "reason_dataloss",
  };
  if (known[last]) return `cu.${known[last]}`;
  return parts[0] === "high" ? "cu.reason_high" : "cu.reason_unknown";
}
/** Danh sách khóa lý do không trùng, giữ thứ tự, tối đa 3. */
export function reasonKeys(codes: readonly string[]): string[] {
  const out: string[] = [];
  for (const c of codes) { const k = reasonKey(c); if (!out.includes(k)) out.push(k); }
  // Đã có lý do cụ thể thì bỏ câu chung "high" cho gọn.
  const specific = out.filter((k) => k !== "cu.reason_high");
  return (specific.length ? specific : out).slice(0, 3);
}

// ---------------------------------------------------------------- overlay

/** Trạng thái có thể có của status do main gửi cho overlay; `prompt` ở gốc chỉ dùng cho đề xuất (kind=propose) khi chưa có phiên. */
export type CuOverlayStatus = CuStatusView & { prompt?: CuPromptView | null };
export type OverlayMode = "hidden" | "pill" | "paused" | "ask" | "propose" | "stopped";

/** Thẻ đang chờ người dùng: ưu tiên thẻ trong phiên, rồi thẻ đề xuất ở gốc. */
export function promptOf(st: CuOverlayStatus | null): CuPromptView | null {
  return st?.session?.prompt ?? st?.prompt ?? null;
}

/** Chọn dạng hiển thị. Kích thước cửa sổ gợi ý: pill 72, paused/propose 190, ask 230, stopped 72 (xem OVERLAY_HEIGHT). */
export function overlayMode(st: CuOverlayStatus | null): OverlayMode {
  if (!st) return "hidden";
  const p = promptOf(st);
  if (p?.kind === "propose") return "propose";
  const s = st.session;
  if (!s) return "hidden";
  if (s.state === "stopped") return "stopped";
  if (p?.kind === "resume" || s.state === "paused") return "paused";
  if (p?.kind === "action") return "ask";
  return "pill";
}
export const OVERLAY_WIDTH = 380;
export const OVERLAY_HEIGHT: Readonly<Record<OverlayMode, number>> = { hidden: 0, pill: 72, stopped: 72, paused: 190, propose: 190, ask: 230 };

/** Giây còn lại của thẻ duyệt (làm tròn lên, ≥ 0). */
export function promptSecondsLeft(p: Pick<CuPromptView, "expiresAt"> | null, now: number): number {
  return p ? Math.max(0, Math.ceil((p.expiresAt - now) / 1000)) : 0;
}

/** Cho phép bấm "Cho phép"? shownAt = lúc thẻ (id mới) xuất hiện. */
export function approveReady(shownAt: number | null, now: number, delay = APPROVE_DELAY_MS): boolean {
  return shownAt !== null && now - shownAt >= delay;
}

export const isLevel = (v: unknown): v is SessionLevel => v === "ask-medium" || v === "ask-high";

/** Cắt chuỗi hiển thị dài (không cắt giữa cặp thay thế UTF-16). */
export function clip(s: string, max: number): string {
  const a = Array.from(s);
  return a.length <= max ? s : `${a.slice(0, max - 1).join("")}…`;
}
