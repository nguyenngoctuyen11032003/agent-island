// Dựng thử component bằng react-dom/server (repo không có jsdom/testing-library): kiểm nội dung HTML và thuộc tính truy cập.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CalendarState } from "../../src/core/calendar-model";
import type { ActiveReminder, CalendarAccountSummary, Conflict, MissedMeeting, PrepareCard, TimelineEntry } from "../../src/core/calendar-types";
import type { Activity } from "../../src/core/activity";
import { AfterMeetingHint } from "../../src/renderer/calendar/AfterMeetingHint";
import { ConflictList } from "../../src/renderer/calendar/ConflictList";
import { MissedCards } from "../../src/renderer/calendar/MissedCards";
import { NowCard, type NowEvent } from "../../src/renderer/calendar/NowCard";
import { PrepareCardView } from "../../src/renderer/calendar/PrepareCardView";
import { ReminderNotice } from "../../src/renderer/calendar/ReminderNotice";
import { SnoozeMenu } from "../../src/renderer/calendar/SnoozeMenu";
import { TzBanner } from "../../src/renderer/calendar/TzBanner";
import { AccountsSection } from "../../src/renderer/calendar/settings/AccountsSection";
import { RemindersSection, WorkHoursSection } from "../../src/renderer/calendar/settings/Sections";
import { DEFAULT_M3 } from "../../src/renderer/calendar/settings-model";
import { makeTc } from "../../src/renderer/calendar/i18n";
import { LangContext } from "../../src/renderer/i18n";
import { DateLabel } from "../../src/renderer/calendar/DateLabel";
import { TodayView, type TodayViewProps } from "../../src/renderer/today/TodayView";

const MIN = 60_000;
const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();
const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const noop = () => {};
const noopAsync = async () => true;

const missed = (p: Partial<MissedMeeting> = {}): MissedMeeting => ({ key: "m1", title: "Sprint planning", start: new Date(2026, 0, 5, 9, 0).getTime(), end: new Date(2026, 0, 5, 10, 0).getTime(), minutesAgo: 12, ongoing: true, joinable: true, ...p });
const nowEvent = (p: Partial<NowEvent> = {}): NowEvent => ({ key: "e1", title: "Họp tuần", start: NOW - 5 * MIN, end: NOW + 25 * MIN, color: "#4f8cff", sub: "Google Meet", joinable: true, ...p });
const reminder = (p: Partial<ActiveReminder> = {}): ActiveReminder => ({ key: "e1", stage: "imminent", offsetMin: 2, priority: 4, presence: "hold", sound: true, breaksQuiet: true, travelMin: 0, ...p });

describe("MissedCards", () => {
  it("câu theo Prompt 7.2: 'Bạn lỡ cuộc họp X lúc 09:00 (12 phút trước)' kèm nút Tham gia ngay khi còn diễn ra và có link", () => {
    const html = inLang("vi", h(MissedCards, { items: [missed()], onJoin: noop, onDismiss: noop }));
    expect(text(html)).toContain("Bạn lỡ cuộc họp Sprint planning lúc 09:00 (12 phút trước)");
    expect(html).toContain("Tham gia ngay");
    expect(html).toContain('aria-label="Bỏ qua: Sprint planning"');
  });
  it("họp đã kết thúc hoặc không có link: không có nút Tham gia ngay, vẫn có nút bỏ qua", () => {
    for (const p of [{ ongoing: false }, { joinable: false }]) {
      const html = inLang("vi", h(MissedCards, { items: [missed(p)], onJoin: noop, onDismiss: noop }));
      expect(html).not.toContain("Tham gia ngay");
      expect(html).toContain("Bỏ qua");
    }
  });
  it("tiếng Anh và danh sách rỗng", () => {
    expect(text(inLang("en", h(MissedCards, { items: [missed({ minutesAgo: 75 })], onJoin: noop, onDismiss: noop })))).toContain("You missed the meeting Sprint planning at 09:00 AM (1 h 15 min ago)");
    expect(inLang("vi", h(MissedCards, { items: [], onJoin: noop, onDismiss: noop }))).toBe("");
  });
  it("tiêu đề lạ được thoát ký tự (không chèn HTML)", () => {
    const html = inLang("vi", h(MissedCards, { items: [missed({ title: "<img src=x onerror=alert(1)>" })], onJoin: noop, onDismiss: noop }));
    expect(html).not.toContain("<img");
  });
});

describe("SnoozeMenu", () => {
  it("đóng: chỉ có nút Hoãn với aria-haspopup, chưa có menu", () => {
    const html = inLang("vi", h(SnoozeMenu, { onPick: noop }));
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="menu"');
  });
  it("mở: bốn mục 1, 5, 10 phút và 'Nhắc lại khi tôi rảnh'", () => {
    const html = inLang("vi", h(SnoozeMenu, { onPick: noop, defaultOpen: true }));
    expect(html).toContain('role="menu"');
    expect((html.match(/role="menuitem"/g) ?? []).length).toBe(4);
    for (const s of ["1 phút", "5 phút", "10 phút", "Nhắc lại khi tôi rảnh"]) expect(html).toContain(s);
    expect(html).toContain('aria-expanded="true"');
  });
});

describe("NowCard (M3)", () => {
  const base = { x: nowEvent(), now: NOW, reminding: true, onJoin: noop, onDismiss: noop };
  it("có nút Tham gia, Hoãn; 'Tôi không họp' và 'Bỏ qua' nằm trong menu \"…\" khi cha truyền onNotMeeting", () => {
    const html = inLang("vi", h(NowCard, { ...base, reminder: reminder(), onSnooze: noop, onNotMeeting: noop }));
    expect(html).toContain("Tham gia");
    expect(html).toContain("Hoãn");
    expect(html).toContain('aria-label="Thêm hành động"');
    expect(html).not.toContain("Tôi không họp");
    const open = inLang("vi", h(NowCard, { ...base, reminder: reminder(), onSnooze: noop, onNotMeeting: noop, moreOpen: true }));
    expect(open).toContain("Tôi không họp");
    expect(open).toContain("Bỏ qua");
    expect((open.match(/role="menuitem"/g) ?? []).length).toBe(2);
  });
  it("không đoán họp thì không có 'Tôi không họp'", () => {
    const html = inLang("vi", h(NowCard, { ...base, reminder: reminder(), onSnooze: noop }));
    expect(html).not.toContain("Tôi không họp");
    expect(inLang("vi", h(NowCard, { ...base, reminder: reminder(), onSnooze: noop, moreOpen: true }))).not.toContain("Tôi không họp");
  });
  it("hiện giai đoạn nhắc, trạng thái giữ và vượt chế độ yên lặng bằng chữ", () => {
    const html = text(inLang("vi", h(NowCard, { ...base, x: nowEvent({ start: NOW + 2 * MIN, end: NOW + 32 * MIN }), reminder: reminder({ travelMin: 15 }), onSnooze: noop })));
    expect(html).toContain("Sắp bắt đầu");
    expect(html).toContain("Giữ tới khi bạn xử lý");
    expect(html).toContain("Vượt chế độ yên lặng");
    expect(html).toContain("gồm 15 phút di chuyển");
  });
  it("hiện cảnh báo trùng giờ với tên sự kiện kia", () => {
    const html = text(inLang("vi", h(NowCard, { ...base, conflicts: ["Họp B"] })));
    expect(html).toContain("Trùng giờ với Họp B");
  });
  it("vẫn dựng được như cũ khi không có dữ liệu M3 (state bản cũ)", () => {
    const html = inLang("en", h(NowCard, base));
    expect(html).toContain("Join");
    expect(html).not.toContain("Snooze");
  });
});

describe("ReminderNotice", () => {
  const a: Activity = { moduleId: "calendar", key: "remind:e1", priority: 4, persistent: true, createdAt: NOW, summary: { icon: "calendar", text: "Họp tuần", sub: "Google Meet", countdownTo: NOW + 2 * MIN, tone: "warn" }, data: { key: "e1", join: true } };
  it("có Tham gia, Hoãn và Bỏ qua bấm được ngay trên notice", () => {
    const html = inLang("vi", h(ReminderNotice, { a, now: NOW, onOpen: noop }));
    expect(html).toContain("Tham gia");
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-label="Bỏ qua"');
  });
  it("hoạt động không phải nhắc họp thì không có nút nào của lịch", () => {
    const other: Activity = { ...a, key: "other", data: undefined };
    const html = inLang("vi", h(ReminderNotice, { a: other, now: NOW, onOpen: noop }));
    expect(html).not.toContain("Hoãn");
  });
});

describe("TzBanner, ConflictList, PrepareCardView", () => {
  it("banner múi giờ nêu múi cũ → mới và có nút bỏ qua", () => {
    const html = inLang("vi", h(TzBanner, { change: { from: "Asia/Ho_Chi_Minh", to: "Europe/Paris", at: NOW }, onDismiss: noop }));
    expect(text(html)).toContain("Múi giờ đã đổi");
    expect(text(html)).toContain("Asia/Ho_Chi_Minh → Europe/Paris");
    expect(html).toContain('role="status"');
    expect(html).toContain("Đã hiểu");
  });
  it("xung đột liệt kê hai sự kiện và khoảng giờ trùng; rỗng thì không dựng", () => {
    const lines = [{ id: "a|b", aTitle: "Họp A", bTitle: "Họp B", start: NOW + 5 * MIN, end: NOW + 20 * MIN }];
    const html = text(inLang("vi", h(ConflictList, { lines })));
    expect(html).toContain("Họp A");
    expect(html).toContain("Họp B");
    expect(html).toContain("10:05");
    expect(inLang("vi", h(ConflictList, { lines: [] }))).toBe("");
  });
  const card: PrepareCard = {
    key: "e1", title: "Họp tuần", start: NOW + 5 * MIN, attendees: 8,
    links: [{ label: "Kế hoạch Q1", url: "https://docs.example.com/d/abc123?token=SECRETTOKEN" }, { label: "bẫy", url: "javascript:alert(1)" }],
    inboxHints: [{ senderName: "Lan", unread: 3 }],
  };
  it("thẻ Chuẩn bị: số người, tài liệu (chỉ nhãn + tên miền), gợi ý Hộp thư", () => {
    const html = inLang("vi", h(PrepareCardView, { card, onOpenLink: noop, onDismiss: noop }));
    const t = text(html);
    expect(t).toContain("8 người tham dự");
    expect(t).toContain("Kế hoạch Q1");
    expect(t).toContain("docs.example.com");
    expect(t).toContain("Lan");
    expect(t).toContain("3 tin chưa đọc");
  });
  it("KHÔNG lộ link bản rõ (đường dẫn, token) trong HTML, kể cả title/aria; bỏ link không phải https", () => {
    const html = inLang("vi", h(PrepareCardView, { card, onOpenLink: noop, onDismiss: noop }));
    expect(html).not.toContain("SECRETTOKEN");
    expect(html).not.toContain("abc123");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("bẫy");
    expect(html).not.toContain("href=");
  });
  it("không có người/tài liệu/gợi ý: chỉ dựng phần có dữ liệu", () => {
    const html = text(inLang("vi", h(PrepareCardView, { card: { ...card, attendees: 0, links: [], inboxHints: [] }, onOpenLink: noop, onDismiss: noop })));
    expect(html).not.toContain("tham dự");
    expect(html).not.toContain("Tài liệu");
    expect(html).not.toContain("Hộp thư");
  });
});

describe("AfterMeetingHint", () => {
  it("gợi ý 'Ghi chú nhanh' và 'Tạo việc' sau họp, có nút bỏ qua", () => {
    const html = inLang("vi", h(AfterMeetingHint, { title: "Sprint planning", onSaveNote: noopAsync, onCreateTask: noopAsync, onDismiss: noop }));
    expect(text(html)).toContain("Sprint planning vừa kết thúc");
    expect(html).toContain("Ghi chú nhanh");
    expect(html).toContain("Tạo việc");
    expect(html).toContain('aria-label="Bỏ qua"');
  });
  it("mở ô ghi chú: có ô nhập có nhãn và nút Lưu", () => {
    const html = inLang("vi", h(AfterMeetingHint, { title: "X", onSaveNote: noopAsync, onCreateTask: noopAsync, onDismiss: noop, defaultComposing: true }));
    expect(html).toContain("<textarea");
    expect(html).toContain('aria-label="Ghi chú cuộc họp"');
    expect(html).toContain("Lưu");
  });
});

describe("DateLabel", () => {
  it("tách thứ và ngày để hàng đầu chật chỉ bỏ phần thứ, tooltip vẫn đủ", () => {
    const ms = new Date(2026, 11, 23, 9).getTime();
    for (const [lang, day] of [["vi", "23/12"], ["en", "12/23"]] as const) {
      const html = inLang(lang, h(DateLabel, { ms, lang }));
      expect(html).toMatch(new RegExp(`class="cal-wd">[^<]+, </span><span>${day}</span>`));
      expect(html).toMatch(new RegExp(`title="[^"]+, ${day}"`));
    }
  });
});

describe("TodayView", () => {
  const ev = (p: Partial<Extract<TimelineEntry, { type: "event" }>> & { key: string }): TimelineEntry => ({ type: "event", at: NOW + 60 * MIN, end: NOW + 90 * MIN, title: p.key, allDay: false, color: "#4f8cff", join: false, conflict: false, tentative: false, response: "accepted", ...p });
  const state = (p: Partial<CalendarState> = {}): CalendarState => ({ calendars: [{ id: "c", name: "Việc", color: "#4f8cff", enabled: true, masked: "https://calendar.example.com/••••", status: "ok", stale: false, lastOk: NOW, count: 1 }], items: [], reminders: [], inMeeting: false, loading: false, encryption: true, running: true, now: NOW, ...p });
  const actions = { join: noopAsync, snooze: noopAsync, notMeeting: noopAsync, dismiss: noopAsync, dismissMissed: noopAsync, dismissTz: noopAsync, completeTask: noopAsync, openLink: noopAsync, saveMeetingNote: noopAsync, createTask: noopAsync, connect: async () => ({ ok: false as const, error: "x" }), disconnect: noopAsync, toggleCalendar: noopAsync };
  const props = (p: Partial<TodayViewProps> = {}): TodayViewProps => ({
    now: NOW, status: "ready", entries: [], state: state(), missed: [], conflicts: [], tz: null, prepare: null, moduleOff: false, prepareEnabled: true, afterHints: true,
    actions, onRetry: noop, onRefresh: noop, onOpenSettings: noop, ...p,
  });
  const view = (p: Partial<TodayViewProps> = {}, lang: "vi" | "en" = "vi") => inLang(lang, h(TodayView, props(p)));

  it("trạng thái đang tải: khung chờ có aria-busy", () => {
    const html = view({ status: "loading", state: null });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Đang tải");
  });
  it("trạng thái lỗi: thông báo và nút Thử lại", () => {
    const html = view({ status: "error", state: null });
    expect(text(html)).toContain("Không tải được lịch hôm nay");
    expect(html).toContain("Thử lại");
  });
  it("trạng thái trống: lời nhắn rõ ràng, không dựng dòng thời gian", () => {
    const html = view();
    expect(text(html)).toContain("Hôm nay chưa có gì");
    expect(html).not.toContain("today-tl");
  });
  it("chưa có lịch/tài khoản nào: dẫn tới Cài đặt", () => {
    const html = view({ state: state({ calendars: [] }) });
    expect(html).toContain("Thêm lịch");
  });
  it("offline: ghi rõ đang dùng dữ liệu đã lưu kèm giờ cập nhật; tài khoản cần đăng nhập lại có nút", () => {
    const acc = (status: "offline-cache" | "needs-auth"): CalendarAccountSummary => ({ id: status, provider: "google", label: "me@example.com", status, scopes: ["read"], calendars: [], lastSyncAt: new Date(2026, 0, 5, 9, 30).getTime() });
    const html = text(view({ state: state({ accounts: [acc("offline-cache"), acc("needs-auth")] }), entries: [ev({ key: "a" })] }));
    expect(html).toContain("Đang offline");
    expect(html).toContain("dữ liệu đã lưu");
    expect(html).toContain("me@example.com cần đăng nhập lại");
  });
  it("module tắt: nói rõ không có nhắc họp", () => {
    expect(text(view({ moduleOff: true }))).toContain("Module Lịch đang tắt");
  });
  it("dòng thời gian: sự kiện có nút Tham gia, trùng giờ có nhãn chữ, việc có hộp tích đúng aria", () => {
    const entries: TimelineEntry[] = [
      ev({ key: "a", title: "Họp A", join: true, conflict: true }),
      { type: "task", id: "t1", accountId: "acc", at: null, title: "Gửi báo cáo", done: false, list: "Công việc" },
      { type: "task", id: "t2", accountId: "acc", at: NOW + 2 * 3600_000, title: "Đã làm xong", done: true, list: "Công việc" },
      { type: "reminder", key: "r", at: NOW + 3 * 3600_000, title: "Nhắc uống nước", stage: "early" },
    ];
    const html = view({ entries });
    const t = text(html);
    expect(t).toContain("Họp A");
    expect(t).toContain("Trùng giờ");
    expect(html).toContain('aria-label="Tham gia: Họp A"');
    expect(html).toMatch(/role="checkbox"[^>]*aria-checked="false"[^>]*aria-label="Hoàn thành: Gửi báo cáo"|aria-label="Hoàn thành: Gửi báo cáo"[^>]*role="checkbox"/);
    expect(html).toContain('aria-checked="true"');
    expect(t).toContain("Nhắc uống nước");
  });
  it("hiện thẻ 'Bạn lỡ' và banner múi giờ khi có", () => {
    const html = text(view({ missed: [missed()], tz: { from: "A/B", to: "C/D", at: NOW } }));
    expect(html).toContain("Bạn lỡ cuộc họp Sprint planning");
    expect(html).toContain("Múi giờ đã đổi");
  });
  it("thẻ nổi bật cho buổi đang diễn ra, kèm cảnh báo xung đột liên quan", () => {
    const items = [{ key: "a", title: "Họp A" }, { key: "b", title: "Họp B" }] as CalendarState["items"];
    const cs: Conflict[] = [{ a: "a", b: "b", overlapStart: NOW, overlapEnd: NOW + 10 * MIN }];
    const raw = view({ entries: [ev({ key: "a", title: "Họp A", at: NOW - 5 * MIN, end: NOW + 25 * MIN, join: true, conflict: true })], state: state({ items, meetingKey: "a", meetingCertainty: "certain" }), conflicts: cs });
    const html = text(raw);
    expect(html).toContain("Đang diễn ra");
    expect(html).toContain("Họp A trùng giờ với Họp B");
    expect(raw).toContain('aria-label="Thêm hành động"');   // "Tôi không họp" nằm trong menu "…"
  });
  it("thẻ Chuẩn bị chỉ hiện khi bật tùy chọn", () => {
    const card: PrepareCard = { key: "a", title: "Họp A", start: NOW + 3 * MIN, attendees: 4, links: [], inboxHints: [] };
    const entries = [ev({ key: "a", title: "Họp A", at: NOW + 3 * MIN, end: NOW + 33 * MIN })];
    expect(text(view({ entries, prepare: card }))).toContain("4 người tham dự");
    expect(text(view({ entries, prepare: card, prepareEnabled: false }))).not.toContain("4 người tham dự");
  });
  it("tiếng Anh", () => {
    const html = text(view({ status: "error", state: null }, "en"));
    expect(html).toContain("Couldn't load today's schedule");
  });
});

describe("Cài đặt Lịch (M3)", () => {
  const tc = makeTc("vi");
  const acc = (p: Partial<CalendarAccountSummary> = {}): CalendarAccountSummary => ({
    id: "g1", provider: "google", label: "me@example.com", status: "ok", scopes: ["read"], lastSyncAt: new Date(2026, 0, 5, 9, 30).getTime(),
    calendars: [{ id: "c1", name: "Công việc", color: "#4f8cff", enabled: true }, { id: "c2", name: "Cá nhân", color: "#ff6b6b", enabled: false }], ...p,
  });
  const accProps = (p: Record<string, unknown> = {}) => ({ t: tc, accounts: [acc()], loaded: true, m3: DEFAULT_M3, onSaveCreds: noop, onConnect: async () => ({ ok: false as const, error: "x" }), onDisconnect: noopAsync, onToggle: noopAsync, ...p });
  it("tài khoản: nhãn, trạng thái chữ, quyền mặc định CHỈ ĐỌC, nút thu hồi, từng lịch có công tắc", () => {
    const html = renderToStaticMarkup(h(AccountsSection, accProps() as never));
    const t = text(html);
    expect(t).toContain("me@example.com");
    expect(t).toContain("Đã kết nối");
    expect(t).toContain("Chỉ đọc");
    expect(t).toContain("Thu hồi");
    expect(t).toContain("Công việc");
    expect((html.match(/role="switch"/g) ?? []).length).toBe(2);
  });
  it("trạng thái needs-auth / offline-cache có nhãn riêng", () => {
    const t = text(renderToStaticMarkup(h(AccountsSection, accProps({ accounts: [acc({ id: "a", status: "needs-auth" }), acc({ id: "b", status: "offline-cache" })] }) as never)));
    expect(t).toContain("Cần đăng nhập lại");
    expect(t).toContain("Đang dùng dữ liệu đã lưu");
  });
  it("biểu mẫu kết nối: Client ID/secret của chính người dùng, KHÔNG điền sẵn, secret là ô mật khẩu; có hướng dẫn tạo và ghi chú chỉ đọc", () => {
    const html = renderToStaticMarkup(h(AccountsSection, accProps({ accounts: [] }) as never));
    const t = text(html);
    expect(t).toContain("Chưa kết nối tài khoản nào");
    expect(t).toContain("Client ID");
    expect(t).toContain("Client secret");
    expect(t).toContain("Google Cloud Console");
    expect(t).toContain("chỉ xin quyền đọc");
    expect(html).toMatch(/type="password"[^>]*aria-label="Google Client secret"|aria-label="Google Client secret"[^>]*type="password"/);
    expect(html).not.toMatch(/apps\.googleusercontent\.com"/);
  });
  it("client secret đã lưu không bao giờ xuất hiện trong HTML (chỉ ghi 'đã lưu')", () => {
    const html = renderToStaticMarkup(h(AccountsSection, accProps({ accounts: [], m3: { ...DEFAULT_M3, googleClientSecret: "S3CRET-VALUE", googleClientId: "abc.apps.googleusercontent.com" } }) as never));
    expect(html).not.toContain("S3CRET-VALUE");
    expect(text(html)).toContain("Đã lưu");
  });
  it("mốc nhắc hiện từng mốc bằng chữ có nhãn xóa; có công tắc tôn trọng VALARM, leo thang, họp vượt hồ sơ", () => {
    const html = renderToStaticMarkup(h(RemindersSection, { t: tc, value: DEFAULT_M3.reminders, onChange: noop }));
    const t = text(html);
    for (const s of ["10 phút trước", "2 phút trước", "Đúng giờ"]) expect(t).toContain(s);
    expect(html).toContain('aria-label="Xóa mốc 10 phút trước"');
    expect(t).toContain("Tôn trọng nhắc của sự kiện");
    expect(t).toContain("Leo thang");
    expect(t).toContain("Họp vượt mọi hồ sơ");
    expect(t).toContain("Thời gian di chuyển");
  });
  it("giờ làm việc: bảy nút ngày bắt đầu từ T2, ô giờ type=time có nhãn; báo lỗi khi khoảng giờ sai", () => {
    const html = renderToStaticMarkup(h(WorkHoursSection, { t: tc, value: DEFAULT_M3.workHours, onChange: noop }));
    expect((html.match(/role="checkbox"/g) ?? []).length).toBe(7);
    expect(html.indexOf("T2")).toBeLessThan(html.indexOf("CN"));
    expect((html.match(/type="time"/g) ?? []).length).toBe(2);
    const bad = renderToStaticMarkup(h(WorkHoursSection, { t: tc, value: { days: [], startMin: 600, endMin: 500 }, onChange: noop }));
    expect(bad).toContain('role="alert"');
  });
});
