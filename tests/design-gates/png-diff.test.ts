import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { compareImages, crc32, decodePng, diffImages, encodePng, pixelHash, thresholdFor } from "../../scripts/visual/png.mjs";

type Img = { width: number; height: number; data: Uint8Array };

/** Ảnh tổng hợp: nền phẳng + một khối màu khác. */
function synth(width: number, height: number, bg: [number, number, number, number] = [20, 22, 30, 255], block?: { x: number; y: number; w: number; h: number; c: [number, number, number, number] }): Img {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = block && x >= block.x && x < block.x + block.w && y >= block.y && y < block.y + block.h ? block.c : bg;
      data.set(c, (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** Dựng PNG thô bằng tay (độc lập với encodePng) để kiểm bộ giải với từng kiểu lọc và kiểu màu. */
function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}
function rawPng(width: number, height: number, color: number, rows: number[][], extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = color;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = deflateSync(Buffer.from(rows.flat()));
  return Buffer.concat([sig, chunk("IHDR", ihdr), ...extra, chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

describe("bộ giải/mã PNG", () => {
  it("mã hóa rồi giải lại giữ nguyên từng điểm ảnh (RGB đục)", () => {
    const img = synth(37, 19, [10, 20, 30, 255], { x: 5, y: 3, w: 11, h: 7, c: [200, 100, 50, 255] });
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(37);
    expect(back.height).toBe(19);
    expect(Buffer.from(back.data).equals(Buffer.from(img.data))).toBe(true);
  });

  it("mã hóa rồi giải lại giữ nguyên khi có điểm trong suốt (RGBA)", () => {
    const img = synth(16, 8, [0, 0, 0, 0], { x: 2, y: 2, w: 4, h: 4, c: [255, 255, 255, 128] });
    const png = encodePng(img);
    expect(png[25]).toBe(6); // kiểu màu RGBA
    expect(Buffer.from(decodePng(png).data).equals(Buffer.from(img.data))).toBe(true);
  });

  it("ảnh đục được ghi RGB (kiểu màu 2), nhỏ hơn bản RGBA", () => {
    const img = synth(64, 64);
    const png = encodePng(img);
    expect(png[25]).toBe(2);
  });

  it("nén tốt ảnh phẳng (mảng màu lớn)", () => {
    const png = encodePng(synth(660, 500));
    expect(png.length).toBeLessThan(5_000);
  });

  it("ảnh nhiễu (ngẫu nhiên giả) vẫn khứ hồi đúng, kích thước lẻ", () => {
    const w = 23, h = 17;
    const data = new Uint8Array(w * h * 4);
    let s = 12345;
    for (let i = 0; i < data.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; data[i] = (s >> 16) & 0xff; }
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    const back = decodePng(encodePng({ width: w, height: h, data }));
    expect(Buffer.from(back.data).equals(Buffer.from(data))).toBe(true);
  });

  it("giải PNG dựng tay: RGB với đủ năm kiểu lọc", () => {
    // 2x5, mỗi dòng một kiểu lọc 0..4. Điểm (x,y) gốc = RGB(10*x+y, 20+y, 200-y).
    const px = (x: number, y: number) => [10 * x + y, 20 + y, 200 - y];
    const rows: number[][] = [];
    const prev = (y: number, x: number, k: number) => (y > 0 ? px(x, y - 1)[k] : 0);
    for (let y = 0; y < 5; y++) {
      const row = [y];
      for (let x = 0; x < 2; x++) {
        for (let k = 0; k < 3; k++) {
          const v = px(x, y)[k];
          const a = x > 0 ? px(x - 1, y)[k] : 0;
          const b = prev(y, x, k);
          const c = x > 0 ? prev(y, x - 1, k) : 0;
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          row.push(((y === 0 ? v : y === 1 ? v - a : y === 2 ? v - b : y === 3 ? v - ((a + b) >> 1) : v - pr) + 256) & 0xff);
        }
      }
      rows.push(row);
    }
    const img = decodePng(rawPng(2, 5, 2, rows));
    for (let y = 0; y < 5; y++) for (let x = 0; x < 2; x++) {
      const o = (y * 2 + x) * 4;
      expect([...img.data.subarray(o, o + 4)]).toEqual([...px(x, y), 255]);
    }
  });

  it("giải PNG độ xám, độ xám+alpha và bảng màu có tRNS", () => {
    const g = decodePng(rawPng(2, 1, 0, [[0, 7, 250]]));
    expect([...g.data]).toEqual([7, 7, 7, 255, 250, 250, 250, 255]);
    const ga = decodePng(rawPng(1, 1, 4, [[0, 90, 33]]));
    expect([...ga.data]).toEqual([90, 90, 90, 33]);
    const plte = chunk("PLTE", Buffer.from([255, 0, 0, 0, 255, 0]));
    const trns = chunk("tRNS", Buffer.from([255, 100]));
    const p = decodePng(rawPng(2, 1, 3, [[0, 0, 1]], [plte, trns]));
    expect([...p.data]).toEqual([255, 0, 0, 255, 0, 255, 0, 100]);
  });

  it("từ chối dữ liệu hỏng: chữ ký, CRC, cắt cụt, PNG 16 bit, xen kẽ", () => {
    expect(() => decodePng(Buffer.from("không phải png, đủ dài để qua kiểm độ dài tối thiểu 1234567890"))).toThrow(/chữ ký/);
    const good = encodePng(synth(8, 8));
    const bad = Buffer.from(good);
    bad[bad.length - 20] ^= 0xff; // làm hỏng dữ liệu IDAT
    expect(() => decodePng(bad)).toThrow(/CRC/);
    expect(() => decodePng(good.subarray(0, good.length - 30))).toThrow();
    const ihdr16 = Buffer.alloc(13); ihdr16.writeUInt32BE(1, 0); ihdr16.writeUInt32BE(1, 4); ihdr16[8] = 16; ihdr16[9] = 2;
    const sig = good.subarray(0, 8);
    const p16 = Buffer.concat([sig, chunk("IHDR", ihdr16), chunk("IDAT", deflateSync(Buffer.alloc(7))), chunk("IEND", Buffer.alloc(0))]);
    expect(() => decodePng(p16)).toThrow(/8 bit/);
    const ihdrIl = Buffer.alloc(13); ihdrIl.writeUInt32BE(1, 0); ihdrIl.writeUInt32BE(1, 4); ihdrIl[8] = 8; ihdrIl[9] = 2; ihdrIl[12] = 1;
    const pIl = Buffer.concat([sig, chunk("IHDR", ihdrIl), chunk("IDAT", deflateSync(Buffer.alloc(4))), chunk("IEND", Buffer.alloc(0))]);
    expect(() => decodePng(pIl)).toThrow(/xen kẽ/);
  });

  it("pixelHash ổn định, đổi khi một điểm đổi, tính cả kích thước", () => {
    const a = synth(10, 10);
    const b = synth(10, 10);
    expect(pixelHash(a)).toBe(pixelHash(b));
    b.data[5] ^= 1;
    expect(pixelHash(a)).not.toBe(pixelHash(b));
    expect(pixelHash(synth(5, 20))).not.toBe(pixelHash(synth(20, 5)));
  });
});

describe("so sánh điểm ảnh", () => {
  it("hai ảnh giống hệt: 0 điểm khác, không có hộp bao", () => {
    const d = diffImages(synth(20, 10), synth(20, 10));
    expect(d.sameSize).toBe(true);
    expect(d.diffPixels).toBe(0);
    expect(d.bbox).toBeNull();
    expect(d.maxDelta).toBe(0);
  });

  it("đếm đúng số điểm khác và hộp bao quanh vùng khác", () => {
    const a = synth(30, 20);
    const b = synth(30, 20, [20, 22, 30, 255], { x: 4, y: 6, w: 5, h: 3, c: [255, 0, 0, 255] });
    const d = diffImages(a, b);
    expect(d.diffPixels).toBe(15);
    expect(d.bbox).toEqual({ x: 4, y: 6, w: 5, h: 3 });
    expect(d.ratio).toBeCloseTo(15 / 600);
    expect(d.maxDelta).toBe(235);
  });

  it("sai khác trong dung sai kênh không được tính", () => {
    const a = synth(8, 8, [100, 100, 100, 255]);
    const b = synth(8, 8, [107, 93, 100, 255]);
    expect(diffImages(a, b, { tolerance: 8 }).diffPixels).toBe(0);
    expect(diffImages(a, b, { tolerance: 6 }).diffPixels).toBe(64);
  });

  it("khác alpha cũng bị tính", () => {
    expect(diffImages(synth(4, 4, [0, 0, 0, 255]), synth(4, 4, [0, 0, 0, 0])).diffPixels).toBe(16);
  });

  it("ảnh khác kích thước: sameSize=false, không có ảnh khác biệt", () => {
    const d = diffImages(synth(10, 10), synth(10, 11));
    expect(d.sameSize).toBe(false);
    expect(d.image).toBeNull();
  });

  it("ảnh khác biệt tô đỏ đúng chỗ khác, còn lại là nền mờ đục", () => {
    const a = synth(10, 10);
    const b = synth(10, 10, [20, 22, 30, 255], { x: 2, y: 2, w: 1, h: 1, c: [255, 255, 255, 255] });
    const d = diffImages(a, b);
    const at = (x: number, y: number) => [...d.image!.data.subarray((y * 10 + x) * 4, (y * 10 + x) * 4 + 4)];
    expect(at(2, 2)).toEqual([255, 32, 96, 255]);
    const other = at(0, 0);
    expect(other[3]).toBe(255);
    expect(other[0]).toBeGreaterThan(190); // nền mờ, gần trắng
    // Ảnh khác biệt tự nó là PNG hợp lệ.
    expect(decodePng(encodePng(d.image!)).width).toBe(10);
  });
});

describe("quy tắc chọn ngưỡng", () => {
  it("DPI 1: dung sai 8, tỉ lệ 0,2%, có sàn 24 điểm", () => {
    const t = thresholdFor({ width: 660, height: 500, dpr: 1 });
    expect(t.tolerance).toBe(8);
    expect(t.maxDiffPixels).toBe(Math.ceil(0.002 * 660 * 500));
    expect(thresholdFor({ width: 40, height: 20, dpr: 1 }).maxDiffPixels).toBe(24);
  });

  it("DPI 2: dung sai và ngưỡng nới hơn DPI 1, sàn 96 điểm", () => {
    const a = thresholdFor({ width: 1320, height: 1000, dpr: 2 });
    expect(a.tolerance).toBe(10);
    expect(a.maxDiffPixels).toBe(Math.ceil(0.003 * 1320 * 1000));
    expect(a.maxDiffPixels).toBeGreaterThan(thresholdFor({ width: 1320, height: 1000, dpr: 1 }).maxDiffPixels);
    expect(thresholdFor({ width: 80, height: 40, dpr: 2 }).maxDiffPixels).toBe(96);
  });

  it("DPI chưa biết hoặc lẻ được quy về nấc gần nhất, không ném lỗi", () => {
    expect(thresholdFor({ width: 100, height: 100 }).tolerance).toBe(8);
    expect(thresholdFor({ width: 100, height: 100, dpr: 1.5 }).tolerance).toBe(8);
    expect(thresholdFor({ width: 100, height: 100, dpr: 3 }).tolerance).toBe(10);
  });

  it("ngưỡng tăng đơn điệu theo diện tích", () => {
    let prev = 0;
    for (const s of [10, 50, 100, 300, 600, 1200]) {
      const m = thresholdFor({ width: s, height: s, dpr: 1 }).maxDiffPixels;
      expect(m).toBeGreaterThanOrEqual(prev);
      prev = m;
    }
  });
});

describe("compareImages (cổng đạt/trượt)", () => {
  const base = synth(400, 200);

  it("giống hệt thì đạt", () => {
    const r = compareImages(base, synth(400, 200), { dpr: 1 });
    expect(r.ok).toBe(true);
    expect(r.reason).toBe("giống hệt");
  });

  it("nhiễu dưới dung sai kênh thì đạt dù mọi điểm đều lệch", () => {
    const r = compareImages(base, synth(400, 200, [26, 28, 36, 255]), { dpr: 1 });
    expect(r.ok).toBe(true);
    expect(r.diff.diffPixels).toBe(0);
  });

  it("vài điểm khác dưới ngưỡng thì đạt", () => {
    const few = synth(400, 200, [20, 22, 30, 255], { x: 10, y: 10, w: 10, h: 10, c: [255, 255, 255, 255] }); // 100 điểm < 0,2% của 80000 = 160
    const r = compareImages(base, few, { dpr: 1 });
    expect(r.diff.diffPixels).toBe(100);
    expect(r.ok).toBe(true);
  });

  it("vượt ngưỡng thì trượt và nêu số điểm", () => {
    const many = synth(400, 200, [20, 22, 30, 255], { x: 10, y: 10, w: 20, h: 20, c: [255, 255, 255, 255] }); // 400 điểm > 160
    const r = compareImages(base, many, { dpr: 1 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/400 điểm/);
    expect(r.diff.bbox).toEqual({ x: 10, y: 10, w: 20, h: 20 });
  });

  it("cùng lượng khác biệt có thể đạt ở DPI 2 mà trượt ở DPI 1 (nới ngưỡng)", () => {
    // Ảnh 400x200 = 80000 điểm: DPI 1 cho 160, DPI 2 cho 240.
    const some = synth(400, 200, [20, 22, 30, 255], { x: 0, y: 0, w: 20, h: 10, c: [255, 255, 255, 255] }); // 200 điểm
    expect(compareImages(base, some, { dpr: 1 }).ok).toBe(false);
    expect(compareImages(base, some, { dpr: 2 }).ok).toBe(true);
  });

  it("khác kích thước luôn trượt", () => {
    const r = compareImages(base, synth(400, 201), { dpr: 1 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/khác kích thước/);
  });

  it("cho phép ghi đè ngưỡng; ngưỡng 0 bắt mọi điểm khác", () => {
    const one = synth(400, 200, [20, 22, 30, 255], { x: 1, y: 1, w: 1, h: 1, c: [255, 255, 255, 255] });
    expect(compareImages(base, one, { dpr: 1 }).ok).toBe(true);
    expect(compareImages(base, one, { dpr: 1, maxDiffPixels: 0 }).ok).toBe(false);
  });
});
