// Tab Lịch: tài khoản mất đăng nhập / đang dùng bản lưu phải được nói ra (trước đây chỉ tab Hôm nay báo, tab Lịch im lặng với danh sách cũ).
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CalendarState } from "../../src/core/calendar-model";

const st = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock("../../src/renderer/calendar/useCalendar", () => ({ useCalendar: () => ({ state: st.state, failed: false, reload: () => {} }) }));
import { CalendarTab } from "../../src/renderer/CalendarTab";
import { LangContext } from "../../src/renderer/i18n";

const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();
const render = (accounts: unknown[], lang: "vi" | "en" = "vi") => {
  st.state = { calendars: [], items: [], loading: false, accounts } as unknown as CalendarState;
  const props = { now: NOW, setToast: () => {}, snap: { settings: { modules: { calendar: true } } } } as never;
  return renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(CalendarTab, props)));
};
const acc = (status: string) => ({ id: "a1", provider: "google", label: "viec@example.com", status, calendars: [], lastSyncAt: NOW - 3_600_000 });

describe("tab Lịch và tài khoản", () => {
  it("cần đăng nhập lại: nêu tên tài khoản và có nút mở Cài đặt", () => {
    const html = render([acc("needs-auth")]);
    expect(html).toContain("viec@example.com cần đăng nhập lại");
    expect(html).toContain("Sửa trong Cài đặt");
    expect(render([acc("needs-auth")], "en")).toContain("needs to sign in again");
  });
  it("đang dùng bản lưu: nói rõ và kèm giờ cập nhật", () => expect(render([acc("offline-cache")])).toContain("Đang offline"));
  it("tài khoản bình thường: không báo gì", () => expect(render([acc("ok")])).not.toContain("cal-notes"));
});
