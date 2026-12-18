// describeError + bộ giới hạn log + installProcessHandlers (M11 / 15.4: uncaughtException/unhandledRejection không làm sập, không rò bí mật).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogLimiter, describeError } from "../../../src/core/recovery-errors";
import { installProcessHandlers, onFatalFlush, RotatingLog, type ProcessLike } from "../../../src/main/crash-recovery";
import { forAll, g, makeRng } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 1104);
/** Token giả dạng khóa API, SINH LÚC CHẠY (không gõ sẵn chuỗi trông như khóa thật vào mã nguồn). */
const fakeKey = (seed = SEED) => { const r = makeRng(seed), a = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"; let s = "sk-" + "ant-api03-"; for (let i = 0; i < 40; i++) s += a[r.int(0, a.length - 1)]; return s; };

describe("describeError: mô tả mọi giá trị bị ném, không bao giờ ném", () => {
  it("Error thường có stack", () => { expect(describeError(new Error("hỏng"))).toContain("hỏng"); });
  it("chuỗi/số/null/undefined/Symbol/hàm/BigInt", () => {
    expect(describeError("lỗi chuỗi")).toBe("lỗi chuỗi");
    expect(describeError(42)).toBe("42");
    expect(describeError(null)).toBe("null");
    expect(describeError(undefined)).toBe("undefined");
    expect(describeError(Symbol("s"))).toBe("Symbol(s)");
    expect(describeError(function foo() {})).toContain("foo");
    expect(describeError(10n)).toBe("10");
  });
  it("đối tượng thù địch: toString ném, getter ném, null prototype, vòng tham chiếu, Proxy ném", () => {
    const bomb = { toString() { throw new Error("nổ"); }, get stack(): string { throw new Error("nổ stack"); } };
    expect(() => describeError(bomb)).not.toThrow();
    const np = Object.create(null); np.a = 1;
    expect(describeError(np)).toContain("a");
    const cyc: Record<string, unknown> = { name: "x" }; cyc.self = cyc;
    expect(typeof describeError(cyc)).toBe("string");
    const prox = new Proxy({}, { get() { throw new Error("proxy nổ"); }, ownKeys() { throw new Error("proxy nổ"); } });
    expect(() => describeError(prox)).not.toThrow();
    const circCause: { message: string; cause?: unknown } = { message: "a" }; circCause.cause = circCause;
    expect(describeError(circCause)).toContain("vòng tham chiếu");
  });
  it("chuỗi nguyên nhân (cause) được nối, giới hạn độ sâu", () => {
    let e: Error = new Error("gốc");
    for (let i = 0; i < 10; i++) e = new Error(`lớp ${i}`, { cause: e });
    const s = describeError(e);
    expect(s).toContain("lớp 9"); expect(s.length).toBeLessThan(20_000);
  });
  it("[thuộc tính] mọi giá trị JSON ngẫu nhiên → trả chuỗi, không ném", async () => {
    const leaf = g.oneOf<unknown>(null, 0, 1.5, "", "x", true, [], {}, [1, [2]], { a: { b: 1 } });
    await forAll(g.array(leaf, 0, 6), (xs) => { for (const x of xs) if (typeof describeError(x) !== "string") return false; return true; }, { seed: SEED, name: "describeError tổng" });
  });
});

describe("createLogLimiter", () => {
  it("cho 5 dòng/khóa/cửa sổ, nuốt phần dư, cửa sổ mới báo số đã lược", () => {
    let t = 0; const l = createLogLimiter({ max: 5, windowMs: 1000 }, () => t);
    const v = Array.from({ length: 8 }, () => l.check("k"));
    expect(v.filter((x) => x.log).length).toBe(5);
    t = 1500;
    expect(l.check("k")).toEqual({ log: true, suppressed: 3 });
    expect(l.check("khác")).toEqual({ log: true, suppressed: 0 });
  });
  it("số khóa theo dõi bị chặn (bộ nhớ không phình)", () => {
    const l = createLogLimiter({ maxKeys: 50 });
    for (let i = 0; i < 5000; i++) l.check("lỗi-" + i);
    expect(l.size()).toBeLessThanOrEqual(50);
  });
});

describe("installProcessHandlers", () => {
  let dir: string, log: RotatingLog;
  const mkProc = () => { const h: Record<string, (e: unknown) => void> = {}; return { proc: { on: (ev: string, fn: (e: unknown) => void) => { h[ev] = fn; } } as ProcessLike, h }; };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-recover-")); log = new RotatingLog(dir, { home: "C:\\Users\\nguoi-dung" }); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const text = () => (existsSync(log.file) ? readFileSync(log.file, "utf8") : "");

  it("ghi log đã che bí mật + đường dẫn home; không ném với giá trị thù địch; vẫn thông báo 1 lần/phút", () => {
    const key = fakeKey();
    let t = 0; const notify = vi.fn();
    const { proc, h } = mkProc();
    installProcessHandlers(proc, log, notify, () => t);
    const bomb = { toString() { throw new Error("nổ"); }, get message(): string { throw new Error("nổ"); } };
    expect(() => h.uncaughtException!(new Error(`gọi API với khóa ${key} thất bại tại C:\\Users\\nguoi-dung\\x.ts`))).not.toThrow();
    expect(() => h.unhandledRejection!(bomb)).not.toThrow();
    expect(() => h.unhandledRejection!(undefined)).not.toThrow();
    const s = text();
    expect(s).toContain("uncaughtException"); expect(s).toContain("unhandledRejection");
    expect(s).not.toContain(key); expect(s).not.toContain("nguoi-dung");
    expect(notify).toHaveBeenCalledTimes(1);
    t = 61_000; h.uncaughtException!(new Error("khác"));
    expect(notify).toHaveBeenCalledTimes(2);
  });
  it("notify ném cũng không làm sập bộ xử lý", () => {
    const { proc, h } = mkProc();
    installProcessHandlers(proc, log, () => { throw new Error("thông báo hỏng"); });
    expect(() => h.uncaughtException!(new Error("a"))).not.toThrow();
  });
  it("onFatalFlush: hàm đăng ký SAU khi cài bộ xử lý vẫn được chạy; gỡ đăng ký thì không chạy nữa", () => {
    let t = 0;
    const { proc, h } = mkProc();
    installProcessHandlers(proc, log, () => {}, () => t, { flushEveryMs: 100 });
    const f = vi.fn();
    const off = onFatalFlush(f);
    h.uncaughtException!(new Error("a"));
    expect(f).toHaveBeenCalledTimes(1);
    off(); t = 1000; h.uncaughtException!(new Error("b"));
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("bão lỗi giống hệt (10 000 lần) chỉ ghi vài dòng + một dòng 'đã lược'", () => {
    let t = 0;
    const { proc, h } = mkProc();
    installProcessHandlers(proc, log, () => {}, () => t);
    for (let i = 0; i < 10_000; i++) { t += 1; h.uncaughtException!(new Error("timer nổ liên tục")); }
    t += 20_000; h.uncaughtException!(new Error("timer nổ liên tục"));
    const lines = text().split("\n").filter(Boolean);
    expect(lines.length).toBeLessThan(40);
    expect(text()).toMatch(/đã lược \d+ lần lặp/);
  });
  it("chạy các hàm flush (mỗi hàm bọc try/catch, 1 lần/flushEveryMs), hàm flush ném không chặn hàm sau", () => {
    let t = 0;
    const a = vi.fn(() => { throw new Error("đĩa đầy"); }), b = vi.fn();
    const { proc, h } = mkProc();
    installProcessHandlers(proc, log, () => {}, () => t, { flush: [a, b], flushEveryMs: 2000 });
    h.uncaughtException!(new Error("1")); h.unhandledRejection!("2"); t = 1000; h.uncaughtException!(new Error("3"));
    expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1);
    t = 2500; h.uncaughtException!(new Error("4"));
    expect(b).toHaveBeenCalledTimes(2);
    expect(text()).toContain("flush sau uncaughtException lỗi");
  });
});
