// Bóng liền khối: gộp nhiều viên thuốc và hình tròn thành một đường viền duy nhất, chỗ giáp nhau chảy mềm vào nhau (trường khoảng cách + marching squares).
// Giá mỗi khung không đổi theo cỡ thú cưng vì ô lưới tính theo đơn vị thân. Thuần, không cấp phát sau khi tạo.

const FAR = 1e3;
/** bỏ một đỉnh khi nó lệch khỏi dây cung ít hơn ngần này ô, tối đa ngần này đỉnh liền nhau */
const FLAT = 0.07, SKIP = 5;

export class Blob {
  private readonly d: Float32Array;
  private readonly w: Float32Array;
  private readonly row: Float32Array;
  private readonly next: Int32Array;
  private readonly ex: Float32Array;
  private readonly ey: Float32Array;
  private readonly starts: Int32Array;
  private readonly loop: Int32Array;
  private x0 = 0;
  private y0 = 0;
  private h = 1;
  /** vùng ô đã có hình: chỉ dọn và quét trong đó */
  private i0 = 0;
  private i1 = -1;
  private j0 = 0;
  private j1 = -1;
  constructor(private readonly n: number) {
    this.d = new Float32Array(n * n); this.w = new Float32Array(n * n); this.row = new Float32Array(n); this.next = new Int32Array(n * n * 2); this.ex = new Float32Array(n * n * 2); this.ey = new Float32Array(n * n * 2); this.starts = new Int32Array(n * n * 2); this.loop = new Int32Array(n * n * 2); this.d.fill(FAR);
  }

  /** bắt đầu hình mới: tâm lưới và cạnh một ô */
  begin(cx: number, cy: number, step: number): void { this.h = step; this.x0 = cx - (step * (this.n - 1)) / 2; this.y0 = cy - (step * (this.n - 1)) / 2; 
    const { n, d } = this;
    if (this.i1 >= this.i0) for (let j = this.j0; j <= this.j1; j++) d.fill(FAR, j * n + this.i0, j * n + this.i1 + 1);
    this.i0 = this.j0 = n; this.i1 = this.j1 = -1;
  }

  /** viên thuốc thuôn từ (a, ra) tới (b, rb); k: bề rộng vùng chảy mềm vào phần đã có */
  add(ax: number, ay: number, ra: number, bx: number, by: number, rb: number, k: number): void {
    const { n, h, x0, y0, d } = this, m = k + 2 * h;
    const i0 = Math.max(0, Math.floor((Math.min(ax - ra, bx - rb) - m - x0) / h)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax + ra, bx + rb) + m - x0) / h));
    const j0 = Math.max(0, Math.floor((Math.min(ay - ra, by - rb) - m - y0) / h)), j1 = Math.min(n - 1, Math.ceil((Math.max(ay + ra, by + rb) + m - y0) / h));
    if (i0 > i1 || j0 > j1) return;
    if (i0 < this.i0) this.i0 = i0; if (i1 > this.i1) this.i1 = i1; if (j0 < this.j0) this.j0 = j0; if (j1 > this.j1) this.j1 = j1;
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

  /** lấp khe hẹp hơn 2r ở phần hình từ độ cao below trở xuống (nở ra r rồi co lại r), mép lồi giữ nguyên; túi miệng hẹp hơn 2r cũng lấp hết dù bụng túi rộng */
  seal(r: number, below: number): void {
    const { n, h, d, w } = this;
    if (this.i1 < this.i0) return;
    const li = Math.max(1, this.i0), hi = Math.min(n - 2, this.i1), lj = Math.max(1, this.j0), hj = Math.min(n - 2, this.j1), g = h * Math.SQRT2;
    // w: đo từ mép hình đã nở vào trong, ngoài hình nở thì không dương
    for (let j = lj - 1; j <= hj + 1; j++) for (let o = j * n + li - 1; o <= j * n + hi + 1; o++) w[o] = d[o]! < r ? FAR : Math.max(r - d[o]!, -h);
    // loang từ mép khung qua phần ngoài hình nở: chỗ loang không tới là túi kín, coi như trong hình (không thì viền tự khép thành vòng giữa hai chân)
    { const stack = this.starts, SEEN = 1e4; let top = 0; const visit = (o: number) => { const v = w[o]!; if (v <= 0 && v > -SEEN / 2) { w[o] = v - SEEN; stack[top++] = o; } };
      for (let i = li - 1; i <= hi + 1; i++) { visit((lj - 1) * n + i); visit((hj + 1) * n + i); } for (let j = lj; j <= hj; j++) { visit(j * n + li - 1); visit(j * n + hi + 1); }
      while (top) { const o = stack[--top]!, i = o % n, j = (o - i) / n; if (i >= li) visit(o - 1); if (i <= hi) visit(o + 1); if (j >= lj) visit(o - n); if (j <= hj) visit(o + n); }
      for (let j = lj - 1; j <= hj + 1; j++) for (let o = j * n + li - 1; o <= j * n + hi + 1; o++) w[o] = w[o]! < -SEEN / 2 ? w[o]! + SEEN : FAR; }
    for (let j = lj; j <= hj; j++) for (let o = j * n + li, e = j * n + hi; o <= e; o++) w[o] = Math.min(w[o]!, w[o - 1]! + h, w[o - n]! + h, w[o - n - 1]! + g, w[o - n + 1]! + g);
    for (let j = hj; j >= lj; j--) for (let o = j * n + hi, e = j * n + li; o >= e; o--) w[o] = Math.min(w[o]!, w[o + 1]! + h, w[o + n]! + h, w[o + n + 1]! + g, w[o + n - 1]! + g);
    for (let j = Math.max(lj, Math.ceil((below - this.y0) / h)); j <= hj; j++) for (let o = j * n + li, e = j * n + hi; o <= e; o++) d[o] = Math.min(d[o]!, r - w[o]!);
  }

  /** lấp rãnh nằm ngang (thấp hơn 2k ô) ở phần hình từ độ cao below trở xuống: nở rồi co chỉ theo chiều đứng, khe đứng giữa hai chân giữ nguyên. a: 0..1 mức lấp */
  close(k: number, below: number, a: number): void {
    const { n, h, d, w } = this;
    if (this.i1 < this.i0 || a <= 0) return;
    const li = Math.max(1, this.i0), hi = Math.min(n - 2, this.i1), lj = Math.max(k, this.j0 - k, Math.ceil((below - this.y0) / h) - k), hj = Math.min(n - 1 - k, this.j1 + k);
    for (let j = lj; j <= hj; j++) for (let i = li - 1; i <= hi + 1; i++) { let v = FAR; for (let t = -k; t <= k; t++) v = Math.min(v, d[(j + t) * n + i]!); w[j * n + i] = v; }
    // làm mềm theo chiều ngang để mép phần lấp không thành bậc vuông
    for (let j = lj + k; j <= hj - k; j++) {
      const row = this.row;
      for (let i = li - 1; i <= hi + 1; i++) { let v = -FAR; for (let t = -k; t <= k; t++) v = Math.max(v, w[(j + t) * n + i]!); row[i] = Math.min(v, h); }
      for (let i = li; i <= hi; i++) { const o = j * n + i; d[o] = d[o]! + a * Math.min(0, (row[i - 1]! + 2 * row[i]! + row[i + 1]!) / 4 - d[o]!); }
    }
  }

  /** đi quanh từng đường viền kín; gọi move ở điểm đầu, line ở các điểm sau, close khi khép */
  trace(move: (x: number, y: number) => void, curve: (cx: number, cy: number, x: number, y: number) => void, close: () => void): void {
    const { n, h, x0, y0, d, next, ex, ey, starts, loop } = this;
    if (this.i1 < this.i0) return;
    const li = Math.max(0, this.i0 - 1), hi = Math.min(n - 2, this.i1), lj = Math.max(0, this.j0 - 1), hj = Math.min(n - 2, this.j1);
    for (let j = lj; j <= hj + 1; j++) next.fill(-1, 2 * (j * n + li), 2 * (j * n + hi + 2));
    // mép lưới luôn là khoảng trống: phần tràn ra ngoài bị cắt gọn, đường viền vẫn kín
    for (let i = 0; i < n; i++) { d[i] = FAR; d[(n - 1) * n + i] = FAR; d[i * n] = FAR; d[i * n + n - 1] = FAR; }
    let count = 0;
    const link = (a: number, b: number): void => { next[a] = b; starts[count++] = a; };
    for (let j = lj; j <= hj; j++) for (let i = li; i <= hi; i++) {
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
      // gom một vòng, bỏ các đỉnh gần như thẳng hàng: đường viền nhẹ đi nhiều lần cho phần tô mà mắt không thấy khác
      let m = 0, p = s, shut = false;
      while (p !== -1) { const to = next[p]!; if (to === -1) { shut = p === s; break; } next[p] = -1; loop[m++] = p; p = to; }
      if (!shut || m < 3) continue;
      let k = 0;
      for (let i = 0, last = loop[m - 1]!, from = 0; i < m; i++) {
        const c = loop[i]!, e = loop[(i + 1) % m]!, dx = ex[e]! - ex[last]!, dy = ey[e]! - ey[last]!, l = Math.hypot(dx, dy) || 1;
        let flat = i - from < SKIP && l < SKIP * h;
        for (let j = from; flat && j <= i; j++) { const o = loop[j]!; if (Math.abs((ex[o]! - ex[last]!) * dy - (ey[o]! - ey[last]!) * dx) > FLAT * h * l) flat = false; }
        if (flat && m - i > 3) continue;
        loop[k++] = c; last = c; from = i + 1;
      }
      const z = loop[k - 1]!, o = loop[0]!; let mx = (ex[z]! + ex[o]!) / 2, my = (ey[z]! + ey[o]!) / 2;
      move(mx, my);
      for (let i = 0; i < k; i++) { const c = loop[i]!, e = loop[(i + 1) % k]!; mx = (ex[c]! + ex[e]!) / 2; my = (ey[c]! + ey[e]!) / 2; curve(ex[c]!, ey[c]!, mx, my); }
      close();
    }
  }
}
