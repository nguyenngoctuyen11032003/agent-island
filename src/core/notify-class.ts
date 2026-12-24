/**
 * Phân loại THÔNG BÁO của agent (Claude Code/Codex): lõi thuần, test bảng ở tests/notif/notify-class.test.ts.
 *
 * Ba loại, theo thứ tự ưu tiên (chặn > cần làm tiếp > thông tin):
 *  1. "blocking"  : agent ĐANG CHẶN chờ người (quyền, câu hỏi AskUserQuestion, duyệt kế hoạch, elicitation). Luôn báo, hiện lựa chọn ngay trên island.
 *  2. "follow-up" : agent chính đã dừng (Stop) mà tin nhắn cuối đang HỎI / ĐỀ NGHỊ bước tiếp ("bạn có muốn…", "should I…?") hoặc lượt lỗi.
 *  3. "info"      : xong không câu hỏi, subagent bắt đầu/xong, tiến độ, idle_prompt. KHÔNG popup/âm thanh; chỉ cập nhật trạng thái.
 * Sự kiện còn lại (công cụ, prompt, phiên bắt đầu/kết thúc…) là "ignore": không bao giờ là thông báo, nhưng một số làm tình huống cũ HẾT HIỆU LỰC (xem `clearsFollowUp`).
 */
import { shorten } from "./redact";

export type NoticeClass = "blocking" | "follow-up" | "info" | "ignore";
export const NOTICE_RANK: Record<NoticeClass, number> = { blocking: 3, "follow-up": 2, info: 1, ignore: 0 };

export type FollowUpKind = "question" | "offer" | "choices";
export interface FollowUp { kind: FollowUpKind; excerpt: string }

/** Chỉ nhìn phần đuôi của tin nhắn cuối: câu hỏi/đề nghị luôn nằm ở cuối, và không bao giờ giữ cả tin (riêng tư + bộ nhớ). */
export const TAIL_CHARS = 1500;
export const EXCERPT_CHARS = 140;

/** Chữ thường, bỏ dấu tiếng Việt (đ → d), gộp khoảng trắng. */
const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

/** Mẫu "đề nghị / hỏi bước tiếp" (đã bỏ dấu, chữ thường). Khớp trong CÂU CUỐI hoặc đoạn cuối. */
const OFFER_PATTERNS: readonly RegExp[] = [
  // vi
  /\bban co muon\b/, /\bban co can\b/, /\bco can toi\b/, /\bcan toi (lam|tiep|giup|chay|sua|thuc hien|viet|tao)\b/, /\bmuon toi\b/, /\btoi co nen\b/, /\btoi co the .{0,60} khong\b/,
  /\bban muon (toi|lam|chon|tiep)\b/, /\bban chon\b/, /\bchon (mot|1|phuong an|cach|huong)\b/, /\bhay cho toi biet (ban|neu|cach|phuong an|huong|ban muon)\b/, /\bcho toi biet (ban|phuong an|huong|ban muon|cach)\b/,
  /\bnen (lam|chon|tiep tuc|dung)\b.*\?/, /\bxac nhan (giup|de|truoc|neu)\b/, /\bneu ban muon\b/, /\bneu muon\b.*\btoi (co the|se)\b/, /\bban thay sao\b/, /\btiep tuc (nhe|khong)\b/,
  // en
  /\bdo you want (me )?to\b/, /\bdo you want\b/, /\bwould you like\b/, /\bshould i\b/, /\bshall i\b/, /\bwant me to\b/, /\bdo you need me to\b/, /\bdo you prefer\b/, /\bhow would you like\b/, /\bhow should i\b/,
  /\bwhich (one|option|approach|way|of these)\b/, /\bplease (confirm|choose|select|specify|let me know (which|whether|if you want))\b/, /\blet me know (which|whether|how you want|if you want|if you'd like|if you would like)\b/,
  /\bif you('d| would)? (like|want|prefer),? i (can|could|will|'ll)\b/, /\bif you want,? i (can|could|will|'ll)\b/, /\bwould it be ok\b/, /\bis that ok\b/, /\bshall we\b/, /\bcan i proceed\b/, /\bready for me to\b/,
];

/** Câu kết lịch sự KHÔNG phải câu hỏi bước tiếp ("cần gì thêm cứ nói", "let me know if you need anything else"). */
const CLOSER_PATTERNS: readonly RegExp[] = [
  /\b(gi|dieu gi|viec gi|cai gi) (khac|them)\b/, /\bcan gi (them|khac)\b/, /\bbat cu (dieu gi|cau hoi|van de) (nao )?(khac|them)?\b/, /\bneu (co|ban co) (them )?(cau hoi|van de|thac mac)\b/, /\bcu (noi|hoi|bao) (toi|nhe)\b/, /\bdung ngai\b/,
  /\banything else\b/, /\bany (other|further|more) (questions?|help|changes?)\b/, /\bif you (have|need) any\b/, /\bfeel free\b/, /\bhappy to help\b/, /\blet me know if you (have|need|run into|hit|encounter|see)\b(?!.*\b(which|whether)\b)/, /\bhope (this|that) helps\b/,
];

const CHOICE_PROMPT = /\b(chon|choose|which|option|options|phuong an|lua chon|select|pick|prefer|huong nao|cach nao)\b/;

/** Bỏ khối mã, ký hiệu markdown ở đầu/cuối dòng; để lại chữ thường đọc được. */
function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\r\n/g, "\n");
}

/** Dấu hết câu hỏi (kể cả CJK, dấu hỏi kép) có thể kèm ký tự đóng, emoji, markdown phía sau. */
const TRAILING_Q = /[?？][\s"'”’)\]}*_~>.\p{Extended_Pictographic}\uFE0F]*$/u;

function splitSentences(s: string): string[] {
  // Cắt ở dấu kết câu + khoảng trắng (giữ dấu). Dòng mới cũng là biên câu (gạch đầu dòng, tiêu đề).
  return s.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?？。])\s+/)).map((x) => x.trim()).filter(Boolean);
}

const LIST_ITEM = /^\s*(?:[-*•]\s+)?(?:\*\*)?(?:\(?\d{1,2}[.)]|\(?[A-Da-d][.)]|[Oo]ption\s+\w|[Pp]hương án\s+\w)/;

/**
 * Tin nhắn cuối của agent có đang HỎI / ĐỀ NGHỊ bước tiếp không. `undefined` = không (hoặc không đọc được: coi là chưa biết, không báo).
 * Trích câu ngắn (đã che bí mật, ≤ 140 ký tự) để hiện trên thông báo; không giữ phần còn lại của tin.
 */
export function detectFollowUp(message: string | undefined): FollowUp | undefined {
  if (typeof message !== "string") return undefined;
  const tail = plain(message.length > TAIL_CHARS ? message.slice(-TAIL_CHARS) : message).trim();
  if (!tail) return undefined;
  const sentences = splitSentences(tail);
  if (!sentences.length) return undefined;
  const last = sentences[sentences.length - 1]!;
  const lastFold = fold(last);

  // Câu kết lịch sự: dừng ngay (kể cả có dấu "?": "Is there anything else?").
  const isCloser = (s: string) => CLOSER_PATTERNS.some((r) => r.test(fold(s)));

  // (1) Danh sách lựa chọn đánh số/chữ cái ở CUỐI tin, có lời mời chọn ở ngay trên.
  const lines = tail.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
  let n = 0;
  for (let i = lines.length - 1; i >= 0 && LIST_ITEM.test(lines[i]!); i--) n++;
  if (n >= 2) {
    const head = lines.slice(0, lines.length - n);
    const intro = head.length ? head[head.length - 1]! : "";
    if (intro && (CHOICE_PROMPT.test(fold(intro)) || TRAILING_Q.test(intro) || OFFER_PATTERNS.some((r) => r.test(fold(intro))))) return { kind: "choices", excerpt: shorten(intro, EXCERPT_CHARS) };
  }

  if (isCloser(last)) return undefined;

  // (2) Câu cuối là câu hỏi.
  if (TRAILING_Q.test(last)) return { kind: "question", excerpt: shorten(last, EXCERPT_CHARS) };
  // Câu hỏi nằm ở câu kề cuối, câu cuối chỉ là phần phụ ngắn ("Cảm ơn!") → vẫn tính; nhưng chỉ khi câu cuối ngắn và không phải kết thúc báo cáo.
  if (sentences.length >= 2 && last.length <= 24) {
    const prev = sentences[sentences.length - 2]!;
    if (TRAILING_Q.test(prev) && !isCloser(prev)) return { kind: "question", excerpt: shorten(prev, EXCERPT_CHARS) };
  }

  // (3) Đề nghị không có dấu hỏi ("Nếu bạn muốn, tôi có thể chạy thêm test."): câu cuối hoặc kề cuối khớp mẫu đề nghị.
  const cand = [last, sentences.length >= 2 ? sentences[sentences.length - 2]! : ""].filter(Boolean);
  for (const s of cand) {
    const f = fold(s);
    if (isCloser(s)) continue;
    if (OFFER_PATTERNS.some((r) => r.test(f))) return { kind: "offer", excerpt: shorten(s, EXCERPT_CHARS) };
  }
  void lastFold;
  return undefined;
}

// ---------------------------------------------------------------- bảng sự kiện → loại thông báo

export interface EventInfo {
  /** Tên hook (Claude Code/Codex): PermissionRequest, Notification, Stop, StopFailure, SubagentStart… */
  hook: string;
  notificationType?: string;
  /** Có `agent_id` trong payload = sự kiện đến từ một subagent. */
  fromSubagent?: boolean;
  tool?: string;
  /** Chỉ với Stop: tin nhắn cuối có hỏi/đề nghị không (kết quả của detectFollowUp). */
  followUp?: boolean;
}

export interface EventClass {
  cls: NoticeClass;
  /** Mã lý do ổn định (dùng cho test/tài liệu). */
  reason: "permission" | "question" | "plan" | "elicitation" | "input" | "ask-next" | "failure" | "done" | "idle-merged" | "subagent" | "progress" | "lifecycle" | "unknown-hook";
  /** Sự kiện đến từ subagent và đã được GOM vào thẻ của phiên (không có âm thanh/popup riêng). */
  grouped?: boolean;
}

const BLOCKING_NOTIF = new Set(["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"]);

export function classifyEvent(e: EventInfo): EventClass {
  switch (e.hook) {
    case "PermissionRequest": {
      const reason = e.tool === "ExitPlanMode" ? "plan" : e.tool === "AskUserQuestion" ? "question" : "permission";
      return { cls: "blocking", reason, ...(e.fromSubagent ? { grouped: true } : {}) };
    }
    case "Notification":
      // idle_prompt ("đang chờ bạn" sau ~60 s) luôn được GỘP: nếu lượt dừng có hỏi thì đã báo ở Stop, nếu không thì chỉ là nhàn rỗi.
      if (e.notificationType === "idle_prompt") return { cls: "ignore", reason: "idle-merged" };
      if (e.notificationType === undefined || BLOCKING_NOTIF.has(e.notificationType)) {
        return { cls: "blocking", reason: e.notificationType?.startsWith("elicitation") ? "elicitation" : e.notificationType === "permission_prompt" ? "permission" : "input", ...(e.fromSubagent ? { grouped: true } : {}) };
      }
      return { cls: "info", reason: "progress" };
    case "Stop":
      // Stop từ subagent (hook SubagentStop riêng) không phải lượt của agent chính.
      if (e.fromSubagent) return { cls: "info", reason: "subagent" };
      return e.followUp ? { cls: "follow-up", reason: "ask-next" } : { cls: "info", reason: "done" };
    case "StopFailure": return { cls: "follow-up", reason: "failure" };
    case "SubagentStart": case "SubagentStop": return { cls: "info", reason: "subagent" };
    case "PreToolUse": case "PostToolUse": case "PostToolUseFailure": case "UserPromptSubmit": case "SessionStart": case "SessionEnd": case "Interrupt":
      return { cls: "ignore", reason: "lifecycle" };
    default: return { cls: "ignore", reason: "unknown-hook" };
  }
}

/** Sự kiện này chứng tỏ người dùng/agent đã đi tiếp: các thông báo "cần làm tiếp" của phiên hết hiệu lực. */
export function clearsFollowUp(type: string, fromSubagent: boolean): boolean {
  if (type === "prompt" || type === "interrupt" || type === "session_end") return true;
  // Công cụ của AGENT CHÍNH bắt đầu = nó đã tiếp tục (subagent nền chạy tiếp không làm mất câu hỏi của agent chính).
  return type === "tool_start" && !fromSubagent;
}

// ---------------------------------------------------------------- cổng chống trùng / chống spam

/**
 * Chống trùng thông báo (âm/popup/hộp thư): cùng (phiên, loại, nội dung) trong `windowMs` chỉ cho qua MỘT lần.
 * Giữ ít khóa (có trần), không giữ nội dung, chỉ băm ngắn.
 */
export class DedupeGate {
  private seen = new Map<string, number>();
  constructor(private readonly windowMs: number, private readonly cap = 200) {}
  /** true = cho qua (lần đầu trong cửa sổ). */
  pass(key: string, now: number): boolean {
    const at = this.seen.get(key);
    if (at !== undefined && now - at < this.windowMs) return false;
    this.seen.delete(key);
    this.seen.set(key, now);
    if (this.seen.size > this.cap) { for (const [k, t] of this.seen) { if (now - t >= this.windowMs || this.seen.size > this.cap) this.seen.delete(k); if (this.seen.size <= this.cap) break; } }
    return true;
  }
  forget(prefix: string): void { for (const k of [...this.seen.keys()]) if (k.startsWith(prefix)) this.seen.delete(k); }
  clear(): void { this.seen.clear(); }
}

// ---------------------------------------------------------------- hiển thị / gom quyền của subagent

export interface PermLike { id: number; sessionId: string; agentId?: string; agentType?: string; createdAt: number }

/** Nhãn người xin quyền: "agent con X" khi có agentType/agentId, rỗng khi là agent chính. */
export function requesterOf(p: Pick<PermLike, "agentId" | "agentType">): { kind: "main" } | { kind: "sub"; type?: string; id: string } {
  return p.agentId ? { kind: "sub", id: p.agentId, ...(p.agentType ? { type: p.agentType } : {}) } : { kind: "main" };
}

/**
 * Yêu cầu quyền MỚI có được phát âm/popup/hộp thư riêng không? Không khi đã có thẻ quyền đang chờ của CÙNG phiên mà yêu cầu mới đến từ một subagent
 * (gom vào thẻ của phiên). Yêu cầu của agent chính luôn báo (không bao giờ nuốt), và yêu cầu đầu tiên của phiên luôn báo.
 */
export function permNeedsOwnNotice(incoming: PermLike, pending: readonly PermLike[]): boolean {
  if (!incoming.agentId) return true;
  return !pending.some((p) => p.sessionId === incoming.sessionId && p.id !== incoming.id);
}

/** Số yêu cầu đang chờ của một phiên, tách theo agent chính / agent con. */
export function permGroupOf(pending: readonly PermLike[], sessionId: string): { total: number; main: number; children: Array<{ id: string; type?: string; count: number }> } {
  let main = 0;
  const kids = new Map<string, { id: string; type?: string; count: number }>();
  for (const p of pending) {
    if (p.sessionId !== sessionId) continue;
    if (!p.agentId) { main++; continue; }
    const k = kids.get(p.agentId) ?? { id: p.agentId, ...(p.agentType ? { type: p.agentType } : {}), count: 0 };
    k.count++;
    kids.set(p.agentId, k);
  }
  const children = [...kids.values()];
  return { total: main + children.reduce((a, c) => a + c.count, 0), main, children };
}

/** Công cụ chạy lệnh: nội dung là CÂU LỆNH, chỉ khớp khi y hệt ("npm test" không phải là "rm -rf dist && npm test"). */
const COMMAND_TOOLS = /^(bash|powershell|shell|local_shell|exec_command)$/i;

/** Cùng nội dung rút gọn (đường dẫn tệp có thể được cắt còn 2 cấp ở một bên): so sánh theo đuôi TRỌN cấp thư mục, bỏ khác biệt \\ và /. */
export const sameTarget = (a: string, b: string, tool?: string): boolean => {
  const x = a.replace(/\\/g, "/"), y = b.replace(/\\/g, "/");
  if (x === y) return true;
  if (tool && COMMAND_TOOLS.test(tool)) return false;
  return x.endsWith("/" + y) || y.endsWith("/" + x);
};

/**
 * Yêu cầu quyền nào KHÔNG còn chờ nữa khi ta thấy một sự kiện của phiên (người dùng đã trả lời ở terminal nên hook bị hủy mà ta chưa nhận 'close').
 * Chỉ trả id yêu cầu CHẮC CHẮN đã qua; phần còn lại (kể cả mơ hồ) giữ nguyên chờ — không bao giờ làm mất yêu cầu đang chặn.
 *  - prompt (người dùng gõ lời mới), interrupt, session_end: mọi yêu cầu của phiên.
 *  - turn_stop của agent chính: yêu cầu của agent chính (subagent nền có thể còn chờ).
 *  - tool_end: yêu cầu CŨ NHẤT trùng công cụ + cùng agent (+ cùng nội dung rút gọn nếu cả hai biết): công cụ đó vừa chạy xong tức đã được duyệt.
 */
export function stalePerms(
  type: string,
  ev: { sessionId: string; agentId?: string; toolName?: string; toolSummary?: string; /** prompt do hệ thống chèn (tác vụ nền báo kết quả), không phải người dùng trả lời */ synthetic?: boolean },
  pending: ReadonlyArray<PermLike & { tool: string; target?: string }>,
): number[] {
  const mine = pending.filter((p) => p.sessionId === ev.sessionId);
  if (!mine.length || ev.synthetic) return [];
  switch (type) {
    case "prompt": case "interrupt": case "session_end": return mine.map((p) => p.id);
    case "turn_stop": return ev.agentId ? [] : mine.filter((p) => !p.agentId).map((p) => p.id);
    case "tool_end": {
      if (!ev.toolName) return [];
      const same = mine.filter((p) => p.tool === ev.toolName && (p.agentId ?? "") === (ev.agentId ?? "")).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
      if (!same.length) return [];
      const exact = ev.toolSummary ? same.find((p) => !!p.target && sameTarget(p.target, ev.toolSummary!, p.tool)) : undefined;
      if (exact) return [exact.id];
      // Không đối chiếu được nội dung: chỉ khi MỘT yêu cầu duy nhất của công cụ đó (không đoán giữa nhiều yêu cầu).
      return same.length === 1 && (!ev.toolSummary || !same[0]!.target) ? [same[0]!.id] : [];
    }
    default: return [];
  }
}

/**
 * Như `stalePerms`, nhận thẳng sự kiện đã chuẩn hóa và yêu cầu trong hàng đợi. Chỉ sự kiện xảy ra SAU khi có yêu cầu mới chứng tỏ nó đã được trả lời:
 * sự kiện cũ tới muộn hay bản trùng đọc lại từ spool (hook hết 500 ms chờ lúc app bận) không được gỡ thẻ đang chặn.
 * Mốc tạo thẻ ở tương lai (giờ máy vừa lùi) hoặc sự kiện từ máy khác (đồng hồ riêng) thì không so được: như cũ.
 */
export function stalePermsFor(ev: import("./types").AgentEvent, pending: ReadonlyArray<PermLike & { tool: string; target?: string }>, now = Date.now()): number[] {
  const after = ev.envLabel ? pending : pending.filter((p) => p.createdAt > now || ev.ts >= p.createdAt);
  if (!after.length) return [];
  return stalePerms(ev.type, { sessionId: ev.sessionId, ...(ev.agentId ? { agentId: ev.agentId } : {}), ...(ev.toolName ? { toolName: ev.toolName } : {}), ...(ev.toolSummary ? { toolSummary: ev.toolSummary } : {}), ...(ev.synthetic ? { synthetic: true } : {}) }, after);
}

// ---------------------------------------------------------------- tin báo "news" (âm + hộp thư) của một phiên

export interface NewsSession {
  state: string;
  followUp?: { at: number; kind: FollowUpKind; excerpt: string };
  failure?: { at: number; message?: string };
  doneAt?: number;
}
export type NewsKind = "waiting" | "ask" | "done";

/**
 * Chuyển trạng thái của phiên có đáng báo (âm + mục hộp thư) không:
 *  - waiting  → "waiting" (đang chặn chờ người: luôn báo);
 *  - done có câu hỏi/đề nghị bước tiếp hoặc lượt lỗi → "ask";
 *  - done thường → chỉ khi người dùng bật "Báo cả khi agent chạy xong mà không cần tôi" (`notifyOnDone`), còn lại im lặng.
 */
export function newsKind(s: NewsSession, notifyOnDone: boolean): NewsKind | undefined {
  if (s.state === "waiting") return "waiting";
  if (s.state !== "done") return undefined;
  if (s.followUp || (s.failure && (s.doneAt === undefined || s.failure.at >= s.doneAt - 1000))) return "ask";
  return notifyOnDone ? "done" : undefined;
}

/** Khóa "đã xem" của một thông báo trên island: đổi khi thông báo MỚI (mốc khác) nên không bao giờ nuốt thông báo sau. */
export const ackKey = (kind: "wait" | "ask" | "done", sessionId: string, at: number): string => `${kind}:${sessionId}:${at}`;
