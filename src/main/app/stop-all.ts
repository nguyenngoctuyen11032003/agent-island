/**
 * MỘT lệnh dừng cho mọi thứ trợ lý đang làm: bấm bong bóng chat (cu:stop-all), phím dừng khẩn cấp, Esc hai lần.
 * Mỗi bên tự đăng ký cách dừng của mình; thứ tự: nhả máy trước, rồi việc (cả hàng đợi), rồi câu trả lời chat. Không import electron.
 */
export type StopPart = "cu" | "agent" | "chat";
const ORDER: readonly StopPart[] = ["cu", "agent", "chat"];
const stoppers = new Map<StopPart, () => void>();
const listeners = new Set<() => void>();

export function registerStopper(part: StopPart, stop: () => void): () => void {
  stoppers.set(part, stop);
  return () => { if (stoppers.get(part) === stop) stoppers.delete(part); };
}
/** Sau khi đã dừng: giao diện ngắt đọc to và mic. */
export function onStoppedAll(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }

const run = (parts: readonly StopPart[]) => { for (const part of parts) { try { stoppers.get(part)?.(); } catch { /* một bên lỗi không được cản các bên còn lại */ } } };
/**
 * Người dùng BẢO dừng (chữ hay giọng) trong lúc điều khiển máy: nhả máy và dừng việc cùng hàng đợi như bấm bong bóng.
 * Câu trả lời chat, giọng đọc và mic để nguyên: chính chúng đang đáp "mình dừng".
 */
export function stopControl(): void { run(["cu", "agent"]); }
export function stopEverything(): void {
  run(ORDER);
  for (const cb of listeners) { try { cb(); } catch { /* bỏ qua */ } }
}
