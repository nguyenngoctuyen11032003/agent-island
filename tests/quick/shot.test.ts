import { describe, expect, it } from "vitest";
import { clampRegion, defaultShotDir, shotFileName, uniqueShotName, validAbsDir } from "../../src/core/quick-shot";
import { win32 } from "node:path";

describe("tên tệp ảnh", () => {
  const d = new Date(2026, 11, 7, 9, 5, 3);
  it("theo giờ địa phương, đệm số 0", () => {
    expect(shotFileName(d)).toBe("AgentIsland-2026-12-07_09-05-03.png");
    expect(shotFileName(d, 1)).toBe("AgentIsland-2026-12-07_09-05-03-2.png");
  });
  it("tránh trùng", () => {
    const taken = new Set([shotFileName(d), shotFileName(d, 1)]);
    expect(uniqueShotName(d, (n) => taken.has(n))).toBe("AgentIsland-2026-12-07_09-05-03-3.png");
    expect(uniqueShotName(d, () => true)).toBeNull();
  });
  it("thư mục mặc định = Pictures\\AgentIsland", () => {
    expect(defaultShotDir("C:\\Users\\a\\Pictures", win32.join)).toBe("C:\\Users\\a\\Pictures\\AgentIsland");
  });
});

describe("thư mục lưu phải tuyệt đối", () => {
  it("Windows: ổ đĩa và UNC được; tương đối, rỗng, '..', điều khiển bị từ chối", () => {
    for (const ok of ["C:\\Users\\a\\Pictures", "D:/Shots", "\\\\server\\share\\x"]) expect(validAbsDir(ok, "win32"), ok).toBe(true);
    for (const bad of ["", "Pictures", ".\\x", "..\\x", "C:foo", "\\foo", "C:\\a\\..\\b", "C:\\a\u0000b", "C:\\" + "a".repeat(500), 5, null, undefined, {}]) expect(validAbsDir(bad, "win32"), String(bad)).toBe(false);
  });
  it("POSIX: chỉ đường dẫn bắt đầu bằng /", () => {
    expect(validAbsDir("/home/a", "linux")).toBe(true);
    expect(validAbsDir("home/a", "linux")).toBe(false);
  });
});

describe("cắt vùng", () => {
  it("nằm trong ảnh thì giữ nguyên; tràn thì cắt; làm tròn", () => {
    expect(clampRegion({ x: 10, y: 20, width: 100, height: 50 }, 1920, 1080)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(clampRegion({ x: -10, y: -10, width: 100, height: 100 }, 1920, 1080)).toEqual({ x: 0, y: 0, width: 90, height: 90 });
    expect(clampRegion({ x: 1900, y: 1070, width: 100, height: 100 }, 1920, 1080)).toEqual({ x: 1900, y: 1070, width: 20, height: 10 });
    expect(clampRegion({ x: 1.4, y: 2.6, width: 10.2, height: 5 }, 100, 100)).toEqual({ x: 1, y: 3, width: 10, height: 5 });
  });
  it("vùng rỗng, ngoài ảnh, NaN, sai kiểu → null", () => {
    for (const r of [{ x: 0, y: 0, width: 0, height: 5 }, { x: 5000, y: 0, width: 10, height: 10 }, { x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: -3, height: 3 }, { x: "0", y: 0, width: 1, height: 1 }, null, 7, undefined, { x: 0, y: 0, width: Infinity, height: 1 }]) expect(clampRegion(r, 100, 100), JSON.stringify(r)).toBeNull();
  });
});
