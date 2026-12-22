// Giao diện bảng agent (G2): dựng tĩnh bằng react-dom/server rồi kiểm cấu trúc a11y/nhóm/tìm kiếm.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardView, MANY_ROWS, type BoardActions, type BoardViewProps } from "../../src/renderer/agents/board/BoardView";
import { makeBt } from "../../src/renderer/agents/board/i18n";
import { makeTe } from "../../src/renderer/agents/i18n";
import type { ItemMeta } from "../../src/renderer/agents/board/arrange";
import { board, item, T0 } from "./helpers";

const actions: BoardActions = { open() {}, focus() {}, hide() {}, pin() {}, rename: async () => true, snooze() {}, ackMany() {}, hideMany() {} };
const props = (items: ReturnType<typeof item>[], o: Partial<BoardViewProps> = {}, lang: "vi" | "en" = "vi"): BoardViewProps => ({
  board: board(items), now: T0 + 3_600_000, bt: makeBt(lang), te: makeTe(lang), lang, filter: "all", onFilter() {}, pinned: new Set(), renamed: new Set(), showBackground: false, onToggleBackground() {}, actions, ...o,
});
const html = (p: BoardViewProps) => renderToStaticMarkup(h(BoardView, p));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const twenty = Array.from({ length: 20 }, (_, i) => item({ sessionId: `s${i}`, name: `Phiên ${i}`, project: `P${i % 4}`, status: (["needs", "running", "done", "idle"] as const)[i % 4] }));

describe("G2-3 a11y: mỗi danh sách chỉ một điểm dừng Tab", () => {
  const out = html(props(twenty));
  it("20 phiên → đúng 1 hàng tabindex=0, 19 hàng tabindex=-1 (roving tabindex)", () => {
    expect(count(out, /class="ab-main"[^>]*tabindex="0"/g)).toBe(1);
    expect(count(out, /class="ab-main"[^>]*tabindex="-1"/g)).toBe(19);
  });
  it("mọi nút hành động trên hàng ngoài ra không phải điểm dừng Tab (tabindex=-1), mỗi nút có tên", () => {
    const btns = out.match(/<button[^>]*class="ab-btn[^>]*>/g) ?? [];
    expect(btns.length).toBeGreaterThan(20);
    for (const b of btns) { expect(b).toMatch(/tabindex="-1"/); expect(b).toMatch(/aria-label="[^"]+"/); }
  });
  it("điểm dừng Tab là hàng ĐẦU TIÊN hiển thị (Cần bạn)", () => {
    const first = out.match(/<div class="ab-main"[^>]*>/)![0];
    expect(first).toMatch(/tabindex="0"/);
    expect(first).toMatch(/data-sid="s0"/);
  });
  it("hàng có aria-keyshortcuts và danh sách mô tả phím tắt cho trình đọc màn hình", () => {
    expect(out).toContain('aria-keyshortcuts="P H O R Z"');
    expect(out).toMatch(/<ul class="ab-rows" aria-describedby="[^"]+"/);
    expect(out).toContain("Mũi tên lên xuống chọn phiên");
  });
  it("ô tìm có nhãn, role searchbox, phím tắt; ô chọn cách xếp có nhãn", () => {
    expect(out).toMatch(/role="searchbox"[^>]*aria-label="Tìm phiên"|aria-label="Tìm phiên"[^>]*role="searchbox"/);
    expect(out).toContain('aria-keyshortcuts="/ Control+F"');
  });
  it("vùng trạng thái aria-live cho kết quả tìm", () => {
    expect(html(props(twenty, { initialQuery: "Phiên 1" }))).toMatch(/role="status" aria-live="polite">\d+\/\d+ phiên khớp/);
  });
});

describe("G2-1 tìm kiếm trong giao diện", () => {
  it("lọc theo truy vấn không dấu và báo số khớp; không khớp thì có thông báo + nút xóa", () => {
    const items = [item({ sessionId: "a", name: "Đăng nhập", status: "running" }), item({ sessionId: "b", name: "Báo cáo", status: "running" })];
    const out = html(props(items, { initialQuery: "dang nhap" }));
    expect(out).toContain("Đăng nhập");
    expect(out).not.toContain("Báo cáo");
    const none = html(props(items, { initialQuery: "zzz" }));
    expect(none).toContain("Không phiên nào khớp");
    expect(none).toMatch(/Xóa tìm kiếm/);
  });
  it("kết hợp với bộ lọc trạng thái hiện có", () => {
    const items = [item({ sessionId: "a", name: "web", status: "needs" }), item({ sessionId: "b", name: "web2", status: "running" })];
    const out = html(props(items, { filter: "needs", initialQuery: "web" }));
    expect(out).toContain(">web<");
    expect(out).not.toContain("web2");
  });
});

describe("G2-2 nhóm theo dự án", () => {
  const meta = (id: string): ItemMeta => ({ project: twenty.find((i) => i.sessionId === id)!.project! });
  const out = html(props(twenty, { sort: "project", onSort() {}, meta }));
  it("mỗi dự án một nhóm có tiêu đề, số phiên và số Cần bạn", () => {
    expect(count(out, /ab-grp-h/g)).toBe(4);
    expect(out).toMatch(/aria-label="P0: 5 phiên, 5 cần bạn"/);
    expect(count(out, /class="ab-grp-needs"/g)).toBe(1);
  });
  it("có ô chọn cách xếp với 3 lựa chọn, đang chọn đúng", () => {
    expect(out).toMatch(/<select[^>]*aria-label="Sắp xếp"/);
    expect(count(out, /<option /g)).toBe(3);
    expect(out).toMatch(/<option value="project" selected/);
  });
});

describe("G2-4 thao tác hàng loạt và nhắc lại", () => {
  const done = [item({ sessionId: "u", status: "done", unseen: true }), item({ sessionId: "o", status: "done", unseen: false, since: T0 }), item({ sessionId: "n", status: "needs" })];
  it("hiện 'Đã xem tất cả' và 'Ẩn Xong cũ' với đúng số lượng, không gồm Cần bạn", () => {
    const out = html(props(done));
    expect(out).toContain("Đã xem tất cả (1)");
    expect(out).toContain("Ẩn Xong cũ (1)");
  });
  it("không có thao tác hàng loạt thì không hiện nút (tương thích cũ)", () => {
    const { ackMany: _a, hideMany: _h, ...rest } = actions;
    expect(html(props(done, { actions: rest }))).not.toContain("Đã xem tất cả");
  });
  it("chỉ phiên Cần bạn có nút nhắc lại; phiên đã hẹn hiện giờ nhắc nhưng vẫn ở mục Cần bạn", () => {
    const out = html(props(done, { meta: (id) => (id === "n" ? { snoozedUntil: T0 + 3_600_000 + 15 * 60_000 } : undefined) }));
    expect(count(out, /aria-haspopup="menu"/g)).toBe(1);
    expect(out).toContain("Nhắc lại lúc");
    expect(out).toMatch(/ab-sec-needs/);
  });
});

describe("G2-5 giảm render khi nhiều phiên", () => {
  it(`≤ ${MANY_ROWS} phiên: không đổi hành vi (không có lớp ab-many)`, () => {
    expect(html(props(twenty))).not.toContain("ab-many");
  });
  it(`> ${MANY_ROWS} phiên: bật lớp ab-many (content-visibility, chiều cao dự phòng cố định)`, () => {
    const many = Array.from({ length: MANY_ROWS + 1 }, (_, i) => item({ sessionId: `m${i}`, status: "running" }));
    expect(html(props(many))).toContain("ab-many");
  });
});

describe("G2-8 nhãn thật trên hàng", () => {
  it("nhánh git, thời gian mở, % context chỉ hiện khi có dữ liệu", () => {
    const it1 = item({ sessionId: "a", status: "running", context: 42, startedAt: T0 });
    const withData = html(props([it1], { meta: () => ({ branch: "feat/x", startedAt: T0 }) }));
    expect(withData).toContain("feat/x");
    expect(withData).toContain("mở 1h");
    expect(withData).toContain("42%");
    const without = html(props([item({ sessionId: "b", status: "running", startedAt: 0 })], { meta: () => ({}) }));
    expect(without).not.toContain("ab-branch");
    expect(without).not.toContain("ab-up");
    expect(without).not.toContain("ab-ctx");
  });
});

describe("tiếng Anh", () => {
  it("nhãn tìm/xếp/hàng loạt đều có bản en", () => {
    const out = html(props(twenty, { sort: "project", onSort() {}, meta: () => ({ project: "P" }) }, "en"));
    expect(out).toContain('aria-label="Search sessions"');
    expect(out).toContain("By project");
    expect(out).toContain("Up and down arrows select a session");
  });
});

describe("G2-7 giới hạn Mở cửa sổ: không chắc tab", () => {
  it("có ghi chú role=status + nút sao chép tên phiên + nút đóng (vi/en)", () => {
    const vi = html(props(twenty.slice(0, 2), { focusNote: { name: "Phiên 1" }, onCopyName() {}, onDismissFocusNote() {} }));
    expect(vi).toMatch(/class="ab-focusnote" role="status"/);
    expect(vi).toContain("không chắc tab nào là của");
    expect(vi).toContain("Sao chép tên phiên");
    const en = html(props(twenty.slice(0, 2), { focusNote: { name: "S1" }, onCopyName() {}, onDismissFocusNote() {} }, "en"));
    expect(en).toContain("Pick the tab manually");
    expect(en).toContain("Copy session name");
  });
  it("không có ghi chú khi focusNote rỗng", () => {
    expect(html(props(twenty.slice(0, 2)))).not.toContain("ab-focusnote");
  });
});
