// Rà soát Cài đặt: các điều khiển từng "chỉ là giao diện" (không có tác dụng hoặc tác dụng sai).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { builtinPatchOf, builtinProfiles } from "../../src/core/profile-detect";
import { DEFAULT_PROFILE_SETTINGS } from "../../src/core/profile-types";
import { createSaveGate } from "../../src/renderer/settings-model";
import { MODULES, moduleTogglePatch } from "../../src/renderer/settings-modules";
import { featureHotkeys, profileOtherHotkeys } from "../../src/renderer/profiles/settings/other-hotkeys";
import { ProfileRow } from "../../src/renderer/profiles/settings/ProfileRow";
import { makeTp } from "../../src/renderer/profiles/i18n";
import { uiPatchFromFeel } from "../../src/renderer/onboarding/model";

vi.stubGlobal("navigator", { platform: "Win32", userAgent: "Windows" });
const src = (f: string) => readFileSync(join(__dirname, "..", "..", "src", f), "utf8");

describe("công tắc Lịch sử clipboard", () => {
  it("bật là ghi thật (bật cả công tắc ghi); tắt thì chỉ ngừng, không xóa lịch sử đã lưu", () => {
    expect(moduleTogglePatch("clipboard", true)).toEqual({ modules: { clipboard: true }, features: { clip: { enabled: true } } });
    expect(moduleTogglePatch("clipboard", false)).toEqual({ modules: { clipboard: false } });
  });
  it("Ghi chú: bật lại thì bật cả phần trong; tính năng khác chỉ đổi công tắc của nó", () => {
    expect(moduleTogglePatch("notes", true)).toEqual({ modules: { notes: true }, features: { notes: { enabled: true } } });
    expect(moduleTogglePatch("media", true)).toEqual({ modules: { media: true } });
  });
  it("mô tả không còn hứa \"chỉ trong bộ nhớ, 24 giờ\" (cả hai đều chỉnh được)", () => {
    const m = MODULES.find((x) => x.id === "clipboard")!;
    expect(m.desc.vi).not.toMatch(/24|Chỉ trong bộ nhớ/); expect(m.desc.en).not.toMatch(/24|In memory only/);
  });
});

describe("hồ sơ dựng sẵn", () => {
  const s = DEFAULT_PROFILE_SETTINGS;
  const base = builtinProfiles(s).find((p) => p.id === "meeting")!;
  it("chỉ lưu phần khác mặc định; đưa về như cũ thì không còn bản vá (không kẹt nhãn Đã chỉnh)", () => {
    expect(builtinPatchOf({ ...base, enabled: false })).toEqual({ enabled: false });
    expect(builtinPatchOf(base)).toEqual({});
    expect(builtinPatchOf({ ...base, name: "Họp nhóm", policy: { ...base.policy, sound: "off" } })).toMatchObject({ name: "Họp nhóm", policy: { sound: "off" } });
  });
  it("Bình thường luôn bật nên không có công tắc", () => {
    const actions = { save: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), reset: vi.fn() } as never;
    const html = (id: string) => renderToStaticMarkup(createElement(ProfileRow, { p: builtinProfiles(s).find((p) => p.id === id)!, t: makeTp("vi"), all: [], customized: false, actions, done: () => {}, fail: () => {} }));
    expect(html("normal")).not.toContain('role="switch"');
    expect(html("meeting")).toContain('role="switch"');
  });
});

describe("báo trùng phím tắt", () => {
  const settings = { hotkey: "Ctrl+Alt+I", features: { ui: { focusHotkey: "Ctrl+Alt+F" }, notes: { quickHotkey: "Ctrl+Alt+N" }, agents: { sessions: { nextNeedsHotkey: "Ctrl+Alt+J" } }, profiles: { hotkey: "Ctrl+Alt+P" } } };
  it("thấy phím tập trung island (mảnh ui) và phím của agent, hồ sơ, ghi chú", () => {
    expect(profileOtherHotkeys(settings, true).map((o) => o.v)).toEqual(expect.arrayContaining(["Ctrl+Alt+I", "Ctrl+Alt+F", "Ctrl+Alt+N", "Ctrl+Alt+J"]));
    expect(profileOtherHotkeys(settings, true).map((o) => o.v)).not.toContain("Ctrl+Alt+P");
    expect(featureHotkeys(settings, true, "nextNeeds").map((o) => o.v)).toEqual(expect.arrayContaining(["Ctrl+Alt+F", "Ctrl+Alt+P"]));
    expect(featureHotkeys(settings, true, "nextNeeds").map((o) => o.v)).not.toContain("Ctrl+Alt+J");
  });
});

describe("đọc lại cài đặt không ghi đè thay đổi vừa bấm", () => {
  it("kết quả đọc bắt đầu trước lần lưu mới nhất bị bỏ", () => {
    const g = createSaveGate();
    const before = g.token();
    expect(g.fresh(before)).toBe(true);
    g.begin();
    expect(g.fresh(before)).toBe(false);
    expect(g.fresh(g.token())).toBe(true);
  });
});

describe("không còn điều khiển trùng hoặc vô tác dụng", () => {
  it("Lịch: hàng \"Nhắc trước giờ họp\" (remindMin) đã bỏ, mốc nhắc là nơi duy nhất", () => {
    expect(src("renderer/settings-tabs/calendar.tsx")).not.toContain("remindMin");
  });
  it("Làm quen: chọn âm thanh không ghi khóa không ai đọc", () => {
    const cur = { hotzone: { widthPx: 1, heightPx: 1, delayMs: 1 } };
    expect(uiPatchFromFeel({ sound: true }, cur)).toEqual({});
  });
});
