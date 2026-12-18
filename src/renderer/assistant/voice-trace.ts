/**
 * Đo độ trễ từ lúc có chữ đến lúc nghe tiếng đầu tiên (phía renderer). Chỉ hoạt động khi main bật AGENT_ISLAND_VOICE_TRACE
 * (chat:trace-on trả true); mặc định tắt hoàn toàn: mọi hàm là no-op, không đọc/ghi gì. Dữ liệu chỉ là tên mốc + thời điểm, ghi cục bộ qua main.
 * Mốc: t0 → chunk1 → wav → play → mic (xem src/main/chat-trace.ts). Hệ quy chiếu: performance.timeOrigin + performance.now() (cùng epoch với main).
 */
type Marks = Array<[string, number]>;
export const epoch = (): number => performance.timeOrigin + performance.now();

let on: boolean | null = null;
let ready: Promise<boolean> | null = null;
let cur: { id: string | null; marks: Marks; extra: Record<string, number> } | null = null;

/** Hỏi main một lần xem có bật đo không. Trước khi có câu trả lời, mốc được giữ tạm. */
export function initTrace(): Promise<boolean> {
  ready ??= window.island.chat.invoke("trace-on").then((v: unknown) => (on = v === true), () => (on = false));
  return ready;
}

/** Bắt đầu một lượt: t0 = chữ cuối cùng đã sẵn sàng. */
export function traceBegin(): void {
  if (on === false) return;
  void initTrace();
  flushTrace("next");
  cur = { id: null, marks: [["t0", epoch()]], extra: {} };
}
/** Gắn mốc vào tin nhắn trợ lý (id do main cấp; dùng để khớp với mốc phía main). */
export function traceBind(msgId: string): void { if (cur && !cur.id) cur.id = msgId; }
/** Ghi mốc (chỉ lần đầu của mỗi tên trong một lượt). */
export function traceMark(name: string, extra?: Record<string, number>): void {
  if (on === false || !cur) return;
  if (cur.marks.some((m) => m[0] === name)) return;
  cur.marks.push([name, epoch()]);
  if (extra) Object.assign(cur.extra, extra);
}
/** Gửi lượt cho main ghi (khi mở mic lượt kế hoặc sang lượt mới). */
export function flushTrace(_why: string): void {
  const c = cur; cur = null;
  if (!c || on === false || !c.id || c.marks.length < 2) return;
  void initTrace().then((v) => { if (v) void window.island.chat.invoke("trace-log", { id: c.id, marks: c.marks, extra: c.extra }).catch(() => undefined); });
}
export const traceActive = (): boolean => on !== false && cur !== null;
