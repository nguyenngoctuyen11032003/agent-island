import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  island: { setContentProtection: vi.fn(), hide: vi.fn(), showInactive: vi.fn(), isDestroyed: () => false } as Record<string, unknown>,
  appSettings: { hideFromCapture: false } as Record<string, unknown>,
  applied: [] as unknown[],
  fgCb: undefined as undefined | ((l: string) => void),
  profile: { game: false } as { game: boolean },
}));
vi.mock("electron", () => ({ powerMonitor: { on: () => {}, getSystemIdleTime: () => 0 } }));
vi.mock("../../src/main/app/context", () => ({ ctx: { get island() { return h.island; }, get settings() { return h.appSettings; }, fullscreenWatch: null } }));
vi.mock("../../src/main/app/settings-apply", () => ({ applySettings: async (s: unknown) => { h.applied.push(s); } }));
vi.mock("../../src/main/integrate", () => ({ alive: (w: unknown) => !!w }));
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {} }));
vi.mock("../../src/main/modules/profile", () => ({ profileSnapshot: () => ({ state: { primary: h.profile.game ? "game" : "normal" } }) }));
vi.mock("../../src/main/profiles/foreground-shared", () => ({
  sharedForegroundProbe: () => ({ start: (_o: unknown, onLine: (l: string) => void) => { h.fgCb = onLine; return () => { h.fgCb = undefined; }; } }),
}));
vi.mock("../../src/main/smart/process-list", () => ({ listCaptureProcesses: async () => new Set<string>() }));
vi.mock("../../src/main/smart/capture-keys", () => ({ createCaptureKeys: () => ({ start() {}, stop() {}, running: () => true, listProcesses: async () => new Set<string>() }) }));

import { SMART_CHANNELS } from "../../src/core/smart-types";
import { register } from "../../src/main/features/smart";
import { setCuService } from "../../src/main/cu";
import { controlCu } from "../../src/main/cu/control";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { fragmentOf, loadFeatures } from "../../src/main/settings-fragments";
import smart from "../../src/main/settings-fragments/smart";

let settings: Settings;
let handlers: Map<string, (...a: unknown[]) => unknown>;
let broadcasts: Array<[string, unknown]>;
let cbs: Array<(n: Settings, p: Settings) => void>;
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!(...a) as never;
const mk = (smartPatch: Record<string, unknown> = {}): Settings => { const features = loadFeatures(undefined) as Record<string, unknown>; features.smart = { ...(features.smart as object), hideOnCapture: true, ...smartPatch }; return { ...structuredClone(DEFAULTS), features } as Settings; };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.applied.length = 0; h.fgCb = undefined; h.profile.game = false; h.appSettings = { hideFromCapture: false };
  settings = mk(); handlers = new Map(); broadcasts = []; cbs = [];
  register({
    id: "smart", settings: () => settings, host: {} as never,
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: vi.fn(), broadcast: (ch, d) => { broadcasts.push([ch, d]); }, log: vi.fn(),
    onSettings: (cb) => { cbs.push(cb); return () => {}; },
  } as FeatureContext);
  vi.advanceTimersByTime(1);
});

describe("feature smart (IPC)", () => {
  it("đăng ký đúng các kênh của hợp đồng, không kênh thừa", () => {
    expect([...handlers.keys()].sort()).toEqual([SMART_CHANNELS.expand, SMART_CHANNELS.get, SMART_CHANNELS.setOverride, "smart:input", "smart:status"].sort());
  });
  it("smart:get trả SmartState bình thường lúc đầu", () => {
    expect(call("smart:get")).toEqual({ mode: "normal", reason: "none", captureProtected: false, assistant: "idle", level: 0, attention: 0 });
  });
  it("smart:input kiểm chặt tham số unknown", () => {
    for (const bad of [null, 1, "x", { pinned: 1 }, { assistant: "?" }, { attention: 9 }]) expect(call("smart:input", bad)).toBe(false);
    expect(call("smart:input", { assistant: "speaking", pinned: false })).toBe(true);
  });
  it("trợ lý nói + chưa ghim → orb, phát smart:state cho mọi cửa sổ; bấm Orb → bung và trả trạng thái mới", () => {
    call("smart:input", { assistant: "speaking", pinned: false });
    expect(call("smart:get")).toMatchObject({ mode: "orb", reason: "assistant-unpinned", assistant: "speaking" });
    expect(broadcasts.filter(([c]) => c === "smart:state").at(-1)![1]).toMatchObject({ mode: "orb" });
    expect(call("smart:expand")).toMatchObject({ mode: "normal" });
  });
  it("smart:set-override vá cài đặt qua applySettings; tham số sai → null và không đụng cài đặt", () => {
    expect(call("smart:set-override", "Game.exe", "orb")).toEqual([{ app: "game", mode: "orb" }]);
    expect(h.applied).toHaveLength(1);
    const applied = h.applied[0] as Settings;
    expect(fragmentOf(applied, smart).overrides).toEqual([{ app: "game", mode: "orb" }]);
    expect(call("smart:set-override", "", "orb")).toBeNull();
    expect(call("smart:set-override", "a", "bogus")).toBeNull();
    expect(call("smart:set-override", { app: "x" }, "orb")).toBeNull();
    expect(h.applied).toHaveLength(1);
  });
  it("smart:status gồm state, nguồn chụp, ứng dụng gần đây", () => {
    h.fgCb?.(JSON.stringify({ exe: "hades", path: "", cls: "x", covers: true, zoomed: false, ignored: false }));
    const st = call("smart:status") as { state: unknown; sources: unknown[]; recent: string[]; keys: boolean };
    expect(st.recent).toEqual(["hades"]);
    expect(st.sources).toEqual([]);
    expect(typeof st.keys).toBe("boolean");
  });
});

describe("feature smart: bảo vệ chụp phối hợp với hideFromCapture", () => {
  const prot = h.island.setContentProtection as ReturnType<typeof vi.fn>;
  it("Snipping Tool tiền cảnh → setContentProtection(true); rời đi → false (hideFromCapture đang tắt)", () => {
    h.fgCb?.(JSON.stringify({ exe: "snippingtool", path: "", cls: "x", covers: false, zoomed: false, ignored: false }));
    expect(prot.mock.calls.at(-1)).toEqual([true]);
    h.fgCb?.(JSON.stringify({ exe: "notepad", path: "", cls: "x", covers: false, zoomed: false, ignored: false }));
    vi.advanceTimersByTime(2000);
    expect(prot.mock.calls.at(-1)).toEqual([false]);
  });
  it("người dùng bật 'luôn ẩn khỏi ảnh chụp' → luôn true, kể cả khi Island thông minh không thấy chụp", () => {
    h.appSettings = { hideFromCapture: true };
    const next = mk(); const prev = mk({ orbOnGame: false });
    for (const cb of cbs) cb(next, prev);
    expect(prot.mock.calls.at(-1)).toEqual([true]);
  });
  it("applySettings (đặt lại protection theo hideFromCapture) được chỉnh lại ngay trong onSettings khi đang chụp", () => {
    h.fgCb?.(JSON.stringify({ exe: "sharex", path: "", cls: "x", covers: false, zoomed: false, ignored: false }));
    expect(prot.mock.calls.at(-1)).toEqual([true]);
    // applySettings của app đặt false rồi gọi các listener
    (h.island.setContentProtection as (v: boolean) => void)(false);
    for (const cb of cbs) cb(settings, settings);
    expect(prot.mock.calls.at(-1)).toEqual([true]);
  });
  it("tắt công tắc tổng → bảo vệ trả về đúng hideFromCapture (false), không còn nghe tiền cảnh", () => {
    h.fgCb?.(JSON.stringify({ exe: "sharex", path: "", cls: "x", covers: false, zoomed: false, ignored: false }));
    const off = mk({ enabled: false });
    const prev = settings; settings = off;
    for (const cb of cbs) cb(off, prev);
    expect(prot.mock.calls.at(-1)).toEqual([false]);
    expect(h.fgCb).toBeUndefined();
  });
});

describe("feature smart: phiên điều khiển máy mở mãi không giữ app ẩn khỏi ảnh chụp", () => {
  const prot = h.island.setContentProtection as ReturnType<typeof vi.fn>;
  const status = (session: unknown) => ({ session }) as never;
  afterEach(() => { setCuService(null); controlCu(status(null)); });
  it("phiên chỉ đang chờ đơn → không ẩn; đang điều khiển → ẩn; xong thì thôi", () => {
    setCuService({ connection: () => ({ port: 1, token: "t" }) } as never);
    controlCu(status({ state: "armed", current: null, prompt: null }));
    for (const cb of cbs) cb(settings, settings);
    expect(prot.mock.calls.at(-1)).toEqual([false]);
    controlCu(status({ state: "running", current: "click", prompt: null }));
    expect(prot.mock.calls.at(-1)).toEqual([true]);
    controlCu(status({ state: "armed", current: null, prompt: null }));
    expect(prot.mock.calls.at(-1)).toEqual([false]);
  });
});
