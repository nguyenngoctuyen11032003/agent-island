/**
 * Tùy chọn giao diện chung (hàm thuần, có test): thứ tự/ẩn tab của island, ngôn ngữ theo Windows, mức chuyển động.
 * Tham khảo hành vi: quiera-island `src/island/tabs.ts`, `settings.rs` (General.language, motion) — GPL-3.0.
 */

export type MotionPref = "system" | "reduced" | "full";
export type Lang = "vi" | "en";

/** Trang chủ luôn đứng đầu và không ẩn được: island luôn mở vào đó. */
export const HOME_TAB = "home";
const MAX_TABS = 40;

/** Danh sách id tab hợp lệ: chuỗi ngắn, không trùng, giữ cả id lạ (tab của bản mới hơn) thay vì bỏ. */
export function sanitizeTabIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const id = v.trim();
    if (!id || id.length > 40 || id === HOME_TAB || !/^[\w-]+$/.test(id) || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_TABS) break;
  }
  return out;
}

/**
 * Sắp xếp theo thứ tự người dùng chọn; tab không có trong danh sách đứng sau, giữ thứ tự mặc định.
 * Ổn định: không đổi chỗ các tab khi `order` rỗng.
 */
export function orderTabs<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const rank = (x: T, i: number) => {
    const at = order.indexOf(x.id);
    return at >= 0 ? at : order.length + i;
  };
  return items.map((x, i) => [x, rank(x, i)] as const).sort((a, b) => a[1] - b[1]).map(([x]) => x);
}

/** Nút tab có hiện trên dock không: bị ẩn trong Cài đặt thì không, trừ tab đang mở (giữ chỗ cho thứ island vừa mở ra). */
export function tabVisible(id: string, current: string, shown: boolean, hidden: readonly string[]): boolean {
  if (id === current) return true;
  return shown && !hidden.includes(id);
}

/** Đổi chỗ tab `id` lên (-1) hoặc xuống (+1) trong danh sách đầy đủ `all` (đã sắp theo `order`). Trả về thứ tự mới. */
export function moveTab(all: readonly string[], id: string, dir: -1 | 1): string[] {
  const list = [...all];
  const i = list.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return list;
}

/** Ngôn ngữ giao diện: theo Windows (tiếng Việt nếu hệ thống ưu tiên tiếng Việt, ngược lại tiếng Anh) hoặc giá trị đã chọn. */
export function resolveLanguage(auto: boolean, chosen: Lang, systemLangs: readonly string[]): Lang {
  if (!auto) return chosen;
  for (const l of systemLangs) {
    const base = l.toLowerCase().split(/[-_]/)[0];
    if (base === "vi") return "vi";
    if (base === "en") return "en";
  }
  return systemLangs.length ? "en" : chosen;
}

export function sanitizeMotion(v: unknown): MotionPref {
  return v === "reduced" || v === "full" ? v : "system";
}

/** Có giảm chuyển động không, theo cài đặt và theo Windows ("Hiệu ứng hoạt ảnh" tắt). */
export function shouldReduceMotion(pref: MotionPref, systemReduced: boolean): boolean {
  return pref === "reduced" || (pref === "system" && systemReduced);
}
