// Bộ chứa overlay: đọc cu:status + sự kiện cu:state, đếm giờ cục bộ, bật nút Cho phép sau APPROVE_DELAY_MS. Không tự chạy hành động nào ngoài approve/session-stop.
import { useEffect, useMemo, useState } from "react";
import { useLauncherEnv } from "../launcher/useLauncherEnv";
import { cuClient } from "./client";
import { makeCuT } from "./i18n";
import { APPROVE_DELAY_MS, promptOf } from "./model";
import { OverlayView } from "./OverlayView";
import { useCuStatus } from "./useCuStatus";

/** true sau APPROVE_DELAY_MS kể từ lúc `id` (thẻ mới) xuất hiện; về false ngay khi id đổi. */
export function useApproveReady(id: string | null): boolean {
  const [state, setState] = useState<{ id: string | null; ready: boolean }>({ id, ready: false });
  useEffect(() => {
    setState({ id, ready: false });
    if (id === null) return;
    const h = setTimeout(() => setState({ id, ready: true }), APPROVE_DELAY_MS);
    return () => clearTimeout(h);
  }, [id]);
  return state.id === id && state.ready;
}

export function CuOverlay() {
  const { lang } = useLauncherEnv();
  const t = useMemo(() => makeCuT(lang), [lang]);
  const { status, setStatus, now } = useCuStatus();
  const p = promptOf(status);
  const ready = useApproveReady(p?.id ?? null);
  return (
    <OverlayView t={t} status={status} now={now} allowReady={ready}
      onApprove={(id, decision) => { void cuClient.approve(id, decision); }}
      onStop={() => { void cuClient.stop().then((s) => { if (s) setStatus(s); }); }} />
  );
}
