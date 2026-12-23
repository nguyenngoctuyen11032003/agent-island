/**
 * Công cụ `draw`: nhiều NÉT VẼ trong một lời gọi (gấp khúc, cong mượt, elip/cung). THUẦN: kiểm đầu vào, dựng đường theo toạ độ ẢNH, đổi sang pixel vật lý
 * và chia thành các bước di chuột có nhịp. Ứng dụng web thường chỉ nhận MỘT điểm mỗi khung hình (~16,7 ms) rồi nối thẳng, nên chỗ cong phải đi chậm lại
 * (độ lệch dây cung ≤ ~0,6 px) và góc nhọn phải dừng một nhịp, nếu không hình tròn thành đa giác và góc bị vát.
 * Mỗi nét là một lần nhấn–kéo–nhả: `drawCost` tính suất tần suất theo số nét để không thành đường vòng cho hàng loạt cú nhấp.
 */
import type { Frame } from "./coords";
import { LIMITS, type CuAction, type DrawStroke } from "./types";

export interface Pt { x: number; y: number }
/** Một bước di chuột: tới (x,y) pixel vật lý sau khi đợi `dt` ms kể từ bước trước. */
export interface PenStep extends Pt { dt: number }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Nét ngắn hơn mức này (px ảnh) thực chất là một cú nhấp. */
const MIN_LENGTH = 3;

function numbers(v: unknown, name: string, n: number): number[] | string {
  if (!Array.isArray(v) || v.length !== n) return `${name} must be an array of ${n} numbers`;
  for (const x of v) {
    if (typeof x !== "number" || !Number.isFinite(x)) return `${name} must contain only finite numbers`;
    if (x < 0 || x > LIMITS.maxCoord) return `${name} must be screenshot pixels between 0 and ${LIMITS.maxCoord}`;
  }
  return v as number[];
}
function angle(v: unknown, dflt: number, name: string): number | string {
  if (v === undefined) return dflt;
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 720 ? v : `${name} must be an angle in degrees (-720 to 720)`;
}

/** `strokes` của model (không tin cậy) → DrawStroke[]; chuỗi = thông báo lỗi. */
export function parseStrokes(v: unknown): DrawStroke[] | string {
  if (!Array.isArray(v) || v.length === 0) return 'strokes must be a non-empty array, e.g. [{"points":[[100,100],[200,150]]}]';
  if (v.length > LIMITS.maxStrokes) return `strokes has ${v.length} items; at most ${LIMITS.maxStrokes} per call (split the drawing)`;
  const out: DrawStroke[] = [];
  let total = 0;
  for (let i = 0; i < v.length; i++) {
    const s = v[i] as unknown, at = `strokes[${i}]`;
    if (!isObj(s) || (s.points === undefined) === (s.ellipse === undefined)) return `${at} must be an object with EITHER "points" OR "ellipse"`;
    const allowed = s.points !== undefined ? ["points", "smooth", "closed"] : ["ellipse", "from", "to", "rotate"];
    for (const k of Object.keys(s)) if (!allowed.includes(k)) return `${at}: unknown field "${k.slice(0, 30)}" (accepts: ${allowed.join(", ")})`;
    if (s.points !== undefined) {
      if (!Array.isArray(s.points) || s.points.length < 2) return `${at}.points needs at least 2 points [x, y]`;
      total += s.points.length;
      if (total > LIMITS.maxDrawPoints) return `strokes have too many points; at most ${LIMITS.maxDrawPoints} per call (split the drawing)`;
      for (const k of ["smooth", "closed"]) if (s[k] !== undefined && typeof s[k] !== "boolean") return `${at}.${k} must be true or false`;
      const points: Pt[] = [];
      for (let j = 0; j < s.points.length; j++) {
        const p = numbers(s.points[j], `${at}.points[${j}]`, 2); if (typeof p === "string") return p;
        points.push({ x: p[0]!, y: p[1]! });
      }
      let len = 0; for (let j = 1; j < points.length; j++) len += dist(points[j - 1]!, points[j]!);
      if (len < MIN_LENGTH) return `${at} is too short to be a stroke; use a small ellipse for a dot, or computer left_click to click`;
      out.push({ kind: "path", points, smooth: s.smooth === true, closed: s.closed === true });
      continue;
    }
    const e = numbers(s.ellipse, `${at}.ellipse [cx, cy, rx, ry]`, 4); if (typeof e === "string") return e;
    if (e[2]! < 1 || e[3]! < 1) return `${at}.ellipse: rx and ry must be at least 1`;
    const from = angle(s.from, 0, `${at}.from`); if (typeof from === "string") return from;
    const to = angle(s.to, 360, `${at}.to`); if (typeof to === "string") return to;
    const rotate = angle(s.rotate, 0, `${at}.rotate`); if (typeof rotate === "string") return rotate;
    if (Math.abs(to - from) < 1) return `${at}: from and to must differ (degrees; 0 = right, 90 = down)`;
    out.push({ kind: "ellipse", cx: e[0]!, cy: e[1]!, rx: e[2]!, ry: e[3]!, from, to, rotate });
  }
  return out;
}

/** Catmull–Rom hướng tâm (không tự thắt nút, không vọt quá) từ b tới c. */
function spline(a: Pt, b: Pt, c: Pt, d: Pt, out: Pt[]): void {
  const t1 = Math.sqrt(dist(a, b)) || 1e-6, t2 = t1 + (Math.sqrt(dist(b, c)) || 1e-6), t3 = t2 + (Math.sqrt(dist(c, d)) || 1e-6);
  const n = Math.max(2, Math.ceil(dist(b, c) / 2));
  const mix = (p: Pt, q: Pt, u0: number, u1: number, t: number): Pt => { const k = (t - u0) / (u1 - u0); return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }; };
  for (let i = 1; i < n; i++) {
    const t = t1 + ((t2 - t1) * i) / n;
    const a1 = mix(a, b, 0, t1, t), a2 = mix(b, c, t1, t2, t), a3 = mix(c, d, t2, t3, t);
    out.push(mix(mix(a1, a2, 0, t2, t), mix(a2, a3, t1, t3, t), t1, t2, t));
  }
  out.push(c);
}

/** Nét → chuỗi điểm dày (cùng hệ toạ độ với đầu vào). Hình khép kín kết thúc ĐÚNG điểm đầu. */
export function flattenStroke(s: DrawStroke): Pt[] {
  if (s.kind === "ellipse") {
    const rad = Math.PI / 180, cr = Math.cos(s.rotate * rad), sr = Math.sin(s.rotate * rad);
    const sweep = Math.max(-360, Math.min(360, s.to - s.from));
    const n = Math.max(16, Math.ceil((Math.max(s.rx, s.ry) * Math.abs(sweep) * rad) / 2));
    const out: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (s.from + (sweep * i) / n) * rad, x = s.rx * Math.cos(t), y = s.ry * Math.sin(t);
      out.push({ x: s.cx + x * cr - y * sr, y: s.cy + x * sr + y * cr });
    }
    if (Math.abs(sweep) === 360) out[n] = out[0]!;
    return out;
  }
  const p = s.points.filter((q, i) => i === 0 || dist(q, s.points[i - 1]!) > 0);
  if (s.closed && p.length > 2 && dist(p[0]!, p.at(-1)!) === 0) p.pop();
  if (!s.smooth || p.length < 3) return s.closed ? [...p, p[0]!] : p;
  const n = p.length, out: Pt[] = [p[0]!];
  const mirror = (a: Pt, b: Pt): Pt => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
  const get = (i: number): Pt => (s.closed ? p[(i + n) % n]! : i < 0 ? mirror(p[0]!, p[1]!) : i >= n ? mirror(p[n - 1]!, p[n - 2]!) : p[i]!);
  for (let i = 0; i < (s.closed ? n : n - 1); i++) spline(get(i - 1), get(i), get(i + 1), get(i + 2), out);
  return out;
}

/** Số suất tần suất của một hành động: bản vẽ tính theo số nét (mỗi nét là một lần nhấn chuột), còn lại 1. */
export function drawCost(a: CuAction): number { return a.type === "draw" ? Math.ceil(a.strokes.length / LIMITS.strokesPerSlot) : 1; }

/** Khung bao (toạ độ ảnh) để người dùng thấy vẽ ở đâu trên thẻ duyệt. */
export function drawExtent(strokes: readonly DrawStroke[]): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const s of strokes) for (const p of flattenStroke(s)) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { x1: Math.round(x1), y1: Math.round(y1), x2: Math.round(x2), y2: Math.round(y2) };
}

/** Nhịp chuột 125 Hz như chuột thật; một khung hình 60 Hz. */
const STEP_MS = 8, FRAME_MS = 16.7;
/** Tốc độ tối đa (px vật lý/ms) trên đoạn thẳng, và độ lệch dây cung chấp nhận (px) ở chỗ cong khi ứng dụng chỉ lấy một điểm mỗi khung hình. */
const V_MAX = 2.4, V_MIN = 0.2, SAGITTA = 0.25;
const CORNER_RAD = 0.7, CORNER_DWELL_MS = 18;
/** Phần cố định mỗi nét: đặt bút, nhấn, nhả. */
export const PEN_OVERHEAD_MS = 36;

function pace(raw: readonly Pt[]): PenStep[] {
  const p = raw.filter((q, i) => i === 0 || dist(q, raw[i - 1]!) > 1e-6);
  const v: number[] = [], corner: boolean[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i - 1], b = p[i]!, c = p[i + 1];
    if (!a || !c) { v.push(V_MAX); corner.push(false); continue; }
    const t = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    const turn = Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
    const sharp = turn > CORNER_RAD;
    corner.push(sharp);
    const radius = turn < 1e-3 ? Infinity : (dist(a, b) + dist(b, c)) / 2 / turn;
    v.push(sharp ? V_MAX : Math.max(V_MIN, Math.min(V_MAX, Math.sqrt(8 * radius * SAGITTA) / FRAME_MS)));
  }
  const out: PenStep[] = [{ x: Math.round(p[0]!.x), y: Math.round(p[0]!.y), dt: 0 }];
  /** `wait`: thời gian dồn từ bước đã phát gần nhất; `tick`: phần còn lại tới nhịp chuột kế tiếp. */
  let wait = 0, tick = STEP_MS;
  const emit = (x: number, y: number): void => {
    const last = out.at(-1)!, rx = Math.round(x), ry = Math.round(y);
    if (rx === last.x && ry === last.y) return; // chưa sang pixel khác: dồn thời gian cho bước sau
    out.push({ x: rx, y: ry, dt: Math.max(1, Math.round(wait)) }); wait = 0;
  };
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!, len = dist(a, b), speed = Math.min(v[i - 1]!, v[i]!);
    let left = len / speed;
    while (left > tick) {
      left -= tick; wait += tick; tick = STEP_MS;
      const k = 1 - (left * speed) / len; emit(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    }
    wait += left; tick -= left;
    if (corner[i] || i === p.length - 1) { emit(b.x, b.y); tick = STEP_MS; if (corner[i]) wait += CORNER_DWELL_MS; }
  }
  return out;
}

export type DrawPlan = { ok: true; strokes: PenStep[][]; ms: number } | { ok: false; message: string };

/** Nét theo ảnh chụp của `f` → các bước di chuột theo pixel vật lý. Cùng phép ánh xạ (tâm ô ảnh) với cú nhấp; điểm ngoài ảnh bị từ chối. */
export function planDrawing(f: Frame, strokes: readonly DrawStroke[]): DrawPlan {
  const d = f.display, kx = d.width / f.imageWidth, ky = d.height / f.imageHeight;
  const out: PenStep[][] = [];
  let ms = 0;
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i]!, flat = flattenStroke(s);
    // Điểm model đưa phải nằm trong ảnh; riêng đoạn cong nội suy giữa các điểm hợp lệ có thể vọt qua mép một chút thì kẹp lại.
    for (const q of s.kind === "path" ? s.points : flat) {
      if (q.x < 0 || q.y < 0 || q.x > f.imageWidth - 1 || q.y > f.imageHeight - 1) return { ok: false, message: `strokes[${i}] goes to (${Math.round(q.x)}, ${Math.round(q.y)}), outside the screen (${f.imageWidth}x${f.imageHeight}): x must be 0-${f.imageWidth - 1} and y 0-${f.imageHeight - 1}. Nothing was drawn.` };
    }
    const phys = flat.map((q) => ({
      x: d.x + Math.min(d.width - 1, Math.max(0, (q.x + 0.5) * kx - 0.5)),
      y: d.y + Math.min(d.height - 1, Math.max(0, (q.y + 0.5) * ky - 0.5)),
    }));
    const steps = pace(phys);
    out.push(steps);
    ms += PEN_OVERHEAD_MS; for (const q of steps) ms += q.dt;
    if (ms > LIMITS.maxDrawMs) return { ok: false, message: `This drawing would take more than ${LIMITS.maxDrawMs / 1000} s of mouse movement; split it into several draw calls. Nothing was drawn.` };
  }
  return { ok: true, strokes: out, ms: Math.round(ms) };
}
