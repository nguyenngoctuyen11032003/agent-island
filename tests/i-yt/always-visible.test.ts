import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decideSmart, initialSmartMemory } from "../../src/core/smart-decide";
import { DEFAULT_SMART_SETTINGS } from "../../src/core/smart-settings";
import { isMediaApp } from "../../src/core/profile-detect";
import { fragmentOf } from "../../src/main/settings-fragments";
import peeks from "../../src/main/settings-fragments/peeks";
import { migrateFullscreenAvoidOff1 } from "../../src/main/settings";
import { FULLSCREEN_DEFAULTS, SmartSettingsView } from "../../src/renderer/smart/SmartSettings";
import { makeTl } from "../../src/renderer/smart/i18n";

/** "Khi vào YouTube thì island biến mất": mặc định island luôn hiện; ẩn khi toàn màn hình chỉ là tùy chọn người dùng bật. */
describe("mặc định: island KHÔNG tự ẩn khi toàn màn hình", () => {
  it("mảnh cài đặt peeks: ẩn khi toàn màn hình TẮT, cả trình duyệt/phát video TẮT", () => {
    expect(peeks.defaults.avoidFullscreen).toBe(false);
    expect(peeks.defaults.fullscreenIncludeMedia).toBe(false);
    expect(peeks.validate({}, peeks.defaults).avoidFullscreen).toBe(false);
    expect(peeks.validate(undefined, peeks.defaults).fullscreenIncludeMedia).toBe(false);
    expect(FULLSCREEN_DEFAULTS).toMatchObject({ avoidFullscreen: false, fullscreenIncludeMedia: false });
  });
  it("giá trị người dùng đặt được giữ", () => {
    const v = peeks.validate({ avoidFullscreen: true, fullscreenIncludeMedia: true, fullscreenExceptions: ["OBS64"] }, peeks.defaults);
    expect(v).toMatchObject({ avoidFullscreen: true, fullscreenIncludeMedia: true, fullscreenExceptions: ["obs64"] });
  });
  it("nhận diện trình duyệt và trình phát video", () => {
    for (const e of ["chrome", "msedge", "firefox", "Brave.exe", "vlc", "mpv", "potplayermini64"]) expect(isMediaApp(e), e).toBe(true);
    for (const e of ["hades", "eldenring", "code", ""]) expect(isMediaApp(e), e).toBe(false);
  });
  it("Island thông minh với YouTube (chrome tiền cảnh, không phải game, không chụp): luôn normal", () => {
    const d = decideSmart({ settings: DEFAULT_SMART_SETTINGS, fgExe: "chrome", game: false, pinned: false, assistant: "idle", captureNow: false }, initialSmartMemory(0), 10_000);
    expect(d.state.mode).toBe("normal");
  });
});

describe("migration một lần: 'ẩn khi toàn màn hình' từng mặc định BẬT → mặc định mới TẮT", () => {
  it("config cũ lưu true (mặc định cũ) → false, đặt cờ", () => {
    const j = { features: { peeks: { power: true, avoidFullscreen: true, fullscreenExceptions: ["vlc"] } } };
    migrateFullscreenAvoidOff1(j);
    expect(j.features.peeks.avoidFullscreen).toBe(false);
    expect(j.features.peeks.fullscreenExceptions).toEqual(["vlc"]); // phần khác giữ nguyên
    expect((j as Record<string, unknown>).fullscreenAvoidOff1).toBe(true);
  });
  it("sau khi migration, người dùng TỰ bật lại thì được giữ (cờ đã đặt, không chạy lại)", () => {
    const j = { fullscreenAvoidOff1: true, features: { peeks: { avoidFullscreen: true } } };
    migrateFullscreenAvoidOff1(j);
    expect(j.features.peeks.avoidFullscreen).toBe(true);
  });
  it("không có mảnh peeks / peeks rác → không lỗi, vẫn đặt cờ", () => {
    for (const f of [undefined, null, [], { peeks: null }, { peeks: [] }, { peeks: { avoidFullscreen: "yes" } }]) {
      const j: Record<string, unknown> = { features: f };
      expect(() => migrateFullscreenAvoidOff1(j)).not.toThrow();
      expect(j.fullscreenAvoidOff1).toBe(true);
    }
  });
});

describe("nạp config thật", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-yt-")); process.env.AGENT_ISLAND_HOME = dir; vi.resetModules(); });
  afterEach(() => { delete process.env.AGENT_ISLAND_HOME; rmSync(dir, { recursive: true, force: true }); });
  it("config cũ (avoidFullscreen: true) nạp lên thì tắt; cài mới mặc định tắt", async () => {
    writeFileSync(join(dir, "config.json"), JSON.stringify({ port: 47631, features: { peeks: { avoidFullscreen: true, showMs: 4000 } } }));
    const m = await import("../../src/main/settings");
    const s = m.loadSettings();
    const p = fragmentOf(s, (await import("../../src/main/settings-fragments/peeks")).default);
    expect(p.avoidFullscreen).toBe(false);
    expect(p.showMs).toBe(4000);
    expect(s.fullscreenAvoidOff1).toBe(true);
  });
  it("cài mới (chưa có config) → mặc định tắt", async () => {
    const m = await import("../../src/main/settings");
    const p = fragmentOf(m.loadSettings(), (await import("../../src/main/settings-fragments/peeks")).default);
    expect(p.avoidFullscreen).toBe(false);
  });
});

describe("Cài đặt › Island thông minh có công tắc riêng, mặc định tắt", () => {
  const render = (lang: "vi" | "en", fullscreen = FULLSCREEN_DEFAULTS) =>
    renderToStaticMarkup(createElement(SmartSettingsView, { t: makeTl(lang), settings: DEFAULT_SMART_SETTINGS, onSettings: vi.fn(), status: null, fullscreen, onFullscreen: vi.fn() }));
  it("hiện nhóm, công tắc chính tắt; công tắc phụ và danh sách ngoại lệ bị vô hiệu cho tới khi bật", () => {
    const h = render("vi");
    expect(h).toContain("Ẩn khi ứng dụng khác toàn màn hình");
    expect(h).toContain("Cả trình duyệt và trình phát video");
    expect(h).toMatch(/LUÔN hiện/);
    const sw = [...h.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((m) => m[0]);
    const avoid = sw.find((x) => x.includes("Ẩn island khi ứng dụng khác toàn màn hình"));
    const media = sw.find((x) => x.includes("Cả trình duyệt và trình phát video"));
    expect(avoid, "công tắc chính").toBeTruthy(); expect(avoid).toContain('aria-checked="false"');
    expect(media).toBeTruthy(); expect(media).toContain("disabled");
  });
  it("bật thì công tắc phụ dùng được", () => {
    const h = render("en", { avoidFullscreen: true, fullscreenIncludeMedia: false, fullscreenExceptions: ["obs64"] });
    expect(h).toContain('value="obs64"');
    const media = [...h.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((m) => m[0]).find((x) => x.includes("Browsers and video players too"));
    expect(media).not.toContain("disabled");
  });
  it("không truyền props toàn màn hình → không hiện nhóm (tương thích ngược)", () => {
    const h = renderToStaticMarkup(createElement(SmartSettingsView, { t: makeTl("vi"), settings: DEFAULT_SMART_SETTINGS, onSettings: vi.fn(), status: null }));
    expect(h).not.toContain("Ẩn khi ứng dụng khác toàn màn hình");
  });
});
