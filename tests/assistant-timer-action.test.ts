import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ on: { pomodoro: true, schedule: true } as Record<string, boolean>, mode: "idle", begin: vi.fn(), add: vi.fn() }));
vi.mock("../src/main/app/context", () => ({
  DEV: false, inTempDir: () => false, ctx: { settings: {} }, launcherIndex: { files: [] }, memoryStore: {}, store: { all: () => [] }, modOn: (id: string) => h.on[id] !== false,
  mods: { pomodoroMod: { begin: h.begin, state: () => ({ mode: h.mode }) }, scheduleMod: { add: h.add } },
}));
vi.mock("electron", () => ({ net: {}, shell: {}, app: { getPath: () => "", on: () => undefined }, ipcMain: {}, BrowserWindow: class {} }));
const { runAction } = await import("../src/main/app/actions");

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
