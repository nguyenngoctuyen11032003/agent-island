// Bóng liền khối: gộp nhiều viên thuốc và hình tròn thành một đường viền duy nhất, chỗ giáp nhau chảy mềm vào nhau (trường khoảng cách + marching squares).
// Giá mỗi khung không đổi theo cỡ thú cưng vì ô lưới tính theo đơn vị thân. Thuần, không cấp phát sau khi tạo.

const FAR = 1e3;

export class Blob {
  private readonly d: Float32Array;
  private readonly next: Int32Array;
  private readonly ex: Float32Array;
  private readonly ey: Float32Array;
  private readonly starts: Int32Array;
  private x0 = 0;
  private y0 = 0;
  private h = 1;
  constructor(private readonly n: number) {
    this.d = new Float32Array(n * n); this.next = new Int32Array(n * n * 2); this.ex = new Float32Array(n * n * 2); this.ey = new Float32Array(n * n * 2); this.starts = new Int32Array(n * n * 2);
  }

  /** bắt đầu hình mới: tâm lưới và cạnh một ô */
  begin(cx: number, cy: number, step: number): void { this.h = step; this.x0 = cx - (step * (this.n - 1)) / 2; this.y0 = cy - (step * (this.n - 1)) / 2; this.d.fill(FAR); }

  /** viên thuốc thuôn từ (a, ra) tới (b, rb); k: bề rộng vùng chảy mềm vào phần đã có */
  add(ax: number, ay: number, ra: number, bx: number, by: number, rb: number, k: number): void {
    const { n, h, x0, y0, d } = this, m = k + 2 * h;
    const i0 = Math.max(0, Math.floor((Math.min(ax - ra, bx - rb) - m - x0) / h)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax + ra, bx + rb) + m - x0) / h));
    const j0 = Math.max(0, Math.floor((Math.min(ay - ra, by - rb) - m - y0) / h)), j1 = Math.min(n - 1, Math.ceil((Math.max(ay + ra, by + rb) + m - y0) / h));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6, dr = rb - ra;
    for (let j = j0; j <= j1; j++) {
      const py = y0 + j * h - ay;
      for (let i = i0, o = j * n + i0; i <= i1; i++, o++) {
        const px = x0 + i * h - ax;
        let u = (px * dx + py * dy) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u;
        const qx = px - dx * u, qy = py - dy * u, e = Math.sqrt(qx * qx + qy * qy) - ra - dr * u, f = d[o]!;
        const g = e < f ? e : f, w = k - Math.abs(e - f);
        d[o] = w > 0 ? g - (w * w) / (4 * k) : g;
      }
    }
  }
  dot(x: number, y: number, r: number, k: number): void { this.add(x, y, r, x, y, r, k); }

  /** đi quanh từng đường viền kín; gọi move ở điểm đầu, line ở các điểm sau, close khi khép */
  trace(move: (x: number, y: number) => void, curve: (cx: number, cy: number, x: number, y: number) => void, close: () => void): void {
    const { n, h, x0, y0, d, next, ex, ey, starts } = this;
    next.fill(-1);
    // mép lưới luôn là khoảng trống: phần tràn ra ngoài bị cắt gọn, đường viền vẫn kín
    for (let i = 0; i < n; i++) { d[i] = FAR; d[(n - 1) * n + i] = FAR; d[i * n] = FAR; d[i * n + n - 1] = FAR; }
    let count = 0;
    const link = (a: number, b: number): void => { next[a] = b; starts[count++] = a; };
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const o = j * n + i, a = d[o]!, b = d[o + 1]!, c = d[o + n + 1]!, e = d[o + n]!;
      const m = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (e < 0 ? 8 : 0);
      if (m === 0 || m === 15) continue;
      const T = 2 * o, L = 2 * o + 1, B = 2 * (o + n), R = 2 * (o + 1) + 1;
      if (a < 0 !== b < 0) { ex[T] = x0 + (i + a / (a - b)) * h; ey[T] = y0 + j * h; }
      if (a < 0 !== e < 0) { ex[L] = x0 + i * h; ey[L] = y0 + (j + a / (a - e)) * h; }
      if (e < 0 !== c < 0) { ex[B] = x0 + (i + e / (e - c)) * h; ey[B] = y0 + (j + 1) * h; }
      if (b < 0 !== c < 0) { ex[R] = x0 + (i + 1) * h; ey[R] = y0 + (j + b / (b - c)) * h; }
      // phần đặc luôn nằm bên phải hướng đi, nên lỗ thủng có chiều ngược lại và tô nonzero vẫn đúng
      switch (m) {
        case 1: link(T, L); break; case 2: link(R, T); break; case 4: link(B, R); break; case 8: link(L, B); break;
        case 3: link(R, L); break; case 6: link(B, T); break; case 12: link(L, R); break; case 9: link(T, B); break;
        case 14: link(L, T); break; case 13: link(T, R); break; case 11: link(R, B); break; case 7: link(B, L); break;
        case 5: link(T, L); link(B, R); break; default: link(R, T); link(L, B);
      }
    }
    for (let q = 0; q < count; q++) {
      const s = starts[q]!;
      if (next[s] === -1) continue;
      let p = s, to = next[s]!;
      next[s] = -1;
      const mx = (ex[p]! + ex[to]!) / 2, my = (ey[p]! + ey[to]!) / 2;
      move(mx, my);
      p = to;
      while (p !== -1 && next[p] !== -1) {
        to = next[p]!; next[p] = -1;
        curve(ex[p]!, ey[p]!, (ex[p]! + ex[to]!) / 2, (ey[p]! + ey[to]!) / 2);
        p = to;
      }
      if (p === s) curve(ex[p]!, ey[p]!, mx, my);
      close();
    }
  }
}
