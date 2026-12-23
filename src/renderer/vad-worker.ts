// Mạng dò tiếng nói (core/stt-vad.ts) ở LUỒNG RIÊNG. Mỗi khung tốn 1–3 ms (máy yếu gấp nhiều lần) và đầu mỗi lượt nói phải tính lại cả đoạn
// âm thanh lấy lại: chạy trên luồng giao diện thì quả cầu và bóng trò chuyện đứng hình 150 ms ở mỗi lượt.
import { parseVadModel, SileroVad, VAD_FRAME, type VadModel } from "../core/stt-vad";

export type VadIn = { type: "model"; bytes: Uint8Array } | { type: "push"; id: number; d: Float32Array } | { type: "end"; id: number };
export type VadOut = { type: "ready"; ok: boolean } | { type: "probs"; id: number; p: number[] };

const scope = self as unknown as { postMessage(m: VadOut): void; onmessage: ((e: MessageEvent<VadIn>) => void) | null };
const streams = new Map<number, { vad: SileroVad; rest: Float32Array }>();
let model: VadModel | null = null;

scope.onmessage = ({ data: m }) => {
  if (m.type === "model") { model = parseVadModel(m.bytes); scope.postMessage({ type: "ready", ok: !!model }); return; }
  if (m.type === "end") { streams.delete(m.id); return; }
  if (!model) return;
  let s = streams.get(m.id);
  if (!s) streams.set(m.id, (s = { vad: new SileroVad(model), rest: new Float32Array(0) }));
  // Cắt khung y hệt TurnTracker.push: phần lẻ để dành cho lần sau.
  const x = new Float32Array(s.rest.length + m.d.length);
  x.set(s.rest); x.set(m.d, s.rest.length);
  const p: number[] = [];
  let o = 0;
  for (; o + VAD_FRAME <= x.length; o += VAD_FRAME) p.push(s.vad.frame(x.subarray(o, o + VAD_FRAME)));
  s.rest = x.slice(o);
  scope.postMessage({ type: "probs", id: m.id, p });
};
