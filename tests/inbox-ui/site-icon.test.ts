// Ô hình của trang web (SVG tại chỗ do main dựng) hiện ở mọi nơi vẽ icon app.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { InboxView } from "../../src/core/inbox-ipc";
import { isBareDomain, siteTileUrl } from "../../src/core/web-sites";
import { AppIconSlot, clearAppIcons, peekAppIcon, primeAppIcon } from "../../src/renderer/AppIcon";
import { ti } from "../../src/renderer/inbox/i18n";
import { MissedCard } from "../../src/renderer/inbox/MissedCard";
import { NotificationsTab } from "../../src/renderer/NotificationsTab";
import { ItemRow, ROW_HEIGHT } from "../../src/renderer/inbox/ItemRow";
import { flattenGroups, groupByConversation } from "../../src/renderer/inbox/model";

const KEY = "0123456789abcdef";
const URL = siteTileUrl("www.facebook.com");
afterEach(() => clearAppIcons());

const view: InboxView = {
  id: "a", kind: "message", logicalSource: "browser", sourceLabel: "Facebook", iconKey: KEY, vip: false, title: "Chào bạn", preview: "hẹn 3 giờ", sensitive: false,
  receivedAt: 1_000_000, priority: 2, state: "new", silenced: false, reliability: "best-effort", actions: ["open"],
};

describe("ô hình trang", () => {
  it("được nhận như ảnh: hàng hộp thư vẽ ô hình thay biểu tượng tin nhắn", () => {
    primeAppIcon(KEY, { url: URL });
    expect(peekAppIcon(KEY)).toBe(URL);
    const html = renderToStaticMarkup(h(ItemRow, {
      row: flattenGroups(groupByConversation([view]), new Set())[0]!, index: 0, setSize: 1, selected: false, expanded: false, now: 1_000_000, style: { height: ROW_HEIGHT },
      t: (k, v) => ti("vi", k, v), onPick: () => {},
    }));
    expect(html).toContain('class="inb-avatar has-icon"');
    expect(html).toContain(`src="${URL}"`);
    expect(html).not.toContain("<svg");
    expect(renderToStaticMarkup(h(AppIconSlot, { iconKey: KEY, className: "app-icon-pill" }))).toContain('class="app-icon app-icon-pill"');
  });
  it("chỉ nhận data URL PNG hoặc SVG base64; địa chỉ mạng và SVG dạng khác bị bỏ", () => {
    for (const bad of ["https://example.test/x.svg", "data:image/svg+xml,<svg/>", "data:text/html;base64,AAAA"]) {
      primeAppIcon(KEY, { url: bad });
      expect(peekAppIcon(KEY)).toBeUndefined();
    }
  });
});

describe("miền của trang được làm mờ ở chế độ riêng tư (lớp 'sens'), tên app thì không", () => {
  const BANK = "private-bank.example";
  const rowHtml = (p: Partial<InboxView>) => renderToStaticMarkup(h(ItemRow, {
    row: flattenGroups(groupByConversation([{ ...view, ...p }]), new Set())[0]!, index: 0, setSize: 1, selected: false, expanded: false, now: 1_000_000, style: { height: ROW_HEIGHT },
    t: (k, v) => ti("vi", k, v), onPick: () => {},
  }));

  it("nhận ra miền và địa chỉ IP, không nhầm tên app", () => {
    for (const d of [BANK, "vnexpress.net", "192.168.1.10"]) expect(isBareDomain(d)).toBe(true);
    for (const n of ["Facebook", "Trình duyệt", "Microsoft Edge", "Zalo", "Tin ưu tiên 2.0"]) expect(isBareDomain(n)).toBe(false);
  });
  it("hàng hộp thư: nhãn nguồn, và tiêu đề 'Tin từ <miền>' của tin nhạy cảm", () => {
    expect(rowHtml({ sourceLabel: BANK })).toContain('class="inb-src sens"');
    expect(rowHtml({ sourceLabel: BANK, sensitive: true, title: "", preview: "" })).toContain('class="inb-title sens"');
    expect(rowHtml({})).toContain('class="inb-src"');
  });
  it("thẻ 'Bạn đã bỏ lỡ'", () => {
    const html = renderToStaticMarkup(h(MissedCard, {
      digest: { since: 0, total: 2, groups: [{ key: "a", label: BANK, count: 2, topPriority: 1, sourceLabel: BANK, itemIds: ["1"] }] },
      onSeeAll: () => {}, onReadAll: () => {}, onSnooze: () => {}, onDismiss: () => {},
    }));
    expect(html).toContain('class="inb-missed-name sens"');
    expect(html).toContain('class="inb-missed-src sens"');
  });
  it("tab Thông báo", () => {
    const item = (id: string, app: string) => ({ id, source: "windows" as const, app, title: "t", body: "", at: 1 });
    const snap = { settings: { modules: { notifications: true } }, data: { notifications: { access: "Allowed", items: [item("w1", BANK), item("w2", "Facebook")] } }, moduleInfo: {} };
    const html = renderToStaticMarkup(h(NotificationsTab, { snap, now: 2, setToast: () => {} } as never));
    expect(html).toContain(`<span class="ntf-name sens" title="${BANK}">`);
    expect(html).toContain('<span class="ntf-name" title="Facebook">');
  });
});
