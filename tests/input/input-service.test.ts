import { describe, expect, it, vi } from "vitest";
import type { FocusMode, FocusPhase } from "../../src/main/input/focus-mode";
import { createInputService, type InputDeps } from "../../src/main/input/input-service";

function setup(over: Partial<{ hotkey: unknown; platform: NodeJS.Platform; registerOk: boolean; phase: FocusPhase; entered: boolean; trusted: boolean }> = {}) {
  const o = { hotkey: "CommandOrControl+Alt+J" as unknown, platform: "win32" as NodeJS.Platform, registerOk: true, phase: "idle" as FocusPhase, entered: true, trusted: true, ...over };
  const registered = new Map<string, () => void>();
  const focus = {
    request: vi.fn(async () => o.entered),
    release: vi.fn(async () => undefined),
    activity: vi.fn(), blur: vi.fn(), gone: vi.fn(), dispose: vi.fn(),
    phase: () => o.phase,
  } as unknown as FocusMode;
  const foreground = { current: vi.fn(async () => 1), raise: vi.fn(async () => true), prewarm: vi.fn(), stop: vi.fn() };
  const deps: InputDeps = {
    focus, foreground,
    getHotkey: () => o.hotkey,
    hotkey: {
      register: vi.fn((acc: string, cb: () => void) => { if (!o.registerOk) return false; registered.set(acc, cb); return true; }),
      unregister: vi.fn((acc: string) => { registered.delete(acc); }),
      isRegistered: (acc: string) => registered.has(acc),
    },
    trustedSender: () => o.trusted,
    platform: o.platform,
    log: vi.fn(),
  };
  return { o, svc: createInputService(deps), deps, focus, foreground, registered };
}

describe("phím tắt focus", () => {
  it("trống = tắt hoàn toàn: không đăng ký, không dựng tiến trình phụ", () => {
    const t = setup({ hotkey: "" });
    t.svc.applyHotkey();
    expect(t.deps.hotkey.register).not.toHaveBeenCalled();
    expect(t.foreground.prewarm).not.toHaveBeenCalled();
    expect(t.svc.status()).toMatchObject({ hotkey: "", registered: false, failed: false });
  });
  it("đặt phím: đăng ký, dựng sẵn tiến trình đọc cửa sổ, bấm phím = yêu cầu vào chế độ", () => {
    const t = setup();
    t.svc.applyHotkey();
    expect(t.registered.has("CommandOrControl+Alt+J")).toBe(true);
    expect(t.foreground.prewarm).toHaveBeenCalledOnce();
    t.registered.get("CommandOrControl+Alt+J")!();
    expect(t.focus.request).toHaveBeenCalledWith({ allowed: true });
    expect(t.svc.status()).toMatchObject({ registered: true, failed: false, supported: true });
  });
  it("phím không hợp lệ (từ cài đặt hỏng) bị coi là tắt, không bao giờ đăng ký", () => {
    for (const bad of ["J", "Shift+J", "Ctrl+Nonsense", 42, null, "a".repeat(100)]) {
      const t = setup({ hotkey: bad });
      t.svc.applyHotkey();
      expect(t.deps.hotkey.register).not.toHaveBeenCalled();
    }
  });
  it("bị ứng dụng khác chiếm: báo failed, không dựng tiến trình phụ", () => {
    const t = setup({ registerOk: false });
    t.svc.applyHotkey();
    expect(t.svc.status()).toMatchObject({ registered: false, failed: true });
    expect(t.foreground.prewarm).not.toHaveBeenCalled();
  });
  it("idempotent: gọi lại khi không đổi thì không đăng ký lại; ai đó gọi unregisterAll() thì tự đăng ký lại", () => {
    const t = setup();
    t.svc.applyHotkey();
    t.svc.applyHotkey();
    expect(t.deps.hotkey.register).toHaveBeenCalledOnce();
    t.registered.clear(); // giả lập globalShortcut.unregisterAll()
    t.svc.applyHotkey();
    expect(t.deps.hotkey.register).toHaveBeenCalledTimes(2);
  });
  it("đổi phím: gỡ phím cũ; xóa phím: thoát chế độ (nếu đang trong) và dừng tiến trình phụ", () => {
    const t = setup();
    t.svc.applyHotkey();
    t.o.hotkey = "CommandOrControl+Alt+L";
    t.svc.applyHotkey();
    expect(t.registered.has("CommandOrControl+Alt+J")).toBe(false);
    expect(t.registered.has("CommandOrControl+Alt+L")).toBe(true);
    t.o.hotkey = "";
    t.svc.applyHotkey();
    expect(t.registered.size).toBe(0);
    expect(t.focus.release).toHaveBeenCalledWith("disabled");
    expect(t.foreground.stop).toHaveBeenCalled();
  });
  it("không phải Windows: không đăng ký gì và báo không hỗ trợ", () => {
    const t = setup({ platform: "darwin" });
    t.svc.applyHotkey();
    expect(t.deps.hotkey.register).not.toHaveBeenCalled();
    expect(t.svc.status().supported).toBe(false);
  });
});

describe("IPC input:*", () => {
  it("focusIsland chỉ nhận từ cửa sổ của chính app", async () => {
    const t = setup({ trusted: false });
    expect(await t.svc.focusIsland({}, [])).toMatchObject({ ok: false, reason: "untrusted" });
    expect(t.focus.request).not.toHaveBeenCalled();
    expect(await t.svc.releaseFocus({}, [])).toMatchObject({ ok: false, reason: "untrusted" });
    expect(t.focus.release).not.toHaveBeenCalled();
  });
  it("focusIsland: vào được → ok; bị từ chối → refused; đang trong chế độ → là thoát, vẫn ok", async () => {
    const a = setup();
    expect(await a.svc.focusIsland({}, [])).toMatchObject({ ok: true });
    const b = setup({ entered: false });
    expect(await b.svc.focusIsland({}, [])).toMatchObject({ ok: false, reason: "refused" });
    const c = setup({ entered: false, phase: "active" });
    expect(await c.svc.focusIsland({}, [])).toMatchObject({ ok: true });
  });
  it("focusIsland không hỗ trợ ngoài Windows", async () => {
    const t = setup({ platform: "linux" });
    expect(await t.svc.focusIsland({}, [])).toMatchObject({ ok: false, reason: "unsupported" });
    expect(t.focus.request).not.toHaveBeenCalled();
  });
  it("releaseFocus chỉ nhận lý do trong whitelist, mặc định 'ipc'", async () => {
    const t = setup();
    await t.svc.releaseFocus({}, ["escape"]);
    await t.svc.releaseFocus({}, ["hidden"]);
    await t.svc.releaseFocus({}, [{ evil: true }]);
    await t.svc.releaseFocus({}, []);
    expect((t.focus.release as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(["escape", "ipc", "ipc", "ipc"]);
  });
  it("dispose gỡ phím tắt, dừng chế độ và tiến trình phụ", () => {
    const t = setup();
    t.svc.applyHotkey();
    t.svc.dispose();
    expect(t.registered.size).toBe(0);
    expect(t.focus.dispose).toHaveBeenCalled();
    expect(t.foreground.stop).toHaveBeenCalled();
  });
});
