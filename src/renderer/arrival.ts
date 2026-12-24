// FB-08: chuyển động "vừa tới" chỉ chạy khi GIÁ TRỊ mới. Trí nhớ nằm NGOÀI component vì thẻ thông báo và huy hiệu dock bị gỡ rồi dựng lại
// mỗi lần mở/thu island: nhớ trong component thì lần nào cũng nảy lại.
import { useLayoutEffect, useRef, useState } from "react";

const MAX_SEEN = 200;
const seen = new Set<string>();
const counts = new Map<string, number>();

export function markSeen(key: string): void {
  seen.add(key);
  if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value!);
}
export const isSeen = (key: string): boolean => seen.has(key);

/** true khi số TĂNG so với lần thấy trước (lần đầu sau khi mở app không tính). */
export function noteCount(id: string, n: number): boolean {
  const last = counts.get(id);
  counts.set(id, n);
  return last !== undefined && n > last;
}

/** true suốt đời một lần dựng nếu `key` chưa từng hiện: giữ nguyên qua các lần vẽ lại để hoạt ảnh không bị cắt giữa chừng. */
export function useArrival(key: string): boolean {
  const ref = useRef<{ key: string; fresh: boolean }>(undefined);
  if (ref.current?.key !== key) ref.current = { key, fresh: !isSeen(key) };
  useLayoutEffect(() => { markSeen(key); }, [key]);
  return ref.current.fresh;
}

/** Số lần `n` đã tăng trong đời component này (0 = chưa): dùng làm `key` để hoạt ảnh chạy lại đúng lúc số tăng. */
export function useCountArrival(id: string, n: number): number {
  const [arrivals, setArrivals] = useState(0);
  useLayoutEffect(() => { if (noteCount(id, n)) setArrivals((a) => a + 1); }, [id, n]);
  return arrivals;
}

export const resetArrivals = (): void => { seen.clear(); counts.clear(); };
