import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ on: { pomodoro: true, schedule: true } as Record<string, boolean>, mode: "idle", begin: vi.fn(), add: vi.fn() }));
vi.mock("../src/main/app/context", () => ({
  DEV: false, inTempDir: () => false, ctx: { settings: {} }, launcherIndex: { files: [] }, memoryStore: {}, store: { all: () => [] }, modOn: (id: string) => h.on[id] !== false,
  mods: { pomodoroMod: { begin: h.begin, state: () => ({ mode: h.mode }) }, scheduleMod: { add: h.add } },
}));
vi.mock("electron", () => ({ net: {}, shell: {}, app: { getPath: () => "", on: () => undefined }, ipcMain: {}, BrowserWindow: class {} }));
const { runAction } = await import("../src/main/app/actions");
const { onStoppedAll, registerStopper } = await import("../src/main/app/stop-all");
const { controlOpening } = await import("../src/main/cu/control");
const { setComputerRunner } = await import("../src/main/app/computer-task");

describe("hẹn giờ và nhắc việc không báo thành công suông", () => {
  beforeEach(() => { h.on = { pomodoro: true, schedule: true }; h.mode = "idle"; h.begin.mockClear(); h.add.mockClear(); });
  const timer = (label = "7′") => runAction({ type: "timer", minutes: 7, label });
  it("đồng hồ rảnh → chạy đồng hồ", async () => {
    expect((await timer()).ok).toBe(true);
    expect(h.begin).toHaveBeenCalledWith("timer", 7, "7′");
    expect(h.add).not.toHaveBeenCalled();
  });
  it.each([["đang tập trung", () => { h.mode = "focus"; }], ["đồng hồ tắt", () => { h.on.pomodoro = false; }]])("%s → đặt lời nhắc, không xóa phiên đang chạy, và nói lại giờ", async (_n, set) => {
    set();
    const r = await timer();
    expect(r).toMatchObject({ ok: true, say: expect.stringMatching(/lời nhắc lúc \d\d:\d\d\.$/) });
    expect(h.begin).not.toHaveBeenCalled();
    const it = h.add.mock.calls[0]![0];
    expect(it).toMatchObject({ kind: "remind", text: "Hết 7 phút", repeat: "none" });
    expect(Math.abs(it.at - Date.now() - 7 * 60_000)).toBeLessThan(5000);
  });
  it("nhãn người dùng đặt được giữ làm lời nhắc", async () => { h.mode = "timer"; await timer("Trứng luộc"); expect(h.add.mock.calls[0]![0].text).toBe("Trứng luộc"); });
  it("lịch nhắc tắt → báo thất bại và chỉ chỗ bật", async () => {
    h.on = { pomodoro: false, schedule: false };
    expect(await timer()).toMatchObject({ ok: false, message: expect.stringMatching(/Cài đặt/) });
    expect(await runAction({ type: "remind", at: Date.now() + 60_000, text: "x" })).toMatchObject({ ok: false });
    expect(h.add).not.toHaveBeenCalled();
  });
});

describe("\"dừng lại\" trong lúc điều khiển máy dừng đủ như bấm bong bóng", () => {
  const parts = (hit: string[]) => (["cu", "agent", "chat"] as const).map((p) => registerStopper(p, () => hit.push(p)));
  afterEach(() => { controlOpening(false); setComputerRunner(null); });
  it("đang điều khiển → nhả máy, dừng việc và hàng đợi; câu trả lời chat và giọng đọc để nguyên", async () => {
    const hit: string[] = []; const off = [...parts(hit), onStoppedAll(() => hit.push("ui"))];
    controlOpening(true);
    expect(await runAction({ type: "stop_task" })).toMatchObject({ ok: true });
    expect(hit).toEqual(["cu", "agent"]);
    for (const f of off) f();
  });
  it("không điều khiển gì → chỉ dừng việc của cuộc trò chuyện như cũ", async () => {
    const hit: string[] = []; const off = parts(hit); const stopped: Array<string | undefined> = [];
    setComputerRunner({ ready: () => true, run: async () => ({ ok: true }), active: () => ({ convId: "c1" }) as never, stopTask: (id) => { stopped.push(id); return true; } });
    expect(await runAction({ type: "stop_task" })).toMatchObject({ ok: true });
    expect(hit).toEqual([]); expect(stopped).toEqual(["c1"]);
    for (const f of off) f();
  });
});
