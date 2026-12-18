import { appendFileSync } from "node:fs";

/**
 * Đo độ trễ từ lúc có chữ đến lúc nghe tiếng đầu tiên. CHỈ chạy khi đặt biến môi trường AGENT_ISLAND_VOICE_TRACE:
 *   "1"        → in từng dòng JSON ra console của main (tiền tố [vlat]);
 *   <đường dẫn>→ nối vào tệp JSONL cục bộ đó.
 * Không telemetry: dữ liệu không rời máy, chỉ chứa tên mốc + thời điểm (ms epoch) + vài con số (không có nội dung hội thoại).
 * Mốc: t0 (renderer) chữ cuối cùng sẵn sàng → sent (main) lời nhắn đã giao cho CLI → firstDelta (main) token đầu →
 *      chunk1 (renderer) câu đầu đủ để đọc → wav (renderer) Piper trả WAV câu đầu → play (renderer) âm thanh bắt đầu phát (TTFA) → mic (renderer) mở mic lượt kế.
 */
const target = () => process.env.AGENT_ISLAND_VOICE_TRACE || "";
export const traceEnabled = (): boolean => !!target();

const NAMES = /^[a-zA-Z][a-zA-Z0-9.]{0,23}$/;
const ID = /^[\w-]{1,80}$/;

function write(line: Record<string, unknown>): void {
  const t = target();
  if (!t) return;
  const s = JSON.stringify(line);
  if (t === "1") { console.log(`[vlat] ${s}`); return; }
  try { appendFileSync(t, s + "\n"); } catch { /* không ghi được: bỏ qua, không ảnh hưởng trả lời */ }
}

/** Thời gian theo epoch, độ phân giải dưới mili giây, cùng hệ quy chiếu với renderer (performance.timeOrigin + now). */
export const epochNow = (): number => performance.timeOrigin + performance.now();

/** Hàm ghi mốc cho một tin nhắn của main (undefined khi tắt đo). */
export function traceFor(msgId: string): ((name: string, extra?: Record<string, unknown>) => void) | undefined {
  if (!traceEnabled()) return undefined;
  return (name, extra) => write({ src: "main", id: msgId, name, at: epochNow(), ...(extra ?? {}) });
}

/** Renderer gửi cả chuỗi mốc của một lượt; kiểm tra chặt (tên, số) rồi ghi. */
export function logRenderer(p: unknown): boolean {
  if (!traceEnabled() || !p || typeof p !== "object") return false;
  const o = p as { id?: unknown; marks?: unknown; extra?: unknown };
  if (typeof o.id !== "string" || !ID.test(o.id) || !Array.isArray(o.marks)) return false;
  const marks: Array<[string, number]> = [];
  for (const m of o.marks.slice(0, 32)) {
    if (Array.isArray(m) && typeof m[0] === "string" && NAMES.test(m[0]) && typeof m[1] === "number" && Number.isFinite(m[1])) marks.push([m[0], m[1]]);
  }
  const extra: Record<string, number> = {};
  if (o.extra && typeof o.extra === "object") for (const [k, v] of Object.entries(o.extra as Record<string, unknown>).slice(0, 8)) if (NAMES.test(k) && typeof v === "number" && Number.isFinite(v)) extra[k] = v;
  write({ src: "renderer", id: o.id, marks, ...extra });
  return true;
}
