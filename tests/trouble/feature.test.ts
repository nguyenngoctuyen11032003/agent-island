import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  island: { isVisible: () => true, getBounds: () => ({ x: 700, y: 0, width: 520, height: 300 }), isDestroyed: () => false } as Record<string, unknown> | null,
  hotkeyFailed: [] as string[],
  fullscreen: false,
  modules: {} as Record<string, boolean>,
  registered: new Set<string>(),
  fgLine: undefined as string | undefined,
  fgStarts: 0, fgStops: 0,
  adapters: [] as unknown[],
  sessions: [] as Array<{ state: string; lastEventAt: number }>,
  notifAccess: { status: "Allowed", running: true, mirror: true, count: 0 },
  pushed: [] as unknown[],
  listed: true,
  inbox: [] as Array<{ label: string; status: string }>,
  placement: { displayId: 1, fellBack: false } as { displayId: number; fellBack: boolean } | null,
  refreshed: 0,
  opened: [] as string[],
  smart: "normal" as "normal" | "orb" | "hidden",
  spool: "",
  focusing: false,
}));

vi.mock("electron", () => ({
  globalShortcut: { isRegistered: (a: string) => h.registered.has(a) },
  screen: {},
  shell: { openExternal: async (u: string) => { h.opened.push(u); } },
}));
vi.mock("node:child_process", async (orig) => ({ ...(await orig<typeof import("node:child_process")>()), execFile: (_c: string, _a: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => { cb(null, "v22.1.0\n"); return {}; } }));
vi.mock("../../src/main/app/agents-hub", () => ({ hub: { get adapters() { return { status: async () => h.adapters }; } } }));
vi.mock("../../src/main/app/context", () => ({
  ctx: { get island() { return h.island; }, get hotkeyFailed() { return h.hotkeyFailed; }, get fullscreenWatch() { return { isFullscreen: () => h.fullscreen }; } },
  modOn: (id: string) => h.modules[id] !== false,
  store: { all: () => h.sessions },
}));
vi.mock("../../src/main/focus/suppress", () => ({ getFocusState: () => ({ phase: h.focusing ? "focus" : "idle" }) }));
vi.mock("../../src/main/integrate", () => ({ alive: (w: unknown) => !!w }));
vi.mock("../../src/main/modules/inbox", () => ({ getInbox: () => ({ health: () => h.inbox }) }));
vi.mock("../../src/main/modules/notifications", () => ({
  notifAccess: () => h.notifAccess,
  notifList: () => (h.listed ? h.pushed.map((_, i) => ({ id: `i${i + 1}` })) : []),
  pushNotification: (n: unknown) => { h.pushed.push(n); return h.modules.notifications === false ? false : { id: `i${h.pushed.length}` }; },
}));
vi.mock("../../src/main/placement", () => ({
  boundPlacement: () => ({ last: () => h.placement, refresh: () => { h.refreshed++; return {}; } }),
  realScreen: () => ({}),
  listDisplays: () => [{ id: 1, label: "Chính", primary: true, scaleFactor: 1.5, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, internal: true }],
  configFromSettings: (s: { display?: unknown }) => ({ choice: s.display ?? "primary" }),
}));
vi.mock("../../src/main/profiles/foreground-shared", () => ({
  sharedForegroundProbe: () => ({ start: (_o: unknown, onLine: (l: string) => void) => { h.fgStarts++; if (h.fgLine !== undefined) { const l = h.fgLine; queueMicrotask(() => onLine(l)); } return () => { h.fgStops++; }; } }),
}));
vi.mock("../../src/main/paths", () => ({ get SPOOL_FILE() { return h.spool; } }));
vi.mock("../../src/main/features/smart", () => ({ smartHolds: () => h.smart }));

import { TROUBLE_CHANNELS, TROUBLE_IDS, type CheckResult } from "../../src/core/trouble-model";
import { register, runCheck } from "../../src/main/features/trouble";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";

let dir: string; let srv: Server; let livePort = 0; let deadPort = 0;
let settings: Settings; let handlers: Map<string, (...a: unknown[]) => unknown>; let status: Record<string, { status: string; error?: string }>; let dnd = false;
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a) as Promise<unknown> | unknown;
const codes = (r: CheckResult) => r.findings.map((f) => f.code);
const lvl = (r: CheckResult, code: string) => r.findings.find((f) => f.code === code)?.level;

const mk = (over: Record<string, unknown> = {}, features: Record<string, unknown> = {}): Settings => {
  const f = loadFeatures(undefined) as Record<string, Record<string, unknown>>;
  for (const [k, v] of Object.entries(features)) f[k] = { ...f[k], ...(v as object) };
  return { ...structuredClone(DEFAULTS), features: f, port: livePort, ...over } as unknown as Settings;
};
const fc = (): FeatureContext => ({
  id: "trouble", settings: () => settings, host: { status: () => status, dndRequested: () => dnd } as never,
  handle: (c, fn) => { handlers.set(c, fn as never); }, send: () => {}, broadcast: () => {}, log: () => {}, onSettings: () => () => {},
});
const fg = (o: Record<string, unknown>) => JSON.stringify({ exe: "code", path: "C:\\x.exe", cls: "Chrome_WidgetWin_1", covers: false, zoomed: true, ignored: false, qns: 5, ...o });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ai-trouble-"));
  srv = createServer(() => {});
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  livePort = (srv.address() as { port: number }).port;
  const tmp = createServer(); await new Promise<void>((r) => tmp.listen(0, "127.0.0.1", r)); deadPort = (tmp.address() as { port: number }).port; await new Promise<void>((r) => tmp.close(() => r()));
});
afterAll(async () => { await new Promise<void>((r) => srv.close(() => r())); rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  h.island = { isVisible: () => true, getBounds: () => ({ x: 700, y: 0, width: 520, height: 300 }), isDestroyed: () => false };
  h.hotkeyFailed = []; h.fullscreen = false; h.modules = { notifications: true, agents: true }; h.registered = new Set(); h.fgLine = fg({}); h.fgStarts = 0; h.fgStops = 0;
  h.adapters = []; h.sessions = []; h.notifAccess = { status: "Allowed", running: true, mirror: true, count: 0 }; h.pushed = []; h.listed = true; h.inbox = [];
  h.placement = { displayId: 1, fellBack: false }; h.refreshed = 0; h.opened = []; h.smart = "normal"; h.focusing = false; dnd = false; status = {};
  h.spool = join(dir, "spool.ndjson");
  settings = mk(); handlers = new Map(); register(fc());
});

describe("kênh và kiểm tham số", () => {
  it("đăng ký đúng ba kênh trong tiền tố trouble:", () => {
    expect([...handlers.keys()].sort()).toEqual(Object.values(TROUBLE_CHANNELS).sort());
    expect(call(TROUBLE_CHANNELS.list)).toEqual([...TROUBLE_IDS]);
  });
  it("run: id lạ → null và không dò gì; fix: chỉ hành động của main, goto-* hoặc chuỗi lạ bị từ chối", async () => {
    for (const bad of ["lạ", 5, null, undefined, { id: "hooks" }, "__proto__"]) expect(await call(TROUBLE_CHANNELS.run, bad)).toBeNull();
    expect(h.fgStarts).toBe(0);
    for (const bad of ["goto-agents", "ms-settings:privacy", "calc.exe", 7, null]) expect(await call(TROUBLE_CHANNELS.fix, bad)).toEqual({ ok: false });
    expect(h.opened).toEqual([]); expect(h.refreshed).toBe(0);
  });
  it("run trả CheckResult hợp lệ cho cả 5 mục (không ném lỗi, có mức và thời gian)", async () => {
    for (const id of TROUBLE_IDS) {
      const r = (await call(TROUBLE_CHANNELS.run, id)) as CheckResult;
      expect(r.id).toBe(id); expect(r.findings.length).toBeGreaterThan(0); expect(r.ms).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("thông báo", () => {
  it("module bật: gửi ĐÚNG một thông báo thử và thấy nó trong danh sách → testOk; qns 5 → winAccepts", async () => {
    const r = await runCheck(fc(), "notifications");
    expect(h.pushed).toHaveLength(1);
    expect(codes(r)).toEqual(expect.arrayContaining(["testOk", "winAccepts"]));
    expect(h.fgStops).toBe(h.fgStarts); // probe luôn được dừng
  });
  it("Focus Assist (qns 6) → focusAssist warn + nút mở Cài đặt Windows", async () => {
    h.fgLine = fg({ qns: 6 });
    const r = await runCheck(fc(), "notifications");
    expect(r.findings.find((f) => f.code === "focusAssist")).toMatchObject({ level: "warn", fix: ["open-win-notifications"] });
  });
  it("module tắt → không gửi thông báo thử, báo moduleOff", async () => {
    h.modules.notifications = false;
    const r = await runCheck(fc(), "notifications");
    expect(h.pushed).toHaveLength(0);
    expect(lvl(r, "moduleOff")).toBe("warn");
  });
  it("thông báo không có trong danh sách → testFail (bad)", async () => {
    h.listed = false;
    expect(lvl(await runCheck(fc(), "notifications"), "testFail")).toBe("bad");
  });
  it("quyền Windows bị từ chối khi đang bật chép; Không làm phiền của người dùng/module/phiên tập trung", async () => {
    settings = mk({ dndUntil: Date.now() + 60_000 }, { notifications: { mirrorConsent: true, mirrorWindows: true } });
    h.notifAccess = { status: "Denied", running: true, mirror: true, count: 0 };
    dnd = true; h.focusing = true;
    const r = await runCheck(fc(), "notifications");
    expect(lvl(r, "accessDenied")).toBe("bad"); expect(lvl(r, "dndManual")).toBe("warn"); expect(lvl(r, "dndHost")).toBe("info"); expect(lvl(r, "focusSession")).toBe("info");
  });
  it("nguồn hộp thư lỗi được liệt kê; nguồn tốt thì không", async () => {
    h.inbox = [{ label: "Zalo", status: "needs-auth" }, { label: "Teams", status: "ok" }, { label: "Mail", status: "failing" }];
    const r = await runCheck(fc(), "notifications");
    expect(r.findings.filter((f) => f.code === "sourceBad").map((f) => f.params?.label)).toEqual(["Zalo", "Mail"]);
  });
  it("không dò được cửa sổ phía trước (probe im lặng) → vẫn xong, qnsUnknown, không treo", async () => {
    vi.useFakeTimers();
    try {
      h.fgLine = undefined;
      const p = runCheck(fc(), "notifications");
      await vi.advanceTimersByTimeAsync(5000);
      const r = await p;
      expect(codes(r)).toContain("qnsUnknown");
      expect(h.fgStops).toBe(h.fgStarts);
    } finally { vi.useRealTimers(); }
  });
});

describe("hook", () => {
  const claude = { id: "claude", name: "Claude Code", found: true, caps: { install: true }, hooksInstalled: true, hookState: { permissions: false } };
  it("máy chủ đang nghe + Node chạy được + hook đã cài + có sự kiện → toàn ok", async () => {
    h.adapters = [claude]; h.sessions = [{ state: "running", lastEventAt: Date.now() - 60_000 }, { state: "ended", lastEventAt: 1 }];
    const r = await runCheck(fc(), "hooks");
    expect(codes(r)).toEqual(["serverOk", "hookOk", "lastEvent"]);
    expect(r.findings[2]!.params).toMatchObject({ live: 1 });
    expect(r.level).toBe("ok");
  });
  it("cổng không có ai nghe → serverDown; hook chưa cài → hookMissing; spool có dữ liệu → spool", async () => {
    settings = mk({ port: deadPort });
    h.adapters = [{ ...claude, hooksInstalled: false }];
    writeFileSync(h.spool, "x".repeat(3000));
    const r = await runCheck(fc(), "hooks");
    expect(lvl(r, "serverDown")).toBe("bad"); expect(lvl(r, "hookMissing")).toBe("warn"); expect(r.findings.find((f) => f.code === "spool")?.params).toEqual({ kb: 3 });
    rmSync(h.spool);
  });
  it("hook cũ → hookOutdated; chưa có agent nào cài → không có 'noEvents' vô nghĩa", async () => {
    h.adapters = [{ ...claude, hookState: { outdated: true } }];
    expect(lvl(await runCheck(fc(), "hooks"), "hookOutdated")).toBe("warn");
    h.adapters = [{ ...claude, hooksInstalled: false }];
    expect(codes(await runCheck(fc(), "hooks"))).not.toContain("noEvents");
  });
  it("adapters:status lỗi/rỗng không làm sập kiểm tra", async () => {
    h.adapters = [];
    await expect(runCheck(fc(), "hooks")).resolves.toMatchObject({ id: "hooks" });
  });
});

describe("màn hình", () => {
  it("island đúng chỗ → placedOk; cửa sổ nằm ngoài mọi màn hình → offscreen; cửa sổ mất → islandGone", async () => {
    expect(codes(await runCheck(fc(), "display"))).toContain("placedOk");
    h.island = { isVisible: () => true, getBounds: () => ({ x: 9000, y: 0, width: 520, height: 300 }) };
    expect(lvl(await runCheck(fc(), "display"), "offscreen")).toBe("bad");
    h.island = null;
    expect(codes(await runCheck(fc(), "display"))).toEqual(["islandGone"]);
  });
  it("màn hình đã chọn không còn → chosenMissing", async () => {
    settings = mk({ display: 7 }); h.placement = { displayId: 1, fellBack: true };
    expect(lvl(await runCheck(fc(), "display"), "chosenMissing")).toBe("warn");
  });
  it("fix replace-island gọi refresh() đúng một lần; không có island → ok:false", async () => {
    expect(await call(TROUBLE_CHANNELS.fix, "replace-island")).toEqual({ ok: true });
    expect(h.refreshed).toBe(1);
    h.island = null;
    expect(await call(TROUBLE_CHANNELS.fix, "replace-island")).toEqual({ ok: false });
    expect(h.refreshed).toBe(1);
  });
});

describe("phím tắt", () => {
  it("phím đã đăng ký → registeredOk; bị chiếm (hotkeyFailed) → taken; trùng nhau → duplicate", async () => {
    settings = mk({ hotkey: "CommandOrControl+Alt+K", assistantHotkey: "CommandOrControl+Alt+G", voiceHotkey: "", liveHotkey: "", launcherHotkey: "" });
    h.registered = new Set(["CommandOrControl+Alt+K", "CommandOrControl+Alt+G"]);
    expect(codes(await runCheck(fc(), "hotkeys"))).toContain("registeredOk");
    h.hotkeyFailed = ["CommandOrControl+Alt+G"]; h.registered.delete("CommandOrControl+Alt+G");
    const taken = await runCheck(fc(), "hotkeys");
    expect(taken.findings.find((f) => f.code === "taken")?.params).toMatchObject({ key: "assistantHotkey" });
    h.hotkeyFailed = [];
    settings = mk({ hotkey: "CommandOrControl+Alt+K", assistantHotkey: "Alt+CommandOrControl+K", voiceHotkey: "", liveHotkey: "", launcherHotkey: "" });
    expect(lvl(await runCheck(fc(), "hotkeys"), "duplicate")).toBe("bad");
  });
  it("module Trợ lý tắt → phím của nó không bị xét", async () => {
    h.modules.assistant = false;
    settings = mk({ hotkey: "CommandOrControl+Alt+K", assistantHotkey: "CommandOrControl+Alt+K", voiceHotkey: "", liveHotkey: "", launcherHotkey: "" });
    h.registered = new Set(["CommandOrControl+Alt+K"]);
    expect(codes(await runCheck(fc(), "hotkeys"))).not.toContain("duplicate");
  });
});

describe("game / toàn màn hình", () => {
  // Các ca dưới đây xét lúc người dùng ĐÃ bật "ẩn khi ứng dụng khác toàn màn hình" (mặc định mới là tắt).
  beforeEach(() => { settings = mk({}, { peeks: { avoidFullscreen: true } }); });
  const game = (o: Record<string, unknown> = {}) => fg({ exe: "hades", covers: true, zoomed: false, qns: 5, ...o });
  it("không có gì chặn → noFullscreenNow", async () => {
    expect(codes(await runCheck(fc(), "fullscreen"))).toEqual(["noFullscreenNow"]);
  });
  it("cửa sổ phía trước là chính Agent Island (Cài đặt) → selfForeground thay vì khẳng định không có gì chặn", async () => {
    h.fgLine = fg({ exe: "electron", path: process.execPath });
    expect(codes(await runCheck(fc(), "fullscreen"))).toEqual(["selfForeground"]);
    h.fgLine = fg({ exe: "electron", path: "" }); // không đọc được đường dẫn: so theo tên tệp chạy
    const own = process.execPath.split(/[\\/]/).pop()!.replace(/\.exe$/i, "").toLowerCase();
    h.fgLine = fg({ exe: own, path: "" });
    expect(codes(await runCheck(fc(), "fullscreen"))).toEqual(["selfForeground"]);
  });
  it("island đang nhường chỗ cho game → yielding kèm tên tiến trình", async () => {
    h.fgLine = game(); h.fullscreen = true;
    expect((await runCheck(fc(), "fullscreen")).findings.find((f) => f.code === "yielding")?.params).toEqual({ exe: "hades" });
  });
  it("tính năng nhường chỗ tắt + game toàn màn hình → avoidOff; Direct3D độc quyền (qns 3) → exclusive*", async () => {
    settings = mk({}, { peeks: { avoidFullscreen: false } });
    h.fgLine = game();
    expect(lvl(await runCheck(fc(), "fullscreen"), "avoidOff")).toBe("info"); // mặc định tắt: island hiện là đúng ý, không phải lỗi
    h.fgLine = game({ qns: 3 });
    expect(lvl(await runCheck(fc(), "fullscreen"), "exclusiveAvoidOff")).toBe("warn");
  });
  it("ngoại lệ và Island thông minh được phản ánh", async () => {
    settings = mk({}, { peeks: { avoidFullscreen: true, fullscreenExceptions: ["hades.exe"] } });
    h.fgLine = game(); h.smart = "orb";
    expect(codes(await runCheck(fc(), "fullscreen"))).toEqual(expect.arrayContaining(["excepted", "orbMode"]));
  });
  it("probe không trả gì → probeFail (trên Windows) và dừng probe", async () => {
    vi.useFakeTimers();
    try {
      h.fgLine = undefined;
      const p = runCheck(fc(), "fullscreen");
      await vi.advanceTimersByTimeAsync(5000);
      const r = await p;
      if (process.platform === "win32") expect(lvl(r, "probeFail")).toBe("warn");
      expect(h.fgStops).toBe(h.fgStarts);
    } finally { vi.useRealTimers(); }
  });
});

describe("fix mở Cài đặt Windows", () => {
  it("chỉ mở URI cố định ms-settings:*; trên nền khác Windows thì không làm gì", async () => {
    const r = [await call(TROUBLE_CHANNELS.fix, "open-win-notifications"), await call(TROUBLE_CHANNELS.fix, "open-win-privacy-notifications"), await call(TROUBLE_CHANNELS.fix, "open-win-display")];
    if (process.platform === "win32") { expect(r).toEqual([{ ok: true }, { ok: true }, { ok: true }]); expect(h.opened).toEqual(["ms-settings:notifications", "ms-settings:privacy-notifications", "ms-settings:display"]); }
    else expect(h.opened).toEqual([]);
  });
});
