// Bộ nặn khối của thú cưng: viên thuốc thuôn, quả cầu và phiến tam giác có chiều sâu thật, chiếu thẳng góc xuống một lưới điểm ảnh nhỏ,
// che nhau theo độ sâu và ăn cùng một nguồn sáng. Hình trong một nhóm chảy liền vào nhau; nhóm này che nhóm kia có viền mềm. Không dính DOM hay canvas.
// Trục: x sang phải, y xuống dưới, z về phía người xem; đơn vị là px màn hình ở cỡ đang vẽ.
import type { Rgb } from "./types";

/** màu một hình: a, hoặc hòa sang b theo t = o + u·(vị trí dọc trục 0..1) + pháp tuyến·(x, y, z) */
export interface Tint { a: Rgb; b?: Rgb; o?: number; u?: number; x?: number; y?: number; z?: number }
export interface Look {
  /** màu trong tối = màu nhân với hệ số này (từng kênh) */ dark: Rgb;
  /** ánh viền: màu, độ đậm ở mép trên, phần còn giữ ở mép dưới, độ mảnh (số mũ 2..6) */ rim: Rgb; rimAmt: number; rimUnder: number; rimPow: number;
  /** viền sáng chạy sát đường bao của cả nhóm: bề rộng (px) và độ đậm */ edge?: number; edgeAmt?: number;
  /** vệt bóng: màu, độ đậm, độ gắt */ gloss?: Rgb; glossAmt?: number; glossPow?: number;
  /** độ đậm của bóng phần này đổ lên phần kia */ cast: number;
}
export const LIGHT = (() => { const l = Math.hypot(0.5, 0.74, 0.62); return [-0.5 / l, -0.74 / l, 0.62 / l] as const; })();
const HALF = (() => { const l = Math.hypot(LIGHT[0], LIGHT[1], LIGHT[2] + 1); return [LIGHT[0] / l, LIGHT[1] / l, (LIGHT[2] + 1) / l] as const; })();

export interface Clay {
  /** ảnh kết quả: RGBA không nhân trước, rộng w × cao h điểm; góc trên trái ở (x0, y0) px màn hình, mỗi px có res điểm */
  /** nhóm nằm trước nhất ở mỗi điểm: 1 là nhóm mở đầu tiên */ readonly own: Uint8Array;
  readonly px: Uint8ClampedArray; readonly w: number; readonly h: number; readonly x0: number; readonly y0: number; readonly res: number;
  /** mở khung vẽ mới quanh ô chữ nhật (px); tự hạ res nếu quá nhiều điểm */
  begin(x0: number, y0: number, x1: number, y1: number, res: number): void;
  /** mở nhóm mới: các hình sau đó hòa vào nhau */
  group(look: Look): void;
  /** viên thuốc thuôn từ a tới b; k: bán kính chỗ hòa với phần đã có trong nhóm */
  cap(ax: number, ay: number, az: number, ra: number, bx: number, by: number, bz: number, rb: number, tint: Tint, k: number): void;
  ball(x: number, y: number, z: number, r: number, tint: Tint, k: number): void;
  /** phiến tam giác bo tròn (tai): mặt trước dùng tint.a, mặt sau dùng tint.b */
  plate(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, r: number, tint: Tint, k: number): void;
  /** chốt ảnh; detail 0 bỏ bóng đổ giữa các phần */
  end(detail?: number): void;
  /** độ sâu của mặt gần người xem nhất tại một điểm, -Infinity nếu trống */
  depth(x: number, y: number): number;
}
/** nhiều hơn chừng này điểm thì hạ độ phân giải */
export const CLAY_MAX = 120_000;

export function createClay(): Clay {
  let w = 0, h = 0, x0 = 0, y0 = 0, res = 1, cap = 0, look: Look | null = null, open = false;
  // nhóm đang nặn
  // mỗi điểm 8 số nằm liền nhau: khoảng cách tới mép, độ sâu, pháp tuyến (3), màu (3)
  let G = new Float32Array(0);
  // ảnh đã gộp
  /** đỏ, lục, lam, độ phủ, độ sâu */
  let F = G, px = new Uint8ClampedArray(0), own = new Uint8Array(0), gid = 0;
  let bx0 = 0, by0 = 0, bx1 = 0, by1 = 0; const rimT = new Float32Array(257), glossT = new Float32Array(257);
  const NONE = 1e9;
  /** một điểm của hình mới: trộn vào nhóm. sd < 0 là bên trong. Tham số nằm trong P (độ sâu, pháp tuyến, màu, chỗ hòa): truyền số lẻ qua lời gọi thì máy phải cấp phát từng số, tốn hơn cả phép trộn */
  const P = new Float64Array(9);
  function put(i: number): void {
    const sd = P[0]!, z = P[1]!, nx = P[2]!, ny = P[3]!, nz = P[4]!, r = P[5]!, g = P[6]!, b = P[7]!, k = P[8]!, j = i * 8, s0 = G[j]!;
    if (s0 >= NONE) { G[j] = sd; G[j + 1] = z; G[j + 2] = nx; G[j + 3] = ny; G[j + 4] = nz; G[j + 5] = r; G[j + 6] = g; G[j + 7] = b; return; }
    // ngoài mép thì chìm nhanh, để phần ở trước không phình ra khắp viền; chân gần cách chân xa rất sâu nên độ sâu ngoài mép chỉ được hơn phần kia một khoảng hòa
    const z0 = G[j + 1]!, ik = 1 / k, zp = sd > 0 ? (s0 < 0 ? Math.min(z, z0 + k) : z) - sd * ik * 26 : z, z1 = s0 > 0 ? (sd < 0 ? Math.min(z0, z + k) : z0) - s0 * ik * 26 : z0;
    const q = 0.5 + 0.5 * (zp - z1) * ik, e = 0.5 + 0.5 * (s0 - sd) * ik;
    if (e >= 1) G[j] = sd; else if (e > 0) G[j] = s0 + (sd - s0) * e - k * e * (1 - e) * 0.7;
    if (q <= 0) return;
    if (q >= 1) { G[j + 1] = z; G[j + 2] = nx; G[j + 3] = ny; G[j + 4] = nz; G[j + 5] = r; G[j + 6] = g; G[j + 7] = b; return; }
    G[j + 1] = z0 + (z - z0) * q + (sd < 0 && s0 < 0 ? k * q * (1 - q) * 0.6 : 0);
    const p = 1 - q; G[j + 2] = G[j + 2]! * p + nx * q; G[j + 3] = G[j + 3]! * p + ny * q; G[j + 4] = G[j + 4]! * p + nz * q;
    G[j + 5] = G[j + 5]! * p + r * q; G[j + 6] = G[j + 6]! * p + g * q; G[j + 7] = G[j + 7]! * p + b * q;
  }
  /** khoảng cột, hàng của một ô (px) trong lưới, nới vùng bẩn của nhóm */
  let c0 = 0, c1 = 0, r0 = 0, r1 = 0;
  function span(lx: number, ly: number, hx: number, hy: number): boolean {
    c0 = Math.max(0, Math.floor((lx - x0) * res)); r0 = Math.max(0, Math.floor((ly - y0) * res)); c1 = Math.min(w - 1, Math.ceil((hx - x0) * res)); r1 = Math.min(h - 1, Math.ceil((hy - y0) * res));
    if (c0 > c1 || r0 > r1) return false;
    if (c0 < bx0) bx0 = c0; if (r0 < by0) by0 = r0; if (c1 > bx1) bx1 = c1; if (r1 > by1) by1 = r1;
    return true;
  }

  /** bảng ánh viền, vệt bóng đang ứng với các số này; nhóm sau cùng chất liệu thì dùng lại */
  let tRim = -1, tAmt = -1, tGa = -1, tGp = -1;
  function flush(): void {
    if (!open || !look) return; open = false;
    const L = look, [dr, dg, db] = L.dark, [mr, mg, mb] = L.rim, gloss = L.gloss ?? L.rim, ga = L.glossAmt ?? 0, gp = L.glossPow ?? 24, under = L.rimUnder, ew = L.edge ? 1 / L.edge : 0, ea = L.edgeAmt ?? 0;
    if (tRim !== L.rimPow || tAmt !== L.rimAmt || tGa !== ga || tGp !== gp) { tRim = L.rimPow; tAmt = L.rimAmt; tGa = ga; tGp = gp; for (let i = 0; i <= 256; i++) { rimT[i] = Math.pow(i / 256, L.rimPow) * L.rimAmt; glossT[i] = ga * Math.pow(0.5 + i / 512, gp); } }
    for (let y = by0; y <= by1; y++) for (let i = y * w + bx0, e = y * w + bx1, x = bx0; i <= e; i++, x++) {
      const g = i * 8, sd = G[g]!; if (sd >= NONE) continue; G[g] = NONE;
      const c = 0.5 - sd * res; if (c <= 0) continue; const cov = c > 1 ? 1 : c;
      let nx = G[g + 2]!, ny = G[g + 3]!, nz = G[g + 4]!; const z = G[g + 1]!;
      const q = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6); nx *= q; ny *= q; nz *= q;
      let d = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) * 0.62 + 0.38; if (d < 0) d = 0; else if (d > 1) d = 1; else d = d * d * (3 - 2 * d);
      let up = 0.42 - ny * 0.62 - nx * 0.34; if (up < 0) up = 0; else if (up > 1) up = 1;
      let rim = rimT[(nz > 0 ? 1 - nz : 1) * 256 | 0]!; if (ew > 0) { const e = 1 + sd * ew; if (e > 0) rim += (e > 1 ? 1 : e) * ea; } rim *= under + (1 - under) * up; if (rim > 1) rim = 1;
      let R = G[g + 5]! * (dr + (1 - dr) * d), H = G[g + 6]! * (dg + (1 - dg) * d), B = G[g + 7]! * (db + (1 - db) * d);
      R += (mr - R) * rim; H += (mg - H) * rim; B += (mb - B) * rim;
      if (ga > 0) { const s = nx * HALF[0] + ny * HALF[1] + nz * HALF[2]; if (s > 0.5) { const p = glossT[(s - 0.5) * 512 | 0]!; R += (gloss[0] - R) * p; H += (gloss[1] - H) * p; B += (gloss[2] - B) * p; } }
      const f = i * 5, a0 = F[f + 3]!;
      if (a0 === 0) { F[f] = R; F[f + 1] = H; F[f + 2] = B; F[f + 3] = cov; F[f + 4] = z; own[i] = gid; continue; }
      if (z >= F[f + 4]!) { const a = cov + a0 * (1 - cov), t = cov / a; F[f] = F[f]! + (R - F[f]!) * t; F[f + 1] = F[f + 1]! + (H - F[f + 1]!) * t; F[f + 2] = F[f + 2]! + (B - F[f + 2]!) * t; F[f + 3] = a; if (cov > 0.5) { F[f + 4] = z; own[i] = gid; } }
      else if (a0 < 1) { const a = a0 + cov * (1 - a0), t = a0 / a; F[f] = R + (F[f]! - R) * t; F[f + 1] = H + (F[f + 1]! - H) * t; F[f + 2] = B + (F[f + 2]! - B) * t; F[f + 3] = a; if (a0 < 0.5) { F[f + 4] = z; own[i] = gid; } }
    }
    bx0 = by0 = 1e6; bx1 = by1 = -1;
  }

  function ball(x: number, y: number, z: number, r: number, t: Tint, k: number): void {
    if (!(r > 0.05)) return; const m = r + k;
    if (!span(x - m, y - m, x + m, y + m)) return;
    const b = t.b ?? t.a, o = t.o ?? 0, tx = t.x ?? 0, ty = t.y ?? 0, tz = t.z ?? 0, two = t.b !== undefined, inv = 1 / res;
    for (let row = r0; row <= r1; row++) { const dy = y0 + row * inv - y; for (let col = c0, i = row * w + c0; col <= c1; col++, i++) {
      const dx = x0 + col * inv - x, d2 = dx * dx + dy * dy; if (d2 > m * m) continue; const d = Math.sqrt(d2), sd = d - r;
      let nx: number, ny: number, nz: number, zz: number;
      if (sd < 0) { const q = Math.sqrt(r * r - d2); zz = z + q; nx = dx / r; ny = dy / r; nz = q / r; } else { nx = dx / d; ny = dy / d; nz = 0; zz = z; }
      let c = 0; if (two) { c = o + nx * tx + ny * ty + nz * tz; c = c < 0 ? 0 : c > 1 ? 1 : c; }
      P[0] = sd; P[1] = zz; P[2] = nx; P[3] = ny; P[4] = nz; P[5] = t.a[0] + (b[0] - t.a[0]) * c; P[6] = t.a[1] + (b[1] - t.a[1]) * c; P[7] = t.a[2] + (b[2] - t.a[2]) * c; P[8] = k; put(i);
    } }
  }

  return {
    get own() { return own; }, get px() { return px; }, get w() { return w; }, get h() { return h; }, get x0() { return x0; }, get y0() { return y0; }, get res() { return res; },
    begin(ax, ay, bx, by, want) {
      res = want; const area = (bx - ax) * (by - ay) * res * res; if (area > CLAY_MAX) res *= Math.sqrt(CLAY_MAX / area);
      // góc lưới nằm đúng trên điểm ảnh thật nên phóng ra không bị nhòe
      x0 = Math.floor(ax * res) / res; y0 = Math.floor(ay * res) / res; w = Math.max(1, Math.ceil((bx - x0) * res)); h = Math.max(1, Math.ceil((by - y0) * res));
      const n = w * h;
      if (n > cap) { cap = Math.ceil(n * 1.2); G = new Float32Array(cap * 8); F = new Float32Array(cap * 5); own = new Uint8Array(cap); } gid = 0;
      if (px.length !== n * 4) px = new Uint8ClampedArray(n * 4); else px.fill(0);
      for (let i = 0, e = n * 8; i < e; i += 8) G[i] = NONE; for (let i = 3, e = n * 5; i < e; i += 5) F[i] = 0; bx0 = by0 = 1e6; bx1 = by1 = -1; open = false; look = null;
    },
    group(l) { flush(); look = l; open = true; gid++; },
    ball,
    cap(ax, ay, az, ra, bx, by, bz, rb, t, k) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = Math.hypot(dx, dy), dr = rb - ra;
      // nhìn dọc trục: hai quả cầu chồng nhau là đủ
      if (L2 <= Math.abs(dr) + 0.02 || L2 < 0.05) { const n = Math.min(6, 2 + Math.floor(Math.hypot(L2, dz) / 3)); for (let j = 0; j < n; j++) { const u = j / (n - 1), tt = t.b && t.u ? { ...t, o: (t.o ?? 0) + t.u * u } : t; ball(ax + dx * u, ay + dy * u, az + dz * u, ra + dr * u, tt, j ? Math.max(k, 2) : k); } return; }
      const m = k + 0.8 / res, mx = Math.max(ra, rb) + m; if (!span(Math.min(ax - ra, bx - rb) - m, Math.min(ay - ra, by - rb) - m, Math.max(ax + ra, bx + rb) + m, Math.max(ay + ra, by + rb) + m)) return;
      const L3 = Math.hypot(L2, dz), ux = dx / L2, uy = dy / L2, s = dz / L3, lean = dr / Math.sqrt(L2 * L2 - dr * dr), inv = 1 / res, iL = 1 / L2;
      const A = t.a, B = t.b ?? t.a, o = t.o ?? 0, tu = t.u ?? 0, tx = t.x ?? 0, ty = t.y ?? 0, tz = t.z ?? 0, two = t.b !== undefined;
      for (let row = r0; row <= r1; row++) { const py = y0 + row * inv - ay; let a = c0 * inv + x0 - ax, b = c1 * inv + x0 - ax;
        // viên nằm chéo: chỉ đi qua các cột trong dải quanh trục
        if (Math.abs(uy) > 1e-4) { const p = (py * ux - mx) / uy, q = (py * ux + mx) / uy; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q)); }
        if (Math.abs(ux) > 1e-4) { const p = (-mx - py * uy) / ux, q = (L2 + mx - py * uy) / ux; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q)); }
        const ca = Math.max(c0, Math.ceil((a + ax - x0) * res - 1e-3)), cb = Math.min(c1, Math.floor((b + ax - x0) * res + 1e-3));
        for (let col = ca, i = row * w + ca; col <= cb; col++, i++) {
        const qx = x0 + col * inv - ax, side = qx * uy - py * ux, wide = side < 0 ? -side : side; if (wide > mx) continue;
        const along = qx * ux + py * uy;
        let u = (along + wide * lean) * iL; u = u < 0 ? 0 : u > 1 ? 1 : u;
        let r = ra + dr * u, ex = qx - dx * u, ey = py - dy * u, d2 = ex * ex + ey * ey; const lim = r + m; if (d2 > lim * lim) continue;
        const d = Math.sqrt(d2), sd = d - r; let nx: number, ny: number, nz: number, z: number;
        if (sd < 0) {
          // điểm trên mặt nhìn thấy nằm lệch dọc trục khi viên thuốc chúc về phía người xem
          const AA = L2 * L2 - dr * dr, v0 = (along * L2 + ra * dr) / AA, HH = ra * ra - qx * qx - py * py + v0 * v0 * AA; let v = v0 + (dz * Math.sqrt(HH > 0 ? HH : 0)) / Math.sqrt(AA * (AA + dz * dz)); v = v < 0 ? 0 : v > 1 ? 1 : v;
          const r2 = ra + dr * v, fx = qx - dx * v, fy = py - dy * v, e2 = fx * fx + fy * fy;
          if (e2 < r2 * r2) { u = v; r = r2; ex = fx; ey = fy; d2 = e2; }
          const q = Math.sqrt(r * r - d2); z = az + dz * u + q; nx = ex / r; ny = ey / r; nz = q / r;
        } else { nx = ex / (d || 1); ny = ey / (d || 1); nz = 0; z = az + dz * u; }
        let c = 0; if (two) { c = o + tu * u + nx * tx + ny * ty + nz * tz; c = c < 0 ? 0 : c > 1 ? 1 : c; }
        P[0] = sd; P[1] = z; P[2] = nx; P[3] = ny; P[4] = nz; P[5] = A[0] + (B[0] - A[0]) * c; P[6] = A[1] + (B[1] - A[1]) * c; P[7] = A[2] + (B[2] - A[2]) * c; P[8] = k > 0.05 ? k : 0.05; put(i);
      } }
    },
    plate(ax, ay, az, bx, by, bz, cx, cy, cz, r, t, k) {
      const m = r + k + 0.8 / res; if (!span(Math.min(ax, bx, cx) - m, Math.min(ay, by, cy) - m, Math.max(ax, bx, cx) + m, Math.max(ay, by, cy) + m)) return;
      // pháp tuyến mặt phiến, quay về phía người xem
      let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const area = nz, front = nz >= 0, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l; if (!front) { nx = -nx; ny = -ny; nz = -nz; }
      const C = front ? t.a : (t.b ?? t.a), inv = 1 / res, ia = Math.abs(area) > 0.01 ? 1 / area : 0, V = [ax, ay, bx, by, cx, cy], Z = [az, bz, cz];
      for (let row = r0; row <= r1; row++) { const y = y0 + row * inv; for (let col = c0, i = row * w + c0; col <= c1; col++, i++) {
        const x = x0 + col * inv; let best = 1e9, zz = 0, ox = 0, oy = 0;
        for (let j = 0; j < 3; j++) { const n = j === 2 ? 0 : j + 1, sx = V[j * 2]!, sy = V[j * 2 + 1]!, vx = V[n * 2]! - sx, vy = V[n * 2 + 1]! - sy; let u = ((x - sx) * vx + (y - sy) * vy) / (vx * vx + vy * vy || 1); u = u < 0 ? 0 : u > 1 ? 1 : u; const ex = x - sx - vx * u, ey = y - sy - vy * u, d = ex * ex + ey * ey; if (d < best) { best = d; zz = Z[j]! + (Z[n]! - Z[j]!) * u; ox = ex; oy = ey; } }
        const d = Math.sqrt(best); let sd: number, z: number, X = nx, Y = ny, N = nz;
        const wa = ((bx - x) * (cy - y) - (by - y) * (cx - x)) * ia, wb = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) * ia, wc = 1 - wa - wb;
        if (ia !== 0 && wa >= 0 && wb >= 0 && wc >= 0) { sd = -r - d; z = wa * az + wb * bz + wc * cz + r; const e = Math.max(0, 1 - d / (r * 1.6 + 0.01)) * 0.5; if (e > 0 && d > 0) { X -= (ox / d) * e; Y -= (oy / d) * e; } }
        else { sd = d - r; if (sd > k + 0.8 * inv) continue; const e = Math.min(1, d / r), q = Math.sqrt(1 - e * e); z = zz + r * q; X = nx * q + (ox / (d || 1)) * e; Y = ny * q + (oy / (d || 1)) * e; N = nz * q; }
        P[0] = sd; P[1] = z; P[2] = X; P[3] = Y; P[4] = N; P[5] = C[0]; P[6] = C[1]; P[7] = C[2]; P[8] = k > 0.05 ? k : 0.05; put(i);
      } }
    },
    end(detail = 2) {
      const cast = look?.cast ?? 0; flush(); const n = w * h;
      if (detail > 0 && cast > 0) {
        // phần ở trước đổ bóng lên phần ở sau, phía xa đèn: tách từng khối dù cùng một màu
        const [lr, lg, lb] = look!.dark, qr = 1.25 * (1 - lr), qg = 1.25 * (1 - lg), qb = 1.25 * (1 - lb); // bóng ngả theo màu tối của chính bộ lông
        const s1 = Math.max(1, Math.round(1.6 * res)), s2 = Math.max(2, Math.round(3.6 * res)), o1 = -s1 - s1 * w, o2 = -Math.round(s2 * 0.7) - s2 * w;
        for (let i = 0, f = 0; i < n; i++, f += 5) { if (F[f + 3]! <= 0) continue; const z = F[f + 4]!; let k = 0;
          const a = (i + o1) * 5; if (a >= 0 && F[a + 3]! > 0.5) { const d = F[a + 4]! - z; if (d > 1.4) k += d > 6 ? 0.55 : (d - 1.4) * 0.12; }
          const b = (i + o2) * 5; if (b >= 0 && F[b + 3]! > 0.5) { const d = F[b + 4]! - z; if (d > 3) k += d > 9 ? 0.45 : (d - 3) * 0.075; }
          if (k > 0) { const q = k * cast; F[f] = F[f]! * (1 - q * qr); F[f + 1] = F[f + 1]! * (1 - q * qg); F[f + 2] = F[f + 2]! * (1 - q * qb); } }
      }
      for (let f = 0, j = 0, e = n * 4; j < e; f += 5, j += 4) { const a = F[f + 3]!; if (a > 0) { px[j] = F[f]!; px[j + 1] = F[f + 1]!; px[j + 2] = F[f + 2]!; px[j + 3] = a * 255; } }
    },
    depth(x, y) { const c = Math.round((x - x0) * res), r = Math.round((y - y0) * res); return c < 0 || r < 0 || c >= w || r >= h || F[(r * w + c) * 5 + 3]! < 0.5 ? -Infinity : F[(r * w + c) * 5 + 4]!; },
  };
}
