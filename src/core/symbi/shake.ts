// Nhận ra lắc chuột từ các nét qua lại: lắc nhẹ và lắc mạnh. Di chuyển thường, vẽ vòng tròn hay rê thẳng không tính.

interface Stroke { len: number; ms: number; ux: number; uy: number; from: number; to: number }
export type Shake = "soft" | "hard" | null;

export const SHAKE = {
  hard: { strokes: 4, withinMs: 1000, len: 55, speed: 1100 },
  soft: { strokes: 5, minMs: 450, withinMs: 2600, lenMin: 8, lenMax: 220, strokeMs: 360, speed: 1100, speedMin: 60 },
  /** hai nét liền nhau phải gần như ngược chiều */
  turn: -0.75,
  /** nét lắc gần thẳng: khoảng cách hai đầu trên quãng đường đi; nửa vòng tròn chỉ được 0,64 */
  straight: 0.8,
  cooldownMs: 1600,
} as const;

export class ShakeDetector {
  private strokes: Stroke[] = [];
  private a: { x: number; y: number; t: number } | null = null;
  private b = { x: 0, y: 0, t: 0 };
  /** quãng đường chuột đã đi trong nét này */
  private path = 0;
  private quietUntil = -Infinity;

  reset(): void { this.strokes = []; this.a = null; }

  /** Trả loại lắc đúng lúc nhận ra. */
  add(x: number, y: number, t: number): Shake {
    if (!this.a || t - this.b.t > 350) { this.strokes = []; this.path = 0; this.a = { x, y, t }; this.b = { x, y, t }; return null; }
    const dx = this.b.x - this.a.x, dy = this.b.y - this.a.y, len = Math.hypot(dx, dy);
    const hop = Math.hypot(x - this.b.x, y - this.b.y);
    if (len < 4) { this.path += hop; this.b = { x, y, t }; return null; }
    const along = ((x - this.b.x) * dx + (y - this.b.y) * dy) / len;
    if (along >= 0) { this.path += hop; this.b = { x, y, t }; return null; }
    if (-along < Math.max(4, len * 0.1)) return null;
    if (len < this.path * SHAKE.straight) this.strokes = [];
    else this.strokes.push({ len, ms: Math.max(4, this.b.t - this.a.t), ux: dx / len, uy: dy / len, from: this.a.t, to: this.b.t });
    if (this.strokes.length > 12) this.strokes.shift();
    this.a = { ...this.b };
    this.path = hop;
    this.b = { x, y, t };
    const got = t < this.quietUntil ? null : this.read(t);
    if (got) { this.quietUntil = t + SHAKE.cooldownMs; this.strokes = []; }
    return got;
  }

  private read(now: number): Shake {
    const run: Stroke[] = [];
    for (let i = this.strokes.length - 1; i >= 0; i--) {
      const s = this.strokes[i]!, next = run[run.length - 1];
      if (next && s.ux * next.ux + s.uy * next.uy > SHAKE.turn) break;
      run.push(s);
    }
    const sum = (l: Stroke[], f: (s: Stroke) => number) => l.reduce((n, s) => n + f(s), 0);
    const { hard, soft } = SHAKE;
    if (run.length >= hard.strokes) {
      const r = run.slice(0, hard.strokes), px = sum(r, (s) => s.len), ms = sum(r, (s) => s.ms);
      if (now - r[r.length - 1]!.from <= hard.withinMs && px / r.length >= hard.len && (px / ms) * 1000 >= hard.speed) return "hard";
    }
    if (run.length >= soft.strokes) {
      const r = run.slice(0, soft.strokes), px = sum(r, (s) => s.len), ms = sum(r, (s) => s.ms), v = (px / ms) * 1000, span = now - r[r.length - 1]!.from;
      if (span >= soft.minMs && span <= soft.withinMs && v < soft.speed && v >= soft.speedMin && ms / r.length <= soft.strokeMs && r.every((s) => s.len >= soft.lenMin && s.len <= soft.lenMax)) return "soft";
    }
    return null;
  }
}
