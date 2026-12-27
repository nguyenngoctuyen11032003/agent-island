// Mẫu thu thật của mèo và chó: đọc tệp WAV nhỏ, lấy mẫu lại theo nhịp của bộ trộn. Thuần tính toán; ai nạp tệp thì truyền bank vào.
import { TAKE_DATA } from "./takes.data";
import type { SymbiKind } from "./types";

export interface Take { rate: number; data: Int16Array }
/** các mẫu đã nạp của một con, theo tên; thiếu tên nào thì tiếng đó tự tổng hợp */
export type TakeBank = ReadonlyMap<string, Take>;

const book = (kind: SymbiKind): Record<string, readonly [number, string]> => (kind === "venom" ? {} : TAKE_DATA[kind]);
export const takeNames = (kind: SymbiKind): string[] => Object.keys(book(kind));
/** độ dài (giây) */
export const takeSec = (kind: SymbiKind, name: string): number => book(kind)[name]?.[0] ?? 0;

const STEP = 0.025, mouths = new Map<string, number[]>();
/** độ mở miệng 0..1 của mẫu ở giây `t`; ngoài mẫu là 0 */
export function takeMouth(kind: SymbiKind, name: string, t: number): number {
  const key = `${kind}:${name}`; let m = mouths.get(key);
  if (!m) { const s = book(kind)[name]?.[1]; m = s ? s.split(" ").map((x) => Number(x) / 99) : []; mouths.set(key, m); }
  if (t <= 0 || t >= takeSec(kind, name)) return 0;
  const q = t / STEP - 0.5, i = Math.floor(q), a = i < 0 ? 0 : (m[i] ?? 0); return a + ((m[i + 1] ?? 0) - a) * (q - i);
}

/** WAV PCM 16-bit một kênh; tệp hỏng hay khác kiểu thì null */
export function readTake(b: Uint8Array): Take | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (o: number) => (o + 4 <= b.length ? String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!) : "");
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let rate = 0;
  for (let o = 12; o + 8 <= b.length; ) {
    const size = v.getUint32(o + 4, true), at = o + 8;
    if (tag(o) === "fmt ") { if (at + 16 > b.length || v.getUint16(at, true) !== 1 || v.getUint16(at + 2, true) !== 1 || v.getUint16(at + 14, true) !== 16) return null; rate = v.getUint32(at + 4, true); }
    else if (tag(o) === "data") { const n = Math.min(size, b.length - at) >> 1; if (!rate || n < 1) return null; const data = new Int16Array(n); for (let i = 0; i < n; i++) data[i] = v.getInt16(at + i * 2, true); return { rate, data }; }
    o = at + size + (size & 1);
  }
  return null;
}

// bộ nội suy: 16 mẫu quanh điểm cần, cửa sổ Blackman, 64 vị trí lẻ giữa hai mẫu
const TAPS = 16, PHASES = 64; let sinc: Float32Array | null = null;
function table(): Float32Array {
  if (sinc) return sinc; const s = new Float32Array((PHASES + 1) * TAPS);
  for (let p = 0; p <= PHASES; p++) { let sum = 0; for (let k = 0; k < TAPS; k++) { const x = k - TAPS / 2 + 1 - p / PHASES, w = 0.42 + 0.5 * Math.cos((Math.PI * x) / (TAPS / 2)) + 0.08 * Math.cos((2 * Math.PI * x) / (TAPS / 2)), y = (Math.abs(x) >= TAPS / 2 ? 0 : w) * (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)); s[p * TAPS + k] = y; sum += y; } for (let k = 0; k < TAPS; k++) s[p * TAPS + k] = s[p * TAPS + k]! / sum; }
  return (sinc = s);
}
/** Đọc mẫu theo giây, tính tới đâu dùng tới đó. speed > 1: nhanh và cao hơn. Độ to quy về cùng một mức để trộn được với tiếng tổng hợp.
 *  loop: mẫu là một vòng kín, hết thì đọc tiếp từ đầu, chỗ nối cũng nội suy qua hai bên nên không có gờ. */
export function playTake(t: Take, speed = 1, loop = false): (sec: number) => number {
  const s = table(), d = t.data, n = d.length, step = t.rate * speed; let q = 0; for (let i = 0; i < n; i++) q += d[i]! * d[i]!; const g = 0.5 / Math.sqrt(q / n || 1);
  if (loop) return (sec) => { const pos = sec * step, j = Math.floor(pos), o = Math.round((pos - j) * PHASES) * TAPS, from = j - TAPS / 2 + 1; let y = 0; for (let k = 0; k < TAPS; k++) y += d[(((from + k) % n) + n) % n]! * s[o + k]!; return y * g; };
  return (sec) => { const pos = sec * step, j = Math.floor(pos); if (j < 0 || j >= n) return 0; const o = Math.round((pos - j) * PHASES) * TAPS, from = j - TAPS / 2 + 1; let y = 0; for (let k = 0; k < TAPS; k++) { const i = from + k; if (i >= 0 && i < n) y += d[i]! * s[o + k]!; } return y * g; };
}
