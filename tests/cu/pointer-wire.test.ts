import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "./tr";
import { CuSession, RateLimiter, type CuAction, type DisplayGeom, type FocusInfo, type TargetInfo } from "../../src/core/cu";
import { createExecutor, type ExecutorDeps } from "../../src/main/cu/executor";
import { createGuard, ExecError, type CuExecutor, type GuardDeps, type Verdict } from "../../src/main/cu/guard";
import type { HelperClient, HelperReply } from "../../src/main/cu/helper";
import type { PointerCue, PointerPort } from "../../src/main/cu/pointer";
import { createCuService, type ServiceDeps } from "../../src/main/cu/service";

const D1: DisplayGeom = { id: 1, x: 0, y: 0, width: 1000, height: 800, scaleFactor: 1, primary: true };
const LEFT: DisplayGeom = { id: 2, x: -1920, y: -100, width: 1920, height: 1080, scaleFactor: 1, primary: false };
const click = (x: number | null, y: number | null): CuAction => ({ type: "click", x, y, button: "left", count: 1, mods: [] });

describe("executor.locate: điểm để vẽ dấu chỉ", () => {
  function mk(ds: DisplayGeom[] = [D1], replies: Record<string, HelperReply> = {}) {
    const calls: string[] = [], moved: number[] = []; const set = { ds };
    const helper: HelperClient = { alive: true, call: async (cmd) => { calls.push(cmd); return replies[cmd] ?? { ok: true }; }, close: () => undefined, onExit: () => undefined };
    const deps: ExecutorDeps = { helper, displays: () => set.ds, capture: async () => ({ hash: 1, encode: () => ({ data: "I", mimeType: "image/jpeg" as const }) }), captureRegion: async () => ({ data: "Z", mimeType: "image/jpeg" as const, width: 1, height: 1 }), findApp: () => null, openShortcut: async () => "", spawnBuiltin: () => undefined, sleep: async () => undefined, now: () => 0, alive: () => true, beforePoint: (x) => { moved.push(x); } };
    return { ex: createExecutor(deps), calls, moved, set };
  }
  it("trả đúng điểm vật lý mà cú bấm sẽ chạm; không gọi helper, không dời lớp phủ", () => {
    const m = mk(); expect(m.ex.locate!(click(100, 120))).toEqual({ at: { x: 100, y: 120 } }); expect(m.ex.locate!({ type: "drag", fromX: 5, fromY: 6, toX: 70, toY: 80, mods: [] })).toEqual({ at: { x: 5, y: 6 }, to: { x: 70, y: 80 } });
    expect(m.ex.locate!({ type: "scroll", x: 9, y: 9, dx: 0, dy: 3, mods: [] })).toEqual({ at: { x: 9, y: 9 } }); expect(m.ex.locate!(click(null, null))).toEqual({ at: null }); // tại con trỏ
    expect(m.ex.locate!({ type: "draw", strokes: [{ kind: "path", points: [{ x: 30, y: 40 }, { x: 50, y: 40 }], smooth: false, closed: false }] })).toEqual({ at: { x: 30, y: 40 } });
    expect(m.calls).toEqual([]); expect(m.moved).toEqual([]);
  });
  it("ngoài màn hình, hoặc việc không có vị trí: null, không ném", () => { const m = mk(); expect(m.ex.locate!(click(5000, 1))).toBeNull(); expect(m.ex.locate!({ type: "type_text", text: "a" })).toBeNull(); expect(mk([]).ex.locate!(click(1, 1))).toBeNull(); });
  it("màn hình phụ toạ độ âm: điểm nằm đúng màn đang được chụp", async () => {
    const m = mk([D1, LEFT]); await m.ex.execute({ type: "screenshot", display: 1 }); const p = m.ex.locate!(click(0, 0))!.at!; expect(p.x).toBeLessThan(-1900); expect(p.y).toBeLessThan(-90);
  });
  it("bố cục màn hình đổi sau ảnh chụp: null, và KHÔNG làm mất lời từ chối của cú bấm thật (toạ độ cũ không được dùng)", async () => {
    const m = mk(); await m.ex.execute({ type: "screenshot", display: 0 }); m.set.ds = [{ ...D1, width: 800, height: 600 }];
    expect(m.ex.locate!(click(100, 100))).toBeNull(); await expect(m.ex.execute(click(100, 100))).rejects.toMatchObject({ code: "no-screenshot" });
  });
  it("ui_invoke / ui_set_value: tâm phần tử đã tìm lúc xét rủi ro; không tìm hai lần", async () => {
    const replies = { windows: { ok: true, fg: 5, wins: [{ h: 5, t: "Lưu", e: "notepad.exe", m: 0, z: 0, l: 0, tp: 0, r: 900, b: 700 }] }, uifind: { ok: true, count: 1, els: [{ t: "edit", n: "Tên tệp", id: "", l: 100, tp: 200, r: 300, b: 240, en: 1, pw: 0 }] }, uiact: { ok: true } };
    for (const a of [{ type: "ui_invoke", target: { name: "Tên tệp", role: null, windowId: null } }, { type: "ui_set_value", target: { name: "Tên tệp", role: null, windowId: null }, value: "x" }] as CuAction[]) {
      const m = mk([D1], replies); expect(m.ex.locate!(a)).toBeNull(); const t = await m.ex.targetInfo!(a); expect(t?.name).toBe("Tên tệp");
      expect(m.ex.locate!(a)).toEqual({ at: { x: 200, y: 220 } }); await m.ex.execute(a); expect(m.calls.filter((c) => c === "uifind")).toHaveLength(1);
    }
  });
});

describe("người gác báo dấu chỉ", () => {
  const T: TargetInfo = { name: "Lưu", role: "button", exe: "winword.exe", windowTitle: "Báo cáo" };
  function rig(level: "ask-high" | "ask-medium" = "ask-high") {
    const clock = { t: 1_000_000 }, sess = new CuSession({ id: "abcdef123456", level, now: clock.t, durationMs: 1_800_000 });
    const log: string[] = [], said: Array<string | null> = []; const set = { verdict: "allow" as Verdict, target: T as TargetInfo | null | Error, focus: null as FocusInfo | null, user: false, fail: false };
    const ex: CuExecutor = { execute: async (a) => { log.push(`exec:${a.type}`); if (set.fail) throw new Error("x"); return { text: "ok" }; }, focusInfo: async () => set.focus, targetInfo: async (a) => { if (set.target instanceof Error) throw set.target; return a.type === "click" ? set.target : null; }, userState: async () => ({ user: set.user, secure: false }), mark: async () => undefined };
    const deps: GuardDeps = {
      session: () => sess, executor: ex, limiter: new RateLimiter({ maxPerMin: 60, minGapMs: 0 }), approve: async (p) => { log.push(`ask:${p.title}`); return set.verdict; }, audit: () => undefined, now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, lang: () => "vi", current: (t) => { said.push(t); },
      userInput: () => { sess.pause("user-input", clock.t); }, stop: () => undefined, accepted: () => { sess.noteAction(clock.t); }, pointer: (phase, c) => { log.push(phase === "rest" ? "rest" : `${phase}:${c!.action.type}${c!.name ? `:${c!.name}` : ""}${c!.step ? `:${c!.step.i}/${c!.step.n}` : ""}`); },
    };
    return { set, log, said, sess, deps, call: (tool: string, args?: Record<string, unknown>) => createGuard(deps).handle(...tr(tool, args)) };
  }
  it("tới điểm NGAY từ đầu, biết tên nút thì ghi nhãn, chuyển sang 'đang làm' trước khi thực thi, xong thì nghỉ", async () => {
    const r = rig(), g = createGuard(r.deps), call = () => g.handle(...tr("click", { x: 1, y: 1 })); await call(); expect(r.log.slice(2, 4)).toEqual(["wait:click:Lưu", "ask:Nhấp “Lưu” trong Word"]); /* lần đầu chạm vào ứng dụng luôn hỏi */ r.log.length = 0; await call(); expect(r.log).toEqual(["go:click", "go:click:Lưu", "act:click:Lưu", "exec:click", "rest"]);
  });
  it("thẻ duyệt đang chờ: vòng khoanh đứng ở điểm đó TRƯỚC khi thẻ hiện; từ chối thì nghỉ, không 'đang làm'", async () => {
    const r = rig("ask-medium"); r.set.verdict = "deny"; await r.call("click", { x: 1, y: 1 }); const i = r.log.indexOf("wait:click:Lưu"); expect(i).toBeGreaterThan(0); expect(r.log[i + 1]).toMatch(/^ask:/); expect(r.log.at(-1)).toBe("rest"); expect(r.log.some((x) => x.startsWith("act"))).toBe(false);
  });
  it("mọi lối thoát đều nghỉ: lỗi đích, lỗi thực thi, người dùng giành máy, bị hủy", async () => {
    const a = rig(); a.set.target = new ExecError("invalid", "x"); await a.call("click", { x: 1, y: 1 }); expect(a.log.at(-1)).toBe("rest");
    const b = rig(); b.set.fail = true; await b.call("click", { x: 1, y: 1 }); expect(b.log.at(-1)).toBe("rest");
    const c = rig(); c.set.user = true; await c.call("click", { x: 1, y: 1 }); expect(c.log.at(-1)).toBe("rest"); expect(c.log.some((x) => x.startsWith("act"))).toBe(false);
  });
  it("nội dung nhạy cảm (ô mật khẩu đang được chọn): nhãn không nêu tên", async () => {
    const r = rig(); r.set.focus = { isPassword: true, name: "Mật khẩu", controlType: "ControlType.Edit", processName: "app.exe", windowTitle: "Đăng nhập" }; r.set.target = { ...T, name: "4111 1111 1111 1111" }; await r.call("click", { x: 1, y: 1 }); expect(r.log.join(" ")).not.toContain("4111");
  });
  it("tên nút lạ từ màn hình: bỏ ký tự điều khiển, cắt ngắn", async () => { const r = rig(); r.set.target = { ...T, name: `Lưu\u202e\n${"x".repeat(200)}` }; await r.call("click", { x: 1, y: 1 }); const s = r.log.find((x) => x.startsWith("act"))!; expect(s).not.toMatch(/[\u202e\n]/); expect(s.length).toBeLessThan(70); });
  it("lô chờ duyệt chung: khoanh bước có vị trí đầu tiên kèm số bước; lúc chạy mỗi bước có số của nó", async () => {
    const r = rig("ask-medium"); r.set.focus = { name: "x", controlType: "ControlType.Edit", processName: "winword.exe", windowTitle: "Báo cáo" };
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "type", text: "chào" }, { action: "left_click", coordinate: [1, 1] }] }); expect(res.ok).toBe(true);
    expect(r.log[0]).toBe("wait:click:2/2"); expect(r.log[1]).toMatch(/^ask:/); expect(r.log).toContain("act:type_text:1/2"); expect(r.log).toContain("act:click:Lưu:2/2"); expect(r.log.at(-1)).toBe("rest");
    const d = rig("ask-medium"); d.set.focus = r.set.focus; d.set.verdict = "deny"; await createGuard(d.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "type", text: "a" }] }); expect(d.log.at(-1)).toBe("rest"); expect(d.log.some((x) => x.startsWith("exec"))).toBe(false);
  });
  it("dấu chỉ hỏng (ném lỗi) không ảnh hưởng việc đang làm", async () => { const r = rig(); r.deps.pointer = () => { throw new Error("cửa sổ chết"); }; expect(await r.call("click", { x: 1, y: 1 })).toMatchObject({ ok: true }); expect(r.log).toContain("exec:click"); });
  it("lời dẫn trên thẻ phiên: câu thường, có tên nút; lô thì kèm bước mấy trên mấy; xong thì null", async () => {
    const r = rig(); await r.call("click", { x: 1, y: 1 }); expect(r.said).toContain("Đang bấm “Lưu” trong Word"); expect(r.said.at(-1)).toBeNull(); expect(r.said.join(" ")).not.toMatch(/\(1, 1\)/);
    const b = rig(); await createGuard(b.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "wait", duration: 1 }] }); expect(b.said).toContain("Đang bấm “Lưu” trong Word (bước 1/2)"); expect(b.said).toContain("Đang chờ máy xử lý (1 giây) (bước 2/2)");
  });
});

describe("dịch vụ phiên và dấu chỉ", () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  function world(o: { locate?: CuExecutor["locate"]; helperFails?: boolean; user?: boolean } = {}) {
    const log: string[] = [], cues: PointerCue[] = []; let handle: ReturnType<typeof createGuard>["handle"] | null = null, avoid: ((x: number, y: number) => void) | null = null; const w = { user: false };
    const pointer: PointerPort = { open: () => log.push("open"), show: (c) => { cues.push(c); log.push(`show:${c.phase}`); }, follow: (p) => log.push(`follow:${p.x},${p.y}`), rest: (now) => log.push(now ? "rest!" : "rest"), refresh: () => undefined, close: () => log.push("close") };
    const executor: CuExecutor = { execute: async (a) => { log.push(`exec:${a.type}`); if (a.type === "draw" || a.type === "click") { avoid!(11, 12); } return { text: "ok" }; }, focusInfo: async () => null, userState: async () => ({ user: w.user, secure: false }), mark: async () => undefined, release: async () => undefined, locate: o.locate ?? (() => ({ at: { x: 7, y: 8 } })) };
    const helper: HelperClient = { alive: true, call: async () => ({ ok: true, secure: false }), close: () => undefined, onExit: () => undefined };
    let n = 0;
    const deps: ServiceDeps = {
      platform: "win32", settings: () => ({ enabled: true, level: "ask-high", maxMinutes: 30, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 60 }), lang: () => "vi", now: () => Date.now(), sleep: async () => undefined, newId: () => `id${++n}`,
      setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h),
      openHelper: async () => { if (o.helperFails) throw new Error("x"); return helper; }, makeExecutor: (_h, _a, av) => { avoid = av; return executor; }, startServer: async (h) => { handle = h; return { port: 1, token: "t", close: async () => undefined }; },
      registerHotkey: () => true, unregisterHotkey: () => undefined, overlay: { render: () => { log.push("overlay"); }, avoid: () => undefined, dispose: () => undefined }, pointer, audit: () => undefined, onPower: () => () => undefined, protect: (on) => { log.push(`protect:${on}`); }, emit: () => undefined, log: () => undefined,
    };
    return { svc: createCuService(deps), log, cues, w, call: (tool: string, args: Record<string, unknown>) => handle!(...tr(tool, args)) };
  }
  it("cửa sổ dấu chỉ và thẻ phiên dựng TRƯỚC khi bật bảo vệ chụp (ảnh đầu tiên không phải chờ thêm); dừng phiên thì hủy", async () => {
    const x = world(); expect(x.log).toEqual([]); await x.svc.start(); const p = x.log.indexOf("protect:true"); expect(x.log.indexOf("open")).toBeGreaterThanOrEqual(0); expect(x.log.indexOf("open")).toBeLessThan(p); expect(x.log.indexOf("overlay")).toBeLessThan(p);
    x.svc.stop(); expect(x.log).toContain("close"); expect(x.log.indexOf("close")).toBeLessThan(x.log.indexOf("protect:false"));
  });
  it("không mở được phiên: không để lại cửa sổ; app thoát: hủy", async () => {
    const x = world({ helperFails: true }); await x.svc.start(); expect(x.log.filter((l) => l === "open").length).toBeLessThanOrEqual(x.log.filter((l) => l === "close").length);
    const y = world(); await y.svc.start(); y.svc.dispose(); expect(y.log).toContain("close");
  });
  it("bấm: gửi điểm vật lý và tên việc; gõ chữ: con trỏ nghỉ, không nhảy lung tung", async () => {
    const x = world(); await x.svc.start(); await x.call("click", { x: 1, y: 1 }); expect(x.cues.at(-1)).toMatchObject({ phase: "act", verb: "click", at: { x: 7, y: 8 } }); expect(x.log).not.toContain("follow:11,12");
    const n = x.cues.length; await x.call("type_text", { text: "a" }); expect(x.cues.length).toBe(n);
  });
  it("vẽ nhiều nét: dấu chỉ theo tới đầu từng nét", async () => {
    const x = world(); await x.svc.start(); await x.svc.start(); const r = await createDraw(x); expect(r.ok).toBe(true); expect(x.log).toContain("follow:11,12"); x.log.length = 0; await x.call("click", { x: 1, y: 1 }); expect(x.log).not.toContain("follow:11,12");
  });
  const createDraw = (x: ReturnType<typeof world>) => x.call("draw", { strokes: [{ points: [[1, 1], [5, 5]] }] });
  it("người dùng giành máy: dấu chỉ biến đi ngay", async () => { const x = world(); await x.svc.start(); await x.call("click", { x: 1, y: 1 }); x.w.user = true; const held = x.call("click", { x: 1, y: 1 }); await vi.advanceTimersByTimeAsync(50); expect(x.log).toContain("rest!"); x.svc.stop(); expect((await held).ok).toBe(false); });
  it("không tìm được điểm: không vẽ, việc vẫn chạy", async () => { const x = world({ locate: () => null }); await x.svc.start(); await x.call("click", { x: 1, y: 1 }); expect(x.cues).toEqual([]); expect(x.log).toContain("exec:click"); });
});
