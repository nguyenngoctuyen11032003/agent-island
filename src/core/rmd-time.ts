/**
 * Lời nhắc M8: số học lịch theo MÚI GIỜ TIÊM VÀO (thuần, không đụng Date.now, không đọc múi giờ hệ thống trừ `localZone`).
 * Test dùng `fixedZone(+420)` để kết quả không phụ thuộc máy chạy test. Mốc thời gian luôn là epoch ms UTC.
 */

export interface ZoneParts {
  y: number;
  /** 1–12 */
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
  /** 0 = Chủ nhật … 6 = Thứ bảy */
  dow: number;
}

export interface Zone {
  parts(epoch: number): ZoneParts;
  /** Dựng epoch từ giờ địa phương; tràn ngày/tháng/giờ được chuẩn hóa (d = 32 là ngày 1 tháng sau). */
  make(y: number, mo: number, d: number, h: number, mi: number): number;
}

/** Múi giờ cố định (phút lệch so với UTC, ví dụ +420 cho Việt Nam). Không có giờ mùa hè. */
export function fixedZone(offsetMin: number): Zone {
  const off = offsetMin * 60_000;
  return {
    parts(epoch) {
      const dt = new Date(epoch + off);
      return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), h: dt.getUTCHours(), mi: dt.getUTCMinutes(), s: dt.getUTCSeconds(), dow: dt.getUTCDay() };
    },
    make: (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - off,
  };
}

/** Múi giờ của máy (dùng trong app thật). */
export const localZone: Zone = {
  parts(epoch) {
    const dt = new Date(epoch);
    return { y: dt.getFullYear(), mo: dt.getMonth() + 1, d: dt.getDate(), h: dt.getHours(), mi: dt.getMinutes(), s: dt.getSeconds(), dow: dt.getDay() };
  },
  make: (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime(),
};

/** Cùng giờ:phút, lệch `n` ngày lịch (đúng cả khi có giờ mùa hè). */
export function addDays(z: Zone, epoch: number, n: number): number {
  const p = z.parts(epoch);
  return z.make(p.y, p.mo, p.d + n, p.h, p.mi);
}

/** Epoch của 00:00 ngày chứa `epoch`. */
export function startOfDay(z: Zone, epoch: number): number {
  const p = z.parts(epoch);
  return z.make(p.y, p.mo, p.d, 0, 0);
}

/** Số ngày lịch từ ngày của `from` tới ngày của `to` (có thể âm). */
export function dayDiff(z: Zone, from: number, to: number): number {
  const a = z.parts(from), b = z.parts(to);
  return Math.round((Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / 86_400_000);
}

/** Thứ trong tuần (0 = CN) của một ngày lịch (không phụ thuộc múi giờ). */
export function weekdayOf(y: number, mo: number, d: number): number {
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

export function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Phút trong ngày (0–1439) trên đồng hồ địa phương. */
export const wallOf = (z: Zone, at: number): number => { const p = z.parts(at); return p.h * 60 + p.mi; };

/**
 * Lần kế tiếp (> `after`) của lặp "daily"/"weekdays". `wall` = giờ gốc người dùng đặt (phút trong ngày); thiếu thì lấy giờ:phút của `at`.
 * Có `wall` thì ngày đổi giờ mùa hè không có 02:30 (nổ lúc 03:30) không làm mọi ngày sau trôi theo.
 */
export function nextRepeat(z: Zone, at: number, after: number, repeat: "daily" | "weekdays", wall = wallOf(z, at)): number {
  const p = { ...z.parts(at), h: Math.floor(wall / 60), mi: wall % 60 };
  let day = dayDiff(z, at, after);
  if (day < 0) day = 0;
  for (let i = 0; i < 400; i++, day++) {
    const cand = z.make(p.y, p.mo, p.d + day, p.h, p.mi);
    if (cand <= after) continue;
    if (repeat === "weekdays") { const w = z.parts(cand).dow; if (w === 0 || w === 6) continue; }
    return cand;
  }
  return after + 86_400_000;
}

/** Mốc lặp đang chờ không còn khớp giờ gốc (máy đổi múi giờ) → dời về đúng giờ gốc theo đồng hồ hiện tại; khớp thì giữ nguyên. */
export function realignRepeat(z: Zone, at: number, repeat: "daily" | "weekdays", wall: number): number {
  const p = z.parts(at);
  if (z.make(p.y, p.mo, p.d, Math.floor(wall / 60), wall % 60) === at) return at;
  return nextRepeat(z, at - 2 * 86_400_000, at - 86_400_000 + 1000, repeat, wall); // lần trước (nếu có) đã nổ đúng một ngày trước mốc này
}

// ───────────────────────── Hiển thị ─────────────────────────

export type RmdLang = "vi" | "en";
const pad = (n: number) => String(n).padStart(2, "0");

const VI_DOW = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const EN_DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function formatClock(h: number, mi: number, lang: RmdLang): string {
  if (lang === "vi") return `${pad(h)}:${pad(mi)}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(mi)} ${h < 12 ? "AM" : "PM"}`;
}

/** "hôm nay 15:00", "ngày mai 09:00", "Thứ hai 21/12 10:00" (en: "today 3:00 PM", "Monday 12/21 10:00 AM"). */
export function formatWhen(at: number, now: number, z: Zone, lang: RmdLang): string {
  if (!Number.isFinite(at)) return "";
  const p = z.parts(at);
  const clock = formatClock(p.h, p.mi, lang);
  const diff = dayDiff(z, now, at);
  if (diff === 0) return `${lang === "vi" ? "hôm nay" : "today"} ${clock}`;
  if (diff === 1) return `${lang === "vi" ? "ngày mai" : "tomorrow"} ${clock}`;
  if (lang === "vi") return `${VI_DOW[p.dow]} ${pad(p.d)}/${pad(p.mo)}${p.y !== z.parts(now).y ? `/${p.y}` : ""} ${clock}`;
  return `${EN_DOW[p.dow]} ${pad(p.mo)}/${pad(p.d)}${p.y !== z.parts(now).y ? `/${p.y}` : ""} ${clock}`;
}

/** "20 phút", "2 giờ 5 phút" (en: "20 min", "2 h 5 min"). */
export function formatDuration(ms: number, lang: RmdLang): string {
  const total = Math.max(0, Math.round(ms / 60_000));
  if (total < 1) return lang === "vi" ? "dưới 1 phút" : "under 1 min";
  const d = Math.floor(total / 1440), h = Math.floor((total % 1440) / 60), m = total % 60;
  const parts: string[] = [];
  if (lang === "vi") { if (d) parts.push(`${d} ngày`); if (h) parts.push(`${h} giờ`); if (m) parts.push(`${m} phút`); }
  else { if (d) parts.push(`${d} d`); if (h) parts.push(`${h} h`); if (m) parts.push(`${m} min`); }
  return parts.slice(0, 2).join(" ");
}

export function repeatLabel(repeat: "once" | "daily" | "weekdays" | undefined, lang: RmdLang): string {
  if (repeat === "daily") return lang === "vi" ? "mỗi ngày" : "every day";
  if (repeat === "weekdays") return lang === "vi" ? "các ngày trong tuần" : "every weekday";
  return "";
}
