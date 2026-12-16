#!/usr/bin/env node
/**
 * Sinh bộ nhận diện Agent Island, không cần thư viện ngoài:
 *   build/icon.ico            icon ứng dụng (16..256)
 *   build/icon.png            icon ứng dụng 512×512
 *   build/logo.svg            bản vector gốc của dấu hiệu (dùng cho web, tài liệu, in ấn)
 *   build/tray/tray*.png      icon khay hệ thống (16, 24, 32), đóng gói vào resources/tray
 *   src/renderer/logo.png     logo tròn dùng trong giao diện (512×512)
 *
 * Dấu hiệu "Ba đảo, một agent": ba viên thuốc (hình "island") xoay 0°/60°/120° đan vào nhau quanh một chấm xanh.
 *   - Viên thuốc  = Dynamic Island, hình khối gốc của sản phẩm (viên nằm ngang chính là island trên màn hình).
 *   - Ba quỹ đạo  = nhiều agent (CLI, VS Code, Desktop) cùng được theo dõi quanh một điểm.
 *   - Chấm xanh   = agent đang hoạt động, cùng màu với chấm trạng thái trong ứng dụng và icon khay.
 * Vẽ bằng hàm khoảng cách có dấu (SDF) + khử răng cưa theo độ phủ, nên nét sạch ở mọi cỡ.
 *
 *   node scripts/make-icon.mjs                 # ghi vào build/ và src/renderer/
 *   node scripts/make-icon.mjs --preview <dir> # chỉ ghi bảng xem thử vào <dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZES = [16, 24, 32, 48, 64, 128, 256];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** Bảng màu thương hiệu. */
export const BRAND = {
  bgTop: "#1b2140", // nền: xanh mực, sáng hơn ở trên
  bgBottom: "#090c18",
  markA: "#74e3ff", // dấu hiệu: lam ngọc → xanh dương → lam tím (cùng họ với màu nhấn #4aa3ff → #7b8cff của giao diện)
  markB: "#4f9cff",
  markC: "#8d89ff",
  dot: "#4ad37a", // chấm "đang hoạt động"
};

/** Hình học dấu hiệu, đơn vị = nửa cạnh vùng vẽ. */
export const GEO = {
  angles: [0, 60, 120],
  hw: 0.6, // nửa chiều dài viên thuốc
  hh: 0.2, // nửa chiều cao viên thuốc
  stroke: 0.05, // nửa độ dày nét
  gap: 0.034, // khe hở ở chỗ nét chui xuống dưới
  dot: 0.088, // bán kính chấm giữa
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const mix3 = (a, b, c, t) => (t < 0.5 ? mix(a, b, t * 2) : mix(b, c, t * 2 - 1));

function sdRoundRect(x, y, hw, hh, r) {
  const qx = Math.abs(x) - (hw - r);
  const qy = Math.abs(y) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
/** Squircle (siêu elip bậc 5) — góc mềm kiểu icon hiện đại. Trả khoảng cách xấp xỉ, âm = bên trong. */
function sdSquircle(x, y, half) {
  const k = 5;
  const v = Math.pow(Math.pow(Math.abs(x) / half, k) + Math.pow(Math.abs(y) / half, k), 1 / k);
  return (v - 1) * half;
}

/**
 * Vẽ logo cỡ n×n → RGBA (alpha tách riêng, chưa nhân trước).
 * shape: "tile" (ô squircle, icon ứng dụng) | "circle" (logo tròn trong giao diện) | "none" (chỉ dấu hiệu, nền trong suốt).
 */
export function drawIcon(n, { shape = "tile" } = {}) {
  const px = Buffer.alloc(n * n * 4);
  const c = n / 2;
  const margin = shape === "tile" ? Math.max(0.5, n * 0.03) : shape === "circle" ? Math.max(0.5, n * 0.01) : 0;
  const half = c - margin;
  const u = 1 / half; // một pixel tính theo đơn vị chuẩn hoá
  const cover = (d) => clamp01(0.5 - d / u);

  // Cỡ nhỏ (16–32px): nét đan mảnh hơn 1px sẽ thành nhiễu, nên dùng bóng đặc của chính dấu hiệu —
  // ba viên thuốc tô kín thành hoa sáu cánh, khoét lõi tối quanh chấm xanh.
  const small = n < 40;
  const scale = shape === "none" ? 1.5 : small ? 1.4 : 1.18;
  const stroke = Math.max(GEO.stroke, 0.7 * u / scale);
  const gap = GEO.gap;
  const dotR = small ? Math.max(0.1, 1.1 * u / scale) : GEO.dot;
  const coreR = dotR + Math.max(0.07, 0.9 * u / scale);
  const smallHh = Math.max(0.15, 1.05 * u / scale);
  const rings = GEO.angles.map((deg) => { const a = (deg * Math.PI) / 180; return [Math.cos(a), Math.sin(a)]; });

  const bgTop = hex(BRAND.bgTop), bgBottom = hex(BRAND.bgBottom);
  const mA = hex(BRAND.markA), mB = hex(BRAND.markB), mC = hex(BRAND.markC), dotC = hex(BRAND.dot);

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const X = (x + 0.5 - c) / half, Y = (y + 0.5 - c) / half;
      // Nền
      let alpha = 1, col = [0, 0, 0];
      if (shape !== "none") {
        const dBg = shape === "circle" ? Math.hypot(X, Y) - 1 : sdSquircle(X, Y, 1);
        alpha = cover(dBg);
        if (alpha <= 0) continue;
        col = mix(bgTop, bgBottom, clamp01(Y * 0.5 + 0.5));
        // Quầng sáng mềm phía trên-trái và viền trong 1px: cho cảm giác có khối, không dùng glow ngoài.
        col = mix(col, [120, 150, 255], 0.16 * clamp01(1 - Math.hypot(X + 0.45, Y + 0.75) / 1.5));
        const rim = clamp01(1 - Math.abs(dBg + 1.1 * u) / u);
        col = mix(col, [255, 255, 255], 0.16 * rim * clamp01(0.75 - Y * 0.5));
      } else alpha = 0;

      // Dấu hiệu
      const mx = X / scale, my = Y / scale, mu = u / scale;
      const mcover = (d) => clamp01(0.5 - d / mu);
      const d = [], q = [];
      for (const [ux, uy] of rings) {
        const lx = mx * ux + my * uy, ly = -mx * uy + my * ux;
        d.push(small ? sdRoundRect(lx, ly, GEO.hw, smallHh, smallHh) : Math.abs(sdRoundRect(lx, ly, GEO.hw, GEO.hh, GEO.hh)) - stroke);
        q.push(lx * ly); // dấu hiệu "bên nào nằm trên": bất biến khi xoay 60°, đổi dấu khi lật gương → kiểu đan chong chóng
      }
      let mark = 0;
      for (let i = 0; i < 3; i++) {
        let a = mcover(d[i]);
        if (a <= 0) continue;
        if (!small) for (let j = 0; j < 3; j++) if (j !== i && q[j] > q[i]) a *= 1 - mcover(d[j] - gap);
        mark = Math.max(mark, a);
      }
      const r = Math.hypot(mx, my);
      if (small) mark *= 1 - mcover(r - coreR);
      const dotA = mcover(r - dotR);
      const markCol = mix3(mA, mB, mC, clamp01((mx + my) / (2 * (GEO.hw + stroke)) * 0.5 + 0.5));
      if (shape === "none") {
        const a = Math.max(mark, dotA);
        if (a <= 0) continue;
        col = mix(markCol, dotC, dotA); alpha = a;
      } else {
        col = mix(col, markCol, mark);
        col = mix(col, dotC, dotA);
      }
      const i = (y * n + x) * 4;
      px[i] = Math.round(col[0]); px[i + 1] = Math.round(col[1]); px[i + 2] = Math.round(col[2]); px[i + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

/* ------------------------------------------------------------------ SVG */

/** Bản vector: cùng hình học với drawIcon. Khe đan được cắt bằng mask tại 12 giao điểm. */
export function buildSvg({ shape = "tile" } = {}) {
  const S = 512, c = S / 2, k = (shape === "none" ? 1.5 : 1.18) * (c - (shape === "tile" ? S * 0.03 : shape === "circle" ? S * 0.01 : 0));
  const f = (v) => +v.toFixed(2);
  const { hw, hh, stroke, gap, dot, angles } = GEO;
  const ring = (deg, extra = "") => `<rect x="${f(-hw * k)}" y="${f(-hh * k)}" width="${f(2 * hw * k)}" height="${f(2 * hh * k)}" rx="${f(hh * k)}" transform="rotate(${deg})" fill="none" ${extra}/>`;
  // Giao điểm của hai cạnh thẳng: nghiệm của p·n_i = ±hh, p·n_j = ±hh.
  const rad = (deg) => (deg * Math.PI) / 180;
  const frame = (deg) => ({ u: [Math.cos(rad(deg)), Math.sin(rad(deg))], n: [-Math.sin(rad(deg)), Math.cos(rad(deg))] });
  const clips = [];
  const masks = angles.map((ai, i) => {
    const cuts = [];
    angles.forEach((aj, j) => {
      if (j === i) return;
      const A = frame(ai), B = frame(aj);
      for (const si of [-1, 1]) for (const sj of [-1, 1]) {
        const det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
        const px = (si * hh * B.n[1] - A.n[1] * sj * hh) / det, py = (A.n[0] * sj * hh - si * hh * B.n[0]) / det;
        const qi = (px * A.u[0] + py * A.u[1]) * (px * A.n[0] + py * A.n[1]);
        const qj = (px * B.u[0] + py * B.u[1]) * (px * B.n[0] + py * B.n[1]);
        if (qj > qi) {
          const id = `c${clips.length}`;
          clips.push(`<clipPath id="${id}"><circle cx="${f(px * k)}" cy="${f(py * k)}" r="${f(hh * k * 0.8)}"/></clipPath>`);
          cuts.push(`<g clip-path="url(#${id})">${ring(aj, `stroke="#000" stroke-width="${f(2 * (stroke + gap) * k)}"`)}</g>`);
        }
      }
    });
    return `<mask id="m${i}" maskUnits="userSpaceOnUse" x="${-c}" y="${-c}" width="${S}" height="${S}"><rect x="${-c}" y="${-c}" width="${S}" height="${S}" fill="#fff"/>${cuts.join("")}</mask>`;
  });
  const g = (hw + stroke) * k;
  const bg = shape === "none" ? "" : shape === "circle"
    ? `<circle r="${f(c - S * 0.01)}" fill="url(#bg)"/>`
    : `<rect x="${f(-c + S * 0.03)}" y="${f(-c + S * 0.03)}" width="${f(S * 0.94)}" height="${f(S * 0.94)}" rx="${f(S * 0.94 * 0.27)}" fill="url(#bg)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-c} ${-c} ${S} ${S}" width="${S}" height="${S}" role="img" aria-label="Agent Island">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BRAND.bgTop}"/><stop offset="1" stop-color="${BRAND.bgBottom}"/></linearGradient>
<linearGradient id="mk" gradientUnits="userSpaceOnUse" x1="${f(-g)}" y1="${f(-g)}" x2="${f(g)}" y2="${f(g)}"><stop offset="0" stop-color="${BRAND.markA}"/><stop offset=".5" stop-color="${BRAND.markB}"/><stop offset="1" stop-color="${BRAND.markC}"/></linearGradient>
${clips.join("")}
${masks.join("\n")}
</defs>
${bg}
<g stroke="url(#mk)" stroke-width="${f(2 * stroke * k)}">
${angles.map((a, i) => `<g mask="url(#m${i})">${ring(a)}</g>`).join("\n")}
</g>
<circle r="${f(dot * k)}" fill="${BRAND.dot}"/>
</svg>
`;
}

/* ------------------------------------------------------------------ PNG */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8 bit, RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/* ------------------------------------------------------------------ ICO */

export function encodeIco(images) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, png }, k) => {
    const o = k * 16;
    dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size; // 0 = 256
    dir[o + 2] = 0; dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, dir, ...images.map((i) => i.png)]);
}

/* ------------------------------------------------------------ Xem thử */

/** Bảng xem thử: các biến thể trên nền tối và nền sáng, cỡ nhỏ được phóng to (không nội suy) để soi pixel. */
function previewSheet() {
  const cell = 272, cols = 6, W = cell * cols, H = cell * 2;
  const out = Buffer.alloc(W * H * 4);
  const items = [
    { n: 256, shape: "tile", z: 1 }, { n: 256, shape: "circle", z: 1 }, { n: 256, shape: "none", z: 1 },
    { n: 48, shape: "tile", z: 4 }, { n: 32, shape: "tile", z: 6 }, { n: 16, shape: "tile", z: 12 },
  ];
  for (let row = 0; row < 2; row++) {
    const bg = row === 0 ? [24, 24, 27] : [240, 240, 243];
    for (let y = 0; y < cell; y++) for (let x = 0; x < W; x++) { const i = ((row * cell + y) * W + x) * 4; out[i] = bg[0]; out[i + 1] = bg[1]; out[i + 2] = bg[2]; out[i + 3] = 255; }
    items.forEach(({ n, shape, z }, k) => {
      const img = drawIcon(n, { shape }), size = n * z, ox = k * cell + ((cell - size) >> 1), oy = row * cell + ((cell - size) >> 1);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const s = (Math.floor(y / z) * n + Math.floor(x / z)) * 4, a = img[s + 3] / 255, i = ((oy + y) * W + ox + x) * 4;
        for (let ch = 0; ch < 3; ch++) out[i + ch] = Math.round(out[i + ch] * (1 - a) + img[s + ch] * a);
      }
    });
  }
  return encodePng(out, W, H);
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--preview") {
    const dir = resolve(args[1] ?? ".");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "logo-preview.png"), previewSheet());
    writeFileSync(join(dir, "logo-preview.svg"), buildSvg({ shape: "tile" }));
    console.log(`Đã ghi bảng xem thử vào ${dir}`);
  } else {
    const root = join(here, "..");
    const out = resolve(args[0] ?? join(root, "build"));
    mkdirSync(out, { recursive: true });
    const images = SIZES.map((size) => ({ size, png: encodePng(drawIcon(size), size, size) }));
    writeFileSync(join(out, "icon.ico"), encodeIco(images));
    writeFileSync(join(out, "icon.png"), encodePng(drawIcon(512), 512, 512));
    writeFileSync(join(out, "logo.svg"), buildSvg({ shape: "tile" }));
    writeFileSync(join(out, "logo-mark.svg"), buildSvg({ shape: "none" }));
    // Icon khay hệ thống: tray.png (16) + @1.5x (24) + @2x (32); Electron tự chọn theo tỉ lệ màn hình.
    const trayDir = join(out, "tray");
    mkdirSync(trayDir, { recursive: true });
    for (const [n, suffix] of [[16, ""], [24, "@1.5x"], [32, "@2x"]]) writeFileSync(join(trayDir, `tray${suffix}.png`), encodePng(drawIcon(n), n, n));
    writeFileSync(join(root, "src", "renderer", "logo.png"), encodePng(drawIcon(512, { shape: "circle" }), 512, 512));
    console.log(`Đã ghi ${join(out, "icon.ico")} (${SIZES.join(", ")}), icon.png 512, logo.svg, logo-mark.svg và src/renderer/logo.png`);
  }
}
