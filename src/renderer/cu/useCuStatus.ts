// Hook: trạng thái điều khiển máy (cu:status + sự kiện cu:state) và đồng hồ giây cho đếm ngược cục bộ.
import { useEffect, useState } from "react";
import { cuClient } from "./client";
import type { CuOverlayStatus } from "./model";

export function useCuStatus(): { status: CuOverlayStatus | null; setStatus(s: CuOverlayStatus | null): void; now: number } {
  const [status, setStatus] = useState<CuOverlayStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    void cuClient.status().then((s) => { if (live && s) setStatus(s); });
    const off = cuClient.onState((s) => { if (live) setStatus(s); });
    return () => { live = false; off(); };
  }, []);
  const ticking = !!(status?.session || status?.prompt);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);
  return { status, setStatus, now };
}
