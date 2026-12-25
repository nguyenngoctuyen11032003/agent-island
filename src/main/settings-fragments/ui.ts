import { DEFAULT_UI_SETTINGS, type IslandAlign, type Scheme, type UiSettings } from "../../core/m7-types";
import { isValidAccelerator } from "../../core/hotkey";
import { defineFragment } from "./types";
import { bool, int, oneOf, record } from "./validate";

/**
 * Cài đặt giao diện M7 (14.x): màu, cỡ chữ, bong bóng, cử chỉ, vùng nóng, phím focus, vị trí island.
 * Island luôn đặc tối; `scheme` chỉ áp cho trang Cài đặt/Launcher. Giới hạn vùng nóng khớp HOTZONE_LIMITS ở renderer/input/model.ts.
 * `pushWindows` luôn false: Electron 38 không có API đẩy cửa sổ khác (xem NOTES/report-M7.md).
 */
const D = DEFAULT_UI_SETTINGS;
const ALIGNS = ["center", "left", "right"] as const satisfies readonly IslandAlign[];
const SCHEMES = ["system", "dark", "light"] as const satisfies readonly Scheme[];

const ui = defineFragment<UiSettings>({
  ns: "ui",
  defaults: D,
  validate: (raw, fb) => {
    const r = record(raw), g = record(r.gestures), h = record(r.hotzone), p = record(r.placement);
    const key = typeof r.focusHotkey === "string" ? r.focusHotkey.trim() : undefined;
    return {
      textScale: int(r.textScale, 100, 200, fb.textScale),
      scheme: oneOf(r.scheme, SCHEMES, fb.scheme),
      bubbles: bool(r.bubbles, fb.bubbles),
      venom: bool(r.venom, fb.venom),
      urgentSound: bool(r.urgentSound, fb.urgentSound),
      haptics: bool(r.haptics, fb.haptics),
      hotzone: {
        widthPx: int(h.widthPx, 120, 800, fb.hotzone.widthPx),
        heightPx: int(h.heightPx, 2, 24, fb.hotzone.heightPx),
        delayMs: int(h.delayMs, 0, 600, fb.hotzone.delayMs),
      },
      gestures: {
        touchpad: bool(g.touchpad, fb.gestures.touchpad),
        wheelVolume: bool(g.wheelVolume, fb.gestures.wheelVolume),
        touch: bool(g.touch, fb.gestures.touch),
      },
      focusHotkey: key === undefined ? fb.focusHotkey : key === "" ? "" : isValidAccelerator(key) ? key : fb.focusHotkey,
      placement: {
        align: oneOf(p.align, ALIGNS, fb.placement.align),
        offsetX: int(p.offsetX, -2000, 2000, fb.placement.offsetX),
        offsetY: int(p.offsetY, 0, 600, fb.placement.offsetY),
        avoidNotch: bool(p.avoidNotch, fb.placement.avoidNotch),
        pushWindows: false,
      },
    };
  },
  dataNotice: {
    vi: "Giao diện: chỉ lưu lựa chọn hiển thị (màu, cỡ chữ, vị trí, cử chỉ) trên máy này. Không gửi đi đâu.",
    en: "Appearance: stores only display choices (colour, text size, position, gestures) on this machine. Nothing is sent anywhere.",
  },
});
export default ui;
