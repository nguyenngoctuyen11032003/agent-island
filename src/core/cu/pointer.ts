/**
 * DẤU CHỈ VỊ TRÍ của trợ lý: con trỏ riêng + vòng khoanh ở đúng điểm sắp thao tác. THUẦN (hình học, đường trượt, tên việc); cửa sổ và vòng đời ở src/main/cu/pointer.ts.
 * Mọi vị trí ở đây là DIP của Electron, trừ khi ghi rõ "vật lý".
 */
import type { Pt } from "./draw";
import type { DisplayMap, Rect } from "./overlay-place";
import type { CuAction } from "./types";

/** Việc đang làm (giao diện dịch ra lời: khóa i18n `cu.ptr_<tên>`). */
export const POINTER_VERBS = ["click", "double", "triple", "right", "middle", "hold", "drop", "move", "drag", "draw", "up", "down", "side", "fill"] as const;
export type PointerVerb = (typeof POINTER_VERBS)[number];

/** go = đang tới; wait = thẻ duyệt đang chờ người dùng; act = đang làm; off = mờ đi. */
export type PointerPhase = "go" | "wait" | "act" | "off";

/** Thứ gửi cho trang dấu chỉ. `name` là tên nút đọc từ màn hình: KHÔNG tin cậy, đã làm sạch và che bí mật. */
export interface PointerView {
  phase: PointerPhase; verb: PointerVerb; name: string;
  /** Nhãn nằm bên phải / bên dưới điểm (sát mép màn hình thì lật). */
  right: boolean; below: boolean;
  /** Điểm nóng tính từ góc trái trên của cửa sổ (DIP). Không dùng 50 %: ở DPI lẻ Windows làm cửa sổ rộng thêm vài điểm ảnh. */
  hx: number; hy: number;
  /** Tăng mỗi lần bắt đầu làm: trang chạy lại nhịp bấm. */
  beat: number;
  /** Lô đang chờ duyệt: đang chỉ bước mấy trên mấy. */
  step?: { i: number; n: number };
  lang: "vi" | "en"; scheme: "dark" | "light"; motion: "system" | "reduced" | "full"; textScale: number;
}

/** null = việc không có vị trí trên màn hình (gõ chữ, phím, đọc). */
export function pointerVerb(a: CuAction): PointerVerb | null {
  switch (a.type) {
    case "click": return a.button === "right" ? "right" : a.button === "middle" ? "middle" : a.count === 3 ? "triple" : a.count === 2 ? "double" : "click";
    case "mouse_button": return a.down ? "hold" : "drop";
    case "move": case "drag": case "draw": return a.type;
    case "scroll": return a.dy < 0 ? "up" : a.dy > 0 ? "down" : "side";
    case "ui_invoke": return "click";
    case "ui_set_value": return "fill";
    default: return null;
  }
}

/** Nửa cửa sổ ở cỡ chữ 100% (DIP): từ điểm nóng tới mép xa của nhãn. Khớp src/renderer/cu/pointer.css. */
const HALF = { width: 208, height: 44 };
/** Phần nửa chiều cao KHÔNG phóng theo cỡ chữ (vòng khoanh, khoảng cách tới nhãn). */
const HALF_FIXED = 20;
/** Chữ rất lớn: nhãn cắt bớt bằng "…" thay vì cửa sổ rộng mãi. */
const WIDTH_MAX_SCALE = 1.6;

/** Cửa sổ đối xứng quanh điểm nóng: vòng khoanh luôn ở TÂM nên nhãn lật bên không làm vòng xê dịch, và tâm luôn thuộc màn hình chứa điểm. */
export function pointerSize(textScale: number): { width: number; height: number } {
  const f = Number.isFinite(textScale) ? Math.min(2, Math.max(1, textScale)) : 1;
  return { width: 2 * Math.round(HALF.width * Math.min(f, WIDTH_MAX_SCALE)), height: 2 * Math.round(HALF_FIXED + (HALF.height - HALF_FIXED) * f) };
}

export const pointerRect = (p: Pt, size: { width: number; height: number }): Rect => ({ x: Math.round(p.x - size.width / 2), y: Math.round(p.y - size.height / 2), width: size.width, height: size.height });
/** `right`/`below`: nhãn còn đủ chỗ bên phải / bên dưới điểm trong `display` không. */
export function placePointer(p: Pt, display: Rect, size: { width: number; height: number }): { rect: Rect; right: boolean; below: boolean } {
  return { rect: pointerRect(p, size), right: p.x + size.width / 2 <= display.x + display.width, below: p.y + size.height / 2 <= display.y + display.height };
}

const scaleOf = (d: DisplayMap): number => (d.dip.width > 0 ? d.phys.width / d.dip.width : 1);
/** Trượt được từ màn `a` sang màn `b`? Khác tỉ lệ thì nhảy thẳng: đi ngang ranh giới, Windows đổi cỡ cửa sổ giữa đường. */
export const glides = (a: DisplayMap | null, b: DisplayMap | null): boolean => !!a && !!b && (a === b || Math.abs(scaleOf(a) - scaleOf(b)) < 0.01);

// ---------------------------------------------------------------- đường trượt
export const SLIDE_MIN_MS = 110, SLIDE_MAX_MS = 220;
export function slideMs(dist: number): number { return dist < 2 ? 0 : Math.min(SLIDE_MAX_MS, Math.round(SLIDE_MIN_MS + dist * 0.12)); }

export interface Slide { from: Pt; to: Pt; at: number; ms: number }
export function startSlide(from: Pt, to: Pt, now: number, ms = slideMs(Math.hypot(to.x - from.x, to.y - from.y))): Slide { return { from: { ...from }, to: { ...to }, at: now, ms }; }

/** Vị trí lúc `now`: nhanh lúc đầu, chậm dần khi tới (cùng dáng --ai-ease-out), không vọt quá, dừng đúng điểm đích. */
export function slideAt(s: Slide, now: number): Pt & { done: boolean } {
  const t = s.ms <= 0 ? 1 : (now - s.at) / s.ms;
  if (t >= 1) return { x: s.to.x, y: s.to.y, done: true };
  const k = t <= 0 ? 0 : 1 - (1 - t) ** 3;
  return { x: s.from.x + (s.to.x - s.from.x) * k, y: s.from.y + (s.to.y - s.from.y) * k, done: false };
}

// ---------------------------------------------------------------- hình cắt cửa sổ
/** Đường viền mũi tên, tính từ đầu nhọn (cùng hình với SVG ở renderer/cu-pointer.html). */
const ARROW: ReadonlyArray<readonly [number, number]> = [[0, 0], [0, 14.2], [3.7, 10.9], [6.1, 16.4], [8.8, 15.2], [6.4, 9.8], [11.4, 9.4]];
/**
 * Các dải 1 px ôm sát mũi tên (đầu nhọn ở (hx, hy), nới `pad` px cho viền sáng): cửa sổ dấu chỉ được cắt đúng hình này bằng setShape,
 * nên ngoài mũi tên không còn gì của cửa sổ trên màn hình (cửa sổ trong suốt có bảo vệ chụp hiện nền đen trên một số máy).
 */
export function arrowShape(hx: number, hy: number, pad = 1.5): Rect[] {
  const rows: Rect[] = [];
  for (let y = -2; y < 19; y++) {
    const xs: number[] = [];
    for (let s = y - pad; s <= y + 1 + pad; s += 0.25) {
      for (let i = 0; i < ARROW.length; i++) {
        const [x1, y1] = ARROW[i]!, [x2, y2] = ARROW[(i + 1) % ARROW.length]!;
        if ((y1 <= s && y2 > s) || (y2 <= s && y1 > s)) xs.push(x1 + ((s - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    if (!xs.length) continue;
    const a = Math.floor(Math.min(...xs) - pad), b = Math.ceil(Math.max(...xs) + pad);
    rows.push({ x: Math.round(hx) + a, y: Math.round(hy) + y, width: b - a, height: 1 });
  }
  return rows;
}
