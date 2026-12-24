// Icon thật của app: thẻ thông báo và hàng hộp thư dựng ảnh khi đã có, không thì giữ biểu tượng cũ. Dựng bằng react-dom/server.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "../../src/core/activity";
import type { InboxView } from "../../src/core/inbox-ipc";
import { clearAppIcons, loadAppIcon, peekAppIcon, primeAppIcon } from "../../src/renderer/AppIcon";
import { ti } from "../../src/renderer/inbox/i18n";
import { ItemRow, ROW_HEIGHT } from "../../src/renderer/inbox/ItemRow";
import { flattenGroups, groupByConversation } from "../../src/renderer/inbox/model";
import { GenericNotice } from "../../src/renderer/Notice";

const KEY = "0123456789abcdef";
const URL = "data:image/png;base64,iVBORw0KGgoAAAAN";

afterEach(() => { clearAppIcons(); vi.unstubAllGlobals(); });

const notice = (summary: Partial<Activity["summary"]>) => renderToStaticMarkup(h(GenericNotice, {
  a: { moduleId: "notifications", key: "latest", priority: 2, persistent: false, createdAt: 1, summary: { icon: "bell", text: "Nguyễn Văn A", ...summary }, data: { id: "w1" } },
  now: 1, onOpen: () => {},
}));

const view = (p: Partial<InboxView>): InboxView => ({
  id: "a", kind: "message", logicalSource: "browser", sourceLabel: "Google Chat", vip: false, title: "Chào bạn", preview: "hẹn 3 giờ", sensitive: false,
  receivedAt: 1_000_000, priority: 2, state: "new", silenced: false, reliability: "best-effort", actions: ["open"], ...p,
});
const row = (x: InboxView) => renderToStaticMarkup(h(ItemRow, {
  row: flattenGroups(groupByConversation([x]), new Set())[0]!, index: 0, setSize: 1, selected: false, expanded: false, now: 1_000_000, style: { height: ROW_HEIGHT },
  t: (k, v) => ti("vi", k, v), onPick: () => {},
}));

describe("thẻ thông báo", () => {
  it("có ảnh: icon app thay chuông; tiêu đề người gửi, tên app nhỏ, một dòng xem trước", () => {
    primeAppIcon(KEY, { url: URL });
    const html = notice({ iconKey: KEY, source: "Google Chat", sub: "hẹn 3 giờ" });
    expect(html).toContain(`src="${URL}"`);
    expect(html).toContain('class="app-icon"');
    expect(html).not.toContain("gicon");
    expect(html).toContain('<div class="title" title="Nguyễn Văn A">Nguyễn Văn A</div><span class="notice-app">Google Chat</span>');
    expect(html).toContain('<div class="sub">hẹn 3 giờ</div>');
  });
  it("chưa có ảnh / không có khóa: giữ biểu tượng cũ, không có nhãn app rỗng", () => {
    for (const html of [notice({ iconKey: KEY }), notice({})]) {
      expect(html).toContain("gicon");
      expect(html).not.toContain("<img");
      expect(html).not.toContain("notice-app");
      expect(html).not.toContain('class="sub"');
    }
  });
});

describe("hàng hộp thư", () => {
  it("ảnh thay biểu tượng trong avatar, không nền tròn phía sau", () => {
    primeAppIcon(KEY, { url: URL });
    const html = row(view({ iconKey: KEY }));
    expect(html).toContain('class="inb-avatar has-icon"');
    expect(html).toContain(`src="${URL}"`);
    expect(html).not.toContain("<svg");
  });
  it("chưa có ảnh: avatar như cũ", () => {
    const html = row(view({ iconKey: KEY }));
    expect(html).toContain('class="inb-avatar"');
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
  });
});

describe("loadAppIcon", () => {
  const stub = (answer: () => unknown) => {
    const invoke = vi.fn(async () => answer());
    vi.stubGlobal("window", { island: { notif: { invoke } } });
    return invoke;
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("mỗi khóa hỏi main một lần, kể cả khi nhiều nơi cùng xin", async () => {
    const invoke = stub(() => ({ url: URL, name: "Google Chat" }));
    loadAppIcon(KEY); loadAppIcon(KEY);
    await settle();
    loadAppIcon(KEY);
    await settle();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("icon", KEY);
    expect(peekAppIcon(KEY)).toBe(URL);
  });
  it("không có ảnh: 10 phút sau mới hỏi lại; câu trả lời lạ (không phải data:image) bị bỏ", async () => {
    vi.useFakeTimers();
    const invoke = stub(() => ({ url: "https://example.com/x.png" }));
    loadAppIcon(KEY);
    await vi.advanceTimersByTimeAsync(0);
    expect(peekAppIcon(KEY)).toBeUndefined();
    loadAppIcon(KEY);
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
    loadAppIcon(KEY);
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
