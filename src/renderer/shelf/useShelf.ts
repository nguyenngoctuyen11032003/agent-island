import { useEffect, useMemo, useState } from "react";
import { DEFAULT_SHELF_SETTINGS, type ShelfSettings, type ShelfStats } from "../../core/m8-types";
import { sumStats, type ShelfView } from "../../core/shelf-core";
import type { ShelfItem } from "../../core/types";
import { createShelfApi, fromSnapshot, type ShelfApi } from "./api";

const MODES = ["path", "copy"] as const;
/** Ghép cài đặt thô (settings.features.shelf) với mặc định; giá trị lạ → mặc định. */
export function readShelfSettings(raw: unknown): ShelfSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ShelfSettings, unknown>>;
  const d = DEFAULT_SHELF_SETTINGS;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    mode: (MODES as readonly unknown[]).includes(r.mode) ? (r.mode as ShelfSettings["mode"]) : d.mode,
    autoCleanMinutes: typeof r.autoCleanMinutes === "number" && Number.isFinite(r.autoCleanMinutes) ? r.autoCleanMinutes : d.autoCleanMinutes,
    maxCopyMB: typeof r.maxCopyMB === "number" && Number.isFinite(r.maxCopyMB) ? r.maxCopyMB : d.maxCopyMB,
    showSize: typeof r.showSize === "boolean" ? r.showSize : d.showSize,
  };
}

/**
 * Danh sách mục + thống kê. Có kênh mới thì lấy `shf:list` và nghe `shf:changed`; không thì dùng snapshot (`items`, kênh cũ).
 * `items` từ snapshot luôn được dùng làm giá trị ban đầu và khi kênh mới không khả dụng.
 */
export function useShelf(snapshot: readonly ShelfItem[], api: ShelfApi) {
  const [views, setViews] = useState<ShelfView[] | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let off = false;
    setError(false);
    api.list().then((l) => { if (!off) setViews(l); }).catch(() => { if (!off) setError(true); });
    const un = api.onChanged((l) => { if (!off) { setViews(l); setError(false); } });
    return () => { off = true; un(); };
  }, [api, nonce]);
  const fallback = useMemo(() => snapshot.map(fromSnapshot), [snapshot]);
  const entries = views ?? fallback;
  const stats: ShelfStats = useMemo(() => sumStats(entries), [entries]);
  return { entries, stats, error, reload: () => setNonce((n) => n + 1) };
}

/** Cài đặt Shelf cho tab: ưu tiên prop (snapshot.settings.features.shelf); không có thì nghe state đẩy từ main. */
export function useShelfSettings(prop: unknown): ShelfSettings {
  const [live, setLive] = useState<unknown>(undefined);
  useEffect(() => {
    if (prop !== undefined) return;
    const w = (globalThis as unknown as { window?: { island?: { onState?: (cb: (s: { settings?: { features?: Record<string, unknown> } }) => void) => () => void } } }).window;
    return w?.island?.onState?.((s) => setLive(s?.settings?.features?.shelf));
  }, [prop]);
  return useMemo(() => readShelfSettings(prop !== undefined ? prop : live), [prop, live]);
}

export { createShelfApi };
