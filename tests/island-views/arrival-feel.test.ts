// FB-05/06/08/09: nhấn thấy ngay, vòng quay còn chạy khi rút sạc, chuyển động "vừa tới" đúng một lần cho mỗi giá trị mới.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import type { SessionView } from "../../src/core/types";
import { clearAppIcons } from "../../src/renderer/AppIcon";
import { isSeen, markSeen, noteCount, resetArrivals } from "../../src/renderer/arrival";
import { arrivalKey, GenericNotice } from "../../src/renderer/Notice";

afterEach(() => { resetArrivals(); clearAppIcons(); });

const css = (f: string) => readFileSync(join(__dirname, "..", "..", "src/renderer", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\r/g, "");
const activity = (data?: unknown): Activity => ({ moduleId: "notifications", key: "latest", priority: 2, persistent: false, createdAt: 7, summary: { icon: "bell", text: "A" }, ...(data ? { data } : {}) });
const notice = (a: Activity) => renderToStaticMarkup(h(GenericNotice, { a, now: 1, onOpen: () => {} }));

describe("vừa tới: chỉ khi giá trị mới", () => {
  it("thẻ thông báo mang is-new lần đầu; đã hiện rồi thì dựng lại không nảy nữa", () => {
    const a = activity();
    expect(notice(a)).toMatch(/class="notice[^"]* is-new"/);
    markSeen(arrivalKey(a));
    expect(notice(a)).not.toContain("is-new");
    expect(notice({ ...a, createdAt: 8 })).toContain("is-new");
  });
  it("chuông mang data-ic để CSS lắc đúng hình chuông", () => {
    expect(notice(activity())).toContain('data-ic="bell"');
  });
  it("trí nhớ có trần: khóa cũ nhất bị bỏ", () => {
    for (let i = 0; i < 201; i++) markSeen(`k${i}`);
    expect(isSeen("k0")).toBe(false);
    expect(isSeen("k200")).toBe(true);
  });
  it("số đếm: lần đầu và lúc giảm không tính, chỉ lúc tăng", () => {
    expect([noteCount("d", 2), noteCount("d", 2), noteCount("d", 3), noteCount("d", 0), noteCount("d", 1)]).toEqual([false, false, true, false, true]);
  });
});

describe("Chép mã", () => {
  it("chừa sẵn bề rộng của nhãn ban đầu", () => {
    const html = notice(activity({ id: "w1", hasCode: true }));
    expect(html).toContain('<span class="cc-lbl" data-idle="Chép mã"><span aria-live="polite">Chép mã</span></span>');
    expect(css("island.css")).toContain(".cc-lbl::after { content: attr(data-idle); visibility: hidden; }");
  });
});

describe("CSS phản hồi", () => {
  const island = css("island.css");
  it("có nền nhấn chung cho mọi thứ bấm được và cho thẻ thông báo", () => {
    expect(island).toMatch(/:where\(\.stage\) :where\(button, \[role="button"\], \[role="option"\][^{]*:active[^{]*\{ opacity: \.7; \}/);
    expect(island).toContain(".content .notice:active:not(:has(button:active, input:active, .qform:active)) > .notice-row { opacity: .7; }");
  });
  it("chỉ rút sạc: vòng quay và ba chấm vẫn chạy; pin yếu và giảm chuyển động thì không", () => {
    for (const [file, sel] of [["island.css", ".ai-spin"], ["island.css", ".island .dots i"], ["styles/peeks.css", ".fx-spin"]] as const) {
      expect(css(file)).toContain(`.stage.eco:not(.eco-hard):not(.rm) ${sel} { animation-iteration-count: infinite !important;`);
    }
  });
  it("mọi hoạt ảnh vừa-tới đều đứng ngoài giảm chuyển động và tiết kiệm mạnh, không lặp", () => {
    const rules = [island, css("styles/app-icon.css")].join("\n").split("\n").filter((l) => /animation: (ic-arrive|ic-ring|pop \.3s)/.test(l));
    expect(rules.length).toBe(5);
    for (const l of rules) {
      expect(l).toContain(".stage:not(.rm):not(.eco-hard) ");
      expect(l).not.toContain("infinite");
    }
  });
});
