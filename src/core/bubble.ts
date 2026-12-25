/**
 * Bóng nói nhỏ luôn hiện (cài đặt `features.orbchat.persist`): LÕI THUẦN (không DOM/electron/đồng hồ).
 */
import type { CuControlPhase } from "./cu/types";
import { waitingBackground } from "./agent-roster";
import type { PermissionView, Session } from "./types";
import { judgeApproval, permAsk } from "./voice-approval";

export function bubbleOn(s: { loaded: boolean; persist: boolean; assistant: boolean; /** Người dùng đang mở island. */ away: boolean; /** Island thông minh đang ẩn hẳn. */ hidden: boolean; /** Cửa sổ không thu được về cỡ bóng: giữ viên thuốc, kẻo không còn gì trên màn hình. */ failed?: boolean }): boolean {
  return s.loaded && s.persist && s.assistant && !s.away && !s.hidden && !s.failed;
}

/**
 * Trang mở ra khi bung island từ bóng nhỏ (bóng ép `view` về Trợ lý để giữ mic). Trợ lý đang nói chuyện hay còn câu chưa xem: Trợ lý.
 * Còn lại như viên thuốc: tab đang xem trước khi thu về bóng nếu còn trong ân hạn, quá hạn thì trang chủ.
 */
export function reopenView(last: { view: string; at: number } | null, now: number, graceMs: number, talking: boolean): string {
  if (talking) return "assistant";
  return last && now - last.at < graceMs ? last.view : "home";
}

export type BubblePhaseName = "idle" | "opening" | "listening" | "open" | "thinking" | "speaking" | "working" | "controlling" | "paused" | "error";

export interface BubbleSignals {
  control: CuControlPhase;
  /** Trạng thái mic thật của trợ lý. */
  mic: "idle" | "opening" | "listening" | "transcribing";
  /** Đang trò chuyện liên tục (mic sẽ tự mở lại). */
  live: boolean;
  busy: boolean;
  speaking: boolean;
  /** Có việc đã giao đang chạy. */
  task: boolean;
  failed: boolean;
}

/** Mic đang thu luôn phải thấy được; rồi tới điều khiển máy, lỗi, giọng đọc, đang nghĩ, mic liên tục, việc đang chạy. */
export function bubblePhase(s: BubbleSignals): BubblePhaseName {
  if (s.mic === "listening") return "listening";
  if (s.mic === "opening") return "opening";
  if (s.control === "paused") return "paused";
  if (s.control === "working") return s.speaking ? "speaking" : "controlling";
  if (s.failed) return "error";
  if (s.speaking) return "speaking";
  if (s.mic === "transcribing" || s.busy) return "thinking";
  if (s.live) return "open";
  return s.task ? "working" : "idle";
}

/**
 * Chữ gõ vào bóng nhỏ trả lời thẻ quyền đang hiện: cùng bậc an toàn như trả lời bằng giọng (thẻ nguy hiểm, chạm bí mật: chỉ bấm nút),
 * thẻ bị cắt hoặc có câu hỏi thì không duyệt bằng chữ. null = không phải câu trả lời, gửi đi như tin nhắn thường.
 */
export function typedDecision(text: string, perm: Partial<Pick<PermissionView, "id" | "tool" | "target" | "danger" | "truncated" | "questions">> | undefined): "allow" | "deny" | null {
  if (!perm) return null;
  const ask = permAsk([{ permId: perm.id ?? 0, tool: perm.tool ?? "", summary: perm.target ?? "", danger: !!perm.danger }]);
  if (!ask) return null;
  const j = judgeApproval(text, ask, { askId: ask.id, startedAt: Number.MAX_SAFE_INTEGER, bargeIn: false, overlapTts: false, ttsEndedAt: 0 }, { shownAt: 0, lowTrust: false });
  if (j.kind === "deny") return "deny";
  return j.kind === "allow" && !perm.truncated && !perm.questions?.length ? "allow" : null;
}

/**
 * Viên thuốc không còn thì bóng nhỏ phải tự báo: phiên nào VỪA chuyển sang xong hoặc cần bạn. `seen` undefined = lần đầu (không báo lại
 * chuyện cũ). Phiên đã ẩn và phiên còn đợi việc nền thì chưa tính là xong.
 */
export function sessionNews(seen: ReadonlyMap<string, string> | undefined, sessions: readonly Pick<Session, "id" | "state" | "background" | "hidden" | "title" | "projectName">[], vi: boolean): { seen: Map<string, string>; news: string | null } {
  const next = new Map<string, string>();
  let news: string | null = null;
  for (const s of sessions) {
    const state = s.state === "done" && waitingBackground(s) ? "running" : s.state;
    next.set(s.id, state);
    const was = seen?.get(s.id);
    if (was === undefined || was === state || s.hidden || (state !== "done" && state !== "waiting")) continue;
    news = `${s.title || s.projectName}: ${state === "done" ? (vi ? "đã xong" : "done") : vi ? "cần bạn" : "needs you"}`;
  }
  return { seen: next, news };
}
