import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Rà soát 2026-12-23: lời nhắc trong mục Việc bị Không làm phiền (phiên tập trung tự bật) nuốt mất, và khi tắt module Thông báo chỉ còn tiếng bíp.
const toasts: Array<{ title: string; body: string }> = [];
vi.mock("electron", () => ({
  Notification: class { static isSupported() { return true; } constructor(public o: { title: string; body: string }) { toasts.push(o); } show() {} },
  powerMonitor: { on: vi.fn() },
}));
const home = vi.hoisted(() => { const d = `${process.env.TEMP ?? "/tmp"}/ai-nhac-${process.pid}-${Date.now()}`; process.env.AGENT_ISLAND_HOME = d.replace(/\//g, process.platform === "win32" ? "\\" : "/"); return process.env.AGENT_ISLAND_HOME; });

import { bindHost, mainModule, pushNotification } from "../../src/main/modules/notifications";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import { configureRmd, register, stopRmd } from "../../src/main/features/rmd";
import { DEFAULTS } from "../../src/main/settings";

beforeAll(() => { expect(home).toBeTruthy(); });
afterEach(() => { vi.useRealTimers(); mainModule?.stop(); toasts.length = 0; });

type Emit = { key: string; breakThrough?: boolean; expiresAt?: number; summary: { text: string; sub?: string } };
async function setup(owners: string[], notif: Record<string, unknown> = {}) {
  bindHost({ dndRequested: () => owners.length > 0, dndOwners: () => owners, onDndChange: () => () => {}, fail: () => {}, onChange: () => {} } as unknown as ModuleHost);
  const settings = { ...DEFAULTS, dndUntil: 0, language: "vi" as const, privacyMode: false, features: { ...DEFAULTS.features, notifications: { ...(DEFAULTS.features?.notifications as object), ...notif } } };
  const emitted: Emit[] = []; const chimes: string[] = [];
  await mainModule!.start({ settings: () => settings, emit: (a: Emit) => { emitted.push(a); }, remove: () => {}, setData: () => {}, log: () => {}, chime: (k: string) => { chimes.push(k); } } as unknown as ModuleContext);
  return { latest: () => emitted.filter((e) => e.key === "latest"), chimes };
}

describe("lời nhắc trên island", () => {
  it("đang tập trung: vẫn bung với nội dung, có chuông; tin thường thì chỉ đếm", async () => {
    const x = await setup(["pomodoro"]);
    pushNotification({ app: "Nhắc việc", title: "Uống thuốc", reminder: true });
    expect(x.latest()).toHaveLength(1);
    expect(x.latest()[0]).toMatchObject({ breakThrough: true, summary: { text: "Uống thuốc" } });
    expect(x.chimes).toEqual(["done"]);
    pushNotification({ title: "Tin thường" });
    expect(x.latest()).toHaveLength(1);
  });
  it("đang gọi/họp: bung nhưng che nội dung", async () => {
    const x = await setup(["calls"]);
    pushNotification({ app: "Nhắc việc", title: "Uống thuốc", reminder: true });
    expect(JSON.stringify(x.latest()[0]!.summary)).not.toContain("Uống thuốc");
  });
  it("người dùng tắt 'Nhắc việc vượt Không làm phiền': theo Không làm phiền", async () => {
    const x = await setup(["pomodoro"], { remindersBreakDnd: false });
    pushNotification({ app: "Nhắc việc", title: "Uống thuốc", reminder: true });
    expect(x.latest()).toHaveLength(0);
  });
});

describe("module Thông báo tắt", () => {
  it("lời nhắc rơi về toast Windows thay vì mất", async () => {
    vi.useFakeTimers();
    const dir = mkdtempSync(join(tmpdir(), "rmd-toast-"));
    const file = join(dir, "reminders.json");
    writeFileSync(file, JSON.stringify([]));
    configureRmd({ file, notify: (n) => pushNotification({ app: n.title, title: n.text, reminder: true }) !== false });
    const h = new Map<string, (...a: unknown[]) => unknown>();
    register({ id: "rmd", settings: () => DEFAULTS, host: {} as never, handle: (c: string, fn: never) => { h.set(c, fn); }, send: () => {}, broadcast: () => {}, log: () => {}, onSettings: () => () => {} } as never);
    expect(h.get("rmd:add")!({}, "sau 2 phút uống thuốc")).toMatchObject({ ok: true });
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(toasts).toEqual([{ title: "Nhắc việc", body: "uống thuốc" }]);
    stopRmd(); configureRmd({ file: undefined, notify: undefined }); rmSync(dir, { recursive: true, force: true });
  });
  it("dây nối thật trả false khi không hiện được", () => {
    const src = readFileSync("src/main/app/tools-wire.ts", "utf8");
    expect(src).toMatch(/return pushNotification\([^\n]*reminder: true[^\n]*\) !== false/);
  });
});

describe("lịch nhắc hằng ngày của trợ lý", () => {
  it("giữ nguyên giờ trên đồng hồ khi qua ngày đổi giờ mùa hè", async () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      vi.useFakeTimers();
      const at = new Date(2026, 2, 7, 8, 0).getTime(); // 8/3/2026 New York đổi giờ
      vi.setSystemTime(at - 60_000);
      const { createSchedule } = await import("../../src/main/modules/schedule");
      const s = createSchedule(async () => "");
      s.start({ settings: () => DEFAULTS, emit: () => {}, remove: () => {}, setData: () => {}, chime: () => {} } as unknown as ModuleContext);
      s.add({ kind: "remind", at, text: "uống thuốc", repeat: "daily" });
      await vi.advanceTimersByTimeAsync(61_000);
      const next = new Date(s.list()[0]!.at);
      expect([next.getDate(), next.getHours(), next.getMinutes()]).toEqual([8, 8, 0]);
      s.stop();
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  });
});
