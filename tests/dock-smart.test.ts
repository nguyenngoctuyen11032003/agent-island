import { describe, expect, it } from "vitest";
import { BASE_TABS, CONTEXT_TABS, MERGED_INTO, RULE_IDS, dockRule, type DockCtx } from "../src/core/dock-smart";
import { PRESETS, applyPresets } from "../src/core/presets";
import { DEFAULTS } from "../src/main/settings";
import { allDockTabs, CORE_DOCK } from "../src/renderer/dock-tabs";
import { ISLAND_TABS } from "../src/renderer/tabs-registry";

const ctx = (over: Partial<DockCtx> = {}): DockCtx => ({
  modules: { ...DEFAULTS.modules }, sessionsVisible: 0, sessionsLive: 0, clips: 0, shelf: 0, mediaPlaying: false,
  inboxUnread: 0, notifCount: 0, reminders: 0, liveActivities: 0, liveActivityEnabled: false, quickEnabled: 0, ...over,
});
const shown = (c: DockCtx) => RULE_IDS.filter((id) => dockRule(id, c).show);

describe("dock-smart: mặc định gọn", () => {
  it("mới cài, chưa có dữ liệu: đúng bộ lõi 4 nút (≤ 6)", () => {
    const s = shown(ctx());
    expect(s.sort()).toEqual([...BASE_TABS].sort());
    expect(s.length).toBeLessThanOrEqual(6);
  });
  it("tab ngữ cảnh hiện đúng khi có dữ liệu và biến mất khi hết", () => {
    expect(dockRule("agents", ctx({ sessionsVisible: 2, sessionsLive: 1, modules: { agents: true } }))).toEqual({ show: true, badge: 1 });
    expect(dockRule("agents", ctx({ modules: { agents: true } })).show).toBe(false);
    // Cài mới: chức năng Agent tắt mặc định ⇒ không có nút Agent dù có phiên (tự bật khi có phiên Claude/Codex thật: core/first-run.ts).
    expect(DEFAULTS.modules.agents).toBe(false);
    expect(dockRule("agents", ctx({ sessionsVisible: 2, sessionsLive: 1 })).show).toBe(false);
    expect(dockRule("shelf", ctx({ shelf: 3 }))).toEqual({ show: true, badge: 3 });
    expect(dockRule("clip", ctx({ clips: 4 })).show).toBe(false); // module clipboard mặc định tắt
    expect(dockRule("clip", ctx({ clips: 4, modules: { clipboard: true } })).show).toBe(true);
    expect(dockRule("inbox", ctx({ inboxUnread: 2 }))).toEqual({ show: true, badge: 2 });
    expect(dockRule("lyrics", ctx({ mediaPlaying: true })).show).toBe(false);
    expect(dockRule("lyrics", ctx({ mediaPlaying: true, modules: { lyrics: true } })).show).toBe(true);
    expect(dockRule("lyrics", ctx({ modules: { lyrics: true } })).show).toBe(false);
  });
  it("Hộp thư gộp thông báo: chỉ đếm thông báo khi module thông báo bật", () => {
    expect(dockRule("inbox", ctx({ notifCount: 3 })).show).toBe(false);
    // Số trên nút khớp "N chưa đọc": bật Hộp thư thì không cộng thông báo đang giữ.
    expect(dockRule("inbox", ctx({ notifCount: 3, inboxUnread: 1, modules: { ...DEFAULTS.modules, notifications: true } }))).toEqual({ show: true, badge: 1 });
    // Đã đọc hết nhưng còn thông báo: nút vẫn hiện, không có số.
    expect(dockRule("inbox", ctx({ notifCount: 3, modules: { ...DEFAULTS.modules, notifications: true } }))).toEqual({ show: true, badge: undefined });
    expect(dockRule("inbox", ctx({ notifCount: 3, modules: { ...DEFAULTS.modules, inbox: false, notifications: true } }))).toEqual({ show: true, badge: 3 });
  });
  it("tab lĩnh vực chỉ hiện khi bật module", () => {
    expect(dockRule("today", ctx({ modules: { calendar: true }, reminders: 2 }))).toEqual({ show: true, badge: 2 });
    expect(dockRule("controls", ctx()).show).toBe(false);
    expect(dockRule("quick", ctx({ quickEnabled: 1 })).show).toBe(true);
  });
  it("nút đã gộp không có nút riêng và không nằm trong Cài đặt › Tab", () => {
    for (const id of Object.keys(MERGED_INTO)) {
      expect(dockRule(id, ctx({ modules: { calendar: true, controls: true, notifications: true } })).show).toBe(false);
      expect(allDockTabs().map((t) => t.id)).not.toContain(id);
      const def = ISLAND_TABS.find((t) => t.id === id);
      expect(def?.mergedInto, id).toBe(MERGED_INTO[id]);
      expect(allDockTabs().map((t) => t.id)).toContain(MERGED_INTO[id]);
    }
  });
  it("mọi nút trên dock đều có quy tắc; tab ngữ cảnh/nền là id thật", () => {
    const ids = allDockTabs().map((t) => t.id);
    for (const id of ids) expect(RULE_IDS, id).toContain(id);
    for (const id of [...BASE_TABS, ...CONTEXT_TABS]) expect(ids, id).toContain(id);
    expect(CORE_DOCK.length).toBeGreaterThan(0);
  });
});

describe("dock-smart: theo nhóm", () => {
  const dockFor = (ids: string[]) => {
    const p = applyPresets({ modules: { ...DEFAULTS.modules }, tabOrder: [], hiddenTabs: [] }, ids);
    const modules = { ...DEFAULTS.modules, ...(p.modules ?? {}) };
    return shown(ctx({ modules }));
  };
  it("mỗi nhóm cho số nút hợp lý (≤ 8) và có đủ nút của nhóm", () => {
    for (const p of PRESETS) {
      const s = dockFor([p.id]);
      expect(s.length, p.id).toBeLessThanOrEqual(8);
      // chỉ tab không thuộc ngữ cảnh mới phải hiện ngay khi chưa có dữ liệu
      for (const t of p.tabs) if (!CONTEXT_TABS.includes(t)) expect(s, `${p.id}: ${t}`).toContain(t);
    }
  });
  it("chọn nhiều nhóm hoặc tất cả: hợp các tab", () => {
    const s = dockFor(["office", "student"]);
    for (const t of ["today", "timer", "notes", "assistant"]) expect(s).toContain(t);
    const all = dockFor(PRESETS.map((p) => p.id));
    for (const p of PRESETS) for (const t of p.tabs) if (!CONTEXT_TABS.includes(t)) expect(all).toContain(t);
  });
});

describe("dock-smart: ghim tab ngữ cảnh (chọn nhóm ở onboarding)", () => {
  it("tab đã ghim hiện cả khi chưa có dữ liệu, nhưng chỉ khi module của nó đang bật", () => {
    expect(dockRule("clip", ctx({ modules: { clipboard: true }, pinned: ["clip"] })).show).toBe(true);
    expect(dockRule("clip", ctx({ modules: { clipboard: false }, pinned: ["clip"] })).show).toBe(false);
    expect(dockRule("clip", ctx({ modules: { clipboard: true } })).show).toBe(false);
    expect(dockRule("shelf", ctx({ pinned: ["shelf"] })).show).toBe(true);
    expect(dockRule("agents", ctx({ modules: { agents: false }, pinned: ["agents"] })).show).toBe(false);
  });
  it("chọn TẤT CẢ nhóm: mọi tab ngữ cảnh khả dụng đều hiện, kể cả khi trống", () => {
    const ids = PRESETS.map((p) => p.id);
    const patch = applyPresets({ modules: { ...DEFAULTS.modules }, tabOrder: [], hiddenTabs: [] } as never, ids);
    const c = ctx({ modules: { ...DEFAULTS.modules, ...patch.modules }, pinned: patch.pinnedTabs ?? [] });
    for (const id of ["clip", "shelf", "inbox"]) expect(dockRule(id, c).show, id).toBe(true);
  });
});
