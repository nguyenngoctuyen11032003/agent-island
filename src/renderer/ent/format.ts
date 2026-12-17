// Định dạng thuần dùng chung của M5-ui (không phụ thuộc React/DOM). Dấu thập phân theo ngôn ngữ: vi dùng ",", en dùng ".".
import type { Lang } from "../i18n";

/** Số thập phân `digits` chữ số, bỏ ",0" thừa. */
export function decimal(n: number, digits: number, lang: Lang): string {
  let s = (Number.isFinite(n) ? n : 0).toFixed(digits);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return lang === "vi" ? s.replace(".", ",") : s;
}

/** Cắt cuối chuỗi theo ký tự Unicode, thêm "…". */
export function clipText(s: string, max: number): string {
  const a = [...String(s ?? "")];
  return a.length > max ? `${a.slice(0, Math.max(1, max - 1)).join("")}…` : a.join("");
}

/** Cắt tên tệp ở giữa, giữ phần mở rộng: "bao-cao-quy-3-final.pdf" → "bao-cao-q…nal.pdf". */
export function clipName(name: string, max: number): string {
  const a = [...String(name ?? "")];
  if (a.length <= max) return a.join("");
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 6 ? [...name.slice(dot)] : [];
  const stem = ext.length ? [...name.slice(0, dot)] : a;
  const room = Math.max(3, max - ext.length - 1);
  const head = Math.ceil(room * 0.6), tail = Math.max(1, room - head);
  return `${stem.slice(0, head).join("")}…${stem.slice(-tail).join("")}${ext.join("")}`;
}

/** Dung lượng: 842 B, 12,4 KB, 1,2 GB (hệ 1024). */
export function formatBytes(n: number, lang: Lang): string {
  const v = Math.max(0, Number(n) || 0);
  if (v < 1024) return `${Math.round(v)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let x = v / 1024, i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${decimal(x, x >= 100 ? 0 : 1, lang)} ${units[i]}`;
}

export const formatRate = (bps: number, lang: Lang): string => `${formatBytes(bps, lang)}/s`;

/** Lệch lời bài hát: "+0,5 s", "−1 s", "0 s". Dấu trừ dùng U+2212 để không bị đọc như gạch nối. */
export function formatOffset(ms: number, lang: Lang): string {
  const v = Math.round(Number(ms) || 0);
  if (v === 0) return "0 s";
  return `${v > 0 ? "+" : "\u2212"}${decimal(Math.abs(v) / 1000, 1, lang)} s`;
}

/** "X giờ Y phút" theo hai hàm tra chuỗi của người gọi (giờ/phút); dưới 1 phút trả null để người gọi chọn câu riêng. */
export function hoursMinutes(ms: number): { h: number; m: number } | null {
  const total = Math.floor(Math.max(0, Number(ms) || 0) / 60_000);
  return total < 1 ? null : { h: Math.floor(total / 60), m: total % 60 };
}
