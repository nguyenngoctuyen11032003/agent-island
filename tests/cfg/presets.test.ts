import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyPresets, cleanPresetIds, KNOWN_MODULES, KNOWN_PROFILES, KNOWN_TABS, PRESETS, presetById } from "../../src/core/presets";
import { PRESET_IDS } from "../../src/core/m7-types";
import { BUILTIN_OVERLAYS, BUILTIN_PRIMARY } from "../../src/core/profile-types";
import { DEFAULTS } from "../../src/main/settings";
import { allDockTabs } from "../../src/renderer/dock-tabs";

const input = (over: Partial<{ modules: Record<string, boolean>; tabOrder: string[]; hiddenTabs: string[] }> = {}) =>
  ({ modules: { ...DEFAULTS.modules }, tabOrder: [], hiddenTabs: [], ...over });

describe("presets: dữ liệu", () => {
  it("đủ 6 preset, đúng id của hợp đồng M7, mỗi cái chỉ bật vài mục", () => {
    expect(PRESETS.map((p) => p.id).sort()).toEqual([...PRESET_IDS].sort());
    for (const p of PRESETS) {
      expect(p.modules.length).toBeGreaterThan(0);
      expect(p.modules.length).toBeLessThanOrEqual(8);
      expect(p.tabs.length).toBeGreaterThan(0);
      expect(p.tabs.length).toBeLessThanOrEqual(8);
      expect(new Set(p.modules).size).toBe(p.modules.length);
      expect(new Set(p.tabs).size).toBe(p.tabs.length);
    }
  });
  it("mọi module là id thật trong DEFAULTS.modules", () => {
    for (const p of PRESETS) for (const m of p.modules) expect(Object.keys(DEFAULTS.modules), `${p.id}: ${m}`).toContain(m);
    expect([...KNOWN_MODULES].sort()).toEqual(Object.keys(DEFAULTS.modules).sort());
  });
  it("mọi tab là id thật trên dock (lõi + tab tính năng)", () => {
    const real = allDockTabs().map((t) => t.id);
    for (const p of PRESETS) for (const t of p.tabs) expect(real, `${p.id}: ${t}`).toContain(t);
    expect([...KNOWN_TABS].sort()).toEqual([...real].sort());
  });
  it("mọi hồ sơ là id dựng sẵn thật", () => {
    const real = [...BUILTIN_PRIMARY, ...BUILTIN_OVERLAYS] as string[];
    for (const p of PRESETS) for (const id of p.profiles) expect(real, `${p.id}: ${id}`).toContain(id);
    expect([...KNOWN_PROFILES].sort()).toEqual([...real].sort());
  });
  it("tab của preset có module tương ứng trong chính preset (không hiện tab rỗng)", () => {
    const need: Record<string, string> = { today: "calendar", controls: "controls", inbox: "inbox", lyrics: "lyrics", study: "study", agents: "agents", assistant: "assistant", timer: "pomodoro", notes: "notes", clip: "clipboard", system: "system" };
    for (const p of PRESETS) for (const t of p.tabs) if (need[t]) expect(p.modules.includes(need[t]!) || DEFAULTS.modules[need[t]!] === true, `${p.id}: tab ${t} cần module ${need[t]}`).toBe(true);
  });
  it("preset không chạm bí mật/đồng ý: nguồn presets.ts không nhắc khóa, token, consent, đường dẫn", () => {
    const src = readFileSync("src/core/presets.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/googleClient|msClientId|Secret|token|Consent|claudePath|codexPath|downloadsDir|notesDir/i);
  });
  it("preset không bật module gọi mạng/đọc dữ liệu riêng ngoài ý định: lyrics vẫn cần đồng ý riêng", () => {
    // preset chỉ trả modules/tabOrder/hiddenTabs/features.profiles
    const patch = applyPresets(input(), ["entertainment"]);
    expect(Object.keys(patch).every((k) => ["modules", "tabOrder", "hiddenTabs", "pinnedTabs", "features"].includes(k))).toBe(true);
    expect(JSON.stringify(patch)).not.toMatch(/lyricsConsent|mirrorConsent/);
  });
});

describe("applyPresets", () => {
  it("id lạ hoặc rỗng → bản vá rỗng; id trùng gộp một lần", () => {
    expect(applyPresets(input(), [])).toEqual({});
    expect(applyPresets(input(), ["khong-co", "__proto__"])).toEqual({});
    expect(cleanPresetIds(["coder", "coder", "x", 5, "gamer"])).toEqual(["coder", "gamer"]);
    expect(cleanPresetIds("coder")).toEqual([]);
  });
  it("chỉ BẬT module chưa bật; không bao giờ tắt module người dùng đã bật", () => {
    const s = input({ modules: { ...DEFAULTS.modules, clipboard: true, game: true, calendar: false } });
    const patch = applyPresets(s, ["student"]);
    expect(patch.modules).toMatchObject({ study: true, calendar: true });
    expect(Object.values(patch.modules ?? {}).every((v) => v === true)).toBe(true);
    expect(patch.modules).not.toHaveProperty("clipboard");
    expect(patch.modules).not.toHaveProperty("pomodoro"); // đã bật mặc định
  });
  it("gộp nhiều preset: hợp module và tab, đúng thứ tự, không trùng", () => {
    const patch = applyPresets(input(), ["coder", "student"]);
    const c = presetById("coder")!, st = presetById("student")!;
    expect(new Set(Object.keys(patch.modules ?? {}))).toEqual(new Set([...c.modules, ...st.modules].filter((m) => DEFAULTS.modules[m] !== true)));
    const order = patch.tabOrder!;
    expect(new Set(order).size).toBe(order.length);
    expect(order.slice(0, c.tabs.length)).toEqual(c.tabs);
    for (const t of st.tabs) expect(order).toContain(t);
  });
  it("tab đã được người dùng sắp thì giữ nguyên chỗ, tab mới nối sau", () => {
    const patch = applyPresets(input({ tabOrder: ["notes", "agents"] }), ["coder"]);
    expect(patch.tabOrder!.slice(0, 2)).toEqual(["notes", "agents"]);
    expect(patch.tabOrder).toContain("assistant");
  });
  it("bỏ ẩn các tab của preset; chỉ ẩn tab khác khi hideOthers", () => {
    const s = input({ hiddenTabs: ["agents", "shelf"] });
    const p1 = applyPresets(s, ["coder"]);
    expect(p1.hiddenTabs).toEqual(["shelf"]);
    const p2 = applyPresets(input(), ["coder"], { hideOthers: true });
    const hidden = new Set(p2.hiddenTabs);
    for (const t of presetById("coder")!.tabs) expect(hidden.has(t)).toBe(false);
    expect(hidden.has("today")).toBe(true);
    expect(hidden.has("home")).toBe(false);
  });
  it("idempotent: áp lần hai trên kết quả lần một không đổi gì", () => {
    const s0 = input();
    const p = applyPresets(s0, ["office", "creative"], { hideOthers: true });
    const s1 = { modules: { ...s0.modules, ...p.modules }, tabOrder: p.tabOrder ?? s0.tabOrder, hiddenTabs: p.hiddenTabs ?? s0.hiddenTabs, pinnedTabs: p.pinnedTabs ?? [] };
    expect(applyPresets(s1, ["office", "creative"], { hideOthers: true })).toEqual({});
  });
  it("bật lại hồ sơ gợi ý mà người dùng đã tắt, giữ tinh chỉnh khác, không đụng hồ sơ khác", () => {
    const s = { ...input(), features: { profiles: { builtinPatch: { game: { enabled: false, enterMs: 1234 }, movie: { enabled: false }, normal: { name: "Của tôi" } } } } };
    const patch = applyPresets(s, ["gamer"]);
    expect(patch.features?.profiles.builtinPatch).toEqual({ game: { enabled: true, enterMs: 1234 }, movie: { enabled: false }, normal: { name: "Của tôi" } });
    expect(applyPresets(input(), ["gamer"]).features).toBeUndefined();
  });
  it("không biến đổi đầu vào", () => {
    const s = input({ tabOrder: ["a"], hiddenTabs: ["b"] });
    const snap = JSON.stringify(s);
    applyPresets(s, ["coder", "office"], { hideOthers: true });
    expect(JSON.stringify(s)).toBe(snap);
  });
});

describe("presets: lĩnh vực + tab ngữ cảnh", () => {
  it("mỗi nhóm chỉ gồm tab thật, không gồm tab đã gộp; chọn tất cả thì hợp đủ", () => {
    const all = applyPresets(input(), PRESETS.map((p) => p.id));
    const want = new Set(PRESETS.flatMap((p) => p.tabs));
    expect(new Set(all.tabOrder)).toEqual(want);
    for (const t of ["calendar", "notifications", "mirror"]) expect(want.has(t)).toBe(false);
  });
  it("hideOthers không ẩn tab ngữ cảnh (agent, clip, kệ, hộp thư, lyrics, liveact)", () => {
    const p = applyPresets(input(), ["gamer"], { hideOthers: true });
    for (const t of ["agents", "clip", "shelf", "inbox", "lyrics", "liveact"]) expect(p.hiddenTabs, t).not.toContain(t);
    expect(p.hiddenTabs).toContain("study");
  });
});

import { migratePinnedTabsInit1 } from "../../src/main/settings";
describe("migratePinnedTabsInit1: người dùng đã chọn nhóm trước khi có ghim tab", () => {
  it("ghim các tab ngữ cảnh nằm trong tabOrder và không bị ẩn; chạy một lần", () => {
    const j: Record<string, unknown> = { tabOrder: ["agents", "assistant", "clip", "today", "inbox", "shelf", "lyrics"], hiddenTabs: ["lyrics"], pinnedTabs: [] };
    migratePinnedTabsInit1(j);
    expect(j.pinnedTabs).toEqual(["agents", "clip", "inbox", "shelf"]);
    expect(j.pinnedTabsInit1).toBe(true);
    j.pinnedTabs = ["clip"];
    migratePinnedTabsInit1(j); // đã chạy: không đụng lựa chọn sau đó của người dùng
    expect(j.pinnedTabs).toEqual(["clip"]);
  });
  it("chưa từng chọn nhóm (tabOrder rỗng): không ghim gì", () => {
    const j: Record<string, unknown> = { tabOrder: [], hiddenTabs: [] };
    migratePinnedTabsInit1(j);
    expect(j.pinnedTabs).toBeUndefined();
  });
});
