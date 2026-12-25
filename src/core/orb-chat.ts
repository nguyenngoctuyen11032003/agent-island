import type { SmartAssistantState } from "./smart-types";
import { prettyAccelerator } from "./hotkey";

/**
 * Bóng trò chuyện với AI (phím tắt toàn cục "Trò chuyện với AI (bóng)"): LÕI THUẦN (không DOM/electron/đồng hồ).
 * Luồng: nhấn phím → (chưa mở) mở Orb với PHIÊN MỚI + nghe ngay (giọng sẵn sàng) hoặc ô nhập gọn (không có giọng);
 *        nhấn lại khi đang mở → đóng/thu Orb (phiên đã lưu ở chat-store như mọi hội thoại);
 *        nhấn khi đang Live ở phiên khác → mở phiên mới luôn (phiên cũ vẫn được lưu, không mất).
 */

/** Phím mặc định: Ctrl+Alt+Shift+O (O = Orb). Ctrl+Alt+Space đã thuộc Launcher; bộ Ctrl+Alt+<phím> còn lại đã dùng hết (xem core/hotkey.ts). */
export const ORB_CHAT_HOTKEY = "CommandOrControl+Alt+Shift+O";

export interface OrbChatSettings {
  /** Bật phím tắt. */
  enabled: boolean;
  /** Phím tắt toàn cục ("" = chưa gán). */
  hotkey: string;
  /** Bắt đầu nghe ngay khi mở (nếu giọng nói khả dụng). Tắt: luôn mở ô nhập gọn. */
  listen: boolean;
  /** Bóng nói nhỏ luôn hiện thay cho viên thuốc (core/bubble.ts). */
  persist: boolean;
  /** Nói xong chờ ngắn hơn rồi làm luôn. */
  quickEnd: boolean;
  /** Tốc độ giọng đọc (phần trăm). */
  rate: number;
}
export const VOICE_RATES: readonly number[] = [100, 115, 130];
export const validRate = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 80 && v <= 150;
export const DEFAULT_ORB_CHAT: Readonly<OrbChatSettings> = { enabled: true, hotkey: ORB_CHAT_HOTKEY, listen: true, persist: true, quickEnd: true, rate: 115 };

/** Đọc cài đặt từ `settings.features.orbchat` của snapshot (dữ liệu KHÔNG tin cậy): sai/thiếu → mặc định. */
export function parseOrbChatSettings(raw: unknown): OrbChatSettings {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_ORB_CHAT.enabled,
    hotkey: typeof r.hotkey === "string" && r.hotkey.length <= 64 ? r.hotkey : DEFAULT_ORB_CHAT.hotkey,
    listen: typeof r.listen === "boolean" ? r.listen : DEFAULT_ORB_CHAT.listen,
    persist: typeof r.persist === "boolean" ? r.persist : DEFAULT_ORB_CHAT.persist,
    quickEnd: typeof r.quickEnd === "boolean" ? r.quickEnd : DEFAULT_ORB_CHAT.quickEnd,
    rate: validRate(r.rate) ? r.rate : DEFAULT_ORB_CHAT.rate,
  };
}

export type OrbChatMode = "live" | "text";

export interface OrbChatState {
  /** Bóng trò chuyện đang mở. */
  open: boolean;
  /** Đang đóng (đợi Live dừng xong). */
  closing: boolean;
  /** Live đang chạy ở đâu đó (island thường hoặc Orb). */
  liveOn: boolean;
  /** Giọng nói sẵn sàng? null = chưa biết (thử Live; thiếu giọng thì LiveView tự báo). */
  voiceReady: boolean | null;
  listen: boolean;
}

export type OrbChatDecision =
  | { kind: "open"; mode: OrbChatMode; /** Đang Live ở phiên khác: dừng nó (đã lưu) và sang phiên mới. */ replaceLive: boolean }
  | { kind: "close" };

export function decideOrbChat(s: OrbChatState): OrbChatDecision {
  if (s.open && !s.closing) return { kind: "close" };
  const mode: OrbChatMode = s.listen && s.voiceReady !== false ? "live" : "text";
  return { kind: "open", mode, replaceLive: s.liveOn && !s.open };
}

/** Lý do tắt (ở Cài đặt › Phím tắt) cho trình điều phối phím. */
export const ORB_CHAT_OFF_REASON = "feature-orbchat";

/* ----------------------------------------------------------------- Phụ đề */

export interface CaptionSource {
  /** Lời người dùng (nhận dạng được) và lời AI đang nói (từ màn Live). */
  you: string;
  ai: string;
  /** Câu trả lời mới nhất (chế độ ô nhập). */
  reply: string;
  assistant: SmartAssistantState;
  failed: boolean;
}
/** note: thông báo của hệ thống (đã kết thúc, lý do dừng). error có text rỗng = dùng câu mặc định "không mở được micro". */
export interface Caption { who: "you" | "ai" | "error" | "note"; text: string }

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Giữ phần CUỐI của câu dài (người xem cần cái đang nói), cắt ở ranh giới câu/từ, thêm "…" ở đầu. */
export function tailText(raw: string, max = 150): string {
  const s = squash(raw);
  if (s.length <= max) return s;
  const cut = s.slice(s.length - max);
  const sentence = cut.search(/[.!?…。]\s+\S/);
  if (sentence >= 0 && sentence < max * 0.6) return cut.slice(sentence + 1).trim();
  const sp = cut.indexOf(" ");
  return `…${(sp >= 0 && sp < 24 ? cut.slice(sp + 1) : cut).trim()}`;
}

/** Khung chữ dưới quả cầu chứa được chừng này ký tự (≈ 5 dòng); dài hơn thì giữ phần cuối. */
export const CAPTION_MAX = 160;
/** Câu ngắn hơn mức này đứng riêng một dòng (vừa một dòng của khung chữ). */
const LINE_CHARS = 36;
/** Dấu chấm sau số thứ tự hay chữ viết tắt ("1. Mở cài đặt", "TP. Hồ Chí Minh", "Dr. An") không kết thúc câu. */
const NOT_END = /(?:^|\s)(?:TP|TX|TT|Q|P|Dr|Mr|Mrs|Ms|St|No|vs|ThS|TS|GS|PGS|BS|KS|CN|\p{Lu}|\d+)\.$/u;

/**
 * Chia câu trả lời thành các dòng dễ đọc: sau một câu ngắn thì xuống dòng, từ câu dài trở đi để tự ngắt. Chỉ dựa vào các câu ĐÃ xong nên chữ đang chảy tới
 * không bao giờ làm phần đã hiện nhảy dòng.
 */
export function captionLines(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const s of text.split(/(?<=[.!?…。][”"’')\]]*)\s+(?=\S)/u)) {
    const fresh = cur.length < 8;
    cur = cur ? `${cur} ${s}` : s;
    if (fresh && cur.length >= 8 && cur.length <= LINE_CHARS && !NOT_END.test(cur)) { out.push(cur); cur = ""; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Chọn dòng phụ đề cho bong bóng: lỗi > đang nói (AI) > đang nghe (bạn) > đang nghĩ (câu vừa hỏi hoặc phần trả lời đang đến) > lời cuối. null = không có gì để hiện. */
export function pickCaption(src: CaptionSource, max = CAPTION_MAX): Caption | null {
  if (src.failed) return { who: "error", text: "" };
  const you = squash(src.you), ai = squash(src.ai || src.reply);
  const of = (who: "you" | "ai", t: string): Caption | null => (t ? { who, text: tailText(t, max) } : null);
  switch (src.assistant) {
    case "speaking": return of("ai", ai) ?? of("you", you);
    case "listening": return of("you", you);
    case "thinking": return of("ai", ai) ?? of("you", you);
    default: return of("ai", ai) ?? of("you", you);
  }
}

export const sameCaption = (a: Caption | null, b: Caption | null) => (a === b) || (!!a && !!b && a.who === b.who && a.text === b.text);

/** Bong bóng tự mờ sau bấy lâu kể từ lần đổi chữ cuối (ms): đủ để đọc (≈ 55 ms/ký tự), tối thiểu 2,6 s, tối đa 9 s. */
export function captionHoldMs(text: string): number {
  const n = Number.isFinite(text.length) ? text.length : 0;
  return Math.min(9000, Math.max(2600, 2200 + 55 * n));
}

/** Thời gian mờ vào/ra của bong bóng và Orb (ms): trong khoảng 150–250. */
export const ORB_CHAT_FADE_MS = 200;
export const ORB_CHAT_FADE_MS_REDUCED = 120;

/* ----------------------------------------------------------------- Chuỗi hiển thị */

/** "Trò chuyện với AI (Ctrl + Alt + Shift + O)" cho tooltip; chưa gán phím thì chỉ có nhãn. */
export function withHotkey(label: string, accelerator: string, isMac = false): string {
  return accelerator ? `${label} (${prettyAccelerator(accelerator, isMac)})` : label;
}
