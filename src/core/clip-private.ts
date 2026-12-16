/**
 * Bản copy mà ứng dụng nguồn đánh dấu "đừng theo dõi" (trình quản lý mật khẩu: KeePass, Bitwarden, 1Password…).
 * Cùng tín hiệu mà Lịch sử clipboard của Windows tôn trọng:
 * - có định dạng `ExcludeClipboardContentFromMonitorProcessing` hoặc `Clipboard Viewer Ignore` → riêng tư;
 * - có `CanIncludeInClipboardHistory` mà DWORD = 0 (hoặc không đọc được) → riêng tư.
 * Tham khảo hành vi: quiera-island `platform/windows/clipboard.rs` (GPL-3.0).
 */
export interface ClipFormatReader {
  has(format: string): boolean;
  /** Buffer của Node (core/ dùng chung với renderer nên không nhắc tới kiểu Buffer). */
  readBuffer(format: string): { length: number; readUInt32LE(offset: number): number };
}

export const PRIVATE_FORMATS = ["ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore"] as const;
export const HISTORY_FORMAT = "CanIncludeInClipboardHistory";

export function isPrivateClip(r: ClipFormatReader): boolean {
  try {
    if (PRIVATE_FORMATS.some((f) => r.has(f))) return true;
    if (!r.has(HISTORY_FORMAT)) return false;
    const b = r.readBuffer(HISTORY_FORMAT);
    return b.length < 4 || b.readUInt32LE(0) === 0;
  } catch {
    // Không đọc được clipboard: coi là riêng tư (bỏ qua còn hơn lưu nhầm mật khẩu).
    return true;
  }
}
