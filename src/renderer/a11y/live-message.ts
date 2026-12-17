/**
 * Mô hình thuần của thông báo trực tiếp cho Narrator (Prompt 11.7).
 * Quy ước mức:
 *  - assertive (ngắt lời đang đọc): yêu cầu quyền, lỗi cần xử lý, lệnh nguy hiểm.
 *  - polite (đợi đọc xong): tin thường, agent xong việc, đổi tab, nhắc lịch, đã sao chép.
 * Quyền riêng tư: khi `privacy` bật KHÔNG đọc nội dung nhạy cảm (nội dung tin, lệnh, đường dẫn, tên người gửi/agent/công cụ);
 * chỉ báo "có việc mới". Dù bật hay tắt, KHÔNG BAO GIỜ đọc nội dung lệnh/đường dẫn của yêu cầu quyền (chỉ tên công cụ).
 */
export type LiveLang = "vi" | "en";
export type Politeness = "polite" | "assertive";
export type LiveKind =
  | "permission" | "message" | "agent-done" | "agent-waiting" | "error"
  | "reminder" | "tab" | "island-open" | "island-close" | "copied" | "dnd";

export interface LiveData {
  /** Chế độ riêng tư đang bật. */
  privacy?: boolean;
  /** Tên agent/nguồn (ví dụ "Claude Code"). */
  agent?: string;
  /** Tên công cụ cần quyền (Bash, Edit…). Không truyền nội dung lệnh. */
  tool?: string;
  /** Lệnh nguy hiểm (nâng cảnh báo). */
  dangerous?: boolean;
  /** Số yêu cầu đang chờ (>= 1). */
  pending?: number;
  /** Người gửi tin. */
  from?: string;
  /** Nội dung tin / thông điệp lỗi / tiêu đề nhắc (sẽ bị lược khi riêng tư, cắt ngắn khi đọc). */
  text?: string;
  /** Tên tab đang chuyển tới. */
  tab?: string;
  /** Bật/tắt (dnd). */
  on?: boolean;
  /** Số phút còn lại (reminder). */
  minutes?: number;
}
export interface LiveMessage { text: string; politeness: Politeness }

export const MAX_SPOKEN = 120;

/** Gọn một dòng, bỏ ký tự điều khiển, cắt ở MAX_SPOKEN (thêm "…"). */
export function spoken(s: string | undefined, max = MAX_SPOKEN): string {
  const t = (s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const name = (s: string | undefined): string => spoken(s, 40);

type Fn = (d: LiveData) => LiveMessage | null;
const P = (text: string): LiveMessage => ({ text, politeness: "polite" });
const A = (text: string): LiveMessage => ({ text, politeness: "assertive" });

const VI: Record<LiveKind, Fn> = {
  permission: (d) => {
    const n = d.pending && d.pending > 1 ? ` (còn ${d.pending} yêu cầu đang chờ)` : "";
    const danger = d.dangerous ? "Cảnh báo: lệnh nguy hiểm. " : "";
    if (d.privacy) return A(`${danger}Có yêu cầu quyền cần bạn quyết định${n}.`);
    const who = name(d.agent), tool = name(d.tool);
    return A(`${danger}${who ? `${who} xin quyền` : "Có yêu cầu quyền"}${tool ? ` dùng ${tool}` : ""}${n}. Chọn Cho phép hoặc Từ chối.`);
  },
  message: (d) => {
    if (d.privacy) return P("Có tin nhắn mới.");
    const from = name(d.from), body = spoken(d.text);
    return P(`Tin nhắn${from ? ` từ ${from}` : ""}${body ? `: ${body}` : ""}`);
  },
  "agent-done": (d) => (d.privacy || !name(d.agent) ? P("Một agent đã xong việc.") : P(`${name(d.agent)} đã xong việc.`)),
  "agent-waiting": (d) => (d.privacy || !name(d.agent) ? P("Một agent đang chờ bạn.") : P(`${name(d.agent)} đang chờ bạn.`)),
  error: (d) => (d.privacy || !spoken(d.text) ? A("Đã xảy ra lỗi.") : A(`Lỗi: ${spoken(d.text)}`)),
  reminder: (d) => {
    if (d.privacy || !spoken(d.text)) return P("Có lời nhắc sắp tới.");
    const m = d.minutes != null ? (d.minutes <= 0 ? ", ngay bây giờ" : `, sau ${d.minutes} phút`) : "";
    return P(`Nhắc: ${spoken(d.text)}${m}`);
  },
  tab: (d) => (name(d.tab) ? P(`Tab ${name(d.tab)}`) : null),
  "island-open": () => P("Đã mở rộng island."),
  "island-close": () => P("Đã thu gọn island."),
  copied: () => P("Đã sao chép."),
  dnd: (d) => P(d.on ? "Đã bật không làm phiền." : "Đã tắt không làm phiền."),
};

const EN: Record<LiveKind, Fn> = {
  permission: (d) => {
    const n = d.pending && d.pending > 1 ? ` (${d.pending} requests waiting)` : "";
    const danger = d.dangerous ? "Warning: dangerous command. " : "";
    if (d.privacy) return A(`${danger}A permission request needs your decision${n}.`);
    const who = name(d.agent), tool = name(d.tool);
    return A(`${danger}${who ? `${who} requests permission` : "Permission request"}${tool ? ` to use ${tool}` : ""}${n}. Choose Allow or Deny.`);
  },
  message: (d) => {
    if (d.privacy) return P("New message.");
    const from = name(d.from), body = spoken(d.text);
    return P(`Message${from ? ` from ${from}` : ""}${body ? `: ${body}` : ""}`);
  },
  "agent-done": (d) => (d.privacy || !name(d.agent) ? P("An agent finished.") : P(`${name(d.agent)} finished.`)),
  "agent-waiting": (d) => (d.privacy || !name(d.agent) ? P("An agent is waiting for you.") : P(`${name(d.agent)} is waiting for you.`)),
  error: (d) => (d.privacy || !spoken(d.text) ? A("An error occurred.") : A(`Error: ${spoken(d.text)}`)),
  reminder: (d) => {
    if (d.privacy || !spoken(d.text)) return P("Upcoming reminder.");
    const m = d.minutes != null ? (d.minutes <= 0 ? ", now" : `, in ${d.minutes} minute${d.minutes === 1 ? "" : "s"}`) : "";
    return P(`Reminder: ${spoken(d.text)}${m}`);
  },
  tab: (d) => (name(d.tab) ? P(`${name(d.tab)} tab`) : null),
  "island-open": () => P("Island expanded."),
  "island-close": () => P("Island collapsed."),
  copied: () => P("Copied."),
  dnd: (d) => P(d.on ? "Do not disturb on." : "Do not disturb off."),
};

/** Thông báo cho một sự kiện, hoặc null nếu không có gì để đọc. Ngôn ngữ lạ rơi về tiếng Anh. */
export function liveMessage(kind: LiveKind, data: LiveData = {}, lang: LiveLang = "vi"): LiveMessage | null {
  return (lang === "vi" ? VI : EN)[kind](data);
}

/** Mức mặc định theo loại sự kiện (để nơi gọi biết trước, ví dụ khi chỉ có chuỗi tự do). */
export function politenessOf(kind: LiveKind): Politeness {
  return kind === "permission" || kind === "error" ? "assertive" : "polite";
}
