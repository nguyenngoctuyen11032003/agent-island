import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Onboarding } from "../../src/renderer/Onboarding";
import type { StepCtx } from "../../src/renderer/onboarding/ctx";
import { tr } from "../../src/renderer/onboarding/i18n";
import { initialState, reduce, replay, type OnbAction } from "../../src/renderer/onboarding/model";
import type { OnbApi } from "../../src/renderer/onboarding/onbApi";
import { StepConnectView } from "../../src/renderer/onboarding/StepConnect";
import { StepDone } from "../../src/renderer/onboarding/StepDone";
import { buildEnv, connectPlan, type ConnectEnv } from "../../src/renderer/onboarding/connectItems";
import type { ConnectSystem } from "../../src/renderer/onboarding/useConnectSystem";
import { StepFeel } from "../../src/renderer/onboarding/StepFeel";
import { StepRole } from "../../src/renderer/onboarding/StepRole";
import { StepTry } from "../../src/renderer/onboarding/StepTry";
import { StepWelcome } from "../../src/renderer/onboarding/StepWelcome";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";

const never = () => new Promise<never>(() => undefined);
const api: OnbApi = {
  presets: never, applyPreset: never, checkNotifAccess: never, openWindowsNotifSettings: never, tryNotification: never, tryMeeting: never, tryMusic: never, tryClaudeHook: never,
  installClaudeHook: never, codexStatus: never, installCodexHook: never, testCodex: never, setSettings: never,
  connectSnapshot: never, probeMic: never, testMic: never,
};
const D = { settings: { language: "vi" as const, hotkey: "Ctrl+Alt+I", launcherHotkey: "Ctrl+Space", modules: {}, features: {}, onboarded: true }, hooks: { installed: false } };

function ctxFor(actions: OnbAction[] = [], lang: "vi" | "en" = "vi"): StepCtx {
  const state = actions.reduce(reduce, initialState({ lang }));
  return {
    lang, t: (k, v) => tr(lang, k, v), state, dispatch: () => undefined, api,
    view: { language: lang, hotkey: "Ctrl+Alt+I", display: "primary", notifOn: false, claudeHookInstalled: false, ui: DEFAULT_UI_SETTINGS, modules: {}, hotkeys: { launcher: "Ctrl+Space", assistant: "", voice: "" } },
    save: () => Promise.resolve(), reload: () => undefined,
  };
}
const FULL_ENV: ConnectEnv = {
  windows: true, claude: { found: true, installed: false }, codex: { found: true, installed: false, nodeMissing: false }, notif: { on: false },
  autostart: { canRegister: true, on: false, blocked: false }, mic: { devices: 1, permission: "prompt" }, calendar: { on: false, accounts: 0 }, inbox: { available: true, on: true, sources: 0 },
};
function sysFor(env: ConnectEnv, ctx: StepCtx, over: Partial<ConnectSystem> = {}): ConnectSystem {
  return {
    loading: false, error: null, env, plan: connectPlan(env, ctx.state.connect),
    calls: { autostart: { status: "idle" }, claude: { status: "idle" }, codex: { status: "idle" }, notif: { status: "idle" }, mic: { status: "idle" }, calendar: { status: "idle" }, inbox: { status: "idle" } },
    refresh: async () => undefined, enable: async () => true, enableAll: async () => ({ ok: 0, total: 0 }), bulkBusy: false, bulkResult: null, micResult: null, ...over,
  };
}
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("vẽ khung onboarding (SSR, không DOM)", () => {
  const page = html(createElement(Onboarding, { d: D, reload: () => undefined, done: () => undefined, api }));

  it("bước 1: tiêu đề nhận focus được, thanh tiến độ 1/6 có giá trị truy cập được, vùng aria-live polite", () => {
    expect(page).toContain('<h1 class="ob-h1" tabindex="-1">Chào mừng đến Agent Island</h1>');
    expect(page).toMatch(/role="progressbar"[^>]*aria-valuemin="1"[^>]*aria-valuemax="6"[^>]*aria-valuenow="1"/);
    expect(page).toContain("Bước 1 trên 6: Chào bạn");
    expect(page).toContain(">1/6<");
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
    expect(page.match(/class="ob-stepbtn"[^>]*disabled=""/g)?.length ?? 0).toBe(6); // bước hiện tại + 5 bước chưa tới đều không bấm được
  });

  it("ngôn ngữ en cho ra tiếng Anh; nhóm chọn một là radiogroup có đúng một radio được chọn", () => {
    const en = html(createElement(Onboarding, { d: { ...D, settings: { ...D.settings, language: "en" } }, reload: () => undefined, done: () => undefined, api }));
    expect(en).toContain("Welcome to Agent Island");
    expect(en).toContain("Step 1 of 6: Welcome");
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

  it("bước 3 (chưa đọc xong trạng thái): hiện khung xương, không có nút giả", () => {
    const out = html(createElement(StepConnectView, { ctx: ctxFor(), sys: sysFor(FULL_ENV, ctxFor(), { loading: true }) }));
    expect(out).toContain("Đang đọc trạng thái máy");
    expect(out).not.toContain("Bật tất cả đề xuất");
  });

  it("bước 3: mỗi mục dùng được có thẻ riêng: Sẽ đọc / Lưu ở, Để sau, nút bật một chạm và nút Bật tất cả đề xuất", () => {
    const c = ctxFor(); c.openSettings = () => undefined;
    const out = html(createElement(StepConnectView, { ctx: c, sys: sysFor(FULL_ENV, c) }));
    expect(out.match(/<dt>Sẽ đọc<\/dt>/g)).toHaveLength(7);
    expect(out.match(/<dt>Lưu ở<\/dt>/g)).toHaveLength(7);
    for (const title of ["Khởi động cùng Windows", "Hook cho Claude Code", "Hook cho Codex", "Thông báo Windows", "Micro và giọng nói", "Lịch", "Hộp thư"]) expect(out).toContain(title);
    expect(out).toContain("Bật tất cả đề xuất");
    expect(out).toContain("Sẽ bật: Khởi động cùng Windows, Hook cho Claude Code, Hook cho Codex, Thông báo Windows.");
    expect(out.match(/Để sau/g)?.length).toBeGreaterThanOrEqual(7);
    expect(out).toContain("Kiểm tra micro");
    expect(out).toContain("~/.claude/settings.json");
    expect(out).not.toContain("Sắp có");
    expect(out).not.toContain("Không hiện trên máy này");
    // Gói 12: bỏ thẻ "Sắp có" (Google/Microsoft/Telegram/trình duyệt) vì là tính năng chưa tồn tại. Chữ "Telegram/Zalo…" được phép trong lời giải thích
    // thông báo Windows (nReads); cấm là THẺ riêng mang tên đó.
    for (const name of ["Google", "Microsoft", "Telegram"]) { expect(out).not.toContain(`<h3 class="ob-h3">${name}`); expect(out).not.toContain(`aria-label="${name}`); }
  });

  it("bước 3: Thử ngay cho hook Claude Code (chạy hook thật) chỉ hiện khi hook đã cài; nReads nêu Telegram/Zalo qua thông báo Windows", () => {
    expect(html(createElement(StepConnectView, { ctx: ctxFor(), sys: sysFor(FULL_ENV, ctxFor()) }))).not.toContain("Thử ngay");
    const c = ctxFor();
    const env: ConnectEnv = { ...FULL_ENV, claude: { found: true, installed: true } };
    const out = html(createElement(StepConnectView, { ctx: c, sys: sysFor(env, c) }));
    expect(out).toContain("Thử ngay");
    expect(out).toContain("Telegram, Zalo");
  });

  it("bước 3: mục không dùng được bị ẩn kèm lý do ngắn; mục đã bật có chip Đã bật và rời khỏi 'bật tất cả'", () => {
    const env: ConnectEnv = { ...FULL_ENV, claude: { found: false, installed: false }, codex: { found: true, installed: false, nodeMissing: true }, autostart: { canRegister: true, on: true, blocked: false }, mic: { devices: 0, permission: "unknown" } };
    const out = html(createElement(StepConnectView, { ctx: ctxFor(), sys: sysFor(env, ctxFor()) }));
    expect(out).toContain("Không hiện trên máy này");
    expect(out).toContain("chưa thấy Claude Code");
    expect(out).toContain("cần Node.js");
    expect(out).toContain("không thấy thiết bị thu âm");
    expect(out.match(/aria-label="Hook cho Claude Code"/g) ?? []).toHaveLength(0);
    expect(out).toContain("Đã bật");
    expect(out).toContain("Sẽ bật: Thông báo Windows.");
  });

  it("bước 3: nút Thử ngay của thông báo chỉ hiện khi đã bật (kiểm quyền Windows kèm theo)", () => {
    expect(html(createElement(StepConnectView, { ctx: ctxFor(), sys: sysFor(FULL_ENV, ctxFor()) }))).not.toContain("Kiểm tra quyền");
    const on = ctxFor();
    on.view = { ...on.view, notifOn: true };
    const out = html(createElement(StepConnectView, { ctx: on, sys: sysFor({ ...FULL_ENV, notif: { on: true } }, on) }));
    expect(out).toContain("Đang kiểm tra quyền của Windows");
  });

  it("bước 3: lỗi một mục báo rõ kèm cách khắc phục, không ảnh hưởng thẻ khác", () => {
    const c = ctxFor();
    const sys = sysFor(FULL_ENV, c);
    sys.calls.autostart = { status: "error", message: "Không bật được khởi động cùng Windows", fixKey: "aFix" };
    const out = html(createElement(StepConnectView, { ctx: c, sys }));
    expect(out).toContain('role="alert"');
    expect(out).toContain("Cách khắc phục: thử lại");
    expect(out.match(/role="alert"/g)).toHaveLength(1);
  });

  it("bước 3: en đủ chữ; lỗi đọc trạng thái có nút Thử lại", () => {
    const c = ctxFor([], "en");
    const out = html(createElement(StepConnectView, { ctx: c, sys: sysFor(FULL_ENV, c, { error: "boom" }) }));
    expect(out).toContain("Turn on all recommended");
    expect(out).toContain("Start with Windows");
    expect(out).toContain("Could not read this PC");
    expect(out).toContain("Retry");
  });

  it("bước 4: độ trễ có bốn mức, âm thanh mặc định tắt, giao diện sáng/tối; vị trí island dùng đúng khối của Cài đặt (không còn nút liên kết giả)", () => {
    const out = html(createElement(StepFeel, { ctx: ctxFor() }));
    for (const label of ["Nhanh · 60 ms", "Vừa · 120 ms", "Chậm · 250 ms", "Rất chậm · 400 ms", "Theo Windows", "Tối", "Sáng"]) expect(out).toContain(label);
    expect(out).toMatch(/role="switch" aria-checked="false"[^>]*aria-label="Bật âm thanh cho việc khẩn"/);
    // Vị trí island: thành phần thật của Cài đặt › Giao diện (PlacementSettings), áp trực tiếp qua place:apply.
    expect(out).toContain('class="ob-place"');
    expect(out).toContain("plc-title");
    expect(out).not.toContain("Mở Cài đặt › Giao diện");
    expect(out).not.toContain("Khởi động cùng Windows"); // đã chuyển sang bước Kết nối nhanh
  });

  it("bước 5: ba lần thử, cử chỉ, phím tắt đã đặt; đếm số lần đã thử", () => {
    const out = html(createElement(StepTry, { ctx: ctxFor([{ type: "tried", kind: "meeting" }]) }));
    expect(out.match(/Thử ngay/g)).toHaveLength(3);
    for (const s of ["Cuộc họp giả", "Tin nhắn giả", "Bài nhạc giả", "Cử chỉ nên biết", "vuốt hai ngón"]) expect(out).toContain(s);
    expect(out).toContain("Đã thử 1 trên 3");
    expect(out).toContain("Ctrl");
  });

  it("bước 2: có 'Chọn tất cả' và tóm tắt 'Sẽ hiện các tab' theo lựa chọn (mặc định 4 nút phổ quát)", () => {
    const none = html(createElement(StepRole, { ctx: ctxFor([{ type: "next" }]) }));
    expect(none).toContain("Sẽ hiện các tab");
    for (const tab of ["Trợ lý", "Hẹn giờ", "Ghi chú", "Hệ thống"]) expect(none).toContain(`<li class="ob-tab">${tab}</li>`);
    expect(none).toContain("Chưa chọn nhóm nào: giữ bộ mặc định phổ quát");
    const some = html(createElement(StepRole, { ctx: ctxFor([{ type: "next" }, { type: "setPresets", ids: ["office", "student"] }]) }));
    expect(some).toContain("Thêm theo lựa chọn: Lịch, Hộp thư, Clipboard");
    expect(html(createElement(StepRole, { ctx: ctxFor([{ type: "next" }, { type: "setPresets", ids: ["coder"] }]) }))).toMatch(/Thêm theo lựa chọn: (Agent, )?Clipboard\./);
    const en = html(createElement(StepRole, { ctx: ctxFor([{ type: "next" }, { type: "setPresets", ids: ["office"] }], "en") }));
    expect(en).toContain("Tabs that will show");
    expect(en).toContain("Added by your choice: Calendar");
  });

  it("bước 6: tổng kết có tab, nhóm, kết nối, ngôn ngữ và phím tắt thật; phím chưa đặt ghi rõ", () => {
    const out = html(createElement(StepDone, { ctx: ctxFor([{ type: "setPresets", ids: ["coder"] }]) }));
    expect(out).toContain("Tab trên island");
    expect(out).toContain("Lập trình");
    expect(out).toContain("Phím tắt chính");
    expect(out).toContain("Ctrl");
    expect(out).toContain("chưa đặt");
    expect(out).toContain("Cài đặt › Giới thiệu");
  });

  it("bước 1: có nút chọn ngôn ngữ và dòng đoán theo Windows", () => {
    vi.stubGlobal("navigator", { languages: ["vi-VN"], language: "vi-VN" }); // không phụ thuộc ngôn ngữ của máy chạy test
    const out = html(createElement(StepWelcome, { ctx: ctxFor() }));
    vi.unstubAllGlobals();
    expect(out).toContain("Tiếng Việt");
    expect(out).toContain("English");
    expect(out).toContain("Đã đoán theo Windows");
  });

  it("mọi bước vẽ được ở cả vi và en mà không ném lỗi", () => {
    for (const lang of ["vi", "en"] as const) {
      const ctx = ctxFor([], lang);
      for (const C of [StepWelcome, StepRole, StepFeel, StepTry, StepDone]) expect(() => html(createElement(C, { ctx }))).not.toThrow();
    }
    for (const lang of ["vi", "en"] as const) {
      const ctx = ctxFor([], lang);
      expect(() => html(createElement(StepConnectView, { ctx, sys: sysFor(FULL_ENV, ctx) }))).not.toThrow();
    }
    expect(replay([{ type: "next" }]).step).toBe(1);
  });
});

describe("bước 4: phần mượn từ Cài đặt nói cùng ngôn ngữ với hướng dẫn", () => {
  it("chọn English thì khối Vị trí island cũng là tiếng Anh", () => {
    const en = html(createElement(StepFeel, { ctx: ctxFor([], "en") }));
    expect(en).toContain("Island position");
    expect(en).not.toMatch(/Vị trí|Căn lề|Màn hình/);
    expect(html(createElement(StepFeel, { ctx: ctxFor([], "vi") }))).toContain("Vị trí island");
  });
});

describe("bước 1: câu về ngôn ngữ Windows", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("đang dùng ngôn ngữ khác Windows thì không nói 'đã đoán theo Windows'", () => {
    vi.stubGlobal("navigator", { languages: ["en-US"], language: "en-US" });
    const own = html(createElement(StepWelcome, { ctx: ctxFor([], "vi") }));
    expect(own).not.toContain("Đã đoán theo Windows");
    expect(own).toContain("Windows đang dùng English");
    expect(html(createElement(StepWelcome, { ctx: ctxFor([], "en") }))).toContain("Guessed from Windows: English");
  });
});
