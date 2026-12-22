#!/usr/bin/env node
/**
 * Sinh bộ nhận diện Agent Island, không cần thư viện ngoài:
 *   build/icon.ico            icon ứng dụng (16..256)
 *   build/icon.png            icon ứng dụng 512×512
 *   build/logo.svg            bản vector gốc của dấu hiệu (dùng cho web, tài liệu, in ấn)
 *   build/logo-mark.svg       chỉ dấu hiệu, nền trong suốt
 *   build/tray/tray*.png      icon khay hệ thống (16…48, đủ các tỉ lệ màn hình), đóng gói vào resources/tray
 *   src/renderer/logo.png     huy hiệu tròn dùng trong giao diện (128×128 đủ cho 40px ở màn 300%, nét đậm vì chỉ hiển thị 28–40px)
 *
 * Dấu hiệu "Đảo sống": chính chiếc Dynamic Island đang hoạt động.
 *   - Viên thuốc đen bóng = island trên màn hình, hình khối gốc của sản phẩm.
 *   - Viền + quầng cực quang (lam ngọc → xanh dương → tím → hồng) = island đang "sống", có agent chạy bên trong.
 *   - Hai vòng lan toả mờ dần = island nở ra khi có sự kiện (tính "dynamic").
 *   - Tia sáng bốn cánh bên trái = agent AI; chấm xanh bên phải = đang hoạt động
 *     (cùng màu với chấm trạng thái trong ứng dụng) — đúng bố cục một live activity thu gọn.
 * Mỗi nơi dùng một biến thể hợp với nó:
 *   - Icon ứng dụng (tròn, cùng khung với huy hiệu; ô squircle vẫn còn làm biến thể "tile"): đầy đủ chi tiết; cỡ nhỏ tự giản lược và khớp lưới pixel.
 *   - Huy hiệu tròn trong giao diện: island to, viền đậm, không vòng lan toả — vẫn rõ khi thu về 28px.
 *   - Icon khay: chỉ riêng island, nền trong suốt, chiếm trọn bề ngang — như một Dynamic Island tí hon trên thanh tác vụ.
 * Vẽ bằng hàm khoảng cách có dấu (SDF) + khử răng cưa theo độ phủ, nên nét sạch ở mọi cỡ.
 *
 *   node scripts/make-icon.mjs                 # ghi vào build/ và src/renderer/
 *   node scripts/make-icon.mjs --preview <dir> # chỉ ghi bảng xem thử vào <dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

// 20 và 40 là cỡ thanh tác vụ / khay ở tỉ lệ màn hình 125% và 150% (phổ biến trên laptop): có sẵn lớp đúng cỡ thì Windows không phải co giãn, icon không bị nhoè.
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** Bảng màu thương hiệu. */
export const BRAND = {
  bgTop: "#181b36", // nền: xanh mực sâu, sáng hơn ở trên
  bgBottom: "#04050b",
  aurora: ["#4ff0ff", "#4f8dff", "#9a6bff", "#ff6ac8"], // viền + quầng sáng, chạy từ trái sang phải
  body: "#030409", // thân island: đen bóng
  bodyGloss: "#262b4a", // ánh phản chiếu ở nửa trên thân
  spark: "#ffffff", // tia sáng agent
  dot: "#4ad37a", // chấm "đang hoạt động"
};

/** Hình học dấu hiệu, đơn vị = nửa cạnh vùng vẽ. */
export const GEO = {
  hw: 0.73, // nửa chiều dài island
  hh: 0.24, // nửa chiều cao island
  rim: 0.017, // nửa độ dày viền sáng
  sparkX: -0.44, // tâm tia sáng
  sparkR: 0.155, // bán kính tia sáng
  dotX: 0.48, // tâm chấm xanh
  dotR: 0.078, // bán kính chấm xanh
  echoes: [[0.115, 0.3], [0.23, 0.14]], // vòng lan toả: [khoảng cách tới island, độ đậm]
};
/** Hình học nét đậm cho huy hiệu tròn trong giao diện (ảnh 512px nhưng chỉ hiển thị 28–40px). */
const BOLD = { hw: 0.75, hh: 0.3, rim: 0.036, sparkX: -0.45, sparkR: 0.2, dotX: 0.47, dotR: 0.105 };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
/** Nội suy qua nhiều màu, t ∈ [0, 1]. */
const ramp = (stops, t) => {
  const s = clamp01(t) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(s));
  return mix(stops[i], stops[i + 1], s - i);
};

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
 * shape: "tile" (ô squircle, icon ứng dụng) | "circle" (huy hiệu tròn trong giao diện) | "none" (chỉ dấu hiệu, nền trong suốt)
 *        | "tray" (icon khay: riêng island, nền trong suốt, khớp lưới pixel).
 */
export function drawIcon(n, { shape = "tile" } = {}) {
  const px = Buffer.alloc(n * n * 4);
  const c = n / 2;
  const tray = shape === "tray", none = shape === "none" || tray;
  const bold = shape === "circle", G = bold ? { ...GEO, ...BOLD } : GEO;
  const margin = shape === "tile" ? Math.max(0.5, n * 0.03) : shape === "circle" ? Math.max(0.5, n * 0.01) : 0;
  const half = c - margin;
  const u = 1 / half; // một pixel tính theo đơn vị chuẩn hoá
  const cover = (d) => clamp01(0.5 - d / u);

  // Cỡ nhỏ (16–64px, tức icon thanh tác vụ / khay / Start trên laptop): mọi kích thước được làm tròn theo
  // lưới pixel — cạnh island, viền và chấm xanh rơi đúng ranh giới pixel nên sắc nét, không bị viền mờ.
  // Island to và dày hơn, bỏ vòng lan toả, quầng sáng gọn lại; dưới 40px bỏ tia sáng, chỉ còn island + chấm xanh.
  const small = tray || (!none && n <= 64);
  const scale = none && !tray ? 1.2 : 1;
  const mu = u / scale;
  const mcover = (d) => clamp01(0.5 - d / mu);
  const hwPx = tray ? n / 2 : Math.round(0.8 * half), hhPx = tray ? Math.round(n * 0.28) : Math.max(3, Math.round(0.335 * half));
  const hw = small ? hwPx * u : G.hw, hh = small ? hhPx * u : G.hh;
  const rim = small ? (n < (tray ? 28 : 40) ? 0.5 : 1) * u : Math.max(G.rim, 0.55 * mu);
  const showSpark = n >= 40;
  const dotRPx = Math.max(1, Math.round(hhPx * 0.76) / 2);
  const dotXPx = hwPx - hhPx - ((dotRPx * 2) % 2 ? 0.5 : 0);
  const sparkX = small ? -(hwPx - hhPx) * u : G.sparkX, sparkR = small ? hhPx * 0.7 * u : G.sparkR;
  const dotX = small ? dotXPx * u : G.dotX, dotR = small ? dotRPx * u : G.dotR;
  const echoW = Math.max(0.005, 0.5 * mu);

  const bgTop = hex(BRAND.bgTop), bgBottom = hex(BRAND.bgBottom);
  const aurora = BRAND.aurora.map(hex), body = hex(BRAND.body), gloss = hex(BRAND.bodyGloss);
  const sparkC = hex(BRAND.spark), dotC = hex(BRAND.dot), white = [255, 255, 255];

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const X = (x + 0.5 - c) / half, Y = (y + 0.5 - c) / half;
      const mx = X / scale, my = Y / scale;
      const d = sdRoundRect(mx, my, hw, hh, hh);
      const g = ramp(aurora, mx / (2 * hw) + 0.5 + my * 0.25);
      const dd = Math.max(d, 0);

      // Nền + quầng cực quang toả ra từ island
      let col, A = 1, outA = 1;
      if (!none) {
        const dBg = shape === "circle" ? Math.hypot(X, Y) - 1 : sdSquircle(X, Y, 1);
        outA = cover(dBg);
        if (outA <= 0) continue;
        col = mix(bgTop, bgBottom, clamp01(Y * 0.5 + 0.5));
        col = mix(col, [120, 150, 255], 0.12 * clamp01(1 - Math.hypot(X + 0.45, Y + 0.75) / 1.5));
        const glow = small ? 0.5 * Math.exp(-dd / (1.6 * u)) + 0.16 * Math.exp(-dd / 0.3) : 0.66 * Math.exp(-dd / 0.065) + 0.24 * Math.exp(-dd / 0.3);
        col = col.map((v, i) => Math.min(255, v + g[i] * glow * 0.85));
        if (!small && !bold) for (const [off, al] of GEO.echoes) col = mix(col, g, al * mcover(Math.abs(d - off) - echoW));
        // Viền trong 1px của ô nền: cho cảm giác có khối.
        const edge = clamp01(1 - Math.abs(dBg + 1.1 * u) / u);
        col = mix(col, white, 0.16 * edge * clamp01(0.75 - Y * 0.5));
      } else {
        col = g;
        A = tray ? 0 : clamp01(0.75 * Math.exp(-dd / 0.06) + 0.25 * Math.exp(-dd / 0.15));
        outA = tray ? 1 : clamp01((1 - Math.max(Math.abs(X), Math.abs(Y))) / 0.1);
      }
      // Chồng một lớp màu lên trên (phép "over").
      const over = (lc, la) => {
        if (la <= 0) return;
        const na = la + A * (1 - la);
        col = col.map((v, i) => (lc[i] * la + v * A * (1 - la)) / na);
        A = na;
      };

      const a = mcover(d);
      if (a > 0) {
        // Thân island đen bóng, phản chiếu nhẹ ở nửa trên
        over(mix(body, gloss, 0.5 * Math.pow(clamp01(-my / hh), 1.6)), a);
        // Ánh xanh hắt ra quanh chấm trạng thái
        const gd = Math.hypot(mx - dotX, my);
        over(dotC, a * 0.42 * Math.exp(-gd / (dotR * 2.2)));
        // Viền cực quang, sáng hơn ở cạnh trên
        over(mix(g, white, 0.4 * clamp01(0.5 - my / (2 * hh))), mcover(Math.abs(d + rim) - rim));
        // Tia sáng bốn cánh: (√|x| + √|y|)² = R
        if (showSpark) {
          const f = Math.pow(Math.sqrt(Math.abs(mx - sparkX)) + Math.sqrt(Math.abs(my)), 2) - sparkR;
          over(mix(sparkC, g, 0.12 + 0.3 * clamp01(my / (2 * sparkR) + 0.5)), mcover(f / 2));
        }
        over(mix(dotC, white, 0.3 * clamp01(-my / dotR)), mcover(gd - dotR));
      }
      const alpha = A * outA;
      if (alpha <= 0) continue;
      const i = (y * n + x) * 4;
      px[i] = Math.round(col[0]); px[i + 1] = Math.round(col[1]); px[i + 2] = Math.round(col[2]); px[i + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

/* ------------------------------------------------------------------ SVG */

/** Bản vector: cùng hình học và bảng màu với drawIcon; quầng sáng dùng feGaussianBlur. */
export function buildSvg({ shape = "tile" } = {}) {
  const S = 512, c = S / 2, none = shape === "none";
  const k = (none ? 1.2 : 1) * (c - (shape === "tile" ? S * 0.03 : shape === "circle" ? S * 0.01 : 0));
  const f = (v) => +v.toFixed(2);
  const { hw, hh, rim, sparkX, sparkR, dotX, dotR, echoes } = GEO;
  const pill = (grow, attrs) => `<rect x="${f(-(hw + grow) * k)}" y="${f(-(hh + grow) * k)}" width="${f(2 * (hw + grow) * k)}" height="${f(2 * (hh + grow) * k)}" rx="${f((hh + grow) * k)}" ${attrs}/>`;
  const bgShape = (attrs) => shape === "circle"
    ? `<circle r="${f(c - S * 0.01)}" ${attrs}/>`
    : `<rect x="${f(-c + S * 0.03)}" y="${f(-c + S * 0.03)}" width="${f(S * 0.94)}" height="${f(S * 0.94)}" rx="${f(S * 0.94 * 0.27)}" ${attrs}/>`;
  const blur = (id, dev) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${-c}" y="${-c}" width="${S}" height="${S}"><feGaussianBlur stdDeviation="${f(dev * k)}"/></filter>`;
  const sx = f(sparkX * k), R = sparkR * k;
  const spark = `<path d="M${sx} ${f(-R)}Q${sx} 0 ${f(sparkX * k + R)} 0Q${sx} 0 ${sx} ${f(R)}Q${sx} 0 ${f(sparkX * k - R)} 0Q${sx} 0 ${sx} ${f(-R)}Z" fill="url(#sp)"/>`;
  const stops = BRAND.aurora.map((col, i) => `<stop offset="${f(i / (BRAND.aurora.length - 1))}" stop-color="${col}"/>`).join("");
  const glow = none
    ? `${pill(0, 'fill="url(#au)" filter="url(#b1)" opacity=".7"')}`
    : `<g clip-path="url(#cp)">${bgShape('fill="url(#bg)"')}${pill(0, 'fill="url(#au)" filter="url(#b2)" opacity=".6"')}${pill(0, 'fill="url(#au)" filter="url(#b1)" opacity=".85"')}
${echoes.map(([off, al]) => pill(off, `fill="none" stroke="url(#au)" stroke-width="${f(0.01 * k)}" opacity="${al}"`)).join("\n")}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-c} ${-c} ${S} ${S}" width="${S}" height="${S}" role="img" aria-label="Agent Island">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BRAND.bgTop}"/><stop offset="1" stop-color="${BRAND.bgBottom}"/></linearGradient>
<linearGradient id="au" gradientUnits="userSpaceOnUse" x1="${f(-hw * k)}" y1="${f(-hh * k)}" x2="${f(hw * k)}" y2="${f(hh * k)}">${stops}</linearGradient>
<linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BRAND.bodyGloss}" stop-opacity=".5"/><stop offset=".5" stop-color="${BRAND.bodyGloss}" stop-opacity="0"/></linearGradient>
<linearGradient id="hl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".4"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="sp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BRAND.spark}"/><stop offset="1" stop-color="#cfd8ff"/></linearGradient>
<radialGradient id="dg"><stop offset="0" stop-color="${BRAND.dot}" stop-opacity=".45"/><stop offset="1" stop-color="${BRAND.dot}" stop-opacity="0"/></radialGradient>
${blur("b1", none ? 0.05 : 0.07)}${blur("b2", 0.26)}
<clipPath id="cp">${bgShape("")}</clipPath>
<clipPath id="pc">${pill(0, "")}</clipPath>
</defs>
${glow}
${pill(0, `fill="${BRAND.body}"`)}
${pill(0, 'fill="url(#bd)"')}
<circle cx="${f(dotX * k)}" r="${f(dotR * 5 * k)}" fill="url(#dg)" clip-path="url(#pc)"/>
${pill(-rim, `fill="none" stroke="url(#au)" stroke-width="${f(2 * rim * k)}"`)}
${pill(-rim, `fill="none" stroke="url(#hl)" stroke-width="${f(2 * rim * k)}"`)}
${spark}
<circle cx="${f(dotX * k)}" r="${f(dotR * k)}" fill="${BRAND.dot}"/>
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
  const cell = 272, cols = 7, W = cell * cols, H = cell * 2;
  const out = Buffer.alloc(W * H * 4);
  const items = [
    { n: 256, shape: "tile", z: 1 }, { n: 256, shape: "circle", z: 1 }, { n: 256, shape: "none", z: 1 },
    { n: 48, shape: "circle", z: 4 }, { n: 32, shape: "circle", z: 6 }, { n: 24, shape: "circle", z: 8 }, { n: 16, shape: "circle", z: 12 },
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
    writeFileSync(join(dir, "logo-preview.svg"), buildSvg({ shape: "circle" }));
    console.log(`Đã ghi bảng xem thử vào ${dir}`);
  } else {
    const root = join(here, "..");
    const out = resolve(args[0] ?? join(root, "build"));
    mkdirSync(out, { recursive: true });
    const images = SIZES.map((size) => ({ size, png: encodePng(drawIcon(size, { shape: "circle" }), size, size) }));
    writeFileSync(join(out, "icon.ico"), encodeIco(images));
    writeFileSync(join(out, "icon.png"), encodePng(drawIcon(512, { shape: "circle" }), 512, 512));
    writeFileSync(join(out, "logo.svg"), buildSvg({ shape: "circle" }));
    writeFileSync(join(out, "logo-mark.svg"), buildSvg({ shape: "none" }));
    // Icon khay hệ thống: HÌNH TRÒN như huy hiệu trợ lý (theo yêu cầu người dùng); tray.png (16) + các bản @1.25x…@3x; Electron tự chọn theo tỉ lệ màn hình (laptop thường 125–150%).
    const trayDir = join(out, "tray");
    mkdirSync(trayDir, { recursive: true });
    for (const [n, suffix] of [[16, ""], [20, "@1.25x"], [24, "@1.5x"], [32, "@2x"], [40, "@2.5x"], [48, "@3x"]]) writeFileSync(join(trayDir, `tray${suffix}.png`), encodePng(drawIcon(n, { shape: "circle" }), n, n));
    writeFileSync(join(root, "src", "renderer", "logo.png"), encodePng(drawIcon(128, { shape: "circle" }), 128, 128));
    console.log(`Đã ghi ${join(out, "icon.ico")} (${SIZES.join(", ")}), icon.png 512, logo.svg, logo-mark.svg và src/renderer/logo.png`);
  }
}
