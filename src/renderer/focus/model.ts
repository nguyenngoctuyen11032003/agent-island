/** Logic thuần của giao diện Tập trung (không React, không window): định dạng, tiến độ mục tiêu, hình học biểu đồ SVG, danh sách ứng dụng. */
import { normalizeAppList } from "../../core/focus-block";
import type { FocusSessionState } from "../../core/m8-types";
import type { Tl } from "./i18n";

const MIN = 60_000;

/** Đồng hồ đếm ngược mm:ss (hoặc h:mm:ss khi ≥ 1 giờ). Âm/NaN → 00:00. */
export function fmtClock(msLeft: number): string {
  const total = Number.isFinite(msLeft) ? Math.max(0, Math.ceil(msLeft / 1000)) : 0;
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** Thời lượng đọc được: "dưới 1 phút", "25 phút", "2 giờ", "1 giờ 5 phút". Làm tròn xuống phút. */
export function fmtDuration(ms: number, t: Tl): string {
  const mins = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / MIN)) : 0;
  if (mins < 1) return t("durLess");
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h === 0) return t("durMin", { m });
  return m === 0 ? t("durH", { h }) : t("durHM", { h, m });
}

export interface GoalView { hasGoal: boolean; pct: number; reached: boolean }
/** Tiến độ mục tiêu ngày: pct ∈ [0, 100] (kẹp), reached khi ≥ mục tiêu. Mục tiêu 0 = không dùng. */
export function goalProgress(todayMs: number, goalMin: number): GoalView {
  if (!Number.isFinite(goalMin) || goalMin <= 0) return { hasGoal: false, pct: 0, reached: false };
  const ratio = Math.max(0, todayMs) / (goalMin * MIN);
  return { hasGoal: true, pct: Math.min(100, Math.round(ratio * 100)), reached: ratio >= 1 };
}

export interface Bar { x: number; y: number; w: number; h: number; ms: number; today: boolean }
export interface WeekChart { w: number; h: number; bars: Bar[]; goalY?: number }
export const CHART = { w: 140, h: 56, top: 4, base: 46 } as const;
/**
 * Hình học biểu đồ cột 7 ngày trong viewBox CHART.w × CHART.h (đơn vị SVG, không phải px màn hình).
 * Trục dọc co theo max(giá trị lớn nhất, mục tiêu) để vạch mục tiêu luôn nằm trong khung; mọi cột có chiều cao ≥ 1 nếu ms > 0.
 */
export function weekChart(last7: readonly number[], goalMin: number): WeekChart {
  const vals = Array.from({ length: 7 }, (_, i) => { const v = last7[i]; return typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0; });
  const goalMs = Number.isFinite(goalMin) && goalMin > 0 ? goalMin * MIN : 0;
  const max = Math.max(...vals, goalMs, 1);
  const span = CHART.base - CHART.top;
  const slot = CHART.w / 7, w = slot * 0.6;
  const bars = vals.map((ms, i): Bar => {
    const h = ms > 0 ? Math.max(1, (ms / max) * span) : 0;
    return { x: i * slot + (slot - w) / 2, y: CHART.base - h, w, h, ms, today: i === 6 };
  });
  return { w: CHART.w, h: CHART.h, bars, goalY: goalMs > 0 ? CHART.base - (goalMs / max) * span : undefined };
}

/** Nhãn thứ cho 7 cột, cũ → mới, tính từ `now` (giờ địa phương). */
export function weekdayLabels(now: number, lang: string): string[] {
  const fmt = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", { weekday: "short" });
  const d = new Date(now);
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (6 - i))));
}

/** Văn bản người dùng nhập (mỗi dòng/dấu phẩy/chấm phẩy một ứng dụng) → danh sách chuẩn hóa (chữ thường, bỏ trùng, tối đa 64). */
export function parseAppsText(text: string): string[] {
  return normalizeAppList(text.split(/[\n,;]+/).map((s) => s.trim()));
}
export const appsToText = (apps: readonly string[]): string => apps.join("\n");
export const MAX_APPS = 64;

/** Trạng thái đang chạy: còn lại bao nhiêu ms. */
export const msLeft = (s: Pick<FocusSessionState, "phase" | "endsAt">, now: number): number => (s.phase === "idle" ? 0 : Math.max(0, s.endsAt - now));

/** Tên việc cho danh sách thống kê: rỗng → nhãn "(chưa đặt tên)". */
export const taskLabel = (task: string, t: Tl): string => (task ? task : t("noName"));

/** Lọc gợi ý theo chữ đang gõ (không phân biệt hoa thường), tối đa 5, bỏ trùng tên. */
export function filterSuggestions<T extends { title: string }>(list: readonly T[], query: string, limit = 5): T[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: T[] = [];
  for (const s of list) {
    const key = s.title.trim().toLowerCase();
    if (!key || seen.has(key) || (q && !key.includes(q))) continue;
    seen.add(key); out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

/** Chuỗi trong ô số phút → số phút hợp lệ (kẹp 1..600); null = đang gõ dở (ô trống), giữ nguyên chữ. */
export function parseMinutes(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(600, Math.round(n))) : null;
}
