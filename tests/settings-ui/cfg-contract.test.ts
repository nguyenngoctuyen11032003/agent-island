import { beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({ save: { canceled: false, filePath: "" }, open: { canceled: false, filePaths: [] as string[] }, downloads: "", openCalls: 0 }));
vi.mock("electron", () => ({
  app: { getPath: () => state.downloads },
  dialog: { showSaveDialog: async () => state.save, showOpenDialog: async () => { state.openCalls++; return state.open; } },
}));

import { createCfgApi, type CfgTransport } from "../../src/renderer/settings-cfg";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import { register as registerCfg } from "../../src/main/features/cfg";
import { ModuleHost } from "../../src/main/modules/host";
import type { FeatureContext } from "../../src/main/ipc-registry";

/** Hợp đồng main ↔ renderer: nối createCfgApi (renderer thật) vào cfg.ts (main thật) và cùng phép gộp của `settings:set`. */
function wire(initial: Settings) {
  let cur = initial;
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const f: FeatureContext = {
    id: "t", settings: () => cur, host: new ModuleHost(() => cur),
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: vi.fn(), broadcast: vi.fn(), log: vi.fn(), onSettings: () => () => {},
  };
  registerCfg(f);
  const t: CfgTransport = { invoke: async (ch, ...args) => handlers.get(`cfg:${ch}`)!(...args) as never };
  const applied: Array<Record<string, unknown>> = [];
  // Giống settings:set trong main/app/ipc-settings.ts.
  const applyPatch = async (patch: Record<string, unknown>) => {
    applied.push(patch);
    const p = patch as Partial<Settings>;
    cur = { ...cur, ...p, ...(p.modules ? { modules: { ...cur.modules, ...p.modules } } : {}), features: p.features ? mergeFeatures(cur.features, p.features) : cur.features };
  };
  return { api: createCfgApi(() => t, applyPatch), get: () => cur, applied };
}
const mk = (over: Partial<Settings> = {}): Settings => ({ ...structuredClone(DEFAULTS), features: loadFeatures(undefined), ...over });

describe("hợp đồng cfg main ↔ renderer", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-cfgc-")); state.downloads = dir; state.save = { canceled: false, filePath: "" }; state.open = { canceled: false, filePaths: [] }; state.openCalls = 0; return () => rmSync(dir, { recursive: true, force: true }); });

  it("A6-01: xuất khi main đã ghi tệp trả đường dẫn và số mục, không báo lỗi", async () => {
    const w = wire(mk());
    state.save.filePath = join(dir, "out.json");
    const r = await w.api.exportConfig();
    expect(r).toMatchObject({ status: "saved", path: join(dir, "out.json") });
    expect((r as { count: number }).count).toBeGreaterThan(0);
    expect(existsSync(join(dir, "out.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "out.json"), "utf8")).version).toBe(1);
  });
  it("A6-01: hủy hộp thoại là canceled, lỗi ghi là ném lỗi", async () => {
    const w = wire(mk());
    state.save = { canceled: true, filePath: "" };
    expect(await w.api.exportConfig()).toEqual({ status: "canceled" });
    state.save = { canceled: false, filePath: join(dir, "khong-co", "x.json") };
    await expect(w.api.exportConfig()).rejects.toThrow();
  });
  it("A6-02/03: nhập gửi {text}, không mở hộp thoại, và ÁP bản vá qua settings:set", async () => {
    const w = wire(mk());
    const rep = await w.api.importJson(JSON.stringify({ version: 1, exportedAt: "x", data: { glassBlur: 7 } }));
    expect(state.openCalls).toBe(0);
    expect(rep.accepted).toBe(1);
    expect(w.applied).toHaveLength(1);
    expect(w.get().glassBlur).toBe(7);
  });
  it("A6-02: nhập không có mục hợp lệ thì báo 0 mục nhận, không áp gì", async () => {
    const w = wire(mk());
    const rep = await w.api.importJson(JSON.stringify({ version: 1, exportedAt: "x", data: { khongCo: 1 } }));
    expect(rep.accepted).toBe(0);
    expect(rep.skippedCount).toBe(1);
    expect(w.applied).toHaveLength(0);
  });
  it("A6-02: đặt lại mục áp bản vá về mặc định", async () => {
    const w = wire(mk({ accent: "#ff0000" }));
    await w.api.resetSection("appearance");
    expect(w.get().accent).toBe(DEFAULTS.accent);
  });
  it("A6-02: đặt lại toàn bộ truyền xác nhận true và áp bản vá; module về mặc định", async () => {
    const s = mk({ accent: "#ff0000", glassBlur: 3 });
    s.modules = { ...s.modules, profile: false, inbox: false };
    const w = wire(s);
    await w.api.resetAll();
    expect(w.get().accent).toBe(DEFAULTS.accent);
    expect(w.get().glassBlur).toBe(DEFAULTS.glassBlur);
    expect(w.get().modules.profile).toBe(DEFAULTS.modules.profile);
    expect(w.get().modules.inbox).toBe(DEFAULTS.modules.inbox);
  });
  it("A6-02: pairing (NEVER_NS) không bị đặt lại", async () => {
    const s = mk();
    (s.features as Record<string, Record<string, unknown>>).pairing = { ...(s.features as Record<string, Record<string, unknown>>).pairing, __marker: 1 };
    const w = wire(s);
    await w.api.resetAll();
    for (const p of w.applied) expect(Object.keys((p.features as object) ?? {})).not.toContain("pairing");
  });
  it("main từ chối (ok:false) thì renderer ném lỗi thay vì báo thành công", async () => {
    const api = createCfgApi(() => ({ invoke: async () => ({ ok: false, patch: {}, changed: [] }) as never }), async () => undefined);
    await expect(api.resetAll()).rejects.toThrow();
    await expect(api.resetSection("appearance")).rejects.toThrow();
  });
});
