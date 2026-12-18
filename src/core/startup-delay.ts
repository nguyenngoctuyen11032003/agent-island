/**
 * Lõi thuần: khởi động cùng Windows TRỄ vài giây sau khi đăng nhập (Gói 12, Prompt 16.1) để không tranh tài nguyên với Windows lúc
 * đang nạp phiên làm việc. Không import electron.
 *
 * Mục tự khởi động (HKCU\...\Run) do Electron ghi kèm cờ AUTOSTART_FLAG; app thấy cờ thì chờ `delaySec` giây (đọc từ cài đặt) rồi mới
 * dựng cửa sổ và module. Mở bằng tay (không có cờ) thì KHÔNG chờ.
 */

/** Cờ dòng lệnh của mục tự khởi động. Phải trùng giữa lúc ghi (setLoginItemSettings) và lúc đọc (argv). */
export const AUTOSTART_FLAG = "--autostart";
export const DEFAULT_DELAY_SEC = 8;
export const MAX_DELAY_SEC = 120;

export function isAutostartLaunch(argv: readonly string[]): boolean {
  return argv.includes(AUTOSTART_FLAG);
}

/** Số giây trễ từ giá trị cài đặt chưa tin cậy: không phải số → mặc định; kẹp 0..MAX (0 = không trễ). */
export function resolveDelaySec(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_DELAY_SEC;
  return Math.min(MAX_DELAY_SEC, Math.max(0, Math.round(n)));
}

/** Trễ (ms) áp dụng cho lần mở này: chỉ khi mở bởi mục tự khởi động. */
export function startupDelayMs(argv: readonly string[], rawDelaySec: unknown): number {
  return isAutostartLaunch(argv) ? resolveDelaySec(rawDelaySec) * 1000 : 0;
}

/** Thời gian hạ ưu tiên tiến trình chính sau khi tự khởi động (để Windows nạp xong phiên làm việc trước). */
export const SETTLE_MS = 60_000;
