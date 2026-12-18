import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Tiến trình PowerShell giả: ghi lại các lệnh stdin, giả lập dòng JSON và cái chết. */
class FakeProc extends EventEmitter {
  exitCode: number | null = null;
  killed = false;
  stdin = { destroyed: false, writes: [] as string[], write(s: string) { this.writes.push(s); return true; } };
  constructor(public onLine: (l: string) => void) { super(); }
  kill() { this.killed = true; }
  say(o: unknown) { this.onLine(JSON.stringify(o)); }
  die(code = 1) { this.exitCode = code; this.emit("exit", code); }
}
const procs: FakeProc[] = [];
vi.mock("../../../src/main/modules/ps", () => ({
  writeScript: () => "notifications.ps1",
  spawnPs: (_s: string, onLine: (l: string) => void) => { const p = new FakeProc(onLine); procs.push(p); return p; },
}));

import { WIN_PROBE, accessForPhase, bindHost, mainModule, notifAccess, notifResync, notifTap } from "../../../src/main/modules/notifications";
import type { ModuleContext, ModuleHost } from "../../../src/main/modules/host";
import { loadSettings } from "../../../src/main/settings";

const win = process.platform === "win32";
afterEach(() => { vi.useRealTimers(); mainModule?.stop(); procs.length = 0; notifTap.exit = undefined; notifTap.access = undefined; });

function setup() {
  const failed: string[] = [];
  const host = { dndRequested: () => false, dndOwners: () => [], onDndChange: () => () => undefined, fail: (_id: string, e: Error) => { failed.push(e.message); }, onChange: () => undefined } as unknown as ModuleHost;
  bindHost(host);
  const base = loadSettings();
  const settings = { ...base, dndUntil: 0, language: "vi" as const, privacyMode: false, features: { ...base.features, notifications: { ...(base.features as Record<string, object>).notifications, mirrorWindows: true } } };
  const logs: string[] = [];
  const ctx = { settings: () => settings, emit: () => undefined, remove: () => undefined, setData: () => undefined, log: (m: string) => logs.push(m), setDnd: () => undefined } as unknown as ModuleContext;
  return { ctx, failed, logs };
}

describe.skipIf(!win)("thông báo Windows: helper chết thì tự chạy lại (qa-integration)", () => {
  it("chết → 'starting' (đang khôi phục) → chạy lại sau backoff → ready → gọi resync để bù toast lỡ", async () => {
    vi.useFakeTimers();
    const x = setup();
    const exits: Array<number | null> = [];
    notifTap.exit = (c) => exits.push(c);
    await mainModule!.start(x.ctx);
    expect(procs).toHaveLength(1);
    procs[0]!.say({ access: "Allowed" });
    expect(notifAccess().status).toBe("Allowed");
    procs[0]!.stdin.writes.length = 0;

    procs[0]!.die(1);
    expect(exits).toEqual([1]);
    expect(notifAccess().status).toBe("starting");
    expect(x.failed).toEqual([]);
    expect(procs).toHaveLength(1);

    vi.advanceTimersByTime(1100); // backoff đầu 1 s
    expect(procs).toHaveLength(2);
    expect(notifResync()).toBe(true); // proc mới nhận được lệnh
    procs[1]!.stdin.writes.length = 0;
    procs[1]!.say({ access: "Allowed" });
    expect(notifAccess().status).toBe("Allowed");
    expect(procs[1]!.stdin.writes).toContain("resync\n"); // tự bù tin lỡ sau khi chạy lại
  });

  it("chết liên tục → bỏ cuộc sau 8 lần, báo lỗi module một lần, không chạy thêm", async () => {
    vi.useFakeTimers();
    const x = setup();
    await mainModule!.start(x.ctx);
    for (let i = 0; i < 12 && x.failed.length === 0; i++) { expect(procs).toHaveLength(i + 1); procs[i]!.die(3); vi.advanceTimersByTime(40_000); }
    expect(procs.length).toBeGreaterThanOrEqual(8);
    expect(procs.length).toBeLessThanOrEqual(10);
    expect(x.failed).toHaveLength(1);
    expect(x.failed[0]).toMatch(/ngừng thử lại/);
    const n = procs.length;
    vi.advanceTimersByTime(600_000);
    expect(procs).toHaveLength(n);
  });

  it("stop() giữa lúc chờ chạy lại: không sinh tiến trình mới, tiến trình đang chạy bị kill", async () => {
    vi.useFakeTimers();
    const x = setup();
    await mainModule!.start(x.ctx);
    procs[0]!.say({ access: "Allowed" });
    procs[0]!.die(1);
    mainModule!.stop();
    vi.advanceTimersByTime(60_000);
    expect(procs).toHaveLength(1);
    // stop lúc đang chạy
    await mainModule!.start(x.ctx);
    const p = procs[1]!;
    mainModule!.stop();
    expect(p.killed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(procs).toHaveLength(2);
  });

  it("accessForPhase: running dùng quyền thật; chạy lại = starting; bỏ cuộc = error", () => {
    expect(accessForPhase("running", "Denied", "starting")).toBe("Denied");
    expect(accessForPhase("running", undefined, "starting")).toBe("starting");
    expect(accessForPhase("recovering", "Allowed", "Allowed")).toBe("starting");
    expect(accessForPhase("failed", "Allowed", "Allowed")).toBe("error");
    expect(accessForPhase("idle", "Allowed", "off")).toBe("off");
  });
});

describe("script đọc thông báo: lệnh resync được xử lý ở mọi lượt (không chỉ khi $known còn rỗng)", () => {
  it("phát lại TRƯỚC nhánh known/else và bỏ qua tin 'mới' trùng trong lượt đó", () => {
    const i = WIN_PROBE.indexOf("if($resync){ foreach");
    const k = WIN_PROBE.indexOf("if($known -eq $null){");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(k);
    expect(WIN_PROBE).toContain("if($replayed){ continue }");
  });
});
