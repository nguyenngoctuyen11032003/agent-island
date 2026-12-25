import "./placement.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisplayInfo } from "../../core/m7-types";
import type { DisplayChoice } from "../../core/placement";
import { useFlushOnUnload } from "../settings-ui";
import { createPlaceApi, type PlaceApi } from "./api";
import { usePl } from "./i18n";
import { PlacementView, type LoadState, type UiPlacement } from "./PlacementView";
import type { PlaceResult } from "../../core/placement";

export interface PlacementSettingsProps {
  /** settings.features.ui.placement (đã gộp với mặc định). */
  placement: UiPlacement;
  /** settings.display (lõi). */
  display: DisplayChoice;
  /** Lưu: setFeature("ui", { placement }). */
  onPlacement(next: UiPlacement): void;
  /** Lưu: setSettings({ display }). */
  onDisplay?(next: DisplayChoice): void;
  /** Tiêm cầu IPC (mặc định window.island.place). */
  api?: PlaceApi;
  /** Chờ trước khi gọi main sau một lựa chọn bấm (ms): để lượt lưu tới trước, cửa sổ và bố cục đổi cùng nhau. */
  settleMs?: number;
  /** Ẩn ô chọn màn hình (trang Cài đặt đã có ở Chung). */
  hideDisplay?: boolean;
}

/** Đang kéo: dời island tối đa mỗi chừng này; chỉ ghi cài đặt khi ngừng kéo. */
const LIVE_MS = 40, SAVE_MS = 250;

const DEFAULTS: UiPlacement = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false, pushWindows: false };

/**
 * Cài đặt › Giao diện › Vị trí island. Chọn màn hình (chính / đang dùng chuột / cố định), căn lề, độ lệch, né notch, xem trước bằng SVG.
 * Lựa chọn bấm: lưu ngay (callback) + `place:apply` sau `settleMs`. Kéo thanh trượt: `place:apply` theo nhịp LIVE_MS, lưu sau SAVE_MS đứng yên.
 */
export function PlacementSettings({ placement, display, onPlacement, onDisplay, api, settleMs = 120, hideDisplay }: PlacementSettingsProps) {
  const { t } = usePl();
  const a = useMemo(() => api ?? createPlaceApi(), [api]);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [result, setResult] = useState<PlaceResult | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  /** Giá trị đang kéo, hiện ngay trên thanh trượt trước khi cài đặt được lưu. */
  const [draft, setDraft] = useState<UiPlacement | null>(null);
  const shown = draft ?? placement;
  const pending = useRef<UiPlacement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveArgs = useRef<[UiPlacement, DisplayChoice]>([placement, display]);
  const flush = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const p = pending.current;
    pending.current = null;
    if (p) onPlacement(p);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useFlushOnUnload(flush);
  useEffect(() => { if (!pending.current) setDraft(null); }, [placement.align, placement.offsetX, placement.offsetY, placement.avoidNotch, placement.pushWindows]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; flushRef.current(); if (timer.current) clearTimeout(timer.current); if (liveTimer.current) clearTimeout(liveTimer.current); }; }, []);

  const load = useCallback(() => {
    setStatus("loading");
    a.displays().then((l) => { if (alive.current) { setDisplays(l); setStatus("ready"); } }).catch(() => { if (alive.current) setStatus("error"); });
  }, [a]);
  useEffect(() => { load(); return a.onDisplays((l) => { if (alive.current) setDisplays(l); }); }, [a, load]);

  // Xem trước chính xác từ main (cùng lõi với lúc áp thật). Lỗi → bỏ hình, không vỡ giao diện.
  useEffect(() => {
    let off = false;
    a.preview(shown, display).then((r) => { if (!off) setResult(r.ok ? r.result : null); }).catch(() => { if (!off) setResult(null); });
    return () => { off = true; };
  }, [a, shown, display, displays]);

  const applyLive = useCallback((p: UiPlacement, d: DisplayChoice) => {
    if (timer.current) clearTimeout(timer.current);
    if (liveTimer.current) { clearTimeout(liveTimer.current); liveTimer.current = null; }
    timer.current = setTimeout(() => { void a.apply(p, d).catch(() => {}); }, settleMs);
  }, [a, settleMs]);

  const drag = (p: UiPlacement) => {
    if (timer.current) clearTimeout(timer.current);
    liveArgs.current = [p, display];
    pending.current = p;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => flushRef.current(), SAVE_MS);
    liveTimer.current ??= setTimeout(() => { liveTimer.current = null; void a.apply(...liveArgs.current).catch(() => {}); }, LIVE_MS);
  };
  const commit = (p: UiPlacement) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    pending.current = null;
    onPlacement(p);
    applyLive(p, display);
  };
  const change = (p: UiPlacement) => {
    setDraft(p);
    const slid = p.align === shown.align && p.avoidNotch === shown.avoidNotch && p.pushWindows === shown.pushWindows;
    if (slid) drag(p); else commit(p);
  };

  return (
    <PlacementView t={t} status={status} displays={displays} choice={display} placement={shown} result={result}
      onChoice={(c) => { flush(); onDisplay?.(c); applyLive(shown, c); }}
      onPlacement={change}
      onReset={() => { const p = { ...DEFAULTS, pushWindows: shown.pushWindows }; setDraft(p); commit(p); }}
      onRetry={load} hideDisplay={hideDisplay} />
  );
}

