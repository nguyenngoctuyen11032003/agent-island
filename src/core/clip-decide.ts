import type { ClipSettings, ClipSkipReason } from "./m8-types";
import { isPrivateClip, type ClipFormatReader } from "./clip-private";
import { MAX_IMAGE_BYTES } from "./clip-store";
import { looksLikeOtp, looksLikePassword, looksLikeSecret } from "./clip-detect";

/**
 * Quyết định một bản copy có được vào lịch sử không (Prompt 12.4). Thứ tự (lý do đầu tiên khớp được báo):
 * tắt → định dạng riêng tư → ứng dụng nguồn bị loại trừ → giống mật khẩu → giống OTP → giống khóa/bí mật → quá dài.
 * Trùng nội dung KHÔNG xét ở đây (kho lịch sử tự đưa lên đầu).
 */
export type ClipDecision = { store: true } | { store: false; reason: ClipSkipReason };

/** Định dạng clipboard: đối tượng đọc được (Electron `clipboard`) hoặc chỉ danh sách tên (không đọc được giá trị → CanIncludeInClipboardHistory coi là riêng tư). */
export type ClipFormats = ClipFormatReader | readonly string[];

export type ClipRules = Pick<ClipSettings, "enabled" | "maxChars" | "skipPasswordLike" | "skipOtp" | "skipSecretLike" | "excludedApps">;

export interface DecideInput {
  text: string;
  /** Bản copy là ảnh (không có chữ): chỉ xét riêng tư, ứng dụng loại trừ và dung lượng. */
  image?: { bytes: number };
  formats?: ClipFormats;
  /** Tên tiến trình ứng dụng nguồn ("KeePass.exe", "keepass", đường dẫn đầy đủ đều được). */
  app?: string;
  settings: ClipRules;
}

/** Chuẩn hóa tên tiến trình để so sánh: bỏ đường dẫn, bỏ ".exe", hạ chữ thường. */
export function normalizeApp(app: string | undefined): string {
  if (!app) return "";
  const base = app.trim().split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().replace(/\.exe$/, "").trim();
}

export function isExcludedApp(app: string | undefined, excluded: readonly string[]): boolean {
  const a = normalizeApp(app);
  return a !== "" && excluded.some((e) => normalizeApp(e) === a);
}

/**
 * Bộ gõ tiếng Việt (UniKey, EVKey, OpenKey, GoTiengViet, VietKey): ở chế độ gõ qua clipboard chúng đặt từng mẩu đang gõ vào clipboard rồi dán,
 * không trả nội dung cũ lại, nên đó không phải bản copy của người dùng. Cài sẵn, không sửa được, KHÔNG thuộc `excludedApps` (bỏ im lặng,
 * không báo lastSkip mỗi phím). Nhận theo tên tiến trình chứ không đoán theo độ dài/dấu, để bản copy ngắn thật vẫn được giữ.
 * `vknt` (VietKey) theo trí nhớ, chưa kiểm trên máy thật.
 */
export const INPUT_METHOD_APPS = ["unikeynt", "unikey", "evkey", "evkey32", "evkey64", "openkey", "openkey32", "openkey64", "gotiengviet", "vietkey", "vknt"] as const;
/** Khớp cả bản có hậu tố (vd "UniKeyNT (1)"), không khớp tên khác chỉ bắt đầu giống ("unikeyhelper"). */
const IME_RE = /^(unikey(nt)?|evkey(32|64)?|openkey(32|64)?|gotiengviet|vietkey|vknt)(?![a-z])/;
export function isInputMethodApp(app: string | undefined): boolean {
  return IME_RE.test(normalizeApp(app));
}

function asReader(f: ClipFormats | undefined): ClipFormatReader | undefined {
  if (!f) return undefined;
  if (!Array.isArray(f)) return f as ClipFormatReader;
  const names = new Set((f as readonly string[]).map((x) => x.toLowerCase()));
  return {
    has: (n) => names.has(n.toLowerCase()),
    // Chỉ có tên định dạng: không đọc được giá trị DWORD → ném lỗi → isPrivateClip coi là riêng tư (bỏ nhầm còn hơn lưu nhầm).
    readBuffer: () => { throw new Error("không đọc được giá trị định dạng"); },
  };
}

export function decideClip(i: DecideInput): ClipDecision {
  const s = i.settings;
  if (!s.enabled) return { store: false, reason: "disabled" };
  const reader = asReader(i.formats);
  if (reader && isPrivateClip(reader)) return { store: false, reason: "private-format" };
  if (isExcludedApp(i.app, s.excludedApps)) return { store: false, reason: "excluded-app" };
  if (i.image) return i.image.bytes > MAX_IMAGE_BYTES ? { store: false, reason: "too-large" } : { store: true };
  const text = i.text;
  // Không có chữ để lưu: không phải "bỏ qua" đáng báo; coi như không có gì mới.
  if (text.trim() === "") return { store: false, reason: "duplicate" };
  // Văn bản vượt xa giới hạn: không chạy mật khẩu/OTP (chỉ áp cho chuỗi ngắn), khóa bí mật chỉ xét phần đầu để khỏi tốn CPU.
  const huge = text.length > Math.max(s.maxChars, 1) * 4;
  if (!huge) {
    if (s.skipPasswordLike && looksLikePassword(text)) return { store: false, reason: "password-like" };
    if (s.skipOtp && looksLikeOtp(text)) return { store: false, reason: "otp" };
  }
  if (s.skipSecretLike && looksLikeSecret(huge ? text.slice(0, 2000) : text)) return { store: false, reason: "secret" };
  if (text.length > s.maxChars) return { store: false, reason: "too-long" };
  return { store: true };
}
