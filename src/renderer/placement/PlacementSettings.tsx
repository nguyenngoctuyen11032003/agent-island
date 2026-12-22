import "./placement.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DisplayInfo } from "../../core/m7-types";
import type { DisplayChoice } from "../../core/placement";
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
  /** Chờ trước khi gọi main khi kéo thanh trượt (ms). */
  settleMs?: number;
  /** Ẩn ô chọn màn hình (trang Cài đặt đã có ở Chung). */
  hideDisplay?: boolean;
}

const DEFAULTS: UiPlacement = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false, pushWindows: false };

/**
 * Cài đặt › Giao diện › Vị trí island. Chọn màn hình (chính / đang dùng chuột / cố định), căn lề, độ lệch, né notch, xem trước bằng SVG.
 * Mỗi thay đổi: lưu ngay (callback) + gọi `place:apply` sau `settleMs` để island đổi chỗ tức thì (main chỉ một lần setBounds).
 */
export function PlacementSettings({ placement, display, onPlacement, onDisplay, api, settleMs = 120, hideDisplay }: PlacementSettingsProps) {
  const { t } = usePl();
  const a = useMemo(() => api ?? createPlaceApi(), [api]);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [result, setResult] = useState<PlaceResult | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);

  const load = useCallback(() => {
    setStatus("loading");
    a.displays().then((l) => { if (alive.current) { setDisplays(l); setStatus("ready"); } }).catch(() => { if (alive.current) setStatus("error"); });
  }, [a]);
  useEffect(() => { load(); return a.onDisplays((l) => { if (alive.current) setDisplays(l); }); }, [a, load]);

  // Xem trước chính xác từ main (cùng lõi với lúc áp thật). Lỗi → bỏ hình, không vỡ giao diện.
  useEffect(() => {
    let off = false;
    a.preview(placement, display).then((r) => { if (!off) setResult(r.ok ? r.result : null); }).catch(() => { if (!off) setResult(null); });
    return () => { off = true; };
  }, [a, placement, display, displays]);

  const applyLive = useCallback((p: UiPlacement, d: DisplayChoice) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void a.apply(p, d).catch(() => {}); }, settleMs);
  }, [a, settleMs]);

  return (
    <PlacementView t={t} status={status} displays={displays} choice={display} placement={placement} result={result}
      onChoice={(c) => { onDisplay?.(c); applyLive(placement, c); }}
      onPlacement={(p) => { onPlacement(p); applyLive(p, display); }}
      onReset={() => { onPlacement({ ...DEFAULTS, pushWindows: placement.pushWindows }); applyLive({ ...DEFAULTS, pushWindows: placement.pushWindows }, display); }}
      onRetry={load} hideDisplay={hideDisplay} />
  );
}

