import { describe, expect, it } from "vitest";
import { Frecency, frecencyBoost, FRECENCY_MAX_BOOST, type FrecencyFs } from "../../src/core/lnc-frecency";

const DAY = 86_400_000;

function memFs() {
  const files = new Map<string, string>();
  const calls: string[] = [];
  const fs: FrecencyFs = {
    async readFile(p) { const v = files.get(p); if (v === undefined) throw new Error("ENOENT"); return v; },
    async writeFile(p, d) { calls.push(`write ${p}`); files.set(p, d); },
    async rename(a, b) { calls.push(`rename ${a}`); const v = files.get(a); if (v === undefined) throw new Error("ENOENT"); files.set(b, v); files.delete(a); },
    async unlink(p) { calls.push(`unlink ${p}`); if (!files.delete(p)) throw new Error("ENOENT"); },
  };
  return { files, calls, fs };
}

function make(opts: Partial<ConstructorParameters<typeof Frecency>[0]> = {}) {
  const m = memFs();
  const clock = { t: 1_000_000_000_000 };
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
  const f = new Frecency({
    path: "C:\\data\\usage.json", fs: m.fs, now: () => clock.t,
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    clearTimer: (h) => { (h as { live: boolean }).live = false; },
    ...opts,
  });
  const fire = () => { for (const t of timers) if (t.live) { t.live = false; t.fn(); } };
  return { f, m, clock, timers, fire };
}

describe("Frecency: suy giảm theo thời gian", () => {
  it("dùng nhiều hơn → điểm cao hơn; nửa đời 14 ngày", () => {
    const { f, clock } = make();
    f.record("a"); f.record("a"); f.record("a"); f.record("b");
    expect(f.bonus("a")).toBeCloseTo(3, 6);
    expect(f.bonus("b")).toBeCloseTo(1, 6);
    clock.t += 14 * DAY;
    expect(f.bonus("a")).toBeCloseTo(1.5, 6);
    clock.t += 14 * DAY;
    expect(f.bonus("a")).toBeCloseTo(0.75, 6);
    expect(f.bonus("none")).toBe(0);
  });
  it("mục dùng gần đây có thể vượt mục dùng nhiều nhưng cũ", () => {
    const { f, clock } = make();
    for (let i = 0; i < 5; i++) f.record("cu");
    clock.t += 60 * DAY;
    f.record("moi");
    expect(f.bonus("moi")).toBeGreaterThan(f.bonus("cu"));
  });
  it("boost bị chặn trên", () => {
    expect(frecencyBoost(0)).toBe(0);
    expect(frecencyBoost(1)).toBeCloseTo(10, 6);
    expect(frecencyBoost(1e6)).toBe(FRECENCY_MAX_BOOST);
  });
  it("top() xếp theo điểm hiện tại, lọc theo tiền tố", () => {
    const { f } = make();
    f.record("app:x"); f.record("app:y"); f.record("app:y"); f.record("file:z");
    expect(f.top(5, "app:").map((x) => x.key)).toEqual(["app:y", "app:x"]);
  });
  it("tự dọn khi quá nhiều khóa, giữ khóa điểm cao", () => {
    const { f } = make({ maxKeys: 10 });
    for (let i = 0; i < 12; i++) { f.record(`k${i}`); }
    f.record("hot"); f.record("hot"); f.record("hot");
    expect(f.size).toBeLessThanOrEqual(10 + 1);
    expect(f.bonus("hot")).toBeGreaterThan(2.9);
  });
});

describe("Frecency: lưu nguyên tử, xóa được", () => {
  it("hẹn ghi MỘT lần (debounce); không có timer khi rảnh", async () => {
    const { f, timers, fire, m } = make();
    expect(f.pending).toBe(false);
    f.record("a"); f.record("b"); f.record("c");
    expect(f.pending).toBe(true);
    expect(timers.filter((t) => t.live)).toHaveLength(1);
    fire();
    await f.flush();
    expect(f.pending).toBe(false);
    expect(timers.filter((t) => t.live)).toHaveLength(0);
    expect(m.calls.filter((c) => c.startsWith("write"))).toEqual(["write C:\\data\\usage.json.tmp"]);
    expect(m.calls.filter((c) => c.startsWith("rename"))).toHaveLength(1);
    expect(m.files.has("C:\\data\\usage.json.tmp")).toBe(false);
    expect(JSON.parse(m.files.get("C:\\data\\usage.json")!).items.a).toBeTruthy();
  });
  it("tệp cũ không bị hỏng nếu ghi tạm lỗi (rename không chạy)", async () => {
    const { f, m } = make();
    f.record("a"); await f.flush();
    const before = m.files.get("C:\\data\\usage.json")!;
    const orig = m.fs.writeFile;
    m.fs.writeFile = async () => { throw new Error("disk full"); };
    f.record("b"); await f.flush();
    expect(m.files.get("C:\\data\\usage.json")).toBe(before);
    m.fs.writeFile = orig;
  });
  it("nạp lại sau khi khởi động lại; tệp hỏng/không hợp lệ → rỗng", async () => {
    const a = make();
    a.f.record("x"); a.f.record("x"); await a.f.flush();
    const b = make();
    b.m.files.set("C:\\data\\usage.json", a.m.files.get("C:\\data\\usage.json")!);
    b.clock.t = a.clock.t + 14 * DAY;
    await b.f.load();
    expect(b.f.bonus("x")).toBeCloseTo(1, 3);
    for (const bad of ["{", "null", '{"v":2,"items":{}}', '{"v":1,"items":{"a":["x",1],"b":[1],"c":[-5,1]}}']) {
      const c = make(); c.m.files.set("C:\\data\\usage.json", bad);
      await c.f.load();
      expect(c.f.size, bad).toBe(0);
    }
  });
  it("clear xóa RAM và tệp, hủy hẹn ghi", async () => {
    const { f, m, timers } = make();
    f.record("a"); await f.flush();
    f.record("b");
    await f.clear();
    expect(f.size).toBe(0);
    expect(m.files.size).toBe(0);
    expect(timers.filter((t) => t.live)).toHaveLength(0);
    await f.flush();
    expect(m.files.size).toBe(0);
  });
});
