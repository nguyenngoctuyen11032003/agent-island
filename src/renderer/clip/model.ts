import type { ClipSkipReason } from "../../core/m8-types";
import { DEFAULT_CLIP_EXCLUDED_APPS } from "../../core/m8-types";
import type { ClipStatusView } from "./api";
import type { ClpKey, Tc } from "./i18n";

export type ClipState = "off" | "ram" | "encrypted" | "ram-fallback";

/** Trạng thái hiển thị: tắt / chỉ RAM / đã mã hóa trên đĩa / muốn lưu đĩa nhưng không mã hóa được (vẫn chỉ RAM). */
export function clipState(s: ClipStatusView | null): ClipState {
  if (!s || !s.enabled || !s.watching) return "off";
  if (s.persisted && s.encrypted) return "encrypted";
  if (s.persistWanted && !s.encrypted) return "ram-fallback";
  return "ram";
}
export const STATE_KEY: Record<ClipState, ClpKey> = { off: "stOff", ram: "stRam", encrypted: "stEncrypted", "ram-fallback": "stRamFallback" };

export const SKIP_KEY: Record<ClipSkipReason, ClpKey> = {
  "private-format": "why_private", "excluded-app": "why_app", "password-like": "why_password", otp: "why_otp", secret: "why_secret", "too-long": "why_long", "too-large": "why_large", duplicate: "why_dup", disabled: "why_off",
};

/** Một dòng xem trước: gộp khoảng trắng, cắt `max` ký tự. */
export function previewText(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

/** "vừa xong" / "5 phút trước" / "3 giờ trước" / "2 ngày trước". */
export function ageLabel(now: number, ts: number, t: Tc): string {
  const min = Math.max(0, Math.floor((now - ts) / 60_000));
  if (min < 1) return t("justNow");
  if (min < 60) return t("minAgo", { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t("hrAgo", { n: h });
  return t("dayAgo", { n: Math.floor(h / 24) });
}

// ───────────────────────── Cài đặt: ứng dụng loại trừ, thời gian giữ ─────────────────────────
export const TTL_OPTIONS = [10, 60, 360, 1440, 4320, 10080] as const;
export const MAX_EXCLUDED = 64;
export const ITEMS_LIMITS = { min: 5, max: 200, step: 5 } as const;

/** Gần nhất trong TTL_OPTIONS (giá trị lạ từ file cài đặt vẫn chọn được một mục hợp lệ trong danh sách thả). */
export function nearestTtl(min: number): number {
  return TTL_OPTIONS.reduce((best, o) => (Math.abs(o - min) < Math.abs(best - min) ? o : best), TTL_OPTIONS[0] as number);
}

/** Chuẩn hóa tên ứng dụng người dùng nhập: bỏ đường dẫn, hạ chữ thường, thêm ".exe" nếu chưa có đuôi. null nếu không hợp lệ. */
export function normalizeAppInput(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (/[\\/]/.test(s)) s = s.split(/[\\/]/).pop() ?? "";
  s = s.trim();
  if (!s || s.length > 80 || /[\u0000-\u001f<>:"|?*\s]/.test(s)) return null;
  if (!/^[\p{L}\p{N}._+-]+$/u.test(s) || /^\.+$/.test(s)) return null;
  return /\.[a-z0-9]{1,5}$/.test(s) ? s : `${s}.exe`;
}

export type AddAppResult = { ok: true; list: string[] } | { ok: false; reason: "bad" | "dup" | "full" };
export function addExcludedApp(list: readonly string[], raw: string): AddAppResult {
  const n = normalizeAppInput(raw);
  if (!n) return { ok: false, reason: "bad" };
  if (list.includes(n)) return { ok: false, reason: "dup" };
  if (list.length >= MAX_EXCLUDED) return { ok: false, reason: "full" };
  return { ok: true, list: [...list, n] };
}
export const removeExcludedApp = (list: readonly string[], app: string): string[] => list.filter((a) => a !== app);
export const defaultExcludedApps = (): string[] => [...DEFAULT_CLIP_EXCLUDED_APPS];
