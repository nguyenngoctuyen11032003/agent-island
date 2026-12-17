// Tiện ích dùng chung cho tests/inbox/store-*.test.ts (không phải file test).
import type { KeyWrapper } from "../../src/main/inbox/crypto";

/** KeyWrapper giả: XOR với khóa cố định + base64 (KHÔNG an toàn; chỉ để test không cần Electron). */
export function fakeWrapper(): KeyWrapper {
  const k = Buffer.from("khoa-gia-cho-test-inbox-0123456789");
  const xor = (b: Buffer) => Buffer.from(b.map((x, i) => x ^ k[i % k.length]));
  return {
    available: () => true,
    wrap: (s) => "fake1:" + xor(Buffer.from(s, "utf8")).toString("base64"),
    unwrap: (blob) => {
      if (!blob.startsWith("fake1:")) throw new Error("không bọc bằng khóa này");
      return xor(Buffer.from(blob.slice(6), "base64")).toString("utf8");
    },
  };
}
/** Mô phỏng đổi người dùng Windows / mất DPAPI master key: unwrap luôn lỗi. */
export function brokenWrapper(): KeyWrapper {
  return { available: () => true, wrap: (s) => fakeWrapper().wrap(s), unwrap: () => { throw new Error("DPAPI: không giải mã được"); } };
}
export function unavailableWrapper(): KeyWrapper {
  return { available: () => false, wrap: () => { throw new Error("x"); }, unwrap: () => { throw new Error("x"); } };
}

/** PRNG có hạt giống (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Đồng hồ giả đẩy tay được. */
export function fakeClock(start = Date.UTC(2026, 11, 17, 8, 0, 0)) {
  let t = start;
  return { now: () => t, set: (v: number) => { t = v; }, advance: (ms: number) => { t += ms; } };
}
