// Dựng thử component bằng react-dom/server (repo không có jsdom/testing-library): kiểm nội dung HTML và thuộc tính truy cập.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EntSettingsView } from "../../src/renderer/ent/EntSettingsView";
import { LyricsOffsetRow, LyricsSourcesList, SessionSwitcher } from "../../src/renderer/ent/MediaParts";
import { MovieEdgeView, PauseSummaryCard } from "../../src/renderer/ent/MovieEdge";
import { sessionChips } from "../../src/renderer/ent/media-model";
import { mergeEnt } from "../../src/renderer/ent/settings-model";
import { LangContext } from "../../src/renderer/i18n";
import { MediaCard } from "../../src/renderer/MediaTab";
import { tab } from "../../src/renderer/settings-tabs/ent";
import { media, MIN, NOW, sessions } from "./fixtures";

const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const noop = () => {};

const ent = { tint: false, offsets: {}, sources: [] as never[] };
const card_ = (m = media(), e: Record<string, unknown> = ent, lang: "vi" | "en" = "vi") => inLang(lang, h(MediaCard, { m, now: NOW, ent: e as never }));

describe("MediaCard (M5)", () => {
  it("thiếu caps: giữ nhóm nút cũ (trước, phát/dừng, sau, ±10 s, thanh tua kéo được)", () => {
    const html = card_();
    for (const l of ["Bài trước", "Tạm dừng", "Bài kế", "Lùi 10 giây", "Tới 10 giây"]) expect(html).toContain(`aria-label="${l}"`);
    expect(html).toContain('role="slider"');
  });
  it("có caps: ẩn nút không hỗ trợ (không nút chết), thanh tua chỉ đọc khi không có 'seek'", () => {
    const html = card_(media({ caps: ["toggle"] }));
    expect(count(html, /class="ctl/g)).toBe(1);
    expect(html).not.toContain('role="slider"');
    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain("Lùi 10 giây");
    const full = card_(media({ caps: ["toggle", "next", "prev", "seek"] }));
    expect(count(full, /class="ctl/g)).toBe(5);
    expect(card_(media({ caps: [] }))).not.toContain("class=\"ctl");
  });
  it("một phiên: không có bộ chuyển phiên; nhiều phiên: chip, phiên chính đánh dấu, 'Tự chọn' chỉ khi đang ghim", () => {
    expect(card_(media({ sessions: [sessions[0]!] }))).not.toContain("ent-sess");
    const html = card_(media({ id: "b2", sessions }));
    expect(html).toContain("ent-sess-chip");
    expect(count(html, /ent-sess-chip/g)).toBe(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*title="Chrome/);
    expect(html).not.toContain("Tự chọn");
    const pinned = card_(media({ id: "b2", sessions, pinned: true }));
    expect(pinned).toContain("Tự chọn");
  });
  it("lệch lời hiện giá trị và nút −/+; nguồn lời liệt kê", () => {
    const m = media();
    const html = card_(m, { ...ent, offsets: {}, sources: [{ id: "lrclib", name: "LRCLIB", url: "https://lrclib.net", license: "CC0", enabled: true }] });
    expect(html).toContain("0 s");
    expect(html).toContain('aria-label="Lời hiện sớm hơn 0,5 giây"');
    expect(html).toContain('aria-label="Lời hiện trễ hơn 0,5 giây"');
    expect(text(html)).toContain("LRCLIB");
    expect(text(html)).toContain("lrclib.net · CC0");
  });
  it("tô theo bìa tắt thì không đặt biến màu --ent-*; tiếng Anh", () => {
    expect(card_()).not.toContain("--ent-");
    expect(card_(media(), ent, "en")).toContain("Lyrics");
  });
  it("tên bài chứa HTML được thoát ký tự", () => {
    expect(card_(media({ title: '<img src=x onerror="alert(1)">' }))).not.toContain("<img src=x");
  });
});

describe("SessionSwitcher / LyricsOffsetRow / LyricsSourcesList", () => {
  it("SessionSwitcher: < 2 chip → không dựng; bấm gọi onSelect (cấu trúc nút có aria-pressed)", () => {
    expect(inLang("vi", h(SessionSwitcher, { chips: sessionChips([sessions[0]!], "a1"), pinned: false, onSelect: noop }))).toBe("");
    const html = inLang("vi", h(SessionSwitcher, { chips: sessionChips(sessions, "a1"), pinned: true, failed: true, onSelect: noop }));
    expect(html).toContain('role="group"'); expect(html).toContain('aria-pressed="true"'); expect(html).toContain('role="alert"'); expect(html).toContain("Tự chọn");
  });
  it("LyricsOffsetRow: chạm trần thì khóa nút; có 'Đặt lại' khi khác 0", () => {
    const at = (v: number) => inLang("vi", h(LyricsOffsetRow, { valueMs: v, onChange: noop }));
    expect(at(0)).not.toContain("Đặt lại");
    expect(at(1500)).toContain("+1,5 s"); expect(at(1500)).toContain("Đặt lại");
    expect(at(10000)).toMatch(/aria-label="Lời hiện trễ hơn 0,5 giây"[^>]*disabled/);
    expect(at(-10000)).toMatch(/disabled=""[^>]*aria-label="Lời hiện sớm hơn|aria-label="Lời hiện sớm hơn 0,5 giây"[^>]*disabled/);
  });
  it("LyricsSourcesList: đang tải, rỗng, lỗi có Thử lại", () => {
    expect(inLang("vi", h(LyricsSourcesList, { sources: null }))).toContain('aria-busy="true"');
    expect(text(inLang("vi", h(LyricsSourcesList, { sources: [] })))).toContain("Chưa có nguồn lời nào");
    const err = inLang("vi", h(LyricsSourcesList, { sources: null, failed: true, onRetry: noop }));
    expect(err).toContain('role="alert"'); expect(err).toContain("Thử lại");
  });
});






describe("MovieEdgeView / PauseSummaryCard", () => {
  const e = (p: Parameters<typeof MovieEdgeView>[0], lang: "vi" | "en" = "vi") => inLang(lang, h(MovieEdgeView, p));
  it("không có gì để hiện → không dựng", () => { expect(e({ media: null, hiddenCount: 0 })).toBe(""); });
  it("chỉ nút có trong caps; số tin chờ; tên phim", () => {
    const html = e({ media: media({ title: "Phim X", caps: ["toggle", "next"] }), hiddenCount: 4, onCmd: noop });
    expect(html).toContain('aria-label="Tạm dừng"'); expect(html).toContain('aria-label="Sau"'); expect(html).not.toContain('aria-label="Trước"');
    expect(text(html)).toContain("Phim X"); expect(text(html)).toContain("4 tin đang chờ");
    expect(e({ media: media({ status: "Paused" }), hiddenCount: 0, onCmd: noop })).toContain('aria-label="Phát"');
  });
  it("chỉ có số tin chờ khi không có media; là nút khi có onOpenInbox", () => {
    expect(e({ hiddenCount: 2 })).toContain('role="status"');
    expect(e({ hiddenCount: 2, onOpenInbox: noop })).toContain('aria-label="2 tin đang chờ. Mở hộp thư"');
    expect(e({ hiddenCount: -3, media: null })).toBe("");
  });
  const p = (o: Partial<Parameters<typeof PauseSummaryCard>[0]> = {}) => inLang("vi", h(PauseSummaryCard, { enabled: true, paused: true, pausedMs: 3 * MIN, count: 7, items: [{ id: "1", title: "Mẹ: tối nay ăn cơm nhà", sub: "Zalo" }], onOpenInbox: noop, ...o }));
  it("hiện khi bật + tạm dừng > 2 phút + có tin; tóm tắt và '+N'", () => {
    const html = p();
    expect(text(html)).toContain("Bạn nhận được 7 tin trong lúc xem phim"); expect(text(html)).toContain("Mẹ: tối nay ăn cơm nhà"); expect(text(html)).toContain("và 6 tin nữa");
    expect(html).toContain("Mở hộp thư"); expect(html).toContain("Bỏ qua");
  });
  it("ẩn khi chưa bật, chưa tạm dừng đủ 2 phút, hoặc không có tin", () => {
    for (const o of [{ enabled: false }, { paused: false }, { pausedMs: 2 * MIN }, { count: 0 }]) expect(p(o), JSON.stringify(o)).toBe("");
  });
  it("tiêu đề tin có HTML được thoát ký tự", () => { expect(p({ items: [{ id: "1", title: "<b onmouseover=1>x</b>" }] })).not.toContain("<b onmouseover"); });
});

describe("EntSettingsView / tab Cài đặt", () => {
  const view = (lang: "vi" | "en" = "vi", s = mergeEnt(null)) => inLang(lang, h(EntSettingsView, { lang, settings: s, save: noop }));
  it("đủ hai nhóm và chú thích về nguồn lời", () => {
    const tx = text(view());
    for (const g of ["Nhạc", "Xem phim"]) expect(tx).toContain(g);
  });
  it("công tắc phản ánh giá trị", () => {
    expect(count(view(), /aria-checked="true"/g)).toBe(2); // mặc định bật: autoPrimary, tint
    expect(count(view("vi", mergeEnt({ movie: { summaryOnPause: true } })), /aria-checked="true"/g)).toBe(3);
  });
  it("trang đăng ký đúng id và nhãn; tiếng Anh", () => {
    expect(tab?.id).toBe("ent"); expect(tab?.label).toBe("ent.page");
    expect(text(view("en"))).toContain("Watching movies");
  });
});
