/**
 * Tiện ích văn bản/ngày thuần cho connector Jira và Linear (13.4). Không import electron/node.
 * Văn bản từ dịch vụ ngoài là DỮ LIỆU LẠ: luôn làm sạch (ký tự điều khiển, ký tự đổi chiều chữ) và cắt độ dài trước khi đẩy lên island.
 */

/** C0/C1/DEL, soft hyphen, ký tự bidi/zero-width, dấu phân đoạn dòng, BOM, ký tự thay thế đặc biệt → khoảng trắng. */
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFC]/g;

/** Văn bản thuần ≤ `max` điểm mã (code point); quá dài thì cắt và thêm "…". Không nhận kiểu khác chuỗi (trả ""). */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string" || max <= 0) return "";
  // Cắt thô trước khi xử lý để chuỗi khổng lồ không tốn CPU.
  const s = (v.length > max * 8 + 64 ? v.slice(0, max * 8 + 64) : v).replace(BAD_CHARS, " ").replace(/\s+/g, " ").trim();
  const cps = Array.from(s);
  if (cps.length <= max) return s;
  return cps.slice(0, Math.max(0, max - 1)).join("").trimEnd() + "…";
}

/** "YYYY-MM-DD" hợp lệ (có kiểm lịch: 2026-02-30 → null). Chấp nhận phần giờ theo sau (ISO), bỏ phần giờ. */
export function parseDay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(v);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Số ngày kể từ epoch của một "YYYY-MM-DD" đã hợp lệ. */
export function dayNumber(ymd: string): number {
  const [y = 1970, m = 1, d = 1] = ymd.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Độ lệch múi giờ cục bộ (phút, dương = phía đông UTC; UTC+7 → 420) tại thời điểm `now`. */
export function localTzOffsetMin(now: number): number {
  const o = -new Date(now).getTimezoneOffset();
  return Number.isFinite(o) ? o : 0;
}

/** Ngày hôm nay (YYYY-MM-DD) theo múi giờ lệch `tzOffsetMin` phút so với UTC. */
export function todayIn(now: number, tzOffsetMin: number): string {
  return new Date(now + tzOffsetMin * 60_000).toISOString().slice(0, 10);
}
