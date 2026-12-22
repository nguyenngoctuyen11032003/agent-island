// Nút trên hàng phiên của bảng Agent không được xô chỗ khi rê chuột: trước đây nút phụ rộng 0 rồi bung 30px
// lúc :hover, nên nhắm "Bỏ ghim" (luôn hiện) lại nhấp trúng "Đổi tên" vừa chen vào (đo thật: lệch 45px).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "..", "src/renderer/styles/board.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** Mọi khai báo của các quy tắc có bộ chọn nhắc tới .ab-soft (kể cả :hover/:focus-within/.on). */
const softRules = [...css.matchAll(/([^{}]*\.ab-soft[^{}]*)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

describe("board.css: nút phụ hàng phiên giữ chỗ cố định", () => {
  it("có quy tắc .ab-soft", () => {
    expect(softRules.length).toBeGreaterThan(0);
  });
  it("không quy tắc nào của .ab-soft đổi kích thước/lề/hiển thị (chỉ opacity, pointer-events, màu)", () => {
    for (const r of softRules) {
      expect(r.body, r.sel).not.toMatch(/(^|[;\s])(width|min-width|max-width|margin|padding|display|flex|position)\s*:/);
    }
  });
  it("khi ẩn thì không nhận chuột, khi rê/tập trung/đang bật thì hiện và bấm được", () => {
    const base = softRules.find((r) => r.sel === ".ab-soft")!;
    expect(base.body).toMatch(/opacity:\s*0/);
    expect(base.body).toMatch(/pointer-events:\s*none/);
    const shown = softRules.find((r) => r.sel.includes(":hover") && r.sel.includes(":focus-within") && r.sel.includes(".ab-soft.on"))!;
    expect(shown.body).toMatch(/opacity:\s*1/);
    expect(shown.body).toMatch(/pointer-events:\s*auto/);
  });
});
