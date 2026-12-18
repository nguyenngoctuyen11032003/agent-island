// Dựng tĩnh bằng react-dom/server (repo không có jsdom): kiểm cấu trúc, thuộc tính truy cập, chế độ giảm chuyển động.
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Activity } from "../../src/core/activity";
import { viewSize } from "../../src/core/island-view";
import { ISLAND_VIEWS, type IslandView } from "../../src/core/m7-types";
import { LangContext, type Lang } from "../../src/renderer/i18n";
import { BubblePair, IslandFrame, SecondaryChip, ViewSwitch, bubblePress } from "../../src/renderer/island";

const act = (moduleId: string, text: string, over: Partial<Activity["summary"]> = {}): Activity => ({
  moduleId, key: moduleId, priority: 1, persistent: true, createdAt: 1, summary: { icon: moduleId === "media" ? "music" : "agent", text, ...over },
});
const inLang = (lang: Lang, el: ReactElement) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const media = act("media", "Nơi này có anh", { tone: "run" });
const timer = act("timer", "12:30", { tone: "wait" });

describe("IslandFrame (render tĩnh)", () => {
  it("mỗi trạng thái có khung đúng cỡ đích, nền đặc, lớp nội dung bù tỉ lệ", () => {
    for (const view of ISLAND_VIEWS) {
      const size = viewSize(view, { contentH: 200 });
      const html = renderToStaticMarkup(h(IslandFrame, { view, size, reduced: false }, h("p", null, "nội dung")));
      expect(html).toContain(`data-view="${view}"`);
      expect(html).toMatch(new RegExp(`width:${size.w}(px)?[;"]`));
      expect(html).toMatch(new RegExp(`height:${size.h}(px)?[;"]`));
      expect(html).toContain("iv-clip");
      expect(html).toContain("iv-bg");
      expect(html).toContain("iv-comp");
      // Tất cả đổi cỡ qua transform: không có transition/animation của width/height trong style nội tuyến.
      expect(html).not.toMatch(/transition:[^"]*(width|height|box-shadow|filter)/);
      expect(html).not.toContain("filter");
      if (view === "hidden") { expect(html).toContain('aria-hidden="true"'); expect(html).not.toContain("nội dung"); }
      else expect(html).toContain("nội dung");
    }
  });
  it("trạng thái ban đầu không scale (1) và bo góc đúng r; bong bóng tắt nền đặc", () => {
    const pill = renderToStaticMarkup(h(IslandFrame, { view: "pill", size: viewSize("pill"), reduced: false }));
    expect(pill).toContain("border-radius:18px / 18px");
    expect(pill).toContain('data-solid="on"');
    const b = renderToStaticMarkup(h(IslandFrame, { view: "bubbles", size: viewSize("bubbles"), reduced: false }));
    expect(b).toContain('data-solid="off"');
    const flat = renderToStaticMarkup(h(IslandFrame, { view: "expanded", size: viewSize("expanded"), flatTop: true, reduced: false }));
    expect(flat).toContain("border-radius:0px 0px 32px 32px / 0px 0px 32px 32px");
  });
  it("clipClassName gắn lên cửa sổ nền (không phải khung), kể cả ở bong bóng", () => {
    const pill = renderToStaticMarkup(h(IslandFrame, { view: "pill", size: viewSize("pill"), reduced: false, clipClassName: "island pill" }));
    expect(pill).toContain('class="iv-clip island pill"');
    expect(pill).toMatch(/class="iv-frame"/);
    const b = renderToStaticMarkup(h(IslandFrame, { view: "bubbles", size: viewSize("bubbles"), reduced: false, clipClassName: "island pill" }));
    expect(b).toContain('class="iv-clip island pill"');
  });
  it("giảm chuyển động: thuộc tính data-motion=reduced; mặc định full", () => {
    const size = viewSize("pill");
    expect(renderToStaticMarkup(h(IslandFrame, { view: "pill", size, reduced: true }))).toContain('data-motion="reduced"');
    expect(renderToStaticMarkup(h(IslandFrame, { view: "pill", size, reduced: false }))).toContain('data-motion="full"');
  });
  it("Ẩn giữ cỡ cuối để mờ đúng chỗ (render đầu tiên: dùng cỡ truyền vào)", () => {
    const html = renderToStaticMarkup(h(IslandFrame, { view: "hidden", size: viewSize("hidden"), reduced: false }));
    expect(html).toContain('data-view="hidden"');
  });
  it("chuyển tiếp các prop onClick/aria-label xuống khung", () => {
    const html = renderToStaticMarkup(h(IslandFrame, { view: "pill", size: viewSize("pill"), reduced: false, "aria-label": "Island", className: "extra" }));
    expect(html).toContain('aria-label="Island"');
    expect(html).toContain("iv-frame extra");
  });
});

describe("ViewSwitch", () => {
  it("bọc nội dung theo khóa, không để filter khi không bật blur", () => {
    const html = renderToStaticMarkup(h(ViewSwitch, { viewKey: "pill", reduced: false }, h("span", null, "x")));
    expect(html).toContain('data-view-key="pill"');
    expect(html).toContain("iv-switch");
    expect(html).not.toContain("blur");
  });
  it("bật blur mới có filter (chỉ trong lúc chuyển, vi mô 4 px)", () => {
    const html = renderToStaticMarkup(h(ViewSwitch, { viewKey: "pill", reduced: false, blur: true }, h("span", null, "x")));
    expect(html).toContain("blur(0px)");
  });
});

describe("BubblePair", () => {
  it("hai nút thật, mỗi nút một hoạt động, đều có aria-label (vi/en)", () => {
    const vi_ = inLang("vi", h(BubblePair, { primary: media, secondary: timer, reduced: false }));
    expect((vi_.match(/<button/g) ?? []).length).toBe(2);
    expect(vi_).toContain('role="group"');
    expect(vi_).toContain('aria-label="Hai hoạt động đang diễn ra"');
    expect(vi_).toContain('aria-label="Mở Nơi này có anh"');
    expect(vi_).toContain('aria-label="Đưa 12:30 lên làm hoạt động chính"');
    const en = inLang("en", h(BubblePair, { primary: media, secondary: timer, reduced: false }));
    expect(en).toContain('aria-label="Open Nơi này có anh"');
    expect(en).toContain('aria-label="Make 12:30 the main activity"');
    // Mọi <button> có aria-label.
    for (const m of vi_.matchAll(/<button\b[^>]*>/g)) expect(m[0]).toContain("aria-label=");
  });
  it("bong bóng chính có chữ, bong bóng phụ chỉ icon; sắc thái đi kèm icon", () => {
    const html = inLang("vi", h(BubblePair, { primary: media, secondary: timer, reduced: false }));
    expect(html).toContain("is-primary");
    expect(html).toContain("is-secondary");
    expect(html).toContain("iv-tone-run");
    expect(html).toContain("iv-tone-wait");
    expect(html.match(/iv-bubble-text/g)?.length).toBe(1);
    expect(html.match(/<svg/g)?.length).toBe(2);
  });
  it("renderBubble tùy biến và giảm chuyển động (không scale ban đầu)", () => {
    const html = inLang("vi", h(BubblePair, { primary: media, secondary: timer, reduced: true, renderBubble: (a) => h("i", { className: "custom" }, a.moduleId) }));
    expect(html).toContain('class="custom"');
    expect(html).toContain("opacity:0");
    expect(html).not.toContain("scale(0.6)");
  });
  it("bấm: chính → onActivate, phụ → onSwap; thiếu handler thì không làm gì", () => {
    const onActivate = vi.fn(), onSwap = vi.fn();
    expect(bubblePress("primary", media, { onActivate, onSwap })).toBe("activate");
    expect(onActivate).toHaveBeenCalledWith(media, "primary");
    expect(onSwap).not.toHaveBeenCalled();
    expect(bubblePress("secondary", timer, { onActivate, onSwap })).toBe("swap");
    expect(onSwap).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(bubblePress("primary", media, {})).toBe("none");
    expect(bubblePress("secondary", timer, {})).toBe("none");
  });
});

describe("SecondaryChip", () => {
  it("là nút thật có aria-label và tooltip; compact chỉ icon vẫn có nhãn", () => {
    const full = inLang("vi", h(SecondaryChip, { activity: timer }));
    expect(full).toContain("<button");
    expect(full).toContain('aria-label="Mở 12:30"');
    expect(full).toContain('title="Mở 12:30"');
    expect(full).toContain("iv-chip-text");
    const compact = inLang("en", h(SecondaryChip, { activity: timer, compact: true }));
    expect(compact).not.toContain("iv-chip-text");
    expect(compact).toContain('aria-label="Open 12:30"');
  });
  it("hiện +N và đọc được số hoạt động còn lại; chỉ có đếm thì vẫn là nút có nhãn", () => {
    const withCount = inLang("vi", h(SecondaryChip, { activity: timer, count: 3 }));
    expect(withCount).toContain("+3");
    expect(withCount).toContain("Còn 3 hoạt động khác");
    const only = inLang("en", h(SecondaryChip, { count: 2 }));
    expect(only).toContain('aria-label="2 more activities"');
    expect(inLang("vi", h(SecondaryChip, {}))).toBe("");
  });
  it("sắc thái lạ rơi về info", () => {
    expect(inLang("vi", h(SecondaryChip, { activity: act("x", "y", { tone: "weird" as never }) }))).toContain("iv-tone-info");
  });
});

describe("mọi trạng thái đều dựng được và không văng lỗi", () => {
  it("ghép chooseView-like: view × nội dung", () => {
    for (const view of ISLAND_VIEWS as readonly IslandView[]) {
      const body = view === "bubbles" ? h(BubblePair, { primary: media, secondary: timer, reduced: false }) : h(SecondaryChip, { activity: timer });
      expect(() => renderToStaticMarkup(h(LangContext.Provider, { value: "vi" }, h(IslandFrame, { view, size: viewSize(view, { contentH: 180 }), reduced: false }, body)))).not.toThrow();
    }
  });
});
