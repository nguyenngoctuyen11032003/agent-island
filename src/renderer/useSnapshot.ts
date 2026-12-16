import { useEffect, useState } from "react";
import type { Snapshot } from "../core/types";

export function useSnapshot(): Snapshot | null {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  useEffect(() => {
    // Bản đẩy (push) mới hơn kết quả state:get đến muộn: không để dữ liệu cũ ghi đè.
    let pushed = false;
    void window.island.invoke<Snapshot>("state:get").then((s) => { if (!pushed) setSnap(s); });
    return window.island.onState((s) => { pushed = true; setSnap(s); });
  }, []);
  return snap;
}

/** Đồng hồ 1 giây, chỉ chạy khi `active` (rảnh thì không đánh thức CPU). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
