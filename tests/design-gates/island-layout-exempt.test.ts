import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { listFiles } from "../../scripts/visual/gates-lib.mjs";

// Cổng bố cục đảo (UX-C ux-layout-island): mọi ngoại lệ cho phép kiểm tra hình học (scripts/layout-check.mjs) phải kèm LÝ DO bằng chữ,
// để "được phép đè/lệch" không biến thành cách che lỗi. Chỉ thêm, không sửa cổng cũ.
const ROOT = resolve(__dirname, "..", "..");
const FILES = (listFiles(ROOT, "src/renderer", (n: string) => /\.tsx$/.test(n)) as string[]);
const ATTR = /data-(overlap|gap|align|edge|clip|center)-ok(?:=(?:"([^"]*)"|\{([^}]*)\}))?/g;

describe("ngoại lệ hình học của đảo luôn có lý do", () => {
  it("data-*-ok có giá trị chữ ≥ 12 ký tự (hoặc biểu thức mà chuỗi lý do nằm trong đó)", () => {
    const bad: string[] = [];
    let total = 0;
    for (const f of FILES) {
      const src = readFileSync(resolve(ROOT, f), "utf8");
      for (const m of src.matchAll(ATTR)) {
        total++;
        const reason = (m[2] ?? m[3] ?? "").replace(/^own:/, "").trim();
        if (reason.length < 12) bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
    expect(total).toBeGreaterThan(0);
  });
});
