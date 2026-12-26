// Khung trễ thì chia nhỏ trước khi vào thân hình, để khớp và lò xo bước đều chứ không nhảy.
import type { SymbiFrame } from "./types";

/** bước dài nhất (giây) mà thân hình được bước một lần */
const STEP = 1 / 40;
const MOVE = ["x", "y", "vx", "vy", "cx", "cy", "gx", "gy", "life", "curl", "small", "charge", "spin"] as const;

/** Chia khung `f` (nối sau `was`) thành các bước ngắn nối liền; cú bấm chỉ nằm ở bước đầu. Khung thường thì trả lại chính nó. */
export function slices(was: SymbiFrame | null, f: SymbiFrame): SymbiFrame[] {
  const n = Math.ceil(f.dt / STEP - 1e-6);
  if (!was || n <= 1) return [f];
  const out: SymbiFrame[] = [];
  for (let i = 1; i <= n; i++) {
    const u = i / n, s = { ...f, dt: f.dt / n, at: Math.max(0, f.at - f.dt * (1 - u)), hits: i === 1 ? f.hits : [] };
    if (i < n) { for (const k of MOVE) s[k] = was[k] + (f[k] - was[k]) * u; if (f.whim && f.whim === was.whim && f.wu > was.wu) s.wu = was.wu + (f.wu - was.wu) * u; }
    out.push(s);
  }
  return out;
}
