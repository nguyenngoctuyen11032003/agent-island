// Cầu nối tới IPC có sẵn: `perm:decide` (đã có) và `perm:decideBatch` (người tích hợp đăng ký; xem NOTES/agents-queue.md).
import type { BatchResult, DecideOpts, DecideResult, OnDecide, OnDecideBatch } from "./model";

export type Invoke = <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>;

/** Trả lời một yêu cầu. Main trả boolean: false = yêu cầu đã không còn (trả lời ở terminal/điện thoại hoặc hết hạn). */
export const decideVia = (invoke: Invoke): OnDecide => async (id, decision, opts?: DecideOpts): Promise<DecideResult> => {
  const r = await invoke<unknown>("perm:decide", id, decision, opts);
  return r === false ? false : true;
};

/** Duyệt hàng loạt: `confirm` luôn true (hộp xác nhận đã hiện); main kiểm lại điều kiện từng yêu cầu. */
export const decideBatchVia = (invoke: Invoke): OnDecideBatch => async (ids, decision): Promise<BatchResult> => {
  const r = await invoke<unknown>("perm:decideBatch", ids, decision, true);
  const o = r as Partial<BatchResult> | null;
  if (o && Array.isArray(o.done) && Array.isArray(o.skipped)) return { done: o.done.filter(Number.isInteger), skipped: o.skipped.filter(Number.isInteger) };
  throw new Error("perm:decideBatch trả về dữ liệu không hợp lệ");
};

/** Cặp hành động dùng `window.island.invoke` (cho App/AgentNotice). */
export function windowActions(): { onDecide: OnDecide; onDecideBatch: OnDecideBatch } {
  const invoke: Invoke = (c, ...a) => window.island.invoke(c, ...a);
  return { onDecide: decideVia(invoke), onDecideBatch: decideBatchVia(invoke) };
}
