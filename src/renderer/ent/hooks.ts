// Hook cho thẻ nhạc và xem phim: cài đặt "ent" và lựa chọn giảm chuyển động.
import { readFeatures } from "./client";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_ENT_SETTINGS, type EntSettings } from "../../core/ent-types";
import { mergeEnt } from "./settings-model";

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
