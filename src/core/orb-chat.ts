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
  /** Nói xong chờ ngắn hơn rồi làm luôn. */
  quickEnd: boolean;
  /** Tốc độ giọng đọc (phần trăm). */
  rate: number;
}
export const VOICE_RATES: readonly number[] = [100, 115, 130];
export const validRate = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 80 && v <= 150;
export const DEFAULT_ORB_CHAT: Readonly<OrbChatSettings> = { enabled: true, hotkey: ORB_CHAT_HOTKEY, listen: true, quickEnd: true, rate: 115 };

/** Đọc cài đặt từ `settings.features.orbchat` của snapshot (dữ liệu KHÔNG tin cậy): sai/thiếu → mặc định. */
export function parseOrbChatSettings(raw: unknown): OrbChatSettings {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : DEFAULT_ORB_CHAT.enabled,
    hotkey: typeof r.hotkey === "string" && r.hotkey.length <= 64 ? r.hotkey : DEFAULT_ORB_CHAT.hotkey,
    listen: typeof r.listen === "boolean" ? r.listen : DEFAULT_ORB_CHAT.listen,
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

/** Trần chữ của khung (câu trả lời dài thì cuộn trong khung); quá trần thì giữ phần ĐẦU. */
export const CAPTION_MAX = 8000;
const head = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);

/**
 * Khung chữ cuộn tới đâu khi chữ đổi: "top" = lượt mới (đọc từ đầu), "bottom" = chữ đang chảy tới và người dùng đang ở cuối, "keep" = để yên.
 * Đuôi câu được phép đổi vài ký tự (định dạng markdown đóng lại) mà vẫn tính là cùng một lượt.
 */
export function shouldFollow(prev: string, next: string, stick: boolean): "top" | "bottom" | "keep" {
  if (!prev || !next.startsWith(prev.slice(0, Math.max(Math.ceil(prev.length / 2), prev.length - 24)))) return "top";
  return stick && next.length > prev.length ? "bottom" : "keep";
}

/** Chọn dòng phụ đề cho bong bóng: lỗi > đang nói (AI) > đang nghe (bạn) > đang nghĩ (câu vừa hỏi hoặc phần trả lời đang đến) > lời cuối. null = không có gì để hiện. */
export function pickCaption(src: CaptionSource, max = CAPTION_MAX): Caption | null {
  if (src.failed) return { who: "error", text: "" };
  // Lời AI là markdown thô: giữ nguyên xuống dòng cho bong bóng dựng đoạn và danh sách.
  const you = squash(src.you), ai = (src.ai || src.reply).trim();
  const of = (who: "you" | "ai", t: string): Caption | null => (t ? { who, text: head(t, max) } : null);
  switch (src.assistant) {
    case "speaking": return of("ai", ai) ?? of("you", you);
    case "listening": return of("you", you);
    case "thinking": return of("ai", ai) ?? of("you", you);
    default: return of("ai", ai) ?? of("you", you);
  }
}

export const sameCaption = (a: Caption | null, b: Caption | null) => (a === b) || (!!a && !!b && a.who === b.who && a.text === b.text);

/** Bong bóng tự mờ sau bấy lâu kể từ lần đổi chữ cuối (ms): đủ để đọc (≈ 55 ms/ký tự), tối thiểu 2,6 s, tối đa 30 s. */
export function captionHoldMs(text: string): number {
  const n = Number.isFinite(text.length) ? text.length : 0;
  return Math.min(30_000, Math.max(2600, 2200 + 55 * n));
}

/** Thời gian mờ vào/ra của bong bóng và Orb (ms): trong khoảng 150–250. */
export const ORB_CHAT_FADE_MS = 200;
export const ORB_CHAT_FADE_MS_REDUCED = 120;

/* ----------------------------------------------------------------- Chuỗi hiển thị */

/** "Trò chuyện với AI (Ctrl + Alt + Shift + O)" cho tooltip; chưa gán phím thì chỉ có nhãn. */
export function withHotkey(label: string, accelerator: string, isMac = false): string {
  return accelerator ? `${label} (${prettyAccelerator(accelerator, isMac)})` : label;
}

/**
 * Bấm nút mic trên bong bóng. Tắt mic là chuyển sang GÕ: bóng phải ở lại, kể cả khi nó tự hiện cạnh Orb (mở trợ lý trong island rồi thu về)
 * chứ không mở bằng phím tắt; không "nhận" bóng thì Live vừa dừng là Orb thu luôn.
 */
export function micStep(o: { open: boolean; live: boolean; mode: OrbChatMode }): { action: "start" | "end"; patch?: { open?: true; mode: OrbChatMode }; releaseKeyboard: boolean } {
  if (o.live) return { action: "end", patch: { open: true, mode: "text" }, releaseKeyboard: false };
  return o.open ? { action: "start", patch: { mode: "live" }, releaseKeyboard: o.mode === "text" } : { action: "start", releaseKeyboard: false };
}
