#!/usr/bin/env node
/**
 * Sinh icon ứng dụng build/icon.ico (và build/icon.png 256×256) — không cần thư viện ngoài.
 *
 * Hình: cùng ý với icon khay (createTrayIcon trong src/main/index.ts) — một "island" (viên thuốc tối) có chấm xanh hoạt động,
 * đặt trên ô vuông bo góc màu nhấn của giao diện Cổ điển (#4aa3ff → #7b8cff).
 * Vẽ bằng hàm khoảng cách có dấu (SDF) + khử răng cưa theo độ phủ, nên nét sạch ở mọi cỡ.
 * ICO chứa các ảnh PNG (Windows Vista trở lên đọc được), cỡ 16, 24, 32, 48, 64, 128, 256.
 *
 *   node scripts/make-icon.mjs [thư-mục-ra]     # mặc định: build/
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZES = [16, 24, 32, 48, 64, 128, 256];

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const TILE_A = hex("#4aa3ff");
const TILE_B = hex("#7b8cff");
const PILL = hex("#0a0a10");
const DOT = hex("#4ad37a");

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

/** Khoảng cách có dấu tới hình chữ nhật bo góc tâm (cx, cy), nửa cạnh (hw, hh), bán kính r. Âm = bên trong. */
function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}
const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
/** Độ phủ của một hình (khoảng cách tính bằng pixel) → 0..1. */
const cover = (d) => clamp01(0.5 - d);

/** Vẽ icon cỡ n×n → RGBA (alpha tách riêng, chưa nhân trước). */
export function drawIcon(n) {
  const px = Buffer.alloc(n * n * 4);
  const c = n / 2;
  // Ô nền: chừa lề nhỏ như icon Windows, bo góc ~22%.
  const margin = Math.max(0.5, n * 0.035);
  const half = c - margin;
  const tileR = half * 0.46;
  // Island: viên thuốc ngang ở phần trên ô (như Dynamic Island ở mép trên màn hình).
  const pw = half * 0.66, ph = Math.max(1.6, half * 0.25), pcy = c - half * 0.34;
  // Chấm hoạt động nhỏ ở đầu phải của viên thuốc.
  const dr = ph * 0.42, dcx = c + pw - ph * 0.95, dcy = pcy;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const sx = x + 0.5, sy = y + 0.5;
      const tA = cover(sdRoundRect(sx, sy, c, c, half, half, tileR));
      if (tA <= 0) continue;
      // Gradient chéo + ánh sáng nhẹ phía trên.
      let col = mix(TILE_A, TILE_B, clamp01((sx + sy) / (2 * n)));
      col = mix(col, [255, 255, 255], 0.12 * clamp01(1 - sy / (n * 0.55)));
      const pA = cover(sdRoundRect(sx, sy, c, pcy, pw, ph, ph));
      col = mix(col, PILL, pA);
      const dA = cover(sdCircle(sx, sy, dcx, dcy, dr));
      col = mix(col, DOT, dA * pA);
      const i = (y * n + x) * 4;
      px[i] = Math.round(col[0]); px[i + 1] = Math.round(col[1]); px[i + 2] = Math.round(col[2]); px[i + 3] = Math.round(tA * 255);
    }
  }
  return px;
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

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(here, "..", "build"));
  mkdirSync(out, { recursive: true });
  const images = SIZES.map((size) => ({ size, png: encodePng(drawIcon(size), size, size) }));
  writeFileSync(join(out, "icon.ico"), encodeIco(images));
  writeFileSync(join(out, "icon.png"), images.at(-1).png);
  console.log(`Đã ghi ${join(out, "icon.ico")} (${SIZES.join(", ")}) và icon.png 256×256`);
}
