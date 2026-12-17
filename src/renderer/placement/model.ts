import type { DisplayInfo } from "../../core/m7-types";
import { ISLAND_BODY_WIDTH, notchDropFor, type DisplayChoice, type PlaceResult, type PlacementPrefs } from "../../core/placement";
import type { Tl } from "./i18n";

/** Thân island ở trạng thái gọn khi vẽ xem trước: cao ≈ pill, cách mép trên 8 DIP (khớp Layout.marginTop của window.ts). */
export const PILL_HEIGHT = 36;
export const ISLAND_TOP_MARGIN = 8;

export interface MapScreen { id: number; index: number; x: number; y: number; w: number; h: number; selected: boolean; primary: boolean; scale: number }
export interface MapShape { x: number; y: number; w: number; h: number }
export interface PreviewMap { screens: MapScreen[]; island: MapShape | null; hot: MapShape | null; width: number; height: number }

/**
 * Bản đồ màn hình + island cho SVG (đơn vị px SVG). Màn hình giữ đúng vị trí tương đối (kể cả tọa độ âm), co vừa khung `box`.
 * Island vẽ ở vị trí tính được trong `result` (cùng hàm với main nên xem trước = thực tế).
 */
export function buildPreview(displays: readonly DisplayInfo[], result: PlaceResult | null, box: { width: number; height: number }, pad = 6): PreviewMap {
  if (!displays.length) return { screens: [], island: null, hot: null, width: box.width, height: box.height };
  const minX = Math.min(...displays.map((d) => d.bounds.x)), minY = Math.min(...displays.map((d) => d.bounds.y));
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width)), maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height));
  const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
  const k = Math.min((box.width - pad * 2) / bw, (box.height - pad * 2) / bh);
  const ox = (box.width - bw * k) / 2, oy = (box.height - bh * k) / 2;
  const X = (v: number) => ox + (v - minX) * k, Y = (v: number) => oy + (v - minY) * k;
  const screens = displays.map((d, i): MapScreen => ({ id: d.id, index: i + 1, x: X(d.bounds.x), y: Y(d.bounds.y), w: d.bounds.width * k, h: d.bounds.height * k, selected: !!result && d.id === result.displayId, primary: d.primary, scale: d.scaleFactor }));
  let island: MapShape | null = null, hot: MapShape | null = null;
  if (result) {
    const b = result.bounds;
    const iw = Math.min(ISLAND_BODY_WIDTH, b.width);
    const ix = result.contentAlign === "start" ? b.x : result.contentAlign === "end" ? b.x + b.width - iw : b.x + (b.width - iw) / 2;
    island = { x: X(ix), y: Y(b.y + ISLAND_TOP_MARGIN), w: Math.max(4, iw * k), h: Math.max(3, PILL_HEIGHT * k) };
    hot = { x: X(result.hotZone.x), y: Y(result.hotZone.y), w: Math.max(3, result.hotZone.width * k), h: Math.max(2, result.hotZone.height * k) };
  }
  return { screens, island, hot, width: box.width, height: box.height };
}

// ---- chọn màn hình (giá trị của <select>)

export const encodeChoice = (c: DisplayChoice): string => (typeof c === "number" ? `d:${c}` : c);
export function decodeChoice(v: string): DisplayChoice | null {
  if (v === "primary" || v === "cursor") return v;
  const m = /^d:(\d{1,10})$/.exec(v);
  return m ? Number(m[1]) : null;
}

export function displayLabel(d: DisplayInfo, index: number, t: Tl): string {
  const tags = [d.primary ? t("primaryTag") : "", d.internal ? t("internalTag") : ""].filter(Boolean).join(", ");
  const pct = Math.round(d.scaleFactor * 100);
  return `${t("screenN", { n: index })} · ${t("resolution", { w: d.bounds.width, h: d.bounds.height })} · ${t("scale", { pct })}${tags ? ` (${tags})` : ""}`;
}

export interface ChoiceOption { value: string; label: string }
export function choiceOptions(displays: readonly DisplayInfo[], t: Tl): ChoiceOption[] {
  return [
    { value: "primary", label: t("optPrimary") },
    { value: "cursor", label: t("optCursor") },
    ...displays.map((d, i) => ({ value: `d:${d.id}`, label: displayLabel(d, i + 1, t) })),
  ];
}

/** Màn hình cố định đã chọn nhưng đang không cắm. */
export const isMissing = (choice: DisplayChoice, displays: readonly DisplayInfo[]): boolean => typeof choice === "number" && !displays.some((d) => d.id === choice);

/** Né notch có tác dụng thật với màn hình + căn lề hiện tại không (cùng luật với lõi). */
export function notchApplies(display: DisplayInfo | undefined, prefs: PlacementPrefs): boolean {
  if (!display) return false;
  return notchDropFor({ id: display.id, bounds: display.bounds, workArea: display.bounds, scaleFactor: display.scaleFactor, internal: display.internal, primary: display.primary }, { ...prefs, avoidNotch: true }) > 0;
}
