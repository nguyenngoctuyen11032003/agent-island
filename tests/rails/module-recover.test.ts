import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Rà soát 2026-12-23: tiến trình phụ chết hay một lần đọc hỏng không được làm tính năng tắt hẳn tới lần đổi cài đặt sau.
type P = EventEmitter & { lines: string[]; stdin: { destroyed: boolean; write(s: string): void }; exitCode: number | null; kill(): void; line(l: string): void; die(): void };
const ps = vi.hoisted(() => ({ procs: [] as unknown[], run: (() => Promise.resolve("{}")) as () => Promise<string> }));
const procs = ps.procs as P[];
const pm = vi.hoisted(() => {
  const m = new Map<string, Set<() => void>>();
  return { on(e: string, f: () => void) { (m.get(e) ?? m.set(e, new Set()).get(e)!).add(f); }, removeListener(e: string, f: () => void) { m.get(e)?.delete(f); }, fire(e: string) { for (const f of m.get(e) ?? []) f(); }, count: () => [...m.values()].reduce((a, s) => a + s.size, 0) };
});
vi.mock("../../src/main/modules/ps", () => ({
  writeScript: (n: string) => n,
  runPs: () => ps.run(),
  spawnPs: (_s: string, onLine: (l: string) => void) => {
    const lines: string[] = [];
    const p = Object.assign(new EventEmitter(), {
      lines, stdin: { destroyed: false, write(s: string) { lines.push(s.trim()); } }, exitCode: null as number | null,
      kill() { this.exitCode = 0; this.emit("exit", 0); }, line: onLine, die() { this.exitCode = 1; this.emit("exit", 1); },
    });
    procs.push(p as unknown as P);
    return p;
  },
}));
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {}, isSystemPaused: () => false, onSystemPause: () => () => {} }));
vi.mock("electron", () => ({ app: { getFileIcon: async () => ({ isEmpty: () => true }) }, powerMonitor: pm }));

import { ModuleHost } from "../../src/main/modules/host";
import { createMedia } from "../../src/main/modules/media";
import { createSystem } from "../../src/main/modules/system";
import { createFullscreenWatch, type FgFacts } from "../../src/main/modules/fullscreen-watch";

const settings = () => ({ language: "vi", cpuThreshold: 101, ramThreshold: 101, systemAlertSnoozeUntil: 0, dndUntil: 0, features: {} }) as never;
const flush = async () => { await vi.advanceTimersByTimeAsync(0); };
const song = JSON.stringify({ primary: "0000000a", sessions: [{ id: "0000000a", app: "Spotify.exe", title: "Bài", artist: "Ca sĩ", status: "Playing", pos: 1, dur: 100, caps: [] }] });

beforeEach(() => { vi.useFakeTimers(); procs.length = 0; ps.run = () => Promise.resolve("{}"); });
afterEach(() => { vi.useRealTimers(); });

describe.runIf(process.platform === "win32")("tiến trình media chết", () => {
  it("thẻ nhạc cũ biến mất ngay, rồi tự chạy lại và giữ lựa chọn tự chọn phiên", async () => {
    const host = new ModuleHost(settings);
    const onChange = vi.fn(); host.onChange = onChange;
    const media = createMedia(host);
    host.register(media);
    await host.startModule("media");
    media.setAuto(false);
    procs[0]!.line(song);
    expect(host.dataOf("media")).toMatchObject({ title: "Bài" });
    onChange.mockClear();
    procs[0]!.die();
    expect(host.dataOf("media")).toBeUndefined();
    expect(onChange).toHaveBeenCalled();
    expect(host.status().media!.status).toBe("error");
    await vi.advanceTimersByTimeAsync(5000);
    expect(procs.length).toBe(2);
    expect(host.status().media!.status).toBe("running");
    expect(procs[1]!.lines).toContain("auto:0");
    procs[1]!.line(song);
    expect(host.dataOf("media")).toMatchObject({ title: "Bài" });
    await host.stopAll();
  });
  it("chết liên tục: lùi dần rồi thôi, không sinh tiến trình mãi", async () => {
    const host = new ModuleHost(settings);
    host.register(createMedia(host));
    await host.startModule("media");
    for (let i = 0; i < 400; i++) { procs.at(-1)!.exitCode ?? procs.at(-1)!.die(); await vi.advanceTimersByTimeAsync(10_000); }
    expect(procs.length).toBeGreaterThan(2);
    expect(procs.length).toBeLessThanOrEqual(8);
    expect(host.status().media!.status).toBe("error");
  });
  it("tắt module trong lúc chờ chạy lại: không tự bật lên", async () => {
    const host = new ModuleHost(settings);
    host.register(createMedia(host));
    await host.startModule("media");
    procs[0]!.die();
    await host.sync({ media: false });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(procs.length).toBe(1);
    expect(host.status().media!.status).toBe("off");
  });
});

describe("đọc pin hỏng một lần", () => {
  it.runIf(process.platform === "win32")("module Hệ thống vẫn chạy và giữ số pin gần nhất", async () => {
    const host = new ModuleHost(settings);
    host.register(createSystem(host, () => []));
    ps.run = () => Promise.resolve(JSON.stringify({ pct: 70, charging: false, mins: 60 }));
    await host.startModule("system");
    await flush();
    ps.run = () => Promise.reject(new Error("hết thời gian"));
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(host.status().system!.status).toBe("running");
    expect(host.dataOf("system")).toMatchObject({ battery: { pct: 70 } });
    await host.stopAll();
  });
});

describe("cắm sạc", () => {
  it.runIf(process.platform === "win32")("trạng thái sạc trong tab Hệ thống đổi ngay, không chờ 5 phút", async () => {
    const host = new ModuleHost(settings);
    host.register(createSystem(host, () => []));
    ps.run = () => Promise.resolve(JSON.stringify({ pct: 12, charging: false, mins: 9 }));
    await host.startModule("system");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(host.dataOf("system")).toMatchObject({ battery: { charging: false } });
    ps.run = () => Promise.resolve(JSON.stringify({ pct: 12, charging: true, mins: 0 }));
    pm.fire("on-ac");
    await vi.advanceTimersByTimeAsync(100);
    expect(host.dataOf("system")).toMatchObject({ battery: { charging: true } });
    await host.stopAll();
    expect(pm.count()).toBe(0);
  });
});

describe("probe toàn màn hình chết", () => {
  it("tự dò lại sau ít giây; đã stop() thì không", async () => {
    let starts = 0; let exit!: (e: Error) => void; let emit!: (f: FgFacts | null) => void;
    const seen: boolean[] = [];
    const w = createFullscreenWatch({
      probe: { start(f, x) { starts++; emit = f; exit = x; return () => {}; } },
      config: () => ({ enabled: true, exceptions: [] }), onChange: (v) => { seen.push(v); },
    });
    w.start(); exit(new Error("chết"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(starts).toBe(2);
    emit({ covers: true, zoomed: false, ignored: false, exclusive: false, exe: "game" });
    expect(seen).toEqual([true]);
    exit(new Error("chết")); w.stop();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(starts).toBe(2);
  });
});

describe("việc dở của module đã tắt", () => {
  it("kết quả về muộn không bật lại thẻ, dữ liệu, chuông hay Không làm phiền", async () => {
    const host = new ModuleHost(settings);
    const chime = vi.fn(); host.chimeFn = chime;
    let done!: () => void;
    host.register({ id: "calls", requiredPermissions: [], start(c) {
      void new Promise<void>((r) => { done = r; }).then(() => { c.emit({ key: "incall", priority: 3, persistent: true, summary: { icon: "mic", text: "Mic", tone: "danger" } }); c.setData({ apps: [1] }); c.setDnd(true); c.chime("done"); });
    }, stop() {} });
    await host.startModule("calls");
    await host.stopModule("calls");
    done(); await flush();
    expect(host.allActivities()).toEqual([]);
    expect(host.dataOf("calls")).toBeUndefined();
    expect(host.dndRequested()).toBe(false);
    expect(chime).not.toHaveBeenCalled();
    await host.startModule("calls");
    done(); await flush();
    expect(host.dndRequested()).toBe(true); // lần chạy mới vẫn hoạt động
  });
});
