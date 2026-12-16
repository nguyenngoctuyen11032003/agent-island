import { describe, expect, it } from "vitest";
import { compare, isPrerelease, parse } from "../../src/core/semver";

describe("semver.parse", () => {
  it("đọc X.Y.Z, bỏ tiền tố v và build metadata", () => {
    expect(parse("v1.2.3+build.5")).toEqual({ major: 1, minor: 2, patch: 3, pre: [] });
  });
  it("đọc prerelease thành các phần số/chữ", () => {
    expect(parse("1.0.0-beta.11")).toEqual({ major: 1, minor: 0, patch: 0, pre: ["beta", 11] });
  });
  it.each(["", "1.2", "1.2.3.4", "01.2.3", "1.2.3-", "1.2.3-01", "x.y.z", " 1.2.3", "1.2.3-a..b", "9".repeat(20) + ".0.0"])("từ chối %j", (v) => {
    expect(parse(v)).toBeNull();
  });
  it("từ chối chuỗi quá dài và kiểu không phải chuỗi", () => {
    expect(parse("1.2.3-" + "a".repeat(200))).toBeNull();
    expect(parse(123 as unknown as string)).toBeNull();
  });
});

describe("semver.compare", () => {
  it("so theo major/minor/patch", () => {
    expect(compare("1.2.3", "1.2.4")).toBe(-1);
    expect(compare("1.10.0", "1.9.9")).toBe(1);
    expect(compare("v2.0.0", "2.0.0+abc")).toBe(0);
  });
  it("bản prerelease nhỏ hơn bản chính thức cùng số", () => {
    expect(compare("1.0.0-rc.1", "1.0.0")).toBe(-1);
  });
  it("thứ tự prerelease theo SemVer 2.0 §11", () => {
    const order = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
    for (let i = 0; i < order.length - 1; i++) expect(compare(order[i], order[i + 1])).toBe(-1);
  });
  it("ném lỗi khi phiên bản sai dạng", () => {
    expect(() => compare("1.0", "1.0.0")).toThrow();
  });
  it("isPrerelease", () => {
    expect(isPrerelease("1.0.0-rc.1")).toBe(true);
    expect(isPrerelease("1.0.0")).toBe(false);
  });
});
