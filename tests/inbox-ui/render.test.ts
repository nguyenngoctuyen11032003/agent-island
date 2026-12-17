// Dựng thử component bằng react-dom/server (repo không có jsdom/testing-library): kiểm nội dung HTML, không kiểm tương tác.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { InboxHealthView, InboxView } from "../../src/core/inbox-ipc";
import { LangContext } from "../../src/renderer/i18n";
import { HealthStrip } from "../../src/renderer/inbox/HealthStrip";
import { ti } from "../../src/renderer/inbox/i18n";
import { InboxBadge } from "../../src/renderer/inbox/InboxBadge";
import { ItemRow, ROW_HEIGHT, rowHeightFor } from "../../src/renderer/inbox/ItemRow";
import { MissedCard } from "../../src/renderer/inbox/MissedCard";
import { MoreMenu } from "../../src/renderer/inbox/MoreMenu";
import { flattenGroups, groupByConversation } from "../../src/renderer/inbox/model";

const view = (p: Partial<InboxView>): InboxView => ({
  id: "a", kind: "message", logicalSource: "zalo", sourceLabel: "Zalo", vip: false, title: "Chào bạn", preview: "hẹn 3 giờ", sensitive: false,
  receivedAt: 1_000_000, priority: 2, state: "new", silenced: false, reliability: "best-effort", actions: ["open"], ...p,
});
const row = (x: InboxView) => flattenGroups(groupByConversation([x]), new Set())[0]!;
const renderRow = (x: InboxView, lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(ItemRow, {
  row: row(x), index: 0, setSize: 1, selected: true, expanded: false, now: 1_000_000 + 5 * 60_000, style: { height: ROW_HEIGHT },
  t: (k, v) => ti(lang, k, v), onPick: () => {},
}));
const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));

describe("ItemRow", () => {
  it("tin nhạy cảm chỉ hiện 'Tin từ <nguồn>', không lộ tiêu đề/xem trước/người gửi", () => {
    const html = renderRow(view({ sensitive: true, title: "Mã OTP 834221", preview: "834221 là mã", senderName: "Ngân hàng X", sourceLabel: "Vietcombank" }));
    expect(html).toContain("Tin từ Vietcombank");
    expect(html).not.toContain("834221");
    expect(html).not.toContain("Ngân hàng X");
  });
  it("là option có aria-selected/posinset, có giờ tương đối và chấm chưa đọc", () => {
    const html = renderRow(view({}));
    expect(html).toMatch(/role="option"/);
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-posinset="1"');
    expect(html).toContain("5 phút");
    expect(html).toContain("inb-unread-dot");
    expect(html).not.toContain("<button");      // hàng không chứa nút (listbox đúng chuẩn)
  });
  it("tin khẩn có nhãn chữ (không chỉ dựa vào màu)", () => {
    expect(renderRow(view({ priority: 4 }), "en")).toContain("Critical");
    expect(renderRow(view({ priority: 3 }))).toContain("Khẩn");
  });
});

describe("rowHeightFor", () => {
  it("nhân hệ số phóng chữ, kẹp trong 1–2", () => {
    expect(rowHeightFor(1)).toBe(ROW_HEIGHT);
    expect(rowHeightFor(2)).toBe(ROW_HEIGHT * 2);
    expect(rowHeightFor(3)).toBe(ROW_HEIGHT * 2);
    expect(rowHeightFor(0.5)).toBe(ROW_HEIGHT);
    expect(rowHeightFor(Number.NaN)).toBe(ROW_HEIGHT);
  });
});

describe("InboxBadge", () => {
  it("99+ và màu theo mức khẩn", () => {
    const html = inLang("vi", h(InboxBadge, { counts: { total: 300, unread: 250, urgentUnread: 2, silenced: 0, held: 0 } }));
    expect(html).toContain(">99+<");
    expect(html).toContain("inb-badge urgent");
    expect(html).toContain("có tin khẩn");
  });
  it("không có tin chưa đọc thì không dựng gì", () => {
    expect(inLang("vi", h(InboxBadge, { counts: { total: 3, unread: 0, urgentUnread: 0, silenced: 0, held: 0 } }))).toBe("");
  });
});

describe("HealthStrip", () => {
  const now = 50 * 60_000;
  const gmail: InboxHealthView = { sourceId: "gmail:1", label: "Gmail", status: "needs-auth", reason: "token-expired", reliability: "high", lastSuccessAt: now - 40 * 60_000, fixUri: "https://accounts.google.com" };
  it("dòng 'Gmail: chưa đồng bộ được 40 phút, đăng nhập lại' kèm Sửa ngay khi fixUri an toàn", () => {
    const html = inLang("vi", h(HealthStrip, { health: [gmail], now, onToast: () => {} }));
    expect(html).toContain("<b>Gmail</b>: chưa đồng bộ được 40 phút, đăng nhập lại");
    expect(html).toContain("Sửa ngay");
    expect(html).toContain("Gửi thông báo thử");
  });
  it("fixUri không an toàn thì không có liên kết sửa", () => {
    const html = inLang("vi", h(HealthStrip, { health: [{ ...gmail, fixUri: "file:///C:/evil.exe" }], now, onToast: () => {} }));
    expect(html).not.toContain("Sửa ngay");
  });
  it("mọi nguồn ổn: không có dải cảnh báo, chỉ nút thử", () => {
    const html = inLang("en", h(HealthStrip, { health: [{ ...gmail, status: "ok" }], now, onToast: () => {} }));
    expect(html).not.toContain("inb-health-row");
    expect(html).toContain("Send a test notification");
  });
});

describe("MissedCard", () => {
  it("gom theo nhóm, xếp theo mức khẩn; hành động phụ (Hoãn) nằm trong menu \"…\"", () => {
    const html = inLang("vi", h(MissedCard, {
      digest: { since: 0, total: 9, groups: [
        { key: "a", label: "An", count: 2, topPriority: 1, sourceLabel: "Zalo", itemIds: ["1", "2"] },
        { key: "b", label: "Sếp", count: 7, topPriority: 4, sourceLabel: "Teams", itemIds: ["3"] },
      ] },
      onSeeAll: () => {}, onReadAll: () => {}, onSnooze: () => {}, onDismiss: () => {},
    }));
    expect(html.indexOf("Sếp")).toBeLessThan(html.indexOf("An"));
    for (const s of ["Bạn đã bỏ lỡ", "9 tin khi bạn vắng mặt", "Xem tất cả", "Đánh dấu đã đọc tất cả"]) expect(html).toContain(s);
    expect(html).toContain('aria-label="Thêm hành động"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).not.toContain("Hoãn 1 giờ");   // chỉ hiện khi mở menu
  });
  it("menu \"…\" mở sẵn: có Hoãn 1 giờ, role=menuitem", () => {
    const html = inLang("vi", h(MoreMenu, { label: "Thêm hành động", defaultOpen: true, items: [{ id: "s", label: "Hoãn 1 giờ", onSelect: () => {} }] }));
    expect(html).toContain('role="menu"');
    expect(html).toContain('role="menuitem"');
    expect(html).toContain("Hoãn 1 giờ");
  });
});
