/** Chụp màn hình (M8, công cụ "screenshot"): tên tệp, kiểm thư mục lưu, cắt vùng. Hàm thuần, đường dẫn/đồng hồ truyền vào. */
export const SHOT_SUBDIR = "AgentIsland";
export const MAX_PATH_CHARS = 400;
export interface Region { x: number; y: number; width: number; height: number }

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** "AgentIsland-2026-12-17_15-04-05.png" theo giờ địa phương của `d`. `n` > 0 thêm hậu tố "-2", "-3"… khi trùng. */
export function shotFileName(d: Date, n = 0): string {
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `AgentIsland-${stamp}${n > 0 ? `-${n + 1}` : ""}.png`;
}

/** Tên chưa tồn tại trong thư mục (thử tối đa 99 lần). */
export function uniqueShotName(d: Date, exists: (name: string) => boolean): string | null {
  for (let i = 0; i < 99; i++) { const name = shotFileName(d, i); if (!exists(name)) return name; }
  return null;
}

/** Thư mục lưu mặc định: Pictures\AgentIsland. */
export const defaultShotDir = (pictures: string, join: (...p: string[]) => string = (...p) => p.join("\\")): string => join(pictures, SHOT_SUBDIR);

/**
 * Thư mục lưu từ renderer phải là đường dẫn TUYỆT ĐỐI (ổ đĩa hoặc UNC), vừa phải, không ký tự điều khiển.
 * Không nhận đường dẫn tương đối hay có đoạn ".." (tránh nhảy khỏi chỗ người dùng đã chọn).
 */
export function validAbsDir(v: unknown, platform: string = "win32"): v is string {
  if (typeof v !== "string" || v.length === 0 || v.length > MAX_PATH_CHARS) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(v)) return false;
  // Ổ đĩa ("C:\" hoặc "C:/") hoặc UNC ("\\máy\chia-sẻ"); "\foo" (gốc ổ hiện tại) và "C:foo" (tương đối theo ổ) không đủ rõ.
  const abs = platform === "win32" ? /^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/.test(v) : v.startsWith("/");
  return abs && !v.split(/[\\/]+/).includes("..");
}

/** Vùng chọn (px thiết bị trên ảnh chụp, đã nhân tỉ lệ) → hộp cắt nằm trong ảnh; vùng rỗng sau khi cắt → null. */
export function clampRegion(r: unknown, w: number, h: number): Region | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  const n = (k: string) => (typeof o[k] === "number" && Number.isFinite(o[k] as number) ? Math.round(o[k] as number) : NaN);
  const x = n("x"), y = n("y"), width = n("width"), height = n("height");
  if ([x, y, width, height].some(Number.isNaN) || width <= 0 || height <= 0) return null;
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(w, x + width), y1 = Math.min(h, y + height);
  return x1 - x0 >= 1 && y1 - y0 >= 1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}
