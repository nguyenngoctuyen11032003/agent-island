import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toasts: Array<{ title: string; body: string }> = [];
vi.mock("electron", () => ({
  Notification: class { static isSupported() { return true; } constructor(public o: { title: string; body: string }) { toasts.push(o); } show() {} },
  powerMonitor: { on: vi.fn() },
}));

import { RMD_CHANNELS } from "../../src/core/m8-types";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { configureRmd, register, stopRmd } from "../../src/main/features/rmd";
import { DEFAULTS } from "../../src/main/settings";

type Handler = (e: unknown, ...a: unknown[]) => unknown;
function fakeCtx(settings: Record<string, unknown> = {}) {
  const handlers = new Map<string, Handler>();
  const sent: Array<[string, unknown]> = [];
  let s = { ...DEFAULTS, ...settings } as typeof DEFAULTS;
  const listeners: Array<(n: typeof s, p: typeof s) => void> = [];
  const f: FeatureContext = {
    id: "rmd", settings: () => s, host: {} as never,
    handle: (c, fn) => { handlers.set(c, fn as Handler); },
    send: (c, d) => { sent.push([c, d]); }, broadcast: (c, d) => { sent.push([c, d]); },
    log: () => {}, onSettings: (cb) => { listeners.push(cb); return () => {}; },
  };
  return {
    f, handlers, sent,
    call: (name: string, ...a: unknown[]) => (handlers.get(`rmd:${name}`) as Handler)({}, ...a),
    setTasks: (patch: Record<string, unknown>) => { const prev = s; s = { ...s, features: { ...s.features, tasks: { ...(s.features?.tasks as object), ...patch } } } as typeof s; listeners.forEach((l) => l(s, prev)); },
  };
}

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "rmd-feat-")); toasts.length = 0; });
afterEach(() => { stopRmd(); configureRmd({ notify: undefined, scheduler: undefined, listProcessNames: undefined, file: undefined }); rmSync(dir, { recursive: true, force: true }); });

describe("features/rmd", () => {
  it("đăng ký đúng nhóm kênh RMD_CHANNELS, không thừa không thiếu", () => {
    configureRmd({ file: join(dir, "reminders.json") });
    const c = fakeCtx();
    register(c.f);
    expect([...c.handlers.keys()].sort()).toEqual(RMD_CHANNELS.map((n) => `rmd:${n}`).sort());
  });

  it("add (câu) → list → rmd:changed phát ra; parse không lưu; cancel", async () => {
    const file = join(dir, "reminders.json");
    configureRmd({ file });
    const c = fakeCtx();
    register(c.f);
    const p = c.call("parse", "sau 2 giờ uống thuốc") as { ok: boolean };
    expect(p.ok).toBe(true);
    expect((c.call("list") as { pending: unknown[] }).pending).toHaveLength(0);
    expect(existsSync(file)).toBe(false);
    const added = c.call("add", "sau 2 giờ uống thuốc") as { ok: boolean; reminder: { id: string; text: string } };
    expect(added.ok).toBe(true);
    expect(added.reminder.text).toBe("uống thuốc");
    expect(existsSync(file)).toBe(true);
    expect(c.sent.some(([ch]) => ch === "rmd:changed")).toBe(true);
    expect((c.call("list") as { pending: unknown[] }).pending).toHaveLength(1);
    expect(c.call("snooze", added.reminder.id, 30)).toMatchObject({ ok: true });
    expect(c.call("cancel", added.reminder.id)).toEqual({ ok: true });
    expect(c.call("add", "nhắc khi tôi đến công ty")).toMatchObject({ ok: false, code: "location" });
    expect(c.call("add", 42)).toMatchObject({ ok: false, code: "invalid" });
  });

  it("đến giờ: phát rmd:fired và gọi notify do người tích hợp cắm (không toast)", async () => {
    const got: string[] = [];
    configureRmd({ file: join(dir, "reminders.json"), notify: (n) => { got.push(n.text); } });
    const c = fakeCtx();
    register(c.f);
    // Hạn 1,2 giây: bộ lập lịch thật, đợi ngắn.
    const r = c.call("add", { text: "ngay đây", trigger: { kind: "time", at: Date.now() + 1200 } }) as { ok: boolean };
    expect(r.ok).toBe(true);
    await new Promise((res) => setTimeout(res, 2200));
    expect(got).toEqual(["ngay đây"]);
    expect(toasts).toHaveLength(0);
    const fired = c.sent.find(([ch]) => ch === "rmd:fired")?.[1] as { text: string; late: boolean } | undefined;
    expect(fired).toMatchObject({ text: "ngay đây", late: false });
  }, 10_000);

  it("không cắm notify: dùng toast Windows", async () => {
    configureRmd({ file: join(dir, "reminders.json") });
    const c = fakeCtx();
    register(c.f);
    c.call("add", { text: "toast", trigger: { kind: "time", at: Date.now() + 1200 } });
    await new Promise((res) => setTimeout(res, 2200));
    expect(toasts).toEqual([{ title: "Nhắc việc", body: "toast" }]);
  }, 10_000);

  it("đổi cài đặt tasks.remindersEnabled=false: dừng nhắc, không thêm được", () => {
    configureRmd({ file: join(dir, "reminders.json") });
    const c = fakeCtx();
    register(c.f);
    c.setTasks({ remindersEnabled: false });
    expect(c.call("add", "sau 5 phút")).toMatchObject({ ok: false, code: "disabled" });
    expect((c.call("list") as { enabled: boolean }).enabled).toBe(false);
    c.setTasks({ remindersEnabled: true, appReminders: false });
    expect(c.call("add", "nhắc khi tôi mở Chrome")).toMatchObject({ ok: false, code: "apps-disabled" });
    expect(c.call("add", "sau 5 phút")).toMatchObject({ ok: true });
  });

  it("đăng ký lại (register lần hai) không để lại bộ hẹn cũ", () => {
    configureRmd({ file: join(dir, "reminders.json") });
    const c1 = fakeCtx(); register(c1.f);
    c1.call("add", "sau 5 phút");
    const c2 = fakeCtx(); register(c2.f);
    expect((c2.call("list") as { pending: unknown[] }).pending).toHaveLength(1);
  });
});
