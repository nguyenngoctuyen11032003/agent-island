// Hook: trạng thái điều khiển máy cho trang Cài đặt (cu:status + sự kiện cu:state).
import { useEffect, useState } from "react";
import type { CuStatusView } from "../../core/cu/types";
import { cuClient } from "./client";

export function useCuStatus(): { status: CuStatusView | null; setStatus(s: CuStatusView | null): void } {
  const [status, setStatus] = useState<CuStatusView | null>(null);
  useEffect(() => {
    let live = true;
    void cuClient.status().then((s) => { if (live && s) setStatus(s); });
    const off = cuClient.onState((s) => { if (live) setStatus(s); });
    return () => { live = false; off(); };
  }, []);
  return { status, setStatus };
}
