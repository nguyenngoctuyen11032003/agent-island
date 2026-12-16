/** Gọi ngay lần đầu, rồi tối đa một lần mỗi `ms`, luôn gửi giá trị cuối cùng (thanh trượt mượt mà không dồn lệnh). */
export interface Throttled<A> { (v: A): void; flush(): void; cancel(): void }

export function throttle<A>(fn: (v: A) => void, ms: number): Throttled<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { v: A } | undefined;
  const fire = () => {
    timer = undefined;
    if (!pending) return;
    const { v } = pending; pending = undefined;
    fn(v);
    timer = setTimeout(fire, ms);
  };
  const t = ((v: A) => {
    pending = { v };
    if (!timer) fire();
  }) as Throttled<A>;
  // Thả tay: gửi ngay giá trị đang chờ và về trạng thái nghỉ (lần kéo sau lại gửi ngay).
  t.flush = () => { if (timer) clearTimeout(timer); timer = undefined; const p = pending; pending = undefined; if (p) fn(p.v); };
  t.cancel = () => { if (timer) clearTimeout(timer); timer = undefined; pending = undefined; };
  return t;
}
