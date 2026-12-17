import { DEFAULT_UI_SETTINGS, type UiSettings } from "../../core/m7-types";
import { isValidAccelerator } from "../../core/hotkey";

/** Phần UiSettings mà trang cử chỉ/bàn phím sở hữu. */
export type InputPrefs = Pick<UiSettings, "gestures" | "hotzone" | "focusHotkey">;

/** Giới hạn của vùng nóng (cũng là phạm vi thanh trượt). Main/fragment `ui` nên dùng cùng giới hạn khi validate. */
export const HOTZONE_LIMITS = {
  widthPx: { min: 120, max: 800, step: 10 },
  heightPx: { min: 2, max: 24, step: 1 },
  delayMs: { min: 0, max: 600, step: 20 },
} as const;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fb);
const bool = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb);

/** Đọc phần ui của cài đặt (dữ liệu CHƯA tin cậy hoặc chưa có) thành giá trị đầy đủ, trong giới hạn. */
export function readInputPrefs(features: Record<string, unknown> | undefined): InputPrefs {
  const ui = rec(features?.ui);
  const g = rec(ui.gestures), h = rec(ui.hotzone);
  const D = DEFAULT_UI_SETTINGS;
  const L = HOTZONE_LIMITS;
  return {
    gestures: { touchpad: bool(g.touchpad, D.gestures.touchpad), wheelVolume: bool(g.wheelVolume, D.gestures.wheelVolume), touch: bool(g.touch, D.gestures.touch) },
    hotzone: {
      widthPx: num(h.widthPx, L.widthPx.min, L.widthPx.max, D.hotzone.widthPx),
      heightPx: num(h.heightPx, L.heightPx.min, L.heightPx.max, D.hotzone.heightPx),
      delayMs: num(h.delayMs, L.delayMs.min, L.delayMs.max, D.hotzone.delayMs),
    },
    focusHotkey: typeof ui.focusHotkey === "string" && isValidAccelerator(ui.focusHotkey) ? ui.focusHotkey : "",
  };
}

/** Bản vá gửi bằng setFeature("ui", …): luôn gửi CẢ nhóm vì main vá nông theo từng khóa cấp một. */
export function gesturePatch(cur: InputPrefs, key: keyof InputPrefs["gestures"], value: boolean): { gestures: InputPrefs["gestures"] } {
  return { gestures: { ...cur.gestures, [key]: value } };
}
export function hotzonePatch(cur: InputPrefs, key: keyof InputPrefs["hotzone"], value: number): { hotzone: InputPrefs["hotzone"] } {
  const lim = HOTZONE_LIMITS[key];
  return { hotzone: { ...cur.hotzone, [key]: num(value, lim.min, lim.max, cur.hotzone[key]) } };
}
