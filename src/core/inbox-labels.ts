/** Nhãn hộp thư theo ngôn ngữ (A3-08, E2E-05). Thuần. Main truyền ngôn ngữ trong cài đặt; mặc định vi giữ nguyên hành vi cũ. */
export type Lang = "vi" | "en";

const HEALTH: Record<string, [string, string]> = {
  "windows-toast": ["Thông báo Windows", "Windows notifications"],
  agent: ["Agent (Claude, Codex)", "Agent (Claude, Codex)"],
  calendar: ["Lịch", "Calendar"],
};
export const healthSourceLabel = (id: string, lang: Lang): string => { const h = HEALTH[id]; return h ? h[lang === "en" ? 1 : 0] : id; };

const EN_LABELS: Record<string, string> = { calendar: "Calendar", browser: "Browser", system: "System" };
/** `label` là nhãn gốc (tiếng Việt) của core/inbox-normalize; chỉ các nhãn có tên Việt mới được dịch. */
export const localSourceLabel = (logical: string, label: string, lang: Lang): string => (lang === "en" ? EN_LABELS[logical] ?? label : label);

/** Nhãn nhóm tin nhạy cảm trong bản tóm tắt "Bạn đã bỏ lỡ": không lộ tên người gửi. */
export const sensitiveGroupLabel = (src: string, lang: Lang): string => (lang === "en" ? `Message from ${src}` : `Tin từ ${src}`);

export const pendingSuffix = (lang: Lang): string => (lang === "en" ? "unhandled" : "chưa xử lý");
export const calendarWords = (lang: Lang): { sender: string; meeting: string } => (lang === "en" ? { sender: "Calendar", meeting: "Meeting" } : { sender: "Lịch", meeting: "Cuộc họp" });
