// Bước chân của thú bốn chân: bàn chân chống khóa vào một điểm trên mặt đất, thân đi qua chân rồi chân mới nhấc. Sải và nhịp tính từ tốc độ thật.
// Toạ độ mặt đất là px, trục z của mặt đất (vào sâu) chưa bị phối cảnh ép; người gọi tự nhân hệ số chiếu. Thuần.
export interface Foot {
  /** đang chống */ down: boolean; /** chỗ đứng trên mặt đất, và độ nhấc (px) */ x: number; z: number; h: number;
  /** tiến độ bước đang vung 0..1 */ q: number;
  /** so với chỗ đứng chuẩn: lúc nhấc và hiện tại */ ax: number; az: number; rx: number; rz: number; /** giây còn lại tới lúc chạm */ left: number; long: number; raise: number;
}
export interface GaitSpec {
  /** quãng thân đi được trong lúc một chân chống, tối đa (đơn vị thân) */ reach: number;
  /** nhịp (vòng mỗi giây) lúc chậm nhất và phần thêm khi kiệu */ slow: number; more: number;
  /** nhịp đi nhanh nhất và nhịp phi */ top: number; run: number;
  /** độ nhấc chân: đi, kiệu, phi */ raise: readonly [number, number, number];
}
/** pha từng chân: trước trái, trước phải, sau phải, sau trái. Đi bốn nhịp; kiệu chéo chân; phi chụm: hai chân sau gần như cùng lúc rồi hai chân trước */
const WALK = [0.25, 0.75, 0.5, 0] as const, TROT = [0.5, 1, 0.5, 0] as const, GALLOP = [0.42, 0.5, 0.08, 0] as const;
/** đi: phần của một vòng mà bàn chân chống (lúc nào cũng gần đủ ba chân chạm đất) */
const DUTY = 0.7;
/** đi nhanh thì phần chống ngắn lại (vẫn bốn nhịp lần lượt): sải dài mà nhịp thong thả, bàn chân không trượt; khoảng tốc độ chuyển (đơn vị thân/giây) */
const EASY = 0.43, PACE = [45, 95] as const;
/** hai chân của một cặp (trái, phải); mỗi chân không được lấn vào trong quá phần này của nửa khoảng cách hai chỗ đứng (đang nhấc: LANE; đang chống: HELD, nới hơn để khỏi xê chân đã đặt) */
const PAIRS = [[0, 1], [3, 2]] as const, LANE = 0.6, HELD = 0.25, CRAB = 0.7, DEEP = 0.52;
const frac = (v: number) => v - Math.floor(v), lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export interface Gait {
  readonly feet: Foot[]; /** pha chung 0..1 */ phase: number; /** phần của một vòng mà một chân chống */ duty: number; /** nhịp hiện tại */ rate: number; moving: boolean;
  /** số chân vừa chạm đất ở bước này (bit) */ landed: number;
  /** homes: chỗ đứng chuẩn của bốn chân (x, z); s: px một đơn vị thân; trot, gallop: 0..1; quick: chỉnh chân gấp khi đứng (xoay tại chỗ) 0..1; free: chân đang làm việc khác, không tính */
  step(dt: number, s: number, vx: number, vz: number, homes: Float32Array, trot: number, gallop: number, quick: number, free: readonly boolean[]): void;
  /** đặt lại cả bốn chân vào chỗ chuẩn */ reset(homes: Float32Array): void;
}

export function createGait(spec: GaitSpec): Gait {
  const feet: Foot[] = Array.from({ length: 4 }, () => ({ down: true, x: 0, z: 0, h: 0, q: 0, ax: 0, az: 0, rx: 0, rz: 0, left: 0, long: 1, raise: 0 })), was = new Float32Array(8), now = new Float32Array(8);
  let ready = false, aimX = 0, aimZ = 0;
  const g: Gait = { feet, phase: 0, duty: 0.66, rate: 1, moving: false, landed: 0, step, reset };
  function reset(h: Float32Array): void { feet.forEach((f, i) => { f.x = h[i * 2]!; f.z = h[i * 2 + 1]!; f.h = 0; f.down = true; f.rx = f.rz = 0; }); was.set(h); ready = true; aimX = aimZ = 0; }
  /** chân phải với xa (thân vừa xoay, vừa dừng gấp) thì vung lâu hơn, không bắn sang chỗ mới trong vài khung */
  function lift(f: Foot, i: number, sec: number, raise: number, ex: number, ez: number, pace: number, least = 0.1): void { f.down = false; f.q = 0; f.ax = f.x - now[i * 2]!; f.az = f.z - now[i * 2 + 1]!; f.long = f.left = Math.max(least, sec, Math.hypot(ex - f.ax, ez - f.az) / pace); f.raise = raise; }
  function step(dt: number, s: number, vx: number, vz: number, homes: Float32Array, trot: number, gallop: number, quick: number, free: readonly boolean[]): void {
    if (!ready) reset(homes);
    g.landed = 0; const n = Math.max(1, Math.ceil(dt / 0.0085)), h = dt / n, v = Math.hypot(vx, vz) / s, dx = v > 1 ? vx / v / s : 0, dz = v > 1 ? vz / v / s : 0;
    const start = !g.moving && v > 16; g.moving = v > (g.moving ? 9 : 16);
    // đi: nhịp tăng theo tốc độ cho kịp giữ ba chân chạm đất, tới trần thì sải ngắn lại phần chống
    // thân đi chếch so với hướng nhìn (đi ngang như cua): sải thu ngắn để chân không lấn sang làn bên kia
    // đi vào sâu hay ra phía người xem: sải ngắn lại (DEEP), không thì một chân thò dài thành cột còn chân kia thụt mất vào thân
    const ax = homes[2]! - homes[0]! + homes[4]! - homes[6]!, az = homes[3]! - homes[1]! + homes[5]! - homes[7]!, across = v > 1 ? Math.abs(vx * ax + vz * az) / (Math.hypot(ax, az) * v * s || 1) : 0;
    const deep = v > 1 ? (vz * vz) / (vx * vx + vz * vz) : 0, reach = Math.min(spec.reach * (1 - DEEP * deep), (CRAB * Math.hypot(ax, az)) / 2 / s / Math.max(across, 1e-3));
    const u = Math.max(0, Math.min(1, (v - PACE[0]) / (PACE[1] - PACE[0]))), duty = lerp(DUTY, EASY, u * u * (3 - 2 * u));
    const stroll = Math.min(spec.top, Math.max(spec.slow, (v * duty) / reach));
    g.rate = lerp(lerp(stroll, spec.slow + spec.more * (1 - Math.exp(-v / 310)), trot), spec.run, gallop);
    const L = v / g.rate, most = lerp(lerp(duty, EASY, trot), 0.36, gallop), E = Math.min(reach, most * L); g.duty = L > 0.01 ? Math.min(most, E / L) : most;
    const raise = lerp(lerp(spec.raise[0], spec.raise[1], trot), spec.raise[2], gallop) * s * Math.min(1, 0.45 + v / 90) * (1 - DEEP * deep);
    const off = (i: number) => lerp(lerp(WALK[i]!, TROT[i]!, trot), GALLOP[i]!, gallop);
    if (start) { // bước đầu tiên là của chân đang tụt lại sau nhất
      let far = -1e9, first = 3; for (let i = 0; i < 4; i++) { const f = feet[i]!, back = -((f.x - homes[i * 2]!) * dx + (f.z - homes[i * 2 + 1]!) * dz) + (i > 1 ? 2 * s : 0); if (back > far) { far = back; first = i; } }
      g.phase = frac(off(first) + g.duty);
    }
    for (let k = 1; k <= n; k++) {
      for (let j = 0; j < 8; j++) now[j] = was[j]! + (homes[j]! - was[j]!) * (k / n);
      if (g.moving) g.phase = frac(g.phase + g.rate * h);
      // đích của chân đang vung đổi mềm: quay ngoắt hay dừng gấp giữa chừng thì chân không nhảy sang chỗ mới trong một khung
      { const q = g.moving ? (E / 2) * s : 0, k2 = 1 - Math.exp(-22 * h); aimX += (dx * q - aimX) * k2; aimZ += (dz * q - aimZ) * k2; }
      let swinging = 0; for (const f of feet) if (!f.down) swinging++;
      let worst = -1, by = 0;
      for (let i = 0; i < 4; i++) {
        const f = feet[i]!, hx = now[i * 2]!, hz = now[i * 2 + 1]!;
        if (free[i]) { const k = Math.exp(-16 * h); f.rx *= k; f.rz *= k; f.x = hx + f.rx; f.z = hz + f.rz; f.h *= k; f.down = false; f.ax = f.rx; f.az = f.rz; f.long = f.left = 0.12; f.q = 0; f.raise = 0; continue; }
        if (f.down) {
          const ex = f.x - hx, ez = f.z - hz, err = Math.hypot(ex, ez) / s; f.rx = ex; f.rz = ez; f.h = 0;
          if (g.moving) {
            const p = frac(g.phase - off(i)), behind = -(ex * dx + ez * dz) / s;
            if ((p >= g.duty && p < g.duty + (1 - g.duty) * 0.55 && behind > -E * 0.4) || behind > E / 2 + 5 || err > spec.reach * 0.8) lift(f, i, p >= g.duty ? (1 - p) / g.rate : 0.4 * (1 - g.duty) / g.rate + 0.05, raise * (i < 2 ? 1 : 0.7), dx * E / 2 * s, dz * E / 2 * s, (230 + v * 0.8) * s, lerp(0.135, 0.075, Math.min(1, v / 420)));
          } else if (err > (swinging ? 5 : 2.6) && err > by) { by = err; worst = i; }
        }
        if (!f.down) {
          f.left -= h; f.q = Math.min(1, 1 - f.left / f.long); const q = f.q, q2 = q * q, q3 = q2 * q;
          // đích: ở trước chỗ chuẩn nửa quãng chống; vận tốc hai đầu khớp với mặt đất đang trôi nên nhấc và đặt đều êm
          const m = -Math.min(v * f.long, 11) * s, ux = E > 0.01 ? aimX / ((E / 2) * s) : 0, uz = E > 0.01 ? aimZ / ((E / 2) * s) : 0, h1 = 2 * q3 - 3 * q2 + 1, h2 = q3 - 2 * q2 + q, h3 = -2 * q3 + 3 * q2, h4 = q3 - q2;
          f.rx = f.ax * h1 + ux * m * h2 + aimX * h3 + ux * m * h4; f.rz = f.az * h1 + uz * m * h2 + aimZ * h3 + uz * m * h4; f.x = hx + f.rx; f.z = hz + f.rz; f.h = f.raise * Math.sin(Math.PI * Math.pow(q, 0.82));
          if (f.left <= 1e-6) { f.down = true; f.h = 0; g.landed |= 1 << i; }
        }
      }
      // hai chân trái, phải ở hai làn riêng: lúc xoay người chân bị kéo theo làn của nó, không bao giờ bắt chéo
      for (const [a, b] of PAIRS) {
        const mx = (now[a * 2]! + now[b * 2]!) / 2, mz = (now[a * 2 + 1]! + now[b * 2 + 1]!) / 2, ux = now[b * 2]! - now[a * 2]!, uz = now[b * 2 + 1]! - now[a * 2 + 1]!, w = Math.hypot(ux, uz);
        if (w < 1e-6) continue;
        for (const i of [a, b]) {
          if (free[i]) continue;
          const f = feet[i]!, side = i === a ? -1 : 1, lat = ((f.x - mx) * ux + (f.z - mz) * uz) / w, short = ((f.down ? HELD : LANE) * w) / 2 - lat * side; if (short <= 0) continue;
          const px = (side * short * ux) / w, pz = (side * short * uz) / w; f.x += px; f.z += pz; f.rx += px; f.rz += pz;
        }
      }
      if (worst >= 0 && swinging < (quick > 0.4 ? 2 : 1)) lift(feet[worst]!, worst, lerp(0.2, 0.125, quick), lerp(2.4, 3.4, quick) * s, 0, 0, 230 * s);
    }
    was.set(homes);
  }
  return g;
}

export interface P3 { x: number; z: number; u: number }
/** khớp giữa của chi hai đoạn: từ gốc j tới đích t, gập về phía cực (px, pz, pu). Đích quá tầm thì bị kéo lại vừa tầm; đoạn xương không bao giờ giãn */
export function bend(j: P3, t: P3, l1: number, l2: number, px: number, pz: number, pu: number, out: P3): void {
  let ex = t.x - j.x, ez = t.z - j.z, eu = t.u - j.u; const d0 = Math.sqrt(ex * ex + ez * ez + eu * eu) || 1e-6, most = (l1 + l2) * 0.998, least = Math.abs(l1 - l2) * 1.02 + 0.01, d = d0 > most ? most : d0 < least ? least : d0;
  ex /= d0; ez /= d0; eu /= d0; if (d !== d0) { t.x = j.x + ex * d; t.z = j.z + ez * d; t.u = j.u + eu * d; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), dot = px * ex + pz * ez + pu * eu; let qx = px - ex * dot, qz = pz - ez * dot, qu = pu - eu * dot; const q = Math.sqrt(qx * qx + qz * qz + qu * qu) || 1; qx /= q; qz /= q; qu /= q;
  out.x = j.x + ex * a + qx * h; out.z = j.z + ez * a + qz * h; out.u = j.u + eu * a + qu * h;
}
