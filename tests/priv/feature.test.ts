import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  dir: "", home: "", claude: "", codex: "",
  dialog: { showOpenDialog: vi.fn() }, relaunch: vi.fn(), exit: vi.fn(), cal: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getVersion: () => "7.7.7", relaunch: h.relaunch, exit: h.exit },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: h.dialog,
}));
vi.mock("../../src/main/modules/calendar", () => ({ getCalendarService: h.cal }));
vi.mock("../../src/main/paths", async (orig) => ({ ...(await orig<object>()), get DATA_DIR() { return h.dir; }, get CLAUDE_DIR() { return h.claude; }, get CODEX_DIR() { return h.codex; } }));
vi.mock("node:os", async (orig) => ({ ...(await orig<typeof import("node:os")>()), homedir: () => h.home }));

import { PRIV_CHANNELS } from "../../src/core/m10-types";
import { CHANNELS, register } from "../../src/main/features/priv";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { sandbox, seed, type Sandbox } from "./helpers";

let sb: Sandbox;
let handlers: Map<string, (...a: unknown[]) => unknown>;
let settings: Settings;
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a) as Promise<any> | any;

beforeEach(() => {
  sb = sandbox(); seed(sb.dataDir);
  h.dir = sb.dataDir; h.home = sb.home; h.claude = sb.env.claudeDir!; h.codex = sb.env.codexDir!;
  h.dialog.showOpenDialog.mockReset(); h.relaunch.mockReset(); h.exit.mockReset(); h.cal.mockReset();
  settings = { ...DEFAULTS, modules: { ...DEFAULTS.modules }, features: loadFeatures(undefined) };
  handlers = new Map();
  const f = { id: "priv", settings: () => settings, handle: (ch: string, fn: never) => { handlers.set(ch, fn); }, log: () => {}, send: () => {}, broadcast: () => {}, onSettings: () => () => {}, host: {} } as unknown as FeatureContext;
  register(f);
});
afterEach(() => { vi.useRealTimers(); sb.cleanup(); });

describe("features/priv: nối thật", () => {
  it("CHANNELS là PRIV_CHANNELS và đủ 5 kênh được đăng ký", () => {
    expect(CHANNELS).toBe(PRIV_CHANNELS);
    expect([...handlers.keys()].sort()).toEqual(PRIV_CHANNELS.map((c) => `priv:${c}`).sort());
  });

  it("module lịch TẮT: không dựng dịch vụ lịch chỉ để vẽ trang Riêng tư", () => {
    const l = call("priv:connections");
    expect(Array.isArray(l)).toBe(true);
    expect(h.cal).not.toHaveBeenCalled();
  });

  it("module lịch BẬT: lấy tên máy chủ iCal từ link đã che và nhà cung cấp tài khoản; không lộ đường dẫn/token", () => {
    settings.modules.calendar = true;
    h.cal.mockReturnValue({
      state: () => ({ calendars: [{ enabled: true, masked: "https://calendar.google.com/••••/basic.ics" }, { enabled: false, masked: "https://off.example.org/••••" }], accounts: [{ provider: "google" }, { provider: "caldav" }] }),
      accounts: () => [],
    });
    const l = call("priv:connections") as Array<{ label: string; hosts: string[]; enabled: boolean }>;
    expect(l.find((c) => c.label === "conn_cal_ical")).toMatchObject({ hosts: ["calendar.google.com"], enabled: true });
    expect(l.find((c) => c.label === "conn_cal_google")!.enabled).toBe(true);
    expect(l.find((c) => c.label === "conn_cal_caldav")!.enabled).toBe(true);
    expect(JSON.stringify(l)).not.toContain("basic.ics");
  });

  it("exportData mở hộp thoại thư mục thật khi không có dir và dùng cài đặt đã lọc (không có bí mật)", async () => {
    const dl = join(sb.root, "dl"); mkdirSync(dl);
    (settings.features.calendar as Record<string, unknown>).googleClientSecret = "CLIENT-SECRET-0099";
    (settings.features.calendar as Record<string, unknown>).googleClientId = "CLIENT-ID-0098";
    h.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [dl] });
    const r = await call("priv:exportData");
    expect(r.ok).toBe(true);
    expect(h.dialog.showOpenDialog).toHaveBeenCalledTimes(1);
    expect(h.dialog.showOpenDialog.mock.calls[0]![0]).toMatchObject({ properties: expect.arrayContaining(["openDirectory"]) });
    const s = JSON.parse(readFileSync(join(r.dir, "data", "settings.json"), "utf8"));
    expect(s.version).toBe(1);
    expect(JSON.stringify(s)).not.toMatch(/CLIENT-SECRET|CLIENT-ID/);
    expect(JSON.parse(readFileSync(join(r.dir, "manifest.json"), "utf8")).appVersion).toBe("7.7.7");
    h.dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await call("priv:exportData")).toEqual({ ok: false, error: "cancelled" });
  });

  it("wipe: cần confirm; sau khi xóa hẹn MỘT lần: dọn lại rồi khởi động lại app", async () => {
    vi.useFakeTimers();
    expect(await call("priv:wipe", {})).toMatchObject({ ok: false, error: "confirm-required" });
    expect(h.relaunch).not.toHaveBeenCalled();
    const r = await call("priv:wipe", { confirm: true });
    expect(r).toMatchObject({ ok: true, restart: true });
    expect(existsSync(join(sb.dataDir, "token"))).toBe(false);
    expect(h.relaunch).not.toHaveBeenCalled(); // chưa tới hạn hẹn
    // module đang chạy ghi lại một tệp trong lúc chờ: lần dọn thứ hai phải xóa nó
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(sb.dataDir, "focus.json"), "{}");
    await vi.advanceTimersByTimeAsync(1500);
    expect(existsSync(join(sb.dataDir, "focus.json"))).toBe(false);
    expect(h.relaunch).toHaveBeenCalledTimes(1);
    expect(h.exit).toHaveBeenCalledWith(0);
  });

  it("không có timer/poll khi chưa thao tác: đăng ký xong không còn timer nào chờ", () => {
    vi.useFakeTimers();
    handlers = new Map();
    register({ id: "priv", settings: () => settings, handle: (ch: string, fn: never) => { handlers.set(ch, fn); }, log: () => {}, send: () => {}, broadcast: () => {}, onSettings: () => () => {}, host: {} } as unknown as FeatureContext);
    expect(vi.getTimerCount()).toBe(0);
    call("priv:connections"); call("priv:dataInventory"); call("priv:wipePreview");
    expect(vi.getTimerCount()).toBe(0);
  });
});
