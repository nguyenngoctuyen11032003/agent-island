// Đầu trang chật (chữ 200%, có chip xin quyền): tên trang giữ nguyên, câu trên chip co; lịch bỏ thứ trong tuần thay vì đẩy nút ra ngoài mép.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = (f: string) => readFileSync(resolve(__dirname, "../../src/renderer", f), "utf8");

describe("đầu trang khi chật", () => {
  it("tên trang không co, chỉ cắt khi tự nó quá dài", () => {
    expect(css("island.css")).toMatch(/\.vtitle \{ flex: none; max-width: 60%; min-width: 0; overflow: hidden; text-overflow: ellipsis;/);
  });
  it("cạnh chip xin quyền: ngày và nút làm mới giữ nguyên, thứ trong tuần được bỏ", () => {
    const c = css("island-compact.css");
    expect(c).toContain(".vhead:has(> .pq-chip) .vhead-slot > .cal-head { flex-shrink: 0; }");
    expect(c).toContain(".vhead:has(> .pq-chip) .vhead-slot .cal-wd { display: none; }");
  });
});
