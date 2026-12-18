import { describe, expect, it } from "vitest";
import { readOnbEnv } from "../../src/main/features/onb";
import { countCalendars, countInboxSources, createOnbApi, micFailReason, normalizeClaudeCli, normalizeOnbEnv, openMicOnce, probeMic, type MediaLike, type OnbTransport } from "../../src/renderer/onboarding/onbApi";

const stream = () => { const stopped: number[] = []; return { s: { getTracks: () => [{ stop: () => stopped.push(1) }, { stop: () => stopped.push(2) }] }, stopped }; };

describe("thăm dò micro (chỉ đọc, không thu âm)", () => {
  it("đếm micro và đọc quyền", async () => {
    const nav: MediaLike = { mediaDevices: { enumerateDevices: async () => [{ kind: "audioinput" }, { kind: "videoinput" }, { kind: "audioinput" }], getUserMedia: async () => stream().s }, permissions: { query: async () => ({ state: "granted" }) } };
    expect(await probeMic(nav)).toEqual({ devices: 2, permission: "granted" });
  });
  it("không đọc được thì trả 'chưa rõ', không ném", async () => {
    expect(await probeMic(undefined)).toEqual({ devices: null, permission: "unknown" });
    const bad: MediaLike = { mediaDevices: { enumerateDevices: async () => { throw new Error("x"); }, getUserMedia: async () => stream().s }, permissions: { query: async () => { throw new Error("y"); } } };
    expect(await probeMic(bad)).toEqual({ devices: null, permission: "unknown" });
  });
  it("thử mở micro: thành công thì ĐÓNG hết track ngay", async () => {
    const st = stream();
    const nav: MediaLike = { mediaDevices: { enumerateDevices: async () => [], getUserMedia: async (c) => { expect(c).toEqual({ audio: true }); return st.s; } } };
    expect(await openMicOnce(nav)).toEqual({ ok: true });
    expect(st.stopped).toEqual([1, 2]);
  });
  it("thất bại: phân loại lý do để hiện cách khắc phục", async () => {
    const fail = (name: string): MediaLike => ({ mediaDevices: { enumerateDevices: async () => [], getUserMedia: async () => { throw Object.assign(new Error("e"), { name }); } } });
    expect(await openMicOnce(fail("NotAllowedError"))).toEqual({ ok: false, reason: "denied" });
    expect(await openMicOnce(fail("NotFoundError"))).toEqual({ ok: false, reason: "noDevice" });
    expect(await openMicOnce(fail("NotReadableError"))).toEqual({ ok: false, reason: "busy" });
    expect(await openMicOnce(fail("Weird"))).toEqual({ ok: false, reason: "unknown" });
    expect(await openMicOnce(undefined)).toEqual({ ok: false, reason: "unknown" });
    expect(micFailReason(undefined)).toBe("unknown");
  });
});

describe("chuẩn hóa dữ liệu hệ thống", () => {
  it("onb:env sai dạng → giá trị an toàn", () => {
    expect(normalizeOnbEnv(null)).toEqual({ windows: false, autostart: { canRegister: false, on: false, blocked: false }, claudeDir: false });
    expect(normalizeOnbEnv({ windows: true, autostart: { canRegister: true, on: true, blocked: false }, claudeDir: true })).toEqual({ windows: true, autostart: { canRegister: true, on: true, blocked: false }, claudeDir: true });
    expect(normalizeOnbEnv({ windows: "yes", autostart: 3 }).windows).toBe(false);
  });
  it("cli-status, số lịch, số nguồn thư", () => {
    expect(normalizeClaudeCli({ found: true })).toBe(true);
    expect(normalizeClaudeCli({ found: false })).toBe(false);
    expect(normalizeClaudeCli(undefined)).toBeNull();
    expect(countCalendars({ calendars: [1, 2], accounts: [3] })).toBe(3);
    expect(countCalendars(null)).toBeNull();
    expect(countInboxSources([1])).toBe(1);
    expect(countInboxSources({})).toBeNull();
  });
});

describe("connectSnapshot: từng nguồn lỗi không làm hỏng cả ảnh chụp", () => {
  it("gộp onb:env, assistant:cli-status, codex:status, calendar:state, inbox:health", async () => {
    const t: OnbTransport = {
      has: () => true,
      call: async (ns, name) => {
        if (ns === "onb" && name === "env") return { windows: true, autostart: { canRegister: true, on: true, blocked: false }, claudeDir: false };
        if (ns === "codex") return { dirExists: true, hooks: { state: "on" }, node: true };
        if (ns === "calendar") return { calendars: [1], accounts: [] };
        throw new Error("inbox down");
      },
      raw: async (ch) => { if (ch === "assistant:cli-status") return { found: true }; throw new Error("x"); },
    };
    const snap = await createOnbApi(t).connectSnapshot();
    expect(snap.env?.autostart.on).toBe(true);
    expect(snap.claudeCli).toBe(true);
    expect(snap.codex).toMatchObject({ found: true, installed: true });
    expect(snap.calendarCount).toBe(1);
    expect(snap.inboxSources).toBeNull(); // lỗi → chưa rõ, không ném
  });
  it("mọi nguồn lỗi: vẫn trả ảnh chụp với giá trị null", async () => {
    const t: OnbTransport = { has: () => false, call: async () => { throw new Error("x"); }, raw: async () => { throw new Error("x"); } };
    const snap = await createOnbApi(t).connectSnapshot();
    expect(snap).toMatchObject({ env: null, claudeCli: null, codex: null, calendarCount: null, inboxSources: null });
  });
});

describe("main: readOnbEnv (chỉ đọc, không ghi registry)", () => {
  const login = (o: { openAtLogin?: boolean; executableWillLaunchAtLogin?: boolean; launchItems?: unknown[] }) => ({ getLoginItemSettings: () => ({ openAtLogin: false, ...o }), setLoginItemSettings: () => { throw new Error("không được ghi"); } });
  const base = { platform: "win32" as const, isPackaged: true, env: {} as NodeJS.ProcessEnv, execPath: "C:\\app.exe", claudeDirExists: true };
  it("bản cài: đọc đang bật / bị tắt trong Startup apps / chưa đăng ký", () => {
    expect(readOnbEnv({ ...base, app: login({ openAtLogin: true, executableWillLaunchAtLogin: true }) }).autostart).toEqual({ canRegister: true, on: true, blocked: false });
    expect(readOnbEnv({ ...base, app: login({ openAtLogin: true, executableWillLaunchAtLogin: false }) }).autostart).toEqual({ canRegister: true, on: false, blocked: true });
    expect(readOnbEnv({ ...base, app: login({}) }).autostart).toEqual({ canRegister: true, on: false, blocked: false });
  });
  it("dev/di động: không đăng ký được; không phải Windows; thư mục claude", () => {
    expect(readOnbEnv({ ...base, isPackaged: false, app: login({ openAtLogin: true }) }).autostart.canRegister).toBe(false);
    expect(readOnbEnv({ ...base, env: { PORTABLE_EXECUTABLE_FILE: "x" } as NodeJS.ProcessEnv, app: login({}) }).autostart.canRegister).toBe(false);
    const mac = readOnbEnv({ ...base, platform: "darwin", app: login({}) });
    expect(mac.windows).toBe(false);
    expect(mac.autostart.canRegister).toBe(false);
    expect(readOnbEnv({ ...base, app: login({}) }).claudeDir).toBe(true);
    expect(readOnbEnv({ ...base, claudeDirExists: false, app: login({}) }).claudeDir).toBe(false);
  });
  it("đọc lỗi thì coi là chưa bật, không ném", () => {
    const bad = { getLoginItemSettings: () => { throw new Error("boom"); }, setLoginItemSettings: () => undefined };
    expect(readOnbEnv({ ...base, app: bad }).autostart).toEqual({ canRegister: true, on: false, blocked: false });
  });
});
