import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Onboarding } from "../../src/renderer/Onboarding";
import type { StepCtx } from "../../src/renderer/onboarding/ctx";
import { tr } from "../../src/renderer/onboarding/i18n";
import { initialState, reduce, replay, type OnbAction } from "../../src/renderer/onboarding/model";
import type { OnbApi } from "../../src/renderer/onboarding/onbApi";
import { StepConnect } from "../../src/renderer/onboarding/StepConnect";
import { StepFeel } from "../../src/renderer/onboarding/StepFeel";
import { StepRole } from "../../src/renderer/onboarding/StepRole";
import { StepTry } from "../../src/renderer/onboarding/StepTry";
import { StepWelcome } from "../../src/renderer/onboarding/StepWelcome";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";

const never = () => new Promise<never>(() => undefined);
const api: OnbApi = {
  presets: never, applyPreset: never, checkNotifAccess: never, openWindowsNotifSettings: never, tryNotification: never, tryMeeting: never, tryMusic: never, tryClaudeHook: never,
  installClaudeHook: never, codexStatus: never, installCodexHook: never, testCodex: never, setSettings: never,
};
const D = { settings: { language: "vi" as const, hotkey: "Ctrl+Alt+I", modules: {}, features: {}, onboarded: true }, hooks: { installed: false } };

function ctxFor(actions: OnbAction[] = [], lang: "vi" | "en" = "vi"): StepCtx {
  const state = actions.reduce(reduce, initialState({ lang }));
  return {
    lang, t: (k, v) => tr(lang, k, v), state, dispatch: () => undefined, api,
    view: { language: lang, hotkey: "Ctrl+Alt+I", display: "primary", notifOn: false, claudeHookInstalled: false, ui: DEFAULT_UI_SETTINGS },
    save: () => Promise.resolve(), reload: () => undefined,
  };
}
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("vẽ khung onboarding (SSR, không DOM)", () => {
  const page = html(createElement(Onboarding, { d: D, reload: () => undefined, done: () => undefined, api }));

  it("bước 1: tiêu đề nhận focus được, thanh tiến độ 1/5 có giá trị truy cập được, vùng aria-live polite", () => {
    expect(page).toContain('<h1 class="ob-h1" tabindex="-1">Chào mừng đến Agent Island</h1>');
    expect(page).toMatch(/role="progressbar"[^>]*aria-valuemin="1"[^>]*aria-valuemax="5"[^>]*aria-valuenow="1"/);
    expect(page).toContain("Bước 1 trên 5: Chào bạn");
    expect(page).toContain(">1/5<");
    expect(page).toMatch(/aria-live="polite"/);
  });

  it("có Thoát (mọi lúc), Tiếp tục, KHÔNG có Bỏ qua ở bước chào và Quay lại bị ẩn ở bước đầu", () => {
    expect(page).toContain("Thoát");
    expect(page).toContain("Tiếp tục");
    expect(page).not.toContain(">Bỏ qua<");
    expect(page).not.toContain("Quay lại");
  });

  it("danh sách bước: bước hiện tại aria-current=step, bước chưa tới bị khóa", () => {
    expect(page.match(/aria-current="step"/g)).toHaveLength(1);
    expect(page.match(/class="ob-stepbtn"[^>]*disabled=""/g)?.length ?? 0).toBe(5); // bước hiện tại + 4 bước chưa tới đều không bấm được
  });

  it("ngôn ngữ en cho ra tiếng Anh; nhóm chọn một là radiogroup có đúng một radio được chọn", () => {
    const en = html(createElement(Onboarding, { d: { ...D, settings: { ...D.settings, language: "en" } }, reload: () => undefined, done: () => undefined, api }));
    expect(en).toContain("Welcome to Agent Island");
    expect(en).toContain("Step 1 of 5: Welcome");
    expect(page).toContain('role="radiogroup"');
    expect(page.match(/role="radio" aria-checked="true"/g)).toHaveLength(1);
  });
});

describe("ngôn ngữ đoán theo hệ thống ở lần đầu (16.2 bước 1)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const first = { ...D, settings: { ...D.settings, onboarded: undefined } };
  const render = (d: typeof D | typeof first) => html(createElement(Onboarding, { d: d as never, reload: () => undefined, done: () => undefined, api }));
  it("lần đầu: Windows tiếng Anh → giao diện tiếng Anh dù cài đặt mặc định là vi; Windows tiếng Việt → tiếng Việt", () => {
    vi.stubGlobal("navigator", { languages: ["en-US", "vi"], language: "en-US" });
    expect(render(first)).toContain("Welcome to Agent Island");
    vi.stubGlobal("navigator", { languages: ["vi-VN"], language: "vi-VN" });
    expect(render(first)).toContain("Chào mừng đến Agent Island");
  });
  it("làm lại từ Cài đặt (đã làm quen): giữ ngôn ngữ người dùng đã chọn, không đoán lại", () => {
    vi.stubGlobal("navigator", { languages: ["en-US"], language: "en-US" });
    expect(render(D)).toContain("Chào mừng đến Agent Island");
  });
});

describe("vẽ từng bước", () => {
  it("bước 2: chưa tải xong thì hiện khung xương (đang tải), có thông báo chưa chọn nhóm", () => {
    const out = html(createElement(StepRole, { ctx: ctxFor([{ type: "next" }]) }));
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("Đang tải các bộ cài sẵn");
    expect(out).toContain("Chưa chọn nhóm nào");
  });

  it("bước 3: mỗi kết nối nói rõ SẼ ĐỌC GÌ và LƯU Ở ĐÂU, có Để sau, KHÔNG có danh sách Sắp có giả", () => {
    const out = html(createElement(StepConnect, { ctx: ctxFor() }));
    expect(out.match(/<dt>Sẽ đọc<\/dt>/g)).toHaveLength(3);
    expect(out.match(/<dt>Lưu ở<\/dt>/g)).toHaveLength(3);
    expect(out.match(/Để sau/g)?.length).toBeGreaterThanOrEqual(3);
    // UX-C: bỏ thẻ "Sắp có" (Google/Microsoft/Telegram/trình duyệt) vì là tính năng chưa tồn tại, chỉ gây hiểu nhầm
    // (chữ "Telegram/Zalo…" được phép xuất hiện trong lời giải thích thông báo Windows; cấm là THẺ riêng mang tên đó)
    for (const name of ["Google", "Microsoft", "Telegram"]) { expect(out).not.toContain(`<h3 class="ob-h3">${name}`); expect(out).not.toContain(`aria-label="${name}`); }
    expect(out).not.toMatch(/Sắp có|Coming soon/);
    expect(out).toContain("~/.claude/settings.json");
    expect(out).toContain("role=\"switch\"");
    expect(out).toContain("Cài hook");
  });

  it("bước 3: nút Thử ngay của thông báo chỉ hiện khi đã bật; khi bật thì có Thử ngay", () => {
    expect(html(createElement(StepConnect, { ctx: ctxFor() }))).not.toContain("Thử ngay");
    const on = ctxFor();
    on.view = { ...on.view, notifOn: true };
    expect(html(createElement(StepConnect, { ctx: on }))).toContain("Thử ngay");
  });

  it("bước 4: độ trễ có bốn mức, âm thanh mặc định tắt, giao diện sáng/tối; vị trí island dùng đúng khối của Cài đặt (không còn nút liên kết giả)", () => {
    const out = html(createElement(StepFeel, { ctx: ctxFor() }));
    for (const label of ["Nhanh · 60 ms", "Vừa · 120 ms", "Chậm · 250 ms", "Rất chậm · 400 ms", "Theo Windows", "Tối", "Sáng"]) expect(out).toContain(label);
    expect(out).toMatch(/role="switch" aria-checked="false"[^>]*aria-label="Bật âm thanh cho việc khẩn"/);
    // Vị trí island: thành phần thật của Cài đặt › Giao diện (PlacementSettings), áp trực tiếp qua place:apply.
    expect(out).toContain('class="ob-place"');
    expect(out).toContain("plc-title");
    expect(out).not.toContain("Mở Cài đặt › Giao diện");
  });

  it("bước 5: ba lần thử, cử chỉ, phím tắt đã đặt; đếm số lần đã thử", () => {
    const out = html(createElement(StepTry, { ctx: ctxFor([{ type: "tried", kind: "meeting" }]) }));
    expect(out.match(/Thử ngay/g)).toHaveLength(3);
    for (const s of ["Cuộc họp giả", "Tin nhắn giả", "Bài nhạc giả", "Cử chỉ nên biết", "vuốt hai ngón"]) expect(out).toContain(s);
    expect(out).toContain("Đã thử 1 trên 3");
    expect(out).toContain("Ctrl");
  });

  it("bước 1: có nút chọn ngôn ngữ và dòng đoán theo Windows", () => {
    const out = html(createElement(StepWelcome, { ctx: ctxFor() }));
    expect(out).toContain("Tiếng Việt");
    expect(out).toContain("English");
    expect(out).toContain("Đã đoán theo Windows");
  });

  it("mọi bước vẽ được ở cả vi và en mà không ném lỗi", () => {
    for (const lang of ["vi", "en"] as const) {
      const ctx = ctxFor([], lang);
      for (const C of [StepWelcome, StepRole, StepConnect, StepFeel, StepTry]) expect(() => html(createElement(C, { ctx }))).not.toThrow();
    }
    expect(replay([{ type: "next" }]).step).toBe(1);
  });
});
