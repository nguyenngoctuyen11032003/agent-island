import { justEndedComposition } from "./i18n/ime";
import launcherI18n from "./i18n/launcher";

/** Phần thuần của Launcher (kiểm thử được không cần DOM). */
export type LauncherLang = "vi" | "en";
type Key = keyof typeof launcherI18n.vi;

/** Tra chuỗi Launcher (vi/en) và thay `{x}`. */
export function lt(lang: LauncherLang, key: Key, vars?: Record<string, string | number>): string {
  const s = (launcherI18n[lang] as Record<string, string>)[key] ?? (launcherI18n.vi as Record<string, string>)[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Bộ gõ (Telex/VNI, CJK) đang ghép chữ: phím lúc đó thuộc về bộ gõ, Launcher không được xử lý (Enter chọn dấu ≠ mở kết quả). */
export const isComposing = (e: { isComposing?: boolean; keyCode?: number }): boolean => !!e.isComposing || e.keyCode === 229 || justEndedComposition();

export type LauncherKeyAction =
  | { type: "none" }
  | { type: "hide" }
  | { type: "move"; to: number }
  | { type: "run"; index: number; alt: boolean };

export const PAGE = 5;

/**
 * Phím trong Launcher: mũi tên / PageUp/PageDown / Ctrl+Home/End chọn kết quả, Enter mở (Shift hoặc Alt+Enter: hiện trong thư mục), Esc đóng.
 * Không làm gì khi đang ghép chữ (IME).
 */
export function launcherKey(e: { key: string; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; isComposing?: boolean; keyCode?: number }, sel: number, count: number): LauncherKeyAction {
  if (isComposing(e)) return { type: "none" };
  const to = (n: number): LauncherKeyAction => ({ type: "move", to: count ? Math.max(0, Math.min(count - 1, n)) : 0 });
  switch (e.key) {
    case "Escape": return { type: "hide" };
    case "ArrowDown": return to(sel + 1);
    case "ArrowUp": return to(sel - 1);
    case "PageDown": return to(sel + PAGE);
    case "PageUp": return to(sel - PAGE);
    case "Home": return e.ctrlKey ? to(0) : { type: "none" };
    case "End": return e.ctrlKey ? to(count - 1) : { type: "none" };
    case "Enter": return count ? { type: "run", index: Math.min(sel, count - 1), alt: !!(e.shiftKey || e.altKey) } : { type: "none" };
    default: return { type: "none" };
  }
}

/**
 * Trạng thái vùng kết quả: trống (gợi ý hành động) · đang tải (khung xương, chỉ sau khi chờ quá lâu để khỏi nháy) · lỗi · không có kết quả · có kết quả.
 * "pending" = kết quả của câu gõ mới chưa về và chưa chờ lâu: giữ nguyên, chưa hiện gì thêm.
 */
export type LauncherView = "empty" | "loading" | "error" | "none" | "results" | "pending";
export function launcherView(s: { typed: string; settled: boolean; count: number; error?: string; slow: boolean; indexing: boolean }): LauncherView {
  if (s.error) return "error";
  if (s.count > 0) return "results";
  if (!s.settled) return s.slow ? "loading" : "pending";
  if (!s.typed) return "empty";
  return s.indexing ? "loading" : "none";
}

/** Màu theo cài đặt: "system" theo hệ điều hành. Trả về giá trị cho html[data-scheme]. */
export const resolveScheme = (scheme: unknown, systemDark: boolean): "light" | "dark" | undefined =>
  scheme === "light" ? "light" : scheme === "dark" ? "dark" : scheme === "system" ? (systemDark ? "dark" : "light") : undefined;

/** Cỡ chữ (%, 100–200) → giá trị --ai-text-scale; ngoài phạm vi/không phải số → undefined (giữ nguyên). */
export const textScaleOf = (percent: unknown): string | undefined =>
  typeof percent === "number" && Number.isFinite(percent) ? String(Math.min(200, Math.max(100, Math.round(percent))) / 100) : undefined;
