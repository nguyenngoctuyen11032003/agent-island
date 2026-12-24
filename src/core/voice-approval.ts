/**
 * TRẢ LỜI THẺ BẰNG GIỌNG NÓI (thuần, không I/O, không đồng hồ ẩn): thẻ nào đang chờ, câu vừa nghe có được tính là đồng ý/từ chối không.
 *
 * Người dùng muốn nói "đồng ý"/"thôi" thay vì bấm nút. Rủi ro chính là ĐỒNG Ý GIẢ (tiếng tivi, loa của chính trợ lý, câu nói dở dang), nên:
 *  - chỉ tính âm thanh thu SAU khi thẻ đã hiện (thêm độ trễ chống bấm nhầm) và sau khi loa của trợ lý đã im; không tính âm thanh nói chen;
 *  - câu trả lời gắn với đúng thẻ đang hiện lúc BẮT ĐẦU lượt nghe (thẻ đổi giữa chừng thì không tính);
 *  - nghe không chắc (lowTrust) không bao giờ duyệt;
 *  - thẻ nguy hiểm cần "đồng ý"/"xác nhận"/"cho phép"; gửi/xóa/trả tiền phải nói kèm loại việc ("đồng ý xóa"); thẻ mật khẩu/UAC/bảo mật chỉ bấm nút;
 *  - app không tự mở mic cho thẻ mà MỘT tiếng duyệt trơn là đủ để gây việc lớn (lệnh nguy hiểm khác, mở phiên điều khiển, giao việc): người dùng tự mở lượt nói;
 *  - "tiếp tục" chỉ trả lời thẻ tạm dừng.
 * Từ chối là hướng an toàn nên chỉ cần đúng thẻ.
 */
import { cardReply } from "./voice-intent";
import type { CuPromptView } from "./cu/types";

/** Cùng độ trễ với nút "Cho phép" của thẻ (renderer/cu/model.ts APPROVE_DELAY_MS). */
export const APPROVE_ARM_MS = 700;
/** Loa ngừng rồi còn đuôi tiếng vọng: chờ thêm ngần này mới tính lời nói. */
export const TTS_TAIL_MS = 300;
/** "Lần yêu cầu gần nhất là bằng giọng": quá ngần này thì không tự mở mic nữa. */
export const VOICE_RECENT_MS = 10 * 60_000;

/** easy: "ừ/ok" cũng được; explicit: cần động từ duyệt; strict: chỉ "đồng ý/xác nhận/cho phép"; button: không duyệt bằng giọng. */
export type ApprovalTier = "easy" | "explicit" | "strict" | "button";
export interface VoiceAsk {
  /** Định danh thẻ đang hiện; đổi thẻ là đổi id. */
  id: string;
  source: "cu" | "perm" | "chat" | "app";
  tier: ApprovalTier;
  category?: "send" | "delete" | "purchase";
  /** Thẻ "Tiếp tục điều khiển máy?" (gợi ý nói "tiếp tục"). */
  resume?: boolean;
  /** Đề xuất mở phiên điều khiển máy. */
  propose?: boolean;
}

export type Category = NonNullable<VoiceAsk["category"]>;
/**
 * Loại việc mà lời duyệt của thẻ máy phải nói kèm (null = không cần). Thả tệp sang chỗ khác là gửi; xóa vĩnh viễn, đóng mất dữ liệu, gõ lệnh phá hủy
 * là xóa: một tiếng "đồng ý" trơn (tivi, người bên cạnh) không được đủ.
 */
export const askCategory = (reasons: readonly string[]): Category | null => {
  const has = (...r: string[]): boolean => r.some((x) => reasons.includes(`high:${x}`));
  return has("send") ? "send" : has("delete") ? "delete" : has("purchase") ? "purchase" : has("drop") ? "send" : has("data-loss", "danger-text") ? "delete" : null;
};

export function cuAsk(p: Pick<CuPromptView, "id" | "kind" | "risk" | "reasons" | "preview" | "textLength">): VoiceAsk {
  const base = { id: `cu:${p.id}`, source: "cu" as const };
  if (p.kind === "resume") return { ...base, tier: "explicit", resume: true };
  if (p.kind === "propose") return { ...base, tier: "explicit", propose: true };
  // Chữ sắp gõ bị ẩn vì nhạy cảm (có độ dài mà không có xem trước) coi như mật khẩu.
  if (p.reasons.some((r) => /^high:(?:password|uac|security)$/.test(r)) || (p.preview === null && p.textLength !== null)) return { ...base, tier: "button" };
  if (p.risk === "high" || p.risk === "blocked" || p.reasons.some((r) => r.startsWith("high"))) {
    const c = askCategory(p.reasons);
    return { ...base, tier: "strict", ...(c ? { category: c } : {}) };
  }
  // Lần đầu đụng một ứng dụng chat: lớp chặn gửi nhầm, "ừ" trơn chưa đủ.
  return { ...base, tier: p.reasons.includes("medium:new-app") ? "explicit" : "easy" };
}

export interface PermItem { permId: number; tool: string; summary: string; danger: boolean }
const SECRETS = /password|passwd|mật khẩu|credential|\.ssh\b|id_rsa|id_ed25519|\.env\b|secret|token|api[_-]?key/i;
const SHELL_TOOL = /bash|powershell|shell|exec|command|terminal/i;
/** Công cụ dựng sẵn của Claude Code/Codex: mọi tên khác là công cụ ngoài (MCP, mạng…), làm được gì thì app không biết. */
const BUILTIN_TOOL = /^(?:Read|Glob|Grep|LS|Edit|MultiEdit|Write|NotebookEdit|NotebookRead|Bash|BashOutput|PowerShell|KillShell|WebFetch|WebSearch|TodoWrite|Task|Agent|TaskOutput|Monitor|EnterPlanMode|ExitPlanMode|AskUserQuestion|shell|edit|apply_patch)$/i;
/** Công cụ ngoài có dấu hiệu gửi/xóa/trả tiền (theo tên hoặc nội dung xin phép). */
const OUTWARD = /send|post|reply|forward|delete|trash|remove|share|pay|purchase|create|publish|invite|gửi|xóa|xoá|gỡ|đăng/i;
/** Động từ chuyển tiền / hủy / thực thi trong TÊN công cụ, so cả từ ("dropbox", "list_transfers" không tính). */
const RISKY_WORD = /^(?:transfer|withdraw|charge|drop|destroy|purge|wipe|erase|uninstall|revoke|merge|truncate|execute|dispatch|nhan|chuyen|rut)$/;
const risky = (tool: string): boolean => tool.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).some((w) => RISKY_WORD.test(w));

/** Thẻ quyền của chế độ làm việc. Nguy hiểm, chạm bí mật, công cụ ngoài gửi/xóa, hoặc nhiều thẻ cùng chờ: chỉ bấm nút (nói "thôi" vẫn bỏ được). */
export function permAsk(items: readonly PermItem[]): VoiceAsk | null {
  if (!items.length) return null;
  const id = `perm:${items.map((i) => i.permId).join(",")}`, only = items.length === 1 ? items[0]! : null;
  const outside = !!only && !BUILTIN_TOOL.test(only.tool);
  const tier: ApprovalTier = !only || only.danger || SECRETS.test(only.summary) || (outside && (OUTWARD.test(`${only.tool} ${only.summary}`) || risky(only.tool))) ? "button" : outside || SHELL_TOOL.test(only.tool) ? "strict" : "explicit";
  return { id, source: "perm", tier };
}

/** Loại đề xuất giao việc cho agent: thẻ còn chờ nghĩa là app chưa chắc người dùng đã bảo làm (mô hình tự nghĩ ra, hoặc nghe không rõ). */
const JOBS = new Set(["computer", "work", "agent", "steer"]);
/** Đề xuất trong cuộc trò chuyện (thẻ nào cần nói rõ do `voiceTargets` xét theo loại hành động); thẻ giao việc cần lời rõ nhất. */
export const chatAsk = (msgId: string, indices: readonly number[], types: readonly string[] = []): VoiceAsk => ({ id: `chat:${msgId}:${indices.join(",")}`, source: "chat", tier: types.some((t) => JOBS.has(t)) ? "strict" : "easy" });
/** Câu hỏi nói "Mở X nhé?". */
export const appAsk = (askedAt: number): VoiceAsk => ({ id: `app:${askedAt}`, source: "app", tier: "easy" });

/** Thẻ được lời nói trả lời lúc này: thẻ điều khiển máy (đang chặn việc, có hạn giờ) trước, rồi thẻ quyền, câu "Mở X nhé?" vừa hỏi, rồi đề xuất trong trò chuyện. */
export function pickAsk(o: { cu: Parameters<typeof cuAsk>[0] | null; perms: readonly PermItem[]; chat: { msgId: string; indices: readonly number[]; types?: readonly string[] } | null; appAskedAt?: number }): VoiceAsk | null {
  if (o.cu) return cuAsk(o.cu);
  return permAsk(o.perms) ?? (o.appAskedAt ? appAsk(o.appAskedAt) : o.chat?.indices.length ? chatAsk(o.chat.msgId, o.chat.indices, o.chat.types) : null);
}

const armMs = (ask: VoiceAsk): number => (ask.source === "app" ? 0 : APPROVE_ARM_MS);

/** Mốc sớm nhất mà âm thanh được tính là câu trả lời cho thẻ. */
export const captureFloor = (ask: VoiceAsk, shownAt: number, ttsEndedAt: number): number => Math.max(shownAt + armMs(ask), ttsEndedAt + TTS_TAIL_MS);

/** Một lượt nghe, ghi lại lúc mở mic. */
export interface HeardTurn {
  /** `VoiceAsk.id` của thẻ đang hiện lúc bắt đầu lượt (null = chưa có thẻ). */
  askId: string | null;
  /** Mốc âm thanh sớm nhất trong bản ghi (đã trừ đoạn lấy lại phía trước). */
  startedAt: number;
  /** Lượt mở do phát hiện nói chen: bản ghi có thể lẫn tiếng loa. */
  bargeIn: boolean;
  /** Trợ lý bắt đầu đọc trong lúc mic đang thu. */
  overlapTts: boolean;
  /** Lúc loa ngừng gần nhất trước lượt này (Infinity = đang đọc, -Infinity = chưa đọc gì). */
  ttsEndedAt: number;
}

export type Judgement =
  /** Không phải câu trả lời: xử lý như một câu nói bình thường. */
  | { kind: "none" }
  | { kind: "allow"; explicit: boolean }
  | { kind: "deny"; stop: boolean }
  /** Là câu trả lời nhưng không được tính: KHÔNG gửi đi như câu mới, chỉ nhắc nói lại hoặc bấm nút. */
  | { kind: "refused"; why: "stale" | "button" | "barge-in" | "echo" | "early" | "low-trust" | "weak" | "category" };

export function judgeApproval(text: string, ask: VoiceAsk, turn: HeardTurn, o: { shownAt: number; lowTrust: boolean }): Judgement {
  const r = cardReply(text);
  if (!r) return { kind: "none" };
  // "tiếp tục" với đề xuất trong trò chuyện là nói chuyện tiếp ("làm tiếp đi"), không phải duyệt.
  if (r.type === "yes" && r.resume && !ask.resume && (ask.source === "chat" || ask.source === "app")) return { kind: "none" };
  const no = (why: Extract<Judgement, { kind: "refused" }>["why"]): Judgement => ({ kind: "refused", why });
  if (turn.askId !== ask.id) return no("stale");
  if (r.type === "no") return { kind: "deny", stop: r.stop };
  if (ask.tier === "button") return no("button");
  if (turn.bargeIn) return no("barge-in");
  if (turn.overlapTts || turn.startedAt < turn.ttsEndedAt + TTS_TAIL_MS) return no("echo");
  if (turn.startedAt < o.shownAt + armMs(ask)) return no("early");
  // Mic nhỏ: "đồng ý" rõ chữ vẫn duyệt được thẻ vô hại (nhắc việc, hẹn giờ, mở ứng dụng); thẻ khác thì nút.
  if (o.lowTrust && !(ask.tier === "easy" && (ask.source === "chat" || ask.source === "app") && r.level === "strict")) return no("low-trust");
  if (r.resume && !ask.resume) return no("weak");
  if (ask.category) { if (r.category !== ask.category) return no("category"); }
  else if (r.category) return no("weak");
  if ((ask.tier === "strict" && r.level !== "strict") || (ask.tier === "explicit" && r.level === "weak")) return no("weak");
  return { kind: "allow", explicit: r.level !== "weak" };
}

export interface PlanIn {
  ask: VoiceAsk | null; live: boolean; voiceReady: boolean;
  /** Lần gần nhất người dùng yêu cầu bằng giọng (0 = lần gần nhất là gõ chữ / chưa nói). */
  lastVoiceAt: number; now: number;
  /** Số lượt nghe đã tự mở cho thẻ này / số lượt được phép. */
  tries: number; allowed: number;
  micIdle: boolean; speaking: boolean; busy: boolean; dictating: boolean;
}

/** Lần yêu cầu gần nhất của người dùng là bằng giọng và còn mới. */
export const voiceRecently = (lastVoiceAt: number, now: number): boolean => lastVoiceAt > 0 && now - lastVoiceAt <= VOICE_RECENT_MS;

/** Thẻ hiện lúc mic đang rảnh và người dùng vừa nói bằng giọng: tự mở MỘT lượt nghe. "wait" = sẽ mở khi mic/loa rảnh. */
export function planAnswerTurn(p: PlanIn): "listen" | "wait" | "no" {
  if (!p.ask || p.ask.tier === "button" || p.live || !p.voiceReady || p.dictating || p.tries >= p.allowed) return "no";
  // Một tiếng duyệt trơn (tivi, người bên cạnh) không được đủ để chạy lệnh nguy hiểm, mở phiên hay giao việc qua mic do app tự mở.
  if (p.ask.propose || (p.ask.tier === "strict" && !p.ask.category)) return "no";
  if (!voiceRecently(p.lastVoiceAt, p.now)) return "no";
  return p.micIdle && !p.speaking && !p.busy ? "listen" : "wait";
}

/** Đoạn âm thanh lấy lại phía trước lượt nghe, cắt bớt để không ăn vào lúc thẻ chưa hiện hay loa chưa im. */
export const clampPreMs = (preMs: number, now: number, ask: VoiceAsk | null, shownAt: number, ttsEndedAt: number): number =>
  ask ? Math.min(preMs, Math.max(0, now - captureFloor(ask, shownAt, ttsEndedAt))) : preMs;

/** Lượt đang nghe (mở cho thẻ khác, mở quá sớm, hay lẫn tiếng loa) không nhận được câu trả lời cho thẻ này: nên mở lại nếu chưa nghe ra tiếng nói. */
export const needsNewTurn = (turn: HeardTurn, ask: VoiceAsk, shownAt: number): boolean =>
  turn.askId !== ask.id || turn.bargeIn || turn.overlapTts || turn.startedAt < captureFloor(ask, shownAt, turn.ttsEndedAt);

/** Câu đọc to một lần khi thẻ chặn việc hiện ra (khóa i18n "assistant.*"). Đề xuất trong trò chuyện đã có câu trả lời đi kèm nên không đọc thêm. */
export function noticeKey(ask: VoiceAsk): "voiceCardAsk" | "voiceCardDanger" | "voiceCardButton" | "voiceCardResume" | null {
  if (ask.source !== "cu" && ask.source !== "perm") return null;
  return ask.resume ? "voiceCardResume" : ask.tier === "button" ? "voiceCardButton" : ask.tier === "strict" ? "voiceCardDanger" : "voiceCardAsk";
}

/** Câu app đọc to về một thẻ không được chứa cụm nào tự nó duyệt được thẻ (đề phòng mic nghe lại loa). */
export function containsApprovalPhrase(text: string): boolean {
  const words = text.replace(/[.,!?…;:"“”()]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) for (let n = 1; n <= 5 && i + n <= words.length; n++) if (cardReply(words.slice(i, i + n).join(" "))?.type === "yes") return true;
  return false;
}
