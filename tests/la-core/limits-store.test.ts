import { describe, expect, it } from "vitest";
import { byteLength, createRateLimiter } from "../../src/core/la-limits";
import { createLaStore } from "../../src/core/la-store";
import { LA_LIMITS, type LiveActivity } from "../../src/core/m9-types";

describe("byteLength", () => {
  it("ASCII, 2/3/4 byte, surrogate lẻ", () => {
    expect(byteLength("")).toBe(0);
    expect(byteLength("abc")).toBe(3);
    expect(byteLength("é")).toBe(2);
    expect(byteLength("あ")).toBe(3);
    expect(byteLength("😀")).toBe(4);
    expect(byteLength("\ud800")).toBe(3);
    expect(byteLength("\udc00a")).toBe(4);
    for (const s of ["xin chào 🎉", "あいう", "a\ud800b"]) expect(byteLength(s)).toBe(new TextEncoder().encode(s).length);
  });
  it("chuỗi 1 MB nhanh, kiểu lạ không ném", () => {
    const t0 = performance.now();
    expect(byteLength("a".repeat(1_000_000))).toBe(1_000_000);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(byteLength(5 as unknown as string)).toBe(0);
  });
});

describe("createRateLimiter", () => {
  it("cửa sổ trượt 1 giây", () => {
    const r = createRateLimiter({ perSec: 2 });
    expect(r.take("a", 1000).ok).toBe(true);
    expect(r.take("a", 1100).ok).toBe(true);
    const x = r.take("a", 1200);
    expect(x).toEqual({ ok: false, retryAfterSec: 1 });
    expect(r.take("a", 1999).ok).toBe(false); // mốc 1000 chưa ra khỏi cửa sổ (t > now-1000)
    expect(r.take("a", 2001).ok).toBe(true); // mốc 1000 đã ra, còn 1100
    expect(r.take("a", 2002).ok).toBe(false);
    expect(r.take("a", 2101).ok).toBe(true);
  });
  it("khóa độc lập, forget, __proto__", () => {
    const r = createRateLimiter({ perSec: 1 });
    expect(r.take("a", 0).ok).toBe(true);
    expect(r.take("b", 0).ok).toBe(true);
    expect(r.take("__proto__", 0).ok).toBe(true);
    expect(r.take("__proto__", 1).ok).toBe(false);
    expect(r.take("a", 1).ok).toBe(false);
    r.forget("a");
    expect(r.take("a", 2).ok).toBe(true);
    expect(r.size()).toBe(3);
  });
  it("giới hạn số khóa, không rò bộ nhớ", () => {
    const r = createRateLimiter({ perSec: 1, maxKeys: 10 });
    for (let i = 0; i < 1000; i++) r.take(`k${i}`, i);
    expect(r.size()).toBeLessThanOrEqual(10);
    for (let i = 0; i < 100; i++) r.take(`z${i}`, 5000);
    expect(r.size()).toBeLessThanOrEqual(10);
  });
  it("đồng hồ lùi không khóa vĩnh viễn; tham số xấu", () => {
    const r = createRateLimiter({ perSec: 1 });
    r.take("a", 10_000);
    expect(r.take("a", 5000).ok).toBe(true);
    expect(createRateLimiter({ perSec: Number.NaN }).take("a", 0).ok).toBe(true);
    expect(createRateLimiter({ perSec: 0 }).take("a", 0).ok).toBe(true);
    expect(r.take("a", Number.NaN).ok).toBe(true);
  });
  it("retryAfterSec tối thiểu 1, tối đa 1", () => {
    const r = createRateLimiter({ perSec: 1 });
    r.take("a", 0);
    const x = r.take("a", 999);
    expect(x.ok).toBe(false);
    if (!x.ok) expect(x.retryAfterSec).toBe(1);
  });
});

const mk = (over: Partial<LiveActivity> = {}): LiveActivity => ({
  v: 1, id: "a", source: "p", kind: "status", title: "t", actions: [], priority: "normal", tone: "info", privacy: "public",
  createdAt: 1000, updatedAt: 1000, expiresAt: 61_000, ...over,
});

describe("createLaStore", () => {
  it("upsert tạo/cập nhật, onChange mỗi lần một", () => {
    let n = 0;
    const s = createLaStore({ onChange: () => { n++; } });
    expect(s.upsert(mk())).toEqual({ ok: true, value: { created: true } });
    expect(s.upsert(mk({ title: "u" }))).toEqual({ ok: true, value: { created: false } });
    expect(n).toBe(2);
    expect(s.get("p", "a")?.title).toBe("u");
    expect(s.size()).toBe(1);
    expect(s.countBySource("p")).toBe(1);
  });
  it("quota: mới vượt maxPerPlugin → quota_exceeded; cập nhật sẵn có luôn được; source khác độc lập", () => {
    const s = createLaStore();
    for (let i = 0; i < LA_LIMITS.maxPerPlugin; i++) expect(s.upsert(mk({ id: `a${i}` })).ok).toBe(true);
    const r = s.upsert(mk({ id: "extra" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("quota_exceeded");
    expect(s.upsert(mk({ id: "a0", title: "mới" })).ok).toBe(true);
    expect(s.upsert(mk({ id: "extra", source: "q" })).ok).toBe(true);
    expect(s.countBySource("p")).toBe(5);
  });
  it("mục đã hết hạn (theo updatedAt bản mới) không chiếm hạn mức", () => {
    const s = createLaStore();
    for (let i = 0; i < 5; i++) s.upsert(mk({ id: `a${i}`, expiresAt: 5000 }));
    expect(s.upsert(mk({ id: "n", updatedAt: 6000, createdAt: 6000, expiresAt: 9000 })).ok).toBe(true);
  });
  it("remove/purgeSource: biến mất ngay, onChange đúng một lần", () => {
    let n = 0;
    const s = createLaStore({ onChange: () => { n++; } });
    s.upsert(mk({ id: "a" })); s.upsert(mk({ id: "b" })); s.upsert(mk({ id: "c", source: "q" }));
    n = 0;
    expect(s.remove("p", "zzz")).toBe(false);
    expect(n).toBe(0);
    expect(s.remove("p", "a")).toBe(true);
    expect(n).toBe(1);
    n = 0;
    expect(s.purgeSource("p")).toBe(1);
    expect(n).toBe(1);
    expect(s.list().map((x) => x.id)).toEqual(["c"]);
    expect(s.purgeSource("khong-co")).toBe(0);
    expect(n).toBe(1);
  });
  it("sweep + nextExpiry với đồng hồ truyền vào", () => {
    let n = 0;
    const s = createLaStore({ onChange: () => { n++; } });
    expect(s.nextExpiry()).toBeUndefined();
    s.upsert(mk({ id: "a", expiresAt: 5000 })); s.upsert(mk({ id: "b", expiresAt: 3000 })); s.upsert(mk({ id: "c", expiresAt: 9000 }));
    expect(s.nextExpiry()).toBe(3000);
    n = 0;
    expect(s.sweep(2999)).toBe(0);
    expect(n).toBe(0);
    expect(s.sweep(5000)).toBe(2); // biên: expiresAt <= now bị xóa
    expect(n).toBe(1);
    expect(s.nextExpiry()).toBe(9000);
    expect(s.sweep(1e12)).toBe(1);
    expect(s.nextExpiry()).toBeUndefined();
  });
  it("list ổn định theo createdAt, hòa theo thứ tự tạo; cập nhật không đổi vị trí", () => {
    const s = createLaStore();
    s.upsert(mk({ id: "x", createdAt: 5 })); s.upsert(mk({ id: "y", createdAt: 1 })); s.upsert(mk({ id: "z", createdAt: 5 }));
    expect(s.list().map((a) => a.id)).toEqual(["y", "x", "z"]);
    s.upsert(mk({ id: "x", createdAt: 5, title: "đổi" }));
    expect(s.list().map((a) => a.id)).toEqual(["y", "x", "z"]);
    expect(s.listBySource("p")).toHaveLength(3);
  });
  it("id đặc biệt (__proto__, constructor) và onChange ném không làm hỏng kho", () => {
    const s = createLaStore({ onChange: () => { throw new Error("x"); } });
    expect(s.upsert(mk({ id: "constructor" })).ok).toBe(true);
    expect(s.upsert(mk({ id: "a", source: "__proto__" })).ok).toBe(true);
    expect(s.get("__proto__", "a")?.id).toBe("a");
    expect(s.get("p", "toString")).toBeUndefined();
    expect(s.size()).toBe(2);
  });
  it("activity trong kho bị đóng băng", () => {
    const s = createLaStore();
    s.upsert(mk());
    expect(() => { (s.get("p", "a") as { title: string }).title = "hack"; }).toThrow();
  });
});
