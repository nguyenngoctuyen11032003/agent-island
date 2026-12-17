import type { NoteFail } from "./api";
import type { HotkeyReason } from "./api";
import type { NotesKey, Tn } from "./i18n";

/** Phần thuần của giao diện ghi chú (test được không cần React). */

/** Đường dẫn Windows đầy đủ ("C:\x", "C:/x", "\\\\máy\\chia-sẻ") hoặc rỗng (dùng mặc định). */
export function isFullPath(s: string): boolean {
  const v = s.trim();
  if (v === "") return true;
  if (v.length > 400 || v.includes("\u0000")) return false;
  return /^[A-Za-z]:[\\/]/.test(v) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(v);
}

/** Mã lỗi của kênh `note:*` → chuỗi giao diện. Mã không biết: kèm thông điệp từ main. */
export function failText(t: Tn, f: NoteFail): string {
  const known: Record<string, NotesKey> = { disabled: "errDisabled", empty: "errEmpty", untrusted: "errUntrusted", "voice-off": "voiceOff", unavailable: "voiceUnavailable", "no-export-dir": "exportNoDir" };
  const k = known[f.code];
  return k ? t(k) : t("errGeneric", { msg: f.message });
}

export const hotkeyReasonKey = (r: HotkeyReason): NotesKey =>
  r === "taken" ? "setHotkeyTaken" : r === "conflict-app" ? "setHotkeyApp" : r === "unsupported" ? "setHotkeyUnsupported" : r === "invalid" ? "setHotkeyInvalid" : "setHotkeyOk";

/** Ngày giờ ngắn theo ngôn ngữ giao diện; ts hỏng → "". */
export function formatWhen(ts: number, lang: "vi" | "en", now = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const d = new Date(ts);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  try {
    return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", sameDay ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }).format(d);
  } catch { return d.toISOString().slice(0, 16).replace("T", " "); }
}

/** mm:ss từ số ms (ghi âm). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Xem trước nội dung: bỏ khoảng trắng thừa, cắt ở `max` ký tự. */
export function previewText(body: string, max = 600): string {
  const t = body.replace(/\r\n/g, "\n").trim();
  const cps = Array.from(t);
  return cps.length > max ? cps.slice(0, max).join("") + "…" : t;
}
