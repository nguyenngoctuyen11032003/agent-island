// Bộ giải/mã PNG và so sánh điểm ảnh, chỉ dùng `zlib` của Node (không phụ thuộc npm).
// Dùng bởi scripts/visual/run.mjs và được kiểm thử bằng PNG tổng hợp ở tests/design-gates/png-diff.test.ts.
import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/**
 * Giải PNG 8 bit không xen kẽ (độ xám, độ xám+alpha, RGB, RGBA, bảng màu) thành RGBA.
 * @returns {{ width: number, height: number, data: Uint8Array }} data dài width*height*4
 */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("Không phải tệp PNG (sai chữ ký).");
  let pos = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idat = [];
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (data.length !== len) throw new Error("PNG bị cắt cụt.");
    const crc = buf.readUInt32BE(pos + 8 + len);
    if (crc32(buf.subarray(pos + 4, pos + 8 + len)) !== crc) throw new Error(`PNG hỏng: sai CRC ở khối ${type}.`);
    if (type === "IHDR") ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === "PLTE") plte = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (!ihdr) throw new Error("PNG thiếu IHDR.");
  if (ihdr.depth !== 8) throw new Error(`Chỉ hỗ trợ PNG 8 bit (gặp ${ihdr.depth}).`);
  if (ihdr.interlace !== 0) throw new Error("Không hỗ trợ PNG xen kẽ (interlaced).");
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.color];
  if (!channels) throw new Error(`Kiểu màu PNG không hỗ trợ: ${ihdr.color}.`);
  if (ihdr.color === 3 && !plte) throw new Error("PNG bảng màu thiếu PLTE.");

  const { width, height } = ihdr;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error("PNG: kích thước dữ liệu không khớp IHDR.");

  // Bỏ lọc từng dòng.
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[dst + x - channels] : 0;
      const b = y > 0 ? px[dst - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[dst - stride + x - channels] : 0;
      const v = raw[src + x];
      let o;
      switch (f) {
        case 0: o = v; break;
        case 1: o = v + a; break;
        case 2: o = v + b; break;
        case 3: o = v + ((a + b) >> 1); break;
        case 4: o = v + paeth(a, b, c); break;
        default: throw new Error(`PNG: kiểu lọc không hợp lệ ${f}.`);
      }
      px[dst + x] = o & 0xff;
    }
  }

  const out = new Uint8Array(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    const s = i * channels;
    const d = i * 4;
    switch (ihdr.color) {
      case 0: out[d] = out[d + 1] = out[d + 2] = px[s]; out[d + 3] = 255; break;
      case 2: out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2]; out[d + 3] = 255; break;
      case 3: { const k = px[s]; out[d] = plte[k * 3]; out[d + 1] = plte[k * 3 + 1]; out[d + 2] = plte[k * 3 + 2]; out[d + 3] = trns && k < trns.length ? trns[k] : 255; break; }
      case 4: out[d] = out[d + 1] = out[d + 2] = px[s]; out[d + 3] = px[s + 1]; break;
      default: out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2]; out[d + 3] = px[s + 3];
    }
  }
  return { width, height, data: out };
}

/**
 * Mã hóa RGBA thành PNG. Nếu mọi điểm đều đục (alpha 255) thì ghi RGB (nhỏ hơn 25%).
 * Chọn bộ lọc từng dòng theo tổng |giá trị| nhỏ nhất, nén zlib mức 9: ảnh giao diện (mảng phẳng lớn) nén rất tốt.
 */
export function encodePng({ width, height, data }) {
  if (data.length !== width * height * 4) throw new Error("encodePng: data không khớp width*height*4.");
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
  const channels = opaque ? 3 : 4;
  const stride = width * channels;
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = y * stride + x * channels;
      rows[d] = data[s]; rows[d + 1] = data[s + 1]; rows[d + 2] = data[s + 2];
      if (!opaque) rows[d + 3] = data[s + 3];
    }
  }
  const out = Buffer.alloc((stride + 1) * height);
  const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const base = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = rows[base + x];
      const a = x >= channels ? rows[base + x - channels] : 0;
      const b = y > 0 ? rows[base - stride + x] : 0;
      const c = x >= channels && y > 0 ? rows[base - stride + x - channels] : 0;
      cand[0][x] = v;
      cand[1][x] = (v - a) & 0xff;
      cand[2][x] = (v - b) & 0xff;
      cand[3][x] = (v - ((a + b) >> 1)) & 0xff;
      cand[4][x] = (v - paeth(a, b, c)) & 0xff;
    }
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let x = 0; x < stride; x++) { const q = cand[f][x]; sum += q < 128 ? q : 256 - q; }
      if (sum < bestSum) { bestSum = sum; best = f; }
    }
    out[y * (stride + 1)] = best;
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = opaque ? 2 : 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(out, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Băm SHA-256 của điểm ảnh (không phụ thuộc cách nén PNG) kèm kích thước. */
export function pixelHash({ width, height, data }) {
  return createHash("sha256").update(`${width}x${height}:`).update(data).digest("hex");
}

/**
 * Quy tắc chọn ngưỡng (một chỗ duy nhất, có test):
 *  - `tolerance`: chênh lệch tối đa mỗi kênh (0..255) còn coi là "giống" (khử nhiễu khử răng cưa/gradient).
 *    8 ở DPI 1; 10 ở DPI 2 (chữ nhỏ hơn mỗi điểm nên răng cưa lệch nhiều hơn).
 *  - `maxDiffPixels`: số điểm khác tối đa cho phép = max(sàn, tỉ lệ * tổng điểm).
 *    Tỉ lệ 0,2% (DPI 1) / 0,3% (DPI 2). Sàn 24 * dpr^2 điểm để ảnh rất nhỏ (viên thuốc) không "đỏ" vì một vài điểm chữ.
 *  - Khác kích thước: luôn thất bại (bố cục đã đổi), không so từng điểm.
 */
export function thresholdFor({ width, height, dpr = 1 }) {
  const d = dpr >= 2 ? 2 : 1;
  const ratio = d === 2 ? 0.003 : 0.002;
  const tolerance = d === 2 ? 10 : 8;
  const floor = 24 * d * d;
  const maxDiffPixels = Math.max(floor, Math.ceil(ratio * width * height));
  return { tolerance, maxDiffPixels, ratio, floor };
}

/**
 * So từng điểm ảnh. Hai ảnh khác kích thước thì `sameSize=false`, không có ảnh khác biệt.
 * @returns {{ sameSize: boolean, total: number, diffPixels: number, ratio: number, maxDelta: number, bbox: null | {x:number,y:number,w:number,h:number}, image: null | {width:number,height:number,data:Uint8Array} }}
 */
export function diffImages(a, b, { tolerance = 8 } = {}) {
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, total: Math.max(a.width * a.height, b.width * b.height), diffPixels: Infinity, ratio: 1, maxDelta: 255, bbox: null, image: null };
  }
  const { width, height } = a;
  const total = width * height;
  const img = new Uint8Array(total * 4);
  let diffPixels = 0, maxDelta = 0, x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    let m = 0;
    for (let k = 0; k < 4; k++) { const d = Math.abs(a.data[o + k] - b.data[o + k]); if (d > m) m = d; }
    if (m > maxDelta) maxDelta = m;
    if (m > tolerance) {
      diffPixels++;
      img[o] = 255; img[o + 1] = 32; img[o + 2] = 96; img[o + 3] = 255;
      const x = i % width, y = (i - x) / width;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    } else {
      // Nền mờ: độ sáng của ảnh chuẩn pha với trắng, để thấy vị trí khác biệt trong ngữ cảnh.
      const lum = (a.data[o] * 0.299 + a.data[o + 1] * 0.587 + a.data[o + 2] * 0.114) | 0;
      const v = 255 - ((255 - lum) >> 2);
      img[o] = img[o + 1] = img[o + 2] = v; img[o + 3] = 255;
    }
  }
  return { sameSize: true, total, diffPixels, ratio: diffPixels / total, maxDelta, bbox: diffPixels ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null, image: { width, height, data: img } };
}

/**
 * So ảnh thực với ảnh chuẩn theo quy tắc ngưỡng ở trên.
 * @returns {{ ok: boolean, reason: string, diff: ReturnType<typeof diffImages>, limit: ReturnType<typeof thresholdFor> }}
 */
export function compareImages(baseline, actual, { dpr = 1, tolerance, maxDiffPixels } = {}) {
  const limit = thresholdFor({ width: baseline.width, height: baseline.height, dpr });
  const tol = tolerance ?? limit.tolerance;
  const max = maxDiffPixels ?? limit.maxDiffPixels;
  const diff = diffImages(baseline, actual, { tolerance: tol });
  if (!diff.sameSize) return { ok: false, reason: `khác kích thước: chuẩn ${baseline.width}x${baseline.height}, thực ${actual.width}x${actual.height}`, diff, limit: { ...limit, tolerance: tol, maxDiffPixels: max } };
  const ok = diff.diffPixels <= max;
  return { ok, reason: ok ? (diff.diffPixels ? `khác ${diff.diffPixels} điểm (<= ${max})` : "giống hệt") : `khác ${diff.diffPixels} điểm ảnh (${(diff.ratio * 100).toFixed(3)}%), vượt ${max}`, diff, limit: { ...limit, tolerance: tol, maxDiffPixels: max } };
}
