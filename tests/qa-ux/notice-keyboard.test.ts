import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// IS-18: thông báo bấm được bằng chuột thì cũng phải tới được và mở được bằng bàn phím.
describe("thông báo mở được bằng bàn phím", () => {
  const src = readFileSync("src/renderer/Notice.tsx", "utf8");
  it("mọi khối .notice bấm được đều nhận focus và Enter/Space", () => {
    const roots = src.split("\n").filter((l) => /<div className=\{`notice[ $]/.test(l) && l.includes("onClick={click}"));
    expect(roots.length).toBe(2);
    for (const l of roots) expect(l).toContain("tabIndex={0} onKeyDown={openByKey(click)}");
  });
  it("chỉ nhận phím khi chính thẻ đang focus, không cướp phím của nút con", () => {
    expect(src).toContain("if (e.target !== e.currentTarget");
  });
});
