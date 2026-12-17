import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LA_SETTINGS, LA_CHANNELS, type LaConnector, type LaPluginView, type LaSettings } from "../../src/core/m9-types";
import { attachLaProtocol, CHANNELS, laModule, getLaRuntime, register, registerConnectors, resetLaRuntimeForTests, setLaPaths, setLaSecretBox, setLaSecretStore } from "../../src/main/features/la";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { ModuleHost } from "../../src/main/modules/host";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { act } from "./helpers";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "la-feat-")); setLaPaths({ pluginsFile: join(dir, "p.json"), secretsFile: join(dir, "s.json") }); });
afterEach(async () => { await resetLaRuntimeForTests(); rmSync(dir, { recursive: true, force: true }); });

const mkSettings = (la: Partial<LaSettings> = {}): Settings => ({ ...structuredClone(DEFAULTS), features: { ...loadFeatures(undefined), la: { ...DEFAULT_LA_SETTINGS, port: 0, ...la } } });
function ctx(settings = mkSettings()) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const sends: Array<[string, unknown]> = [];
  const settingsCbs: Array<(n: Settings, p: Settings) => void> = [];
  const f: FeatureContext = {
    id: "la", settings: () => settings, host: new ModuleHost(() => settings),
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: (c, d) => { sends.push([c, d]); }, broadcast: (c, d) => { sends.push([c, d]); }, log: vi.fn(),
    onSettings: (cb) => { settingsCbs.push(cb); return () => {}; },
  };
  return { f, call: (ch: string, ...a: unknown[]) => handlers.get(`la:${ch}`)!(...a), handlers, sends, settingsCbs };
}
const box = { available: () => true, encrypt: (s: string) => Buffer.from(s), decrypt: (b: Buffer | string) => Buffer.from(b as Buffer).toString() };

describe("feature la: IPC", () => {
  it("đăng ký đúng LA_CHANNELS, không thừa/thiếu", () => {
    const c = ctx(); register(c.f);
    expect(CHANNELS).toBe(LA_CHANNELS);
    expect([...c.handlers.keys()].sort()).toEqual(LA_CHANNELS.map((x) => `la:${x}`).sort());
  });

  it("pluginCreate: trả token MỘT lần; view không có băm/token; danh sách không lộ token; kiểm tham số", () => {
    const c = ctx(); register(c.f);
    const r = c.call("pluginCreate", { name: "My Plugin", permissions: ["liveActivity.write"] }) as { plugin: LaPluginView; token: string };
    expect(r.token).toMatch(/^ail_/);
    expect(r.plugin).toMatchObject({ id: "my-plugin", state: "active", activeCount: 0, permissions: ["liveActivity.write"] });
    const list = JSON.stringify(c.call("plugins"));
    expect(list).not.toContain(r.token);
    expect(list).not.toContain("tokenHash");
    for (const bad of [null, "x", {}, { name: 5 }, { name: "x".repeat(300), permissions: [] }, { name: "ok1", permissions: ["root"] }, { name: "ok2", permissions: "liveActivity.write" }, { name: "ok3", permissions: [], networkHosts: ["localhost"] }, { name: "ok4", permissions: [], networkHosts: Array(20).fill("a.com") }, { name: "my plugin", permissions: [] }]) {
      expect(() => c.call("pluginCreate", bad), JSON.stringify(bad)).toThrow();
    }
  });

  it("manifestPreview + pluginImport: quyền nhạy cảm chưa duyệt thì không bật", () => {
    const c = ctx(); register(c.f);
    const manifest = JSON.stringify({ name: "ci-bridge", version: "1.0.0", author: "a", description: "d", permissions: ["liveActivity.write", "actions.callback"] });
    expect(c.call("manifestPreview", manifest)).toMatchObject({ ok: true, value: { name: "ci-bridge" } });
    expect(c.call("manifestPreview", "{bad")).toMatchObject({ ok: false });
    expect(c.call("manifestPreview", 5)).toMatchObject({ ok: false });
    expect((c.call("plugins") as unknown[]).length).toBe(0); // preview không tạo gì
    const r = c.call("pluginImport", manifest) as { plugin: LaPluginView; token: string };
    expect(r.plugin.permissions).toEqual(["liveActivity.write"]);
    const r2 = c.call("pluginImport", { json: manifest.replace("ci-bridge", "ci-bridge2"), approved: ["actions.callback"] }) as { plugin: LaPluginView };
    expect(r2.plugin.permissions.sort()).toEqual(["actions.callback", "liveActivity.write"]);
    expect(() => c.call("pluginImport", "{bad")).toThrow();
    expect(() => c.call("pluginImport", 5)).toThrow();
    expect(() => c.call("pluginImport", { json: manifest, approved: ["root"] })).toThrow();
  });

  it("đổi quyền/bật tắt/xoay/thu hồi + sự kiện plugins; rút quyền ghi → activity biến mất", () => {
    const c = ctx(); register(c.f);
    const rt = getLaRuntime();
    const r = c.call("pluginCreate", { name: "demo", permissions: ["liveActivity.write", "actions.callback"] }) as { plugin: LaPluginView; token: string };
    expect(rt.service.push("demo", act({ actions: [{ id: "go", label: "Go" }] })).ok).toBe(true);
    expect((c.call("plugins") as LaPluginView[])[0]?.activeCount).toBe(1);
    expect((c.call("activities") as unknown[]).length).toBe(1);
    expect(c.sends.some(([ch]) => ch === "la:activities")).toBe(true);
    const sv = c.call("pluginSetEnabled", { id: "demo", enabled: false }) as LaPluginView;
    expect(sv.state).toBe("disabled");
    expect(rt.service.store.size()).toBe(0);
    c.call("pluginSetEnabled", { id: "demo", enabled: true });
    rt.service.push("demo", act());
    const sp = c.call("pluginSetPermissions", { id: "demo", permissions: ["network"] }) as LaPluginView;
    expect(sp.permissions).toEqual(["network"]);
    expect(rt.service.store.size()).toBe(0);
    const rot = c.call("pluginRotate", "demo") as { token: string };
    expect(rot.token).not.toBe(r.token);
    expect(rt.registry.authenticate(r.token).ok).toBe(false);
    c.call("pluginRevoke", "demo");
    expect((c.call("plugins") as LaPluginView[])[0]?.state).toBe("revoked");
    expect(() => c.call("pluginRotate", "demo")).toThrow();
    expect(c.sends.filter(([ch]) => ch === "la:plugins").length).toBeGreaterThan(3);
    for (const bad of ["../x", "", 5, "A".repeat(80)]) { expect(() => c.call("pluginRevoke", bad)).toThrow(); expect(() => c.call("pluginRotate", bad)).toThrow(); }
    expect(() => c.call("pluginSetEnabled", { id: "demo", enabled: "yes" })).toThrow();
    expect(() => c.call("pluginSetPermissions", { id: "demo" })).toThrow();
    expect(() => c.call("pluginRevoke", "khong-co")).toThrow();
  });

  it("action/dismiss kiểm tham số", () => {
    const c = ctx(); register(c.f);
    const rt = getLaRuntime();
    c.call("pluginCreate", { name: "demo", permissions: ["liveActivity.write", "actions.callback"] });
    rt.service.push("demo", act({ actions: [{ id: "go", label: "Go" }] }));
    expect(c.call("action", { activityId: "demo:a1", actionId: "go" })).toEqual({ delivered: false }); // không có WS
    for (const bad of [null, {}, { activityId: 5, actionId: "x" }, { activityId: "x".repeat(300), actionId: "a" }, { activityId: "a", actionId: "x".repeat(100) }]) expect(() => c.call("action", bad)).toThrow();
    expect(() => c.call("dismiss", 5)).toThrow();
    expect(() => c.call("dismiss", "")).toThrow();
    c.call("dismiss", "demo:a1");
    expect(rt.service.store.size()).toBe(0);
  });

  it("bí mật: không có SecretBox → từ chối rõ ràng; có → lưu, hasSecret, clear; không lộ giá trị; tham số chặt", () => {
    const c = ctx(); register(c.f);
    expect(() => c.call("setSecret", { connector: "obs", name: "password", value: "GIA-TRI-BI-MAT" })).toThrow(/mã hóa/);
    try { c.call("setSecret", { connector: "obs", name: "password", value: "GIA-TRI-BI-MAT" }); } catch (e) { expect((e as Error).message).not.toContain("GIA-TRI-BI-MAT"); }
    expect(c.call("hasSecret", { connector: "obs", name: "password" })).toBe(false);
    setLaSecretBox(box, join(dir, "s.json"));
    c.call("setSecret", { connector: "obs", name: "password", value: "GIA-TRI-BI-MAT" });
    expect(c.call("hasSecret", { connector: "obs", name: "password" })).toBe(true);
    expect(getLaRuntime().secrets.get("la.obs.password")).toBe("GIA-TRI-BI-MAT");
    c.call("clearSecret", { connector: "obs", name: "password" });
    expect(c.call("hasSecret", { connector: "obs", name: "password" })).toBe(false);
    for (const bad of [null, {}, { connector: "evil", name: "x", value: "v" }, { connector: "obs", name: "a b", value: "v" }, { connector: "obs", name: "x", value: "" }, { connector: "obs", name: "x", value: 5 }, { connector: "obs", name: "../x", value: "v" }, { connector: "obs", name: "x", value: "v".repeat(5000) }]) {
      expect(() => c.call("setSecret", bad), JSON.stringify(bad)).toThrow();
    }
    expect(() => c.call("hasSecret", { connector: "x", name: "y" })).toThrow();
    // kho cắm sau khi runtime đã tạo
    setLaSecretStore({ available: () => true, get: () => "v", set: () => {}, delete: () => {} });
    expect(c.call("hasSecret", { connector: "ha", name: "token" })).toBe(true);
  });

  it("status/connectors; connector đã đăng ký xuất hiện; cài đặt đổi → áp (bật cổng → nghe)", async () => {
    const conn: LaConnector = { id: "ci", start: () => {}, stop: () => {} };
    registerConnectors([conn]);
    const settings = mkSettings({ enabled: true });
    const c = ctx(settings); register(c.f);
    const rt = getLaRuntime();
    expect(c.call("status")).toMatchObject({ enabled: false, listening: false, pluginCount: 0, protocol: false });
    expect((c.call("connectors") as unknown[]).length).toBe(6);
    // host thật bật module
    c.f.host.register(rt.module);
    await c.f.host.startModule("liveactivity");
    const st = c.call("status") as { listening: boolean; port: number; enabled: boolean };
    expect(st.enabled && st.listening).toBe(true);
    // đổi cài đặt qua onSettings → tắt
    const next = mkSettings({ enabled: false });
    c.settingsCbs[0]!(next, settings);
    await new Promise((r) => setTimeout(r, 100));
    expect((c.call("status") as { listening: boolean }).listening).toBe(false);
    // cài đặt không đổi phần la → không làm gì
    c.settingsCbs[0]!(next, next);
    await c.f.host.stopModule("liveactivity");
  });

  it("laModule (lười): stop trước khi có runtime không tạo gì; start/stop qua host thật", async () => {
    await laModule.stop();
    const settings = mkSettings({ enabled: true });
    const host = new ModuleHost(() => settings);
    host.register(laModule);
    await host.startModule("liveactivity");
    expect(getLaRuntime().status().listening).toBe(true);
    await host.stopModule("liveactivity");
    expect(getLaRuntime().status().listening).toBe(false);
  });

  it("attachLaProtocol: chỉ đăng ký khi cài đặt `protocol` bật; xử lý argv", async () => {
    const app = { setAsDefaultProtocolClient: vi.fn(() => true), removeAsDefaultProtocolClient: vi.fn(() => true) };
    const openTab = vi.fn();
    const reg = attachLaProtocol(app, { openTab, showActivity: vi.fn(), startFocus: vi.fn() });
    expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalled();
    const settings = mkSettings({ protocol: false });
    const c = ctx(settings); register(c.f);
    c.settingsCbs[0]!(mkSettings({ protocol: true }), settings);
    expect(app.setAsDefaultProtocolClient).toHaveBeenCalledTimes(1);
    expect(reg.handleArgv(["x.exe", "island://open/live"])).toBe(true);
    expect(openTab).toHaveBeenCalledWith("live");
    c.settingsCbs[0]!(mkSettings({ protocol: false }), mkSettings({ protocol: true }));
    expect(app.removeAsDefaultProtocolClient).toHaveBeenCalledTimes(1);
    expect(reg.handleArgv(["x.exe", "island://open/live"])).toBe(false);
  });
});
