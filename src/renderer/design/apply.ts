import { useEffect, useMemo, useState } from "react";
import { DEFAULT_UI_SETTINGS, type Scheme, type UiSettings } from "../../core/m7-types";
import type { Snapshot } from "../../core/types";
import { useSnapshot } from "../useSnapshot";

/**
 * Áp cài đặt giao diện (`settings.features.ui`) lên `<html>`: `data-scheme`, `data-motion`, `--ai-text-scale`.
 * Phần THUẦN (`normalizeUi`, `resolveScheme`, `uiAttrs`) không đụng DOM nên test được bằng Node.
 */
export type MotionSetting = "system" | "reduced" | "full";
export interface ApplyOpts {
  /** Hệ điều hành đang ở chế độ tối (`prefers-color-scheme: dark`). */
  systemDark: boolean;
  /** Cài đặt Giảm chuyển động của ứng dụng (`settings.motion`): "system" = để CSS theo `prefers-reduced-motion`. */
  reducedMotion: MotionSetting;
  /** "island": luôn tối đặc (11.3). "page" (mặc định): Cài đặt/Launcher theo `scheme`. */
  surface?: "page" | "island";
}
export interface UiAttrs { scheme: "dark" | "light"; motion: MotionSetting; textScale: number; textScaleVar: string }

export const TEXT_SCALE_MIN = 100;
export const TEXT_SCALE_MAX = 200;
const SCHEMES: readonly Scheme[] = ["system", "dark", "light"];

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** Hợp nhất giá trị thô (từ file cài đặt, có thể thiếu/sai kiểu) với mặc định; chặn giá trị ngoài khoảng. */
export function normalizeUi(raw: unknown): UiSettings {
  const d = DEFAULT_UI_SETTINGS, r = rec(raw);
  const hz = rec(r.hotzone), g = rec(r.gestures), p = rec(r.placement);
  return {
    textScale: Math.round(num(r.textScale, d.textScale, TEXT_SCALE_MIN, TEXT_SCALE_MAX)),
    scheme: SCHEMES.includes(r.scheme as Scheme) ? (r.scheme as Scheme) : d.scheme,
    bubbles: bool(r.bubbles, d.bubbles),
    venom: bool(r.venom, d.venom),
    urgentSound: bool(r.urgentSound, d.urgentSound),
    haptics: bool(r.haptics, d.haptics),
    hotzone: { widthPx: num(hz.widthPx, d.hotzone.widthPx, 40, 4000), heightPx: num(hz.heightPx, d.hotzone.heightPx, 1, 64), delayMs: num(hz.delayMs, d.hotzone.delayMs, 0, 2000) },
    gestures: { touchpad: bool(g.touchpad, d.gestures.touchpad), wheelVolume: bool(g.wheelVolume, d.gestures.wheelVolume), touch: bool(g.touch, d.gestures.touch) },
    focusHotkey: typeof r.focusHotkey === "string" ? r.focusHotkey : d.focusHotkey,
    placement: {
      align: p.align === "left" || p.align === "right" || p.align === "center" ? p.align : d.placement.align,
      offsetY: num(p.offsetY, d.placement.offsetY, -2000, 2000), offsetX: num(p.offsetX, d.placement.offsetX, -4000, 4000),
      avoidNotch: bool(p.avoidNotch, d.placement.avoidNotch), pushWindows: bool(p.pushWindows, d.placement.pushWindows),
    },
  };
}

/** "system" theo hệ điều hành; island luôn tối. */
export function resolveScheme(scheme: Scheme, systemDark: boolean, surface: "page" | "island" = "page"): "dark" | "light" {
  if (surface === "island") return "dark";
  return scheme === "system" ? (systemDark ? "dark" : "light") : scheme;
}

/** Giảm chuyển động hiệu lực: cài đặt riêng thắng; "system" theo `prefers-reduced-motion`. */
export function resolveReducedMotion(setting: MotionSetting, systemReduced: boolean): boolean {
  return setting === "reduced" ? true : setting === "full" ? false : systemReduced;
}

/** Giá trị cuối cùng cần đặt lên `<html>` (thuần). */
export function uiAttrs(ui: UiSettings, opts: ApplyOpts): UiAttrs {
  const textScale = Math.round(num(ui.textScale, 100, TEXT_SCALE_MIN, TEXT_SCALE_MAX));
  const motion: MotionSetting = opts.reducedMotion === "reduced" || opts.reducedMotion === "full" ? opts.reducedMotion : "system";
  return { scheme: resolveScheme(ui.scheme, opts.systemDark, opts.surface), motion, textScale, textScaleVar: String(textScale / 100) };
}

/** Phần tử tối thiểu mà `applyUiSettings` cần (để test bằng đối tượng giả; mặc định là `document.documentElement`). */
export interface RootLike { setAttribute(name: string, value: string): void; style: { setProperty(name: string, value: string): void } }

export function applyUiSettings(ui: UiSettings, opts: ApplyOpts, root: RootLike | null = typeof document === "undefined" ? null : document.documentElement): UiAttrs {
  const a = uiAttrs(ui, opts);
  if (root) {
    root.setAttribute("data-scheme", a.scheme);
    root.setAttribute("data-motion", a.motion);
    root.style.setProperty("--ai-text-scale", a.textScaleVar);
  }
  return a;
}

// ---------------------------------------------------------------- hook

function useMedia(query: string, initial: boolean): boolean {
  const [on, setOn] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : initial));
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const on_ = () => setOn(mq.matches);
    on_();
    mq.addEventListener("change", on_);
    return () => mq.removeEventListener("change", on_);
  }, [query]);
  return on;
}

export interface UseUiSettingsOpts {
  /** Đặt thuộc tính lên `<html>` (mặc định bật). Tắt khi chỉ cần đọc giá trị. */
  apply?: boolean;
  surface?: "page" | "island";
  /** Snapshot có sẵn (tránh đăng ký state:get lần hai). Bỏ trống: hook tự dùng `useSnapshot()`. */
  snapshot?: Snapshot | null;
}
export interface UiSettingsState { ui: UiSettings; scheme: "dark" | "light"; motion: MotionSetting; reducedMotion: boolean; systemDark: boolean }

/** Đọc `settings.features.ui` (mặc định DEFAULT_UI_SETTINGS), theo dõi `prefers-color-scheme`/`prefers-reduced-motion`, rồi áp lên `<html>`. */
export function useUiSettings(o: UseUiSettingsOpts = {}): UiSettingsState {
  const own = useSnapshot();
  const snap = o.snapshot === undefined ? own : o.snapshot;
  const systemDark = useMedia("(prefers-color-scheme: dark)", true);
  const systemReduced = useMedia("(prefers-reduced-motion: reduce)", false);
  const raw = snap?.settings.features?.ui;
  const ui = useMemo(() => normalizeUi(raw), [raw]);
  const motion: MotionSetting = snap?.settings.motion ?? "system";
  const surface = o.surface ?? "page";
  const attrs = uiAttrs(ui, { systemDark, reducedMotion: motion, surface });
  useEffect(() => {
    if (o.apply === false) return;
    applyUiSettings(ui, { systemDark, reducedMotion: motion, surface });
  }, [o.apply, ui, systemDark, motion, surface]);
  return { ui, scheme: attrs.scheme, motion, reducedMotion: resolveReducedMotion(motion, systemReduced), systemDark };
}
