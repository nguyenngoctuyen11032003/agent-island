// Hook dữ liệu M5-ui: tải một lần rồi theo dõi sự kiện đẩy; dữ liệu đẩy mới hơn kết quả state đến muộn nên không bị ghi đè.
// Thiếu cầu IPC (preload chưa có ns) → trạng thái "error", không ném lỗi ra giao diện.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { AudioState, GameState, ProgressChip, StudyState } from "../../core/ent-types";
import { DEFAULT_ENT_SETTINGS, type EntSettings } from "../../core/ent-types";
import { audio, chips, game, onEnt, readFeatures, study } from "./client";
import { meterWanted } from "./audio-model";
import { isDir, isPadKey, moveFocus, type Box, type PadKey } from "./nav-model";
import { sanitizeAudio, sanitizeChips, sanitizeGame, sanitizeStudy } from "./sanitize";
import { mergeEnt } from "./settings-model";
import { setVisibleInterval } from "../visible-interval";

export type LoadStatus = "loading" | "ready" | "error";
export interface Pushed<T> { status: LoadStatus; data: T | null; reload(): void }

/** Nền chung: `load()` lấy một lần, `ns:event` đẩy cập nhật; `clean` làm sạch (null = dữ liệu hỏng, bỏ qua). */
function usePushed<T>(ns: "audio" | "game" | "chips" | "study", event: string, load: () => Promise<unknown>, clean: (x: unknown) => T | null, enabled: boolean): Pushed<T> {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [data, setData] = useState<T | null>(null);
  const [tick, setTick] = useState(0);
  const pushed = useRef(0);
  const loadRef = useRef(load), cleanRef = useRef(clean);
  loadRef.current = load; cleanRef.current = clean;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const before = pushed.current;
    const off = onEnt<unknown>(ns, event, (x) => { const v = cleanRef.current(x); if (!live || v === null) return; pushed.current++; setData(v); setStatus("ready"); });
    Promise.resolve().then(() => loadRef.current()).then((x) => {
      if (!live || pushed.current !== before) return;
      const v = cleanRef.current(x);
      if (v !== null) { setData(v); setStatus("ready"); } else setStatus((s) => (s === "ready" ? s : "error"));
    }, () => { if (live) setStatus((s) => (s === "ready" ? s : "error")); });
    return () => { live = false; off(); };
  }, [ns, event, enabled, tick]);

  const reload = useCallback(() => { setStatus((s) => (s === "ready" ? s : "loading")); setTick((n) => n + 1); }, []);
  return { status, data, reload };
}

export const useAudio = (enabled = true): Pushed<AudioState> => usePushed("audio", "changed", () => audio.state(), sanitizeAudio, enabled);
export const useGame = (enabled = true): Pushed<GameState> => usePushed("game", "changed", () => game.state(), sanitizeGame, enabled);
export const useStudy = (enabled = true): Pushed<StudyState> => usePushed("study", "changed", () => study.state(), sanitizeStudy, enabled);
export const useChips = (enabled = true): Pushed<ProgressChip[]> => usePushed("chips", "changed", () => chips.state(), (x) => (Array.isArray(x) ? sanitizeChips(x) : null), enabled);

/** Cửa sổ đang nhìn thấy (tab không bị ẩn). Dùng để tắt việc đo/vẽ nền. */
export function useVisible(): boolean {
  const [v, setV] = useState(() => (typeof document === "undefined" ? true : document.visibilityState !== "hidden"));
  useEffect(() => {
    const on = () => setV(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return v;
}

/** Người dùng chọn giảm chuyển động (prefers-reduced-motion). Không có matchMedia → coi là có. */
export function useReducedMotion(): boolean {
  const [q] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null));
  const [r, setR] = useState(q ? q.matches : true);
  useEffect(() => {
    if (!q) return;
    const on = () => setR(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, [q]);
  return r;
}

/** Bật đo mức đỉnh (audio:meter) khi `on`; tắt khi `on` đổi sang sai hoặc component gỡ. Lỗi nuốt (không có module audio thì thôi). */
export function useAudioMeter(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    void Promise.resolve().then(() => audio.meter(true)).catch(() => undefined);
    return () => { void Promise.resolve().then(() => audio.meter(false)).catch(() => undefined); };
  }, [on]);
}

/** Mức đỉnh chính (0..1) cho visualizer: chỉ đo khi `enabled && visible && expanded`; ngoài ra trả 0 và không gọi gì. */
export function useMasterPeak(opts: { enabled: boolean; expanded: boolean; visible?: boolean }): number {
  const seen = useVisible();
  const visible = opts.visible ?? seen;
  const on = meterWanted({ enabled: opts.enabled, visible, expanded: opts.expanded });
  const [peak, setPeak] = useState(0);
  useAudioMeter(on);
  useEffect(() => {
    if (!on) { setPeak(0); return; }
    return onEnt<unknown>("audio", "changed", (x) => { const s = sanitizeAudio(x); if (s) setPeak(s.master.peak); });
  }, [on]);
  return on ? peak : 0;
}

/** Cài đặt "ent" từ settings:get (đọc một lần khi mount; `enabled` sai thì bỏ qua và trả mặc định). */
export function useEntSettings(enabled = true): { settings: EntSettings; loaded: boolean; reload(): void } {
  const [settings, setSettings] = useState<EntSettings>(DEFAULT_ENT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void readFeatures().then((f) => { if (live) { setSettings(mergeEnt(f?.ent)); setLoaded(true); } });
    return () => { live = false; };
  }, [enabled, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { settings, loaded, reload };
}

/** Class đặt trên <html> của cửa sổ island khi bật chế độ máy cầm tay (CSS: styles/ent.css, mục "máy cầm tay"). */
export const HANDHELD_CLASS = "ent-handheld";

/**
 * Chế độ máy cầm tay: khi bật, gắn class `ent-handheld` lên <html> (nút ≥ 44px, focus ring dày). Không truyền `enabled` thì đọc từ
 * cài đặt (game.handheld). Trả về trạng thái bật.
 */
export function useHandheld(enabled?: boolean): boolean {
  const { settings } = useEntSettings(enabled === undefined);
  const on = enabled ?? settings.game.handheld;
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle(HANDHELD_CLASS, on);
    return () => document.documentElement.classList.remove(HANDHELD_CLASS);
  }, [on]);
  return on;
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="slider"], [tabindex]:not([tabindex="-1"])';

function focusables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; });
}

export interface GamepadNavOptions {
  /** Mặc định: game.gamepad trong cài đặt. */
  enabled?: boolean;
  /** Vùng giới hạn việc di chuyển focus; mặc định cả tài liệu. */
  root?: RefObject<HTMLElement | null>;
  onBack?(): void;
  onMenu?(): void;
}

/** Thực hiện một phím tay cầm lên DOM. Tách ra để hook gọn; trả true nếu đã xử lý. */
export function applyPadKey(key: PadKey, opts: Pick<GamepadNavOptions, "root" | "onBack" | "onMenu">): boolean {
  const root: ParentNode = opts.root?.current ?? document;
  if (isDir(key)) {
    const list = focusables(root);
    const boxes: Box[] = list.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const cur = list.indexOf(document.activeElement as HTMLElement);
    const next = moveFocus(boxes, cur, key);
    if (next >= 0) { list[next]!.focus(); list[next]!.scrollIntoView?.({ block: "nearest" }); }
    return true;
  }
  if (key === "accept") { (document.activeElement as HTMLElement | null)?.click?.(); return true; }
  if (key === "back") {
    if (opts.onBack) opts.onBack();
    else (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  }
  opts.onMenu?.();
  return true;
}

/** Nhận "game:gamepad" ("up|down|left|right|accept|back|menu") và di chuyển focus/bấm nút. Không bật thì không đăng ký gì. */
export function useGamepadNav(opts: GamepadNavOptions = {}): void {
  const { settings } = useEntSettings(opts.enabled === undefined);
  const on = opts.enabled ?? settings.game.gamepad;
  const ref = useRef(opts);
  ref.current = opts;
  useEffect(() => {
    if (!on) return;
    return onEnt<unknown>("game", "gamepad", (k) => { if (isPadKey(k)) applyPadKey(k, ref.current); });
  }, [on]);
}

/** Đồng hồ cho các phép tính theo thời gian (ẩn hàng im lặng, đếm ngược). `ms` ≤ 0 → không chạy. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (ms <= 0) return;
    setNow(Date.now());
    return setVisibleInterval(() => setNow(Date.now()), ms);
  }, [ms]);
  return now;
}
