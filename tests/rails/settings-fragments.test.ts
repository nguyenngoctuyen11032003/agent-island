import { describe, expect, it } from "vitest";
import { FRAGMENTS, fragmentOf, loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import { defineFragment } from "../../src/main/settings-fragments/types";
import { bool, int, oneOf, str } from "../../src/main/settings-fragments/validate";

const demo = defineFragment({
  ns: "demo",
  defaults: { on: false, minutes: 15, mode: "a" as "a" | "b", name: "" },
  validate: (raw, fb) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { on: bool(r.on, fb.on), minutes: int(r.minutes, 1, 120, fb.minutes), mode: oneOf(r.mode, ["a", "b"] as const, fb.mode), name: str(r.name, 20, fb.name) };
  },
});
const boom = defineFragment({ ns: "boom", defaults: { x: 1 }, validate: () => { throw new Error("hỏng"); } });

describe("settings fragments", () => {
  it("validate helpers: sai kiểu → giá trị dự phòng, số bị kẹp, chuỗi bị cắt", () => {
    expect(bool("yes", true)).toBe(true);
    expect(int("7.6", 1, 10, 3)).toBe(8);
    expect(int(999, 1, 10, 3)).toBe(10);
    expect(int(Number.NaN, 1, 10, 3)).toBe(3);
    expect(oneOf("c", ["a", "b"] as const, "a")).toBe("a");
    expect(str("x".repeat(50), 5, "")).toBe("xxxxx");
    expect(str(42, 5, "d")).toBe("d");
  });

  it("config cũ không có features → defaults", () => {
    expect(loadFeatures(undefined, [demo])).toEqual({ demo: demo.defaults });
    expect(loadFeatures("rác", [demo])).toEqual({ demo: demo.defaults });
  });

  it("load: giữ giá trị hợp lệ, thay giá trị sai; validate ném lỗi → defaults", () => {
    const f = loadFeatures({ demo: { on: true, minutes: 0, mode: "z", name: "ok" }, boom: { x: 5 } }, [demo, boom]);
    expect(f.demo).toEqual({ on: true, minutes: 1, mode: "a", name: "ok" });
    expect(f.boom).toEqual({ x: 1 });
  });

  it("merge: vá từng phần theo ns, ns lạ bị bỏ, ns khác giữ nguyên", () => {
    const prev = loadFeatures({ demo: { on: true, minutes: 30 } }, [demo, boom]);
    const next = mergeFeatures(prev, { demo: { minutes: 45 }, hack: { a: 1 } }, [demo, boom]);
    expect(next.demo).toEqual({ ...demo.defaults, on: true, minutes: 45 });
    expect(next.boom).toEqual({ x: 1 });
    expect("hack" in next).toBe(false);
    expect(mergeFeatures(prev, "rác", [demo, boom])).toEqual(prev);
  });

  it("namespace chưa đăng ký ở bản này (nhánh khác/bản mới hơn) được giữ nguyên khi nạp và khi lưu", () => {
    const f = loadFeatures({ demo: { on: true }, other: { secret: 1 } }, [demo]);
    expect(f.other).toEqual({ secret: 1 });
    expect(mergeFeatures(f, { demo: { minutes: 20 } }, [demo]).other).toEqual({ secret: 1 });
    expect(loadFeatures({ other: "không phải object" }, [demo])).not.toHaveProperty("other");
  });

  it("không trả về chính đối tượng defaults (sửa tại chỗ không làm hỏng defaults)", () => {
    const f = loadFeatures(undefined, [demo]);
    expect(f.demo).not.toBe(demo.defaults);
    (f.demo as { minutes: number }).minutes = 99;
    expect(demo.defaults.minutes).toBe(15);
  });

  it("fragmentOf trả đúng kiểu, thiếu thì defaults", () => {
    expect(fragmentOf({ features: {} }, demo)).toEqual(demo.defaults);
  });

  it("FRAGMENTS thật: ns không trùng, defaults tự qua được validate", () => {
    const ns = FRAGMENTS.map((f) => f.ns);
    expect(new Set(ns).size).toBe(ns.length);
    for (const f of FRAGMENTS) expect(f.validate(f.defaults, f.defaults)).toEqual(f.defaults);
  });
});
