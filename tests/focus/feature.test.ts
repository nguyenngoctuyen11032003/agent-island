import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ dir: "", mods: {} as Record<string, unknown>, quit: [] as Array<() => void> }));
vi.mock("electron", () => ({ app: { on: (ev: string, fn: () => void) => { if (ev === "before-quit") hoisted.quit.push(fn); } } }));
vi.mock("../../src/main/app/context", () => ({ mods: hoisted.mods }));
vi.mock("../../src/main/paths", () => ({ get DATA_DIR() { return hoisted.dir; } }));

import { FOCUS_CHANNELS, type FocusSessionState, type FocusStats } from "../../src/core/m8-types";
import { register } from "../../src/main/features/focus";
import { getFocusState as focusState, suppressFocusNotification } from "../../src/main/focus/suppress";
import { parseApps, parseStart } from "../../src/main/focus/validate";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { createPomodoro } from "../../src/main/modules/pomodoro";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";

const MIN = 60_000;
const T0 = new Date(2026, 5, 10, 9, 0, 0).getTime();
let settings: Settings;
let handlers: Map<string, (...a: unknown[]) => unknown>;
let broadcasts: Array<[string, unknown]>;
let settingsCbs: Array<(n: Settings, p: Settings) => void>;
let pomo: ReturnType<typeof createPomodoro>;
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!(...a) as never;

const mkSettings = (focus: Record<string, unknown> = {}): Settings => { const features = loadFeatures(undefined) as Record<string, unknown>; features.focus = { ...(features.focus as object), ...focus }; return { ...structuredClone(DEFAULTS), features } as Settings; };

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(T0);
  hoisted.dir = mkdtempSync(join(tmpdir(), "ai-focus-"));
  hoisted.quit.length = 0;
  settings = mkSettings();
  handlers = new Map(); broadcasts = []; settingsCbs = [];
  pomo = createPomodoro();
  pomo.start({ settings: () => settings, emit: () => {}, remove: () => {}, setData: () => {}, setDnd: () => {}, chime: () => {}, isExpanded: () => false, log: () => {} } as never);
  hoisted.mods.pomodoroMod = pomo;
  const f: FeatureContext = {
    id: "focus", settings: () => settings, host: {} as never,
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: vi.fn(), broadcast: (ch, d) => { broadcasts.push([ch, d]); }, log: vi.fn(),
    onSettings: (cb) => { settingsCbs.push(cb); return () => {}; },
  };
  register(f);
});
afterEach(() => { pomo.stop(); vi.useRealTimers(); rmSync(hoisted.dir, { recursive: true, force: true }); });

describe("feature focus", () => {
  it("đăng ký đúng FOCUS_CHANNELS, không kênh thừa", () => {
    expect([...handlers.keys()].sort()).toEqual(FOCUS_CHANNELS.map((c) => `focus:${c}`).sort());
  });
  it("start → state → stop; phát focus:state mỗi lần đổi", () => {
    expect(call("focus:state")).toMatchObject({ phase: "idle" });
    const r = call("focus:start", { task: "Viết báo cáo", minutes: 30, taskId: "t-1", subject: "toan" }) as { ok: boolean; state: FocusSessionState };
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ phase: "focus", task: "Viết báo cáo", taskId: "t-1", subject: "toan", endsAt: T0 + 30 * MIN });
    expect(focusState().phase).toBe("focus");
    vi.advanceTimersByTime(6 * MIN);
    const stopped = call("focus:stop") as { ok: boolean; state: FocusSessionState };
    expect(stopped).toMatchObject({ ok: true, state: { phase: "idle" } });
    expect(broadcasts.map(([c, d]) => `${c}:${(d as FocusSessionState).phase}`)).toEqual(["focus:state:focus", "focus:state:idle"]);
    const st = call("focus:stats") as FocusStats;
    expect(st).toMatchObject({ todayMs: 6 * MIN, sessionsToday: 1, byTask: [{ task: "Viết báo cáo", ms: 6 * MIN }] });
  });
  it("start không tham số: dùng focusMinutes, tên rỗng", () => {
    expect(call("focus:start")).toMatchObject({ ok: true, state: { phase: "focus", task: "" } });
    expect(pomo.state().totalMs).toBe(settings.focusMinutes * MIN);
  });
  it("tham số lạ bị từ chối, không đổi trạng thái", () => {
    const bad: unknown[] = [5, "x", [], { task: 5 }, { task: "x".repeat(500) }, { minutes: "5" }, { minutes: 0 }, { minutes: 601 }, { minutes: NaN }, { taskId: "a b" }, { taskId: 3 }, { subject: "Toán!" }, { subject: "A" }];
    for (const b of bad) expect(call("focus:start", b), JSON.stringify(b)).toEqual({ ok: false, error: "invalid" });
    expect(pomo.state().mode).toBe("idle");
  });
  it("tắt tính năng trong cài đặt: start trả disabled", () => {
    settings = mkSettings({ enabled: false });
    expect(call("focus:start", { task: "a" })).toEqual({ ok: false, error: "disabled" });
  });
  it("setTask đổi tên giữa phiên, kiểm chặt tham số", () => {
    call("focus:start", { task: "a" });
    expect(call("focus:setTask", " b ", "t9")).toMatchObject({ ok: true, state: { task: "b", taskId: "t9" } });
    expect(call("focus:setTask", 5)).toEqual({ ok: false, error: "invalid" });
    expect(call("focus:setTask", "x", "bad id")).toEqual({ ok: false, error: "invalid" });
    expect(call("focus:setTask", "x".repeat(401))).toEqual({ ok: false, error: "invalid" });
    expect(call("focus:setTask", "c", null)).toMatchObject({ ok: true, state: { task: "c" } });
  });
  it("setBlocked: chuẩn hóa, chặn đúng ứng dụng trong phiên; tham số lạ bị từ chối", () => {
    call("focus:start", { task: "a" });
    expect(call("focus:setBlocked", ["Slack.exe", "ZALO", "slack"])).toEqual({ ok: true, apps: ["slack", "zalo"] });
    expect(suppressFocusNotification("Slack")).toBe(true);
    expect(suppressFocusNotification(["x", "zalo.exe"])).toBe(true);
    expect(suppressFocusNotification("chrome")).toBe(false);
    for (const b of [undefined, "slack", [1], [{}], Array.from({ length: 65 }, () => "a"), ["x".repeat(121)]]) expect(call("focus:setBlocked", b)).toEqual({ ok: false, error: "invalid" });
    call("focus:stop");
    expect(suppressFocusNotification("Slack")).toBe(false);
  });
  it("blockApps trong cài đặt áp dụng cho phiên mới; đổi cài đặt giữa phiên cập nhật", () => {
    settings = mkSettings({ blockApps: ["teams.exe"] });
    call("focus:start", { task: "a" });
    expect(focusState().blockedApps).toEqual(["teams"]);
    expect(suppressFocusNotification("Teams")).toBe(true);
    const prev = settings;
    settings = mkSettings({ blockApps: ["zalo"] });
    for (const cb of settingsCbs) cb(settings, prev);
    expect(suppressFocusNotification("Teams")).toBe(false);
    expect(suppressFocusNotification("zalo")).toBe(true);
  });
  it("Pomodoro cũ (pomodoro:begin kiểu begin()) vẫn chạy và hiện trong state/thống kê", () => {
    pomo.begin("focus", 10, "Học bài");
    expect(call("focus:state")).toMatchObject({ phase: "focus", task: "Học bài" });
    vi.advanceTimersByTime(3 * MIN);
    pomo.cancel();
    expect((call("focus:stats") as FocusStats).todayMs).toBe(3 * MIN);
  });
  it("before-quit ghi nốt focus.json ngay (không chờ lưu gộp)", () => {
    call("focus:start", { task: "a" }); vi.advanceTimersByTime(2 * MIN); call("focus:stop");
    expect(() => readFileSync(join(hoisted.dir, "focus.json"), "utf8")).toThrow();
    hoisted.quit.forEach((fn) => fn());
    expect(JSON.parse(readFileSync(join(hoisted.dir, "focus.json"), "utf8")).v).toBe(1);
  });
});

describe("validate", () => {
  it("parseStart: hợp lệ", () => {
    expect(parseStart(undefined)).toEqual({ task: "" });
    expect(parseStart({ task: "a", minutes: 25, taskId: "x_1", subject: "toan" })).toEqual({ task: "a", minutes: 25, taskId: "x_1", subject: "toan" });
  });
  it("parseApps", () => {
    expect(parseApps(["a"])).toEqual(["a"]);
    expect(parseApps("a")).toBeNull();
  });
});

describe("cầu suppress (cho module Thông báo / hồ sơ)", () => {
  it("chưa đăng ký / đã gỡ: idle và không chặn gì, kể cả khi hàm thật ném lỗi", async () => {
    const { setFocusBridge, getFocusState, suppressFocusNotification: sup } = await import("../../src/main/focus/suppress");
    setFocusBridge(null);
    expect(getFocusState().phase).toBe("idle");
    expect(sup("slack")).toBe(false);
    setFocusBridge({ suppress: () => { throw new Error("x"); }, state: () => { throw new Error("y"); } });
    expect(sup("slack")).toBe(false);
    expect(getFocusState().phase).toBe("idle");
  });
});
