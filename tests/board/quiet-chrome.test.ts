// Bảng Agent ít phiên thì ít khung: ô tìm, cách xếp và hàng lọc chỉ hiện khi có ích; thao tác hàng loạt nằm ngay ở tiêu đề mục "Xong".
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardView, FILTER_MIN, TOOLS_MIN, type BoardActions, type BoardViewProps } from "../../src/renderer/agents/board/BoardView";
import { makeBt } from "../../src/renderer/agents/board/i18n";
import { makeTe } from "../../src/renderer/agents/i18n";
import { focusSession } from "../../src/renderer/agents/focus";
import { board, item, T0 } from "../agent-tl-g2/helpers";

const actions: BoardActions = { open() {}, focus() {}, hide() {}, pin() {}, rename: async () => true, snooze() {}, ackMany() {}, hideMany() {} };
const many = (n: number) => Array.from({ length: n }, (_, i) => item({ sessionId: `s${i}`, name: `Phiên ${i}`, status: "running" }));
const html = (n: number, o: Partial<BoardViewProps> = {}) => renderToStaticMarkup(h(BoardView, {
  board: board(many(n)), now: T0 + 3_600_000, bt: makeBt("vi"), te: makeTe("vi"), lang: "vi", filter: "all", onFilter() {}, pinned: new Set(), renamed: new Set(), showBackground: false, onToggleBackground() {}, actions, ...o,
}));

describe("khung bảng Agent theo số phiên", () => {
  it("ô tìm chỉ hiện từ TOOLS_MIN phiên, hoặc khi đang tìm / xếp khác mặc định", () => {
    expect(html(TOOLS_MIN - 1)).not.toContain('role="searchbox"');
    expect(html(TOOLS_MIN)).toContain('role="searchbox"');
    expect(html(2, { initialQuery: "x" })).toContain('role="searchbox"');
    expect(html(2, { sort: "project", onSort() {} })).toContain('role="searchbox"');
  });
  it("hàng lọc ẩn khi ít phiên nhưng còn nguyên khi đang lọc (có đường quay lại)", () => {
    expect(html(FILTER_MIN - 1)).not.toContain("ab-filter");
    expect(html(FILTER_MIN)).toContain("ab-filter");
    expect(html(1, { filter: "needs" })).toContain("ab-filter");
  });
  it("nút mở của phiên đang đưa cửa sổ lên có trạng thái đang chạy", () => {
    expect(html(2, { jumping: "s0" }).match(/aria-busy="true"/g)).toHaveLength(1);
  });
});

describe("focusSession: không kẹt, không ném", () => {
  it("quá giờ thì trả lỗi", async () => {
    expect(await focusSession("a", () => new Promise(() => {}), 20)).toMatchObject({ ok: false, reason: "error" });
  });
  it("cầu nối ném lỗi thì trả lỗi; thành công thì giữ nguyên kết quả", async () => {
    expect((await focusSession("a", () => Promise.reject(new Error("x")))).ok).toBe(false);
    expect(await focusSession("a", async () => ({ ok: true, message: "" }))).toEqual({ ok: true, message: "" });
  });
});
