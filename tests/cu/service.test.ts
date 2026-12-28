import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "./tr";
import { CURSOR } from "../../src/main/cu/executor";
import type { CuAuditRecord, CuStatusView, FocusInfo } from "../../src/core/cu";
import type { CuExecutor, Guard } from "../../src/main/cu/guard";
import type { HelperClient } from "../../src/main/cu/helper";
import { createCuService, PROMPT_TIMEOUT_MS, RESUME_IDLE_MS, type CuService, type CuSettingsView, type ServiceDeps } from "../../src/main/cu/service";

interface World {
  svc: CuService; calls: string[]; audit: CuAuditRecord[]; emitted: CuStatusView[]; set: CuSettingsView & { platform: NodeJS.Platform };
  w: { by: "move" | "button" | "keys" | undefined; halted: number; esc: (() => void) | null; leftHeld: number[] | null; hotkeyOk: boolean; helperFails: boolean; secure: boolean; user: boolean; idle: number; down: boolean; avoid: ((x: number, y: number) => void) | null; helperExit: (() => void) | null; handle: Guard["handle"] | null; power: ((r: "lock" | "suspend" | "shutdown") => void) | null; press: (() => void) | null; focus: FocusInfo | null; execs: string[]; helperClosed: number; serverClosed: number; protect: boolean[] };
}
const ts = new Date("2026-12-18T10:00:00Z").getTime();

function world(over: Partial<CuSettingsView & { platform: NodeJS.Platform }> = {}, extra: Partial<ServiceDeps> = {}): World {
  const calls: string[] = []; const audit: CuAuditRecord[] = []; const emitted: CuStatusView[] = [];
  const set = { enabled: true, level: "ask-medium" as const, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 60, platform: "win32" as NodeJS.Platform, ...over };
  const w: World["w"] = { by: undefined, halted: 0, esc: null, leftHeld: null, hotkeyOk: true, helperFails: false, secure: false, user: false, idle: 0, down: false, avoid: null, helperExit: null, handle: null, power: null, press: null, focus: null, execs: [], helperClosed: 0, serverClosed: 0, protect: [] };
  let n = 0;
  const helper: HelperClient = {
    alive: true,
    call: async (cmd) => (cmd === "desktop" ? { ok: true, secure: w.secure } : { ok: true }),
    close: () => { w.helperClosed++; },
    onExit: (cb) => { w.helperExit = cb; },
    halt: () => { w.halted++; calls.push("halt"); }, onEvent: (cb) => { w.esc = () => cb("escape"); }, get leftHeld() { return w.leftHeld; },
  };
  const executor: CuExecutor = {
    execute: async (a) => { w.execs.push(a.type); return { text: "ok" }; },
    focusInfo: async () => w.focus,
    userState: async () => ({ user: w.user, secure: w.secure, idle: w.idle, down: w.down, ...(w.by ? { by: w.by } : {}) }),
    mark: async () => { calls.push("mark"); },
    release: async () => { calls.push("release"); },
    info: () => ({ width: 1430, height: 804 }),
  };
  const deps: ServiceDeps = {
    platform: set.platform, settings: () => set, lang: () => "en", now: () => Date.now(), sleep: async () => undefined, newId: () => `id${++n}`,
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h),
    openHelper: async () => { calls.push("openHelper"); if (w.helperFails) throw new Error("ps missing"); return helper; },
    makeExecutor: (_h, _alive, avoid) => { w.avoid = avoid; return executor; },
    startServer: async (handle) => { w.handle = handle; calls.push("server"); return { port: 4321, token: "t".repeat(64), close: async () => { w.serverClosed++; } }; },
    registerHotkey: (acc, cb) => { calls.push(`hotkey:${acc}`); w.press = cb; return w.hotkeyOk; },
    unregisterHotkey: (acc) => { calls.push(`unhotkey:${acc}`); },
    audit: (r) => audit.push(r), onPower: (cb) => { w.power = cb; return () => { w.power = null; }; }, protect: (on) => { w.protect.push(on); }, emit: (s) => emitted.push(s), log: () => undefined, ...extra,
  };
  return { svc: createCuService(deps), calls, audit, emitted, set, w };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(ts); });
afterEach(() => { vi.useRealTimers(); });
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("điều kiện bắt đầu: không bao giờ tự bắt đầu, mặc định tắt", () => {
  it("tạo dịch vụ không chạm gì: không helper, không máy chủ, không phím tắt; canStart theo cài đặt", () => {
    const x = world(); expect(x.calls).toEqual([]); expect(x.svc.status()).toMatchObject({ supported: true, enabled: true, canStart: true, session: null, prompt: null });
    expect(world({ enabled: false }).svc.status()).toMatchObject({ canStart: false, blocker: "disabled" });
    expect(world({ platform: "linux" }).svc.status()).toMatchObject({ supported: false, canStart: false, blocker: "unsupported" });
  });
  it("tính năng tắt / không phải Windows → từ chối, không mở gì", async () => {
    const a = world({ enabled: false }); expect(await a.svc.start()).toMatchObject({ ok: false, reason: "disabled" }); expect(a.calls).toEqual([]);
    const b = world({ platform: "darwin" }); expect(await b.svc.start()).toMatchObject({ ok: false, reason: "unsupported" }); expect(b.calls).toEqual([]);
  });
  it("KHÔNG đăng ký được phím dừng → không bắt đầu, không mở helper/máy chủ", async () => {
    const x = world(); x.w.hotkeyOk = false;
    expect(await x.svc.start()).toMatchObject({ ok: false, reason: "hotkey-unavailable" }); expect(x.calls).toEqual(["hotkey:Ctrl+Alt+Shift+S"]); expect(x.svc.status().session).toBeNull();
  });
  it("phím dừng cấu hình không hợp lệ/đụng phím hệ thống → không bắt đầu", async () => {
    const x = world({ hotkey: "Alt+F4" }); expect(await x.svc.start()).toMatchObject({ ok: false, reason: "hotkey-unavailable" }); expect(x.calls).toEqual([]);
  });
  it("helper không mở được → hoàn tác: bỏ đăng ký phím, không máy chủ", async () => {
    const x = world(); x.w.helperFails = true;
    expect(await x.svc.start()).toMatchObject({ ok: false, reason: "helper-failed" }); expect(x.calls).toContain("unhotkey:Ctrl+Alt+Shift+S"); expect(x.calls).not.toContain("server"); expect(x.svc.status().canStart).toBe(true);
  });
  it("đang ở desktop bảo mật → không bắt đầu", async () => {
    const x = world(); x.w.secure = true; expect(await x.svc.start()).toMatchObject({ ok: false, reason: "secure-desktop" }); expect(x.w.helperClosed).toBe(1); expect(x.calls).toContain("unhotkey:Ctrl+Alt+Shift+S");
  });
  it("mức không hợp lệ bị từ chối; không bắt đầu hai phiên", async () => {
    const x = world(); expect(await x.svc.start({ level: "yolo" })).toMatchObject({ ok: false, reason: "invalid" }); expect(x.calls).toEqual(["hotkey:Ctrl+Alt+Shift+S", "unhotkey:Ctrl+Alt+Shift+S"].slice(0, 0));
    expect((await x.svc.start()).ok).toBe(true); expect(await x.svc.start()).toMatchObject({ ok: false, reason: "already-running" });
  });
});

describe("phiên chạy", () => {
  it("bắt đầu: armed, có cổng+token, bảo vệ chụp bật, phát trạng thái, nhật ký có sự kiện", async () => {
    const x = world(); const r = await x.svc.start({ level: "ask-high" });
    expect(r.ok).toBe(true); const s = x.svc.status();
    expect(s.session).toMatchObject({ state: "armed", level: "ask-high", actionCount: 0 }); expect(s.canStart).toBe(false);
    expect(x.svc.connection()).toEqual({ port: 4321, token: "t".repeat(64) }); expect(x.w.protect).toEqual([true]);
    expect(x.emitted.at(-1)?.session?.state).toBe("armed"); expect(x.audit.some((a) => a.type === "session" && /Bắt đầu/.test(a.summary))).toBe(true);
  });
  it("KHÔNG có hạn giờ: để nhiều ngày phiên vẫn mở, vẫn nhận hành động; trạng thái không mang mốc hết hạn", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 }));
    vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60_000); await tick(1000);
    expect(x.svc.status().session!.state).toBe("running"); expect(x.svc.connection()).not.toBeNull();
    expect(await x.w.handle!(...tr("move", { x: 2, y: 2 }))).toMatchObject({ ok: true });
    for (const k of ["expiresAt", "remainingMs"]) expect(x.svc.status().session, k).not.toHaveProperty(k);
    expect(x.svc.status().prompt).toBeNull();
  });
  it("hành động đi qua người gác → running + đếm + nhật ký", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" });
    expect(x.svc.status().session).toMatchObject({ state: "armed", actionCount: 0 });
    expect(await x.w.handle!(...tr("move", { x: 1, y: 1 }))).toMatchObject({ ok: true });
    expect(x.svc.status().session).toMatchObject({ state: "running", actionCount: 1 });
    expect(x.audit.at(-1)).toMatchObject({ type: "move", decision: "auto", ok: true });
  });
  it("phím tắt dừng khẩn cấp: dừng ngay, dọn helper/máy chủ/phím/bảo vệ chụp", async () => {
    const x = world(); await x.svc.start(); x.w.press!();
    const s = x.svc.status(); expect(s.session?.state).toBe("stopped"); expect(s.session?.stopReason).toBe("hotkey"); expect(s.lastStop?.reason).toBe("hotkey");
    await tick(5); expect(x.w.helperClosed).toBe(1); expect(x.w.serverClosed).toBe(1); expect(x.calls).toContain("unhotkey:Ctrl+Alt+Shift+S"); expect(x.w.protect).toEqual([true, false]); expect(x.svc.connection()).toBeNull();
    expect(x.svc.status().canStart).toBe(true);
    expect(await x.w.handle!(...tr("screenshot", {}))).toMatchObject({ ok: false });
  });
  it("phím dừng và Esc hai lần báo cho phần còn lại của app (dừng cả việc và câu trả lời); dừng từ giao diện thì nơi gọi tự lo", async () => {
    let n = 0; const extra = { onUserStop: () => { n++; } };
    const x = world({}, extra); await x.svc.start(); x.w.press!(); expect(n).toBe(1);
    const y = world({}, extra); await y.svc.start(); y.w.esc!(); expect(n).toBe(2);
    const z = world({}, extra); await z.svc.start(); z.svc.stop("user"); expect(n).toBe(2);
    const bad = world({}, { onUserStop: () => { throw new Error("x"); } }); await bad.svc.start(); expect(() => bad.w.press!()).not.toThrow(); expect(bad.svc.status().session?.stopReason).toBe("hotkey");
  });
  it("Esc hai lần lúc phiên chỉ đang chờ đơn: đóng phiên nhưng không giết câu trả lời hay việc nền; phím dừng khẩn cấp thì luôn dừng hết", async () => {
    let n = 0, busy = false; const extra = { onUserStop: () => { n++; }, controlling: () => busy };
    const idle = world({}, extra); await idle.svc.start(); idle.w.esc!(); expect(n).toBe(0); expect(idle.svc.status().session?.stopReason).toBe("escape");
    const hk = world({}, extra); await hk.svc.start(); hk.w.press!(); expect(n).toBe(1);
    busy = true;
    const x = world({}, { ...extra, controlling: () => x.svc.status().session?.state !== "stopped" }); // đo TRƯỚC khi dừng
    await x.svc.start(); x.w.esc!(); expect(n).toBe(2);
  });
  it("dừng phiên: nhả chuột/phím còn giữ (release) TRƯỚC khi đóng helper; máy chủ nhận info() kích thước ảnh", async () => {
    const x = world(); await x.svc.start(); x.w.press!(); await tick(10);
    expect(x.calls).toContain("release"); expect(x.w.helperClosed).toBe(1);
  });
  it("khóa máy / ngủ / tắt máy → dừng đúng lý do", async () => {
    for (const [why, reason] of [["lock", "lock"], ["suspend", "suspend"], ["shutdown", "shutdown"]] as const) {
      const x = world(); await x.svc.start(); x.w.power!(why); expect(x.svc.status().session?.stopReason).toBe(reason);
    }
  });
  it("helper chết giữa phiên → dừng (helper-died)", async () => {
    const x = world(); await x.svc.start(); x.w.helperExit!(); expect(x.svc.status().session?.stopReason).toBe("helper-died");
  });
  it("desktop bảo mật xuất hiện (poll) → dừng", async () => {
    const x = world(); await x.svc.start(); x.w.secure = true; await tick(400); expect(x.svc.status().session?.stopReason).toBe("secure-desktop");
  });
  it("dừng nhiều lần là vô hại (idempotent)", async () => {
    const x = world(); await x.svc.start(); x.svc.stop(); x.svc.stop(); x.w.press!(); await tick(5); expect(x.w.helperClosed).toBe(1); expect(x.w.serverClosed).toBe(1);
  });
  it("sau khi dừng có thể bắt đầu phiên mới (trạng thái còn ghi phiên đã dừng)", async () => {
    const x = world(); await x.svc.start(); x.svc.stop(); const r = await x.svc.start(); expect(r.ok).toBe(true); expect(x.svc.status().session?.state).toBe("armed");
  });
});

describe("thẻ duyệt việc rủi ro, nhường khi người dùng chạm máy", () => {
  async function running() {
    const x = world(); await x.svc.start({ level: "ask-medium" });
    return x;
  }
  it("hành động vừa: thẻ chờ ở status.prompt; allow → chạy; id sai/không hợp lệ bị bỏ qua", async () => {
    const x = await running(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    const pr = x.svc.status().prompt!; expect(pr).toMatchObject({ kind: "action", risk: "medium" }); expect(pr.expiresAt).toBe(Date.now() - 10 + PROMPT_TIMEOUT_MS);
    expect(await x.svc.approve("zzz", "allow")).toBe(false); expect(await x.svc.approve(pr.id, "maybe")).toBe(false); expect(await x.svc.approve(5, "allow")).toBe(false);
    expect(x.w.execs).toEqual([]);
    expect(await x.svc.approve(pr.id, "allow")).toBe(true);
    // executor giả không có khung → chạy qua executor giả: ok
    expect(await p).toMatchObject({ ok: true }); expect(x.w.execs).toEqual(["click"]); expect(x.svc.status().prompt).toBeNull();
  });
  it("deny → không chạy", async () => {
    const x = await running(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    await x.svc.approve(x.svc.status().prompt!.id, "deny"); expect(await p).toMatchObject({ ok: false, code: "denied" }); expect(x.w.execs).toEqual([]);
  });
  it("HẾT GIỜ thẻ (60 s) = từ chối, không chạy", async () => {
    const x = await running(); const p = x.w.handle!(...tr("key", { keys: "win+r" })); await tick(10);
    await tick(PROMPT_TIMEOUT_MS + 10); expect(await p).toMatchObject({ ok: false, code: "approval-timeout" }); expect(x.w.execs).toEqual([]); expect(x.svc.status().prompt).toBeNull();
  });
  it("dừng phiên khi đang chờ thẻ → thẻ bị từ chối, không chạy", async () => {
    const x = await running(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    x.w.press!(); expect(await p).toMatchObject({ ok: false }); expect(x.w.execs).toEqual([]);
  });
  it("người dùng chạm máy giữa các hành động → NHƯỜNG, KHÔNG có thẻ nào; hành động được giữ tới khi họ ngừng tay rồi trả lời là CHƯA làm", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" });
    expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true); // armed → running
    x.w.user = true; await tick(400);
    const s = x.svc.status(); expect(s.session).toMatchObject({ state: "paused", pauseReason: "user-input", prompt: null }); expect(s.prompt).toBeNull();
    // Gọi trong lúc nhường: giữ lại, KHÔNG chạy; khi làm tiếp thì trả lời là CHƯA làm (màn hình có thể đã đổi), không tự làm bù.
    const held = x.w.handle!(...tr("move", { x: 1, y: 1 })); let settled = false; void held.then(() => { settled = true; });
    await tick(PROMPT_TIMEOUT_MS * 10); expect(settled).toBe(false); expect(x.w.execs).toEqual(["move"]); expect(x.svc.status().session!.state).toBe("paused"); // không hết giờ, không tự dừng
    x.w.user = false; x.w.idle = RESUME_IDLE_MS; await tick(400); expect(await held).toMatchObject({ ok: false, code: "resumed" }); expect(x.w.execs).toEqual(["move"]);
    expect(x.svc.status().session!.state).toBe("running"); expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
    expect(x.audit.some((a) => a.type === "session" && /ngừng tay/.test(a.summary))).toBe(true);
  });
  it("chỉ làm tiếp khi ngừng tay đủ 5 s, không giữ nút chuột và chuột không nằm trên bong bóng chat", async () => {
    let onBubble = false;
    const x = world({ level: "ask-high" }, { pointerOnBubble: () => onBubble }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 }));
    x.w.user = true; await tick(400); x.w.user = false; const state = () => x.svc.status().session!.state;
    x.w.idle = RESUME_IDLE_MS - 1; await tick(400); expect(state()).toBe("paused");
    x.w.idle = RESUME_IDLE_MS; x.w.down = true; await tick(400); expect(state()).toBe("paused");
    x.w.down = false; onBubble = true; await tick(400); expect(state()).toBe("paused");
    const marks = () => x.calls.filter((c) => c === "mark").length, before = marks();
    onBubble = false; await tick(400); expect(state()).toBe("running"); expect(marks()).toBeGreaterThan(before); // đặt lại mốc đầu vào trước khi làm tiếp
  });
  it("trước hành động đầu tiên (armed) thao tác của người dùng KHÔNG gây tạm dừng", async () => {
    const x = world(); await x.svc.start({ level: "ask-high" }); x.w.user = true; await tick(500); expect(x.svc.status().session!.state).toBe("armed");
  });
  it("đang chờ thẻ mà phiên nhường (người gác thấy chạm máy sau khi duyệt) thì việc không chạy", async () => {
    const x = world(); await x.svc.start({ level: "ask-medium" }); await x.w.handle!(...tr("screenshot", {}));
    const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    x.w.user = true; await x.svc.approve(x.svc.status().prompt!.id, "allow"); await tick(5);
    expect(x.w.execs).not.toContain("click"); expect(x.svc.status().session!.state).toBe("paused"); expect(x.svc.status().prompt).toBeNull();
    x.w.user = false; x.w.idle = RESUME_IDLE_MS; await tick(400); expect(await p).toMatchObject({ ok: false }); expect(x.w.execs).not.toContain("click"); expect(x.svc.status().session!.state).toBe("running");
  });
});

describe("tắt nhường (yieldToUser=false): dùng máy song song", () => {
  it("chạm chuột không làm trợ lý dừng; desktop bảo mật và phím dừng vẫn dừng", async () => {
    const x = world({ level: "ask-high", yieldToUser: false }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 }));
    x.w.user = true; await tick(400); expect(x.svc.status().session!.state).toBe("running");
    expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true); expect(x.w.execs).toEqual(["move", "move"]);
    x.w.secure = true; await tick(400); expect(x.svc.status().session!.state).toBe("stopped");
  });
});

describe("gợi ý trả lời thẻ bằng giọng nói (cu:voice-hint)", () => {
  it("chỉ gắn cho đúng thẻ đang chờ; id sai/cũ bỏ qua; tắt lại được; không đổi hạn hay quyết định", async () => {
    const x = world(); await x.svc.start({ level: "ask-medium" });
    const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    const pr = x.svc.status().prompt!;
    expect(pr.voiceHint).toBeUndefined();
    expect(x.svc.voiceHint("p-khac", true)).toBe(false); expect(x.svc.voiceHint(5, true)).toBe(false); expect(x.svc.voiceHint(pr.id, "yes")).toBe(false);
    expect(x.svc.status().prompt!.voiceHint).toBeUndefined();
    const before = x.emitted.length;
    expect(x.svc.voiceHint(pr.id, true)).toBe(true);
    expect(x.svc.status().prompt).toMatchObject({ id: pr.id, expiresAt: pr.expiresAt, voiceHint: true });
    expect(x.svc.status().session!.prompt!.voiceHint).toBe(true);
    expect(x.emitted.length).toBeGreaterThan(before);
    expect(x.svc.voiceHint(pr.id, false)).toBe(true);
    expect(x.svc.status().prompt!.voiceHint).toBeUndefined();
    expect(x.w.execs).toEqual([]);
    await x.svc.approve(pr.id, "deny"); await p;
    expect(x.svc.voiceHint(pr.id, true)).toBe(false);
  });
});

describe("dừng khẩn và nhả phím/chuột", () => {
  const live = async (extra: Partial<ServiceDeps> = {}) => { const x = world({ level: "ask-high" }, extra); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 })); return x; };
  it("mọi kiểu dừng đều gửi dừng khẩn NGOÀI hàng đợi trước khi nhả và đóng helper", async () => {
    const x = await live(); x.calls.length = 0; x.svc.stop("user"); expect(x.calls[0]).toBe("halt"); expect(x.calls).toContain("release"); await tick(5); expect(x.w.helperClosed).toBe(1);
    const y = await live(); y.w.press!(); expect(y.w.halted).toBe(1);
  });
  it("Esc hai lần → kết thúc phiên với lý do riêng, kể cả khi đang tạm dừng hoặc đang chờ thẻ", async () => {
    const x = await live(); x.w.esc!(); expect(x.svc.status().session).toMatchObject({ state: "stopped", stopReason: "escape" }); expect(x.svc.status().lastStop?.reason).toBe("escape");
    const y = await live(); const p = y.w.handle!(...tr("key", { keys: "alt+f4" })); await tick(5); expect(y.svc.status().prompt).not.toBeNull(); y.w.esc!(); expect((await p).ok).toBe(false); expect(y.w.execs).toEqual(["move"]); expect(y.svc.status().prompt).toBeNull();
  });
  it("người dùng giành máy khi trợ lý đang giữ nút chuột: NHẢ ngay lúc tạm dừng (không thì cú di chuột của họ thành kéo thả)", async () => {
    const x = await live(); await x.w.handle!("computer", { action: "left_mouse_down", coordinate: [5, 5] }); x.calls.length = 0; x.w.user = true; await tick(400);
    expect(x.svc.status().session!.state).toBe("paused"); expect(x.calls).toContain("release"); expect(x.w.halted).toBe(0);
  });
  it("helper chết đột ngột khi còn giữ phím: nhả giúp bằng helper mới; không giữ gì thì không mở thêm", async () => {
    const freed: number[][] = []; const extra = { releaseLeftHeld: async (v: number[]) => { freed.push(v); } };
    const x = await live(extra); x.w.leftHeld = [17]; x.w.helperExit!(); expect(freed).toEqual([[17]]); expect(x.svc.status().session?.stopReason).toBe("helper-died");
    const y = await live(extra); y.w.helperExit!(); expect(freed).toHaveLength(1);
  });
});

describe("tạm dừng rồi làm tiếp (đổi hướng giữa chừng không phải bắt đầu lại)", () => {
  const paused = async () => { const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 })); x.w.user = true; await tick(400); x.w.user = false; expect(x.svc.status().session!.state).toBe("paused"); return x; };
  const idle = async (x: World) => { x.w.idle = RESUME_IDLE_MS; await tick(200); x.w.idle = 0; };
  it("người dùng dừng khi có lời gọi đang được giữ: trả lời là phiên đã dừng, không treo", async () => {
    const x = await paused(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(5); x.svc.stop(); expect(await p).toMatchObject({ ok: false, code: "stopped" }); expect(x.w.execs).toEqual(["move"]);
  });
  it("lời gọi chỉ ĐỌC (chụp màn hình) đang được giữ thì chạy luôn khi làm tiếp: trợ lý thấy ngay màn hình hiện tại", async () => {
    const x = await paused(); const p = x.w.handle!(...tr("screenshot", {})); await tick(5); expect(x.w.execs).toEqual(["move"]); await idle(x); expect(await p).toMatchObject({ ok: true }); expect(x.w.execs).toEqual(["move", "screenshot"]);
  });
  it("CLI bỏ cuộc trong lúc giữ: không treo hàng đợi, không chạy gì", async () => {
    const x = await paused(); const ac = new AbortController(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 }), ac.signal); await tick(5); ac.abort(); await tick(5); expect(await p).toMatchObject({ code: "cancelled" });
    await idle(x); expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
  });
  it("người dùng gõ/nói thêm yêu cầu cho việc đang chạy (resume): làm tiếp luôn; không nhường thì không làm gì", async () => {
    const x = await paused(); expect(x.svc.resume()).toBe(true); await tick(5); expect(x.svc.status()).toMatchObject({ prompt: null, session: { state: "running" } }); expect(x.svc.resume()).toBe(false);
    const y = world(); expect(y.svc.resume()).toBe(false);
  });
  it("vừa nói thêm (resume), tay còn đẩy chuột đi: KHÔNG nhường lại; đẩy lâu hơn, hoặc nhấn nút chuột thì vẫn là giành máy", async () => {
    const x = await paused(); x.svc.resume(); await tick(5); x.w.user = true; x.w.by = "move"; await tick(700); expect(x.svc.status().session!.state).toBe("running");
    await tick(900); expect(x.svc.status().session!.state).toBe("paused");
    const y = await paused(); y.svc.resume(); await tick(5); y.w.user = true; y.w.by = "button"; await tick(400); expect(y.svc.status().session!.state).toBe("paused");
  });
});

describe("dispose", () => {
  it("dừng phiên và đóng helper", async () => { const x = world(); await x.svc.start(); x.svc.dispose(); await tick(5); expect(x.svc.status().session?.stopReason).toBe("shutdown"); expect(x.w.helperClosed).toBe(1); });
});


describe("D-G: thẻ ma — CLI/MCP chết hoặc hủy giữa lúc chờ duyệt", () => {
  it("hủy (signal) khi thẻ đang chờ → thẻ biến mất NGAY, hành động không chạy, bấm Cho phép sau đó vô tác dụng", async () => {
    const x = world(); await x.svc.start({ level: "ask-medium" }); const ac = new AbortController();
    const p = x.w.handle!(...tr("click", { x: 1, y: 1 }), ac.signal); await tick(10);
    const card = x.svc.status().prompt!; expect(card).toMatchObject({ kind: "action" });
    ac.abort(); await tick(5);
    expect(x.svc.status().prompt).toBeNull(); expect(await p).toMatchObject({ ok: false, code: "cancelled" });
    expect(await x.svc.approve(card.id, "allow")).toBe(false); await tick(5); expect(x.w.execs).toEqual([]);
    expect(x.svc.status().session?.state).not.toBe("stopped");
  });
  it("signal đã hủy sẵn → không bao giờ hiện thẻ", async () => {
    const x = world(); await x.svc.start({ level: "ask-medium" }); const ac = new AbortController(); ac.abort();
    expect(await x.w.handle!(...tr("click", { x: 1, y: 1 }), ac.signal)).toMatchObject({ ok: false, code: "cancelled" }); expect(x.svc.status().prompt).toBeNull();
  });
});

describe("D-F9: dịch vụ chuyển trần ngân sách cho người gác", () => {
  it("có budget() → kết quả công cụ kèm dòng còn bao nhiêu; không có → không kèm", async () => {
    const x = world({}, { budget: () => ({ steps: 200, images: 150 }) }); await x.svc.start({ level: "ask-medium" });
    const r = await x.w.handle!(...tr("screenshot")); expect(r).toMatchObject({ ok: true }); expect((r as { text: string }).text).toMatch(/\[budget: steps 1\/200, images 0\/150\]/);
    const y = world(); await y.svc.start({ level: "ask-medium" }); expect(((await y.w.handle!(...tr("screenshot"))) as { text: string }).text).not.toMatch(/budget/);
  });
});

describe("đơn của chính người dùng: mở phiên luôn, không thẻ hỏi nào", () => {
  it("không hiện thẻ; vẫn có phím dừng và nhật ký; đang có phiên thì dùng tiếp", async () => {
    const x = world(); expect(await x.svc.startForUser()).toEqual({ ok: true });
    expect(x.svc.status().prompt).toBeNull(); expect(x.svc.status().session).toMatchObject({ state: "armed" });
    expect(x.calls).toContain("hotkey:Ctrl+Alt+Shift+S");
    expect(await x.svc.startForUser()).toEqual({ ok: true }); expect(x.calls.filter((c) => c === "openHelper")).toHaveLength(1);
  });
  it("vẫn giữ mọi điều kiện của start(): tắt tính năng, không phải Windows, không đăng ký được phím dừng, màn hình bảo mật", async () => {
    expect(await world({ enabled: false }).svc.startForUser()).toEqual({ ok: false, reason: "disabled" });
    expect(await world({ platform: "linux" }).svc.startForUser()).toEqual({ ok: false, reason: "unsupported" });
    const h = world(); h.w.hotkeyOk = false; expect(await h.svc.startForUser()).toEqual({ ok: false, reason: "hotkey-unavailable" }); expect(h.svc.status().session).toBeNull();
    const s = world(); s.w.secure = true; expect(await s.svc.startForUser()).toEqual({ ok: false, reason: "secure-desktop" }); expect(s.svc.status().session).toBeNull();
  });
  it("người dùng tắt SAU khi giao việc: việc đang xếp hàng đó không mở lại phiên; giao việc mới thì mở được", async () => {
    for (const how of ["press", "stop"] as const) {
      const x = world(); const asked = Date.now(); await x.svc.startForUser(asked); await tick(10);
      if (how === "press") x.w.press!(); else x.svc.stop();
      await tick(10);
      expect(await x.svc.startForUser(asked)).toEqual({ ok: false, reason: "declined" }); expect(x.svc.connection()).toBeNull();
      await tick(10); expect(await x.svc.startForUser(Date.now())).toEqual({ ok: true });
    }
  });
  it("bấm dừng khi CHƯA có phiên nào cũng chặn việc đã giao trước đó", async () => {
    const x = world(); const asked = Date.now(); await tick(10); x.svc.stop(); expect(await x.svc.startForUser(asked)).toEqual({ ok: false, reason: "declined" }); expect(x.calls).toEqual([]);
  });
});

describe("dừng giữa lúc đang mở phiên: không để phiên mở lén sau đó", () => {
  function slow() {
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; }); let closed = 0;
    const h: HelperClient = { alive: true, call: async () => ({ ok: true, secure: false }), close: () => { closed++; }, onExit: () => undefined };
    const x = world({}, { openHelper: async () => { await gate; return h; } });
    return { x, release, closed: () => closed };
  }
  it("start() đang đợi helper: dừng → trả 'cancelled' ngay, helper tới muộn bị đóng, không máy chủ, phím dừng được trả", async () => {
    const s = slow(); const p = s.x.svc.start(); await tick(5); expect(s.x.svc.status().canStart).toBe(false);
    s.x.svc.stop();
    expect(await p).toMatchObject({ ok: false, reason: "cancelled" }); expect(s.x.svc.status()).toMatchObject({ session: null, canStart: true, lastStop: { reason: "user" } });
    expect(s.x.calls).toContain("unhotkey:Ctrl+Alt+Shift+S");
    s.release(); await tick(10); expect(s.closed()).toBe(1); expect(s.x.calls).not.toContain("server"); expect(s.x.svc.connection()).toBeNull();
  });
  it("startForUser() đang mở: phím dừng → 'declined'; không mở lại", async () => {
    const s = slow(); const p = s.x.svc.startForUser(Date.now()); await tick(5); s.x.w.press!();
    expect(await p).toEqual({ ok: false, reason: "declined" }); s.release(); await tick(10); expect(s.x.svc.connection()).toBeNull(); expect(s.x.svc.status().session).toBeNull();
  });
  it("hai đơn cùng đợi một lần mở: chỉ mở một phiên", async () => {
    const s = slow(); const a = s.x.svc.startForUser(), b = s.x.svc.startForUser(); await tick(5); s.release(); await tick(50);
    expect(await a).toEqual({ ok: true }); expect(await b).toEqual({ ok: true }); expect(s.x.calls.filter((c) => c === "server")).toHaveLength(1);
  });
});

describe("lá chắn cú bấm và tiêu điểm bàn phím của cửa sổ app", () => {
  const live = async () => {
    const log: string[] = [];
    const x = world({ level: "ask-high" }, { shield: { arm: (p) => log.push(p ? `arm:${p.x},${p.y}` : "arm:cursor"), release: () => log.push("release") }, dropKeyboard: () => log.push("drop") });
    await x.svc.start({ level: "ask-high" });
    return { x, log };
  };
  it("điểm sắp chạm → lá chắn; tại con trỏ → null", async () => {
    const { x, log } = await live(); x.w.avoid!(11, 12); x.w.avoid!(CURSOR, CURSOR); expect(log.slice(-2)).toEqual(["arm:11,12", "arm:cursor"]);
  });
  it("sắp thao tác thì bỏ tiêu điểm bàn phím; xong việc thì nhả lá chắn", async () => {
    const { x, log } = await live(); log.length = 0; await x.w.handle!(...tr("move", { x: 1, y: 1 }));
    expect(log[0]).toBe("drop"); expect(log.at(-1)).toBe("release");
  });
  it("người dùng giành máy và khi dừng đều nhả lá chắn", async () => {
    const { x, log } = await live(); await x.w.handle!(...tr("move", { x: 1, y: 1 })); log.length = 0; x.w.user = true; await tick(400); expect(log).toContain("release");
    log.length = 0; x.svc.stop(); expect(log).toContain("release");
  });
});

describe("việc xong: phiên nghỉ chờ đơn kế tiếp (rest) — không để đơn sau kẹt sau lúc nhường", () => {
  const used = async () => { const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 })); return x; };
  const paused = async () => { const x = await used(); x.w.user = true; await tick(400); x.w.user = false; expect(x.svc.status().session!.state).toBe("paused"); return x; };
  it("xong việc thì thôi che cửa sổ app khỏi ảnh chụp/chia sẻ màn hình, kể cả khi việc đó chưa thao tác gì", async () => {
    const x = await used(); expect(x.w.protect.at(-1)).toBe(true); x.svc.rest(); expect(x.w.protect.at(-1)).toBe(false);
    const y = world(); await y.svc.start(); y.svc.rest(); expect(y.w.protect).toEqual([true, false]);
  });
  it("sau rest, người dùng chạm máy không nhường; đơn kế tiếp chạy ngay", async () => {
    const x = await used(); x.svc.rest(); expect(x.svc.status().session!.state).toBe("armed");
    x.w.user = true; await tick(900); x.w.user = false; expect(x.svc.status()).toMatchObject({ prompt: null, session: { state: "armed" } });
    expect(await x.w.handle!(...tr("move", { x: 2, y: 2 }))).toMatchObject({ ok: true }); expect(x.svc.status().session!.state).toBe("running");
  });
  it("đang nhường lúc việc kết thúc: phiên về chờ, không tạm dừng nữa", async () => {
    const x = await paused(); x.svc.rest(); expect(x.svc.status()).toMatchObject({ prompt: null, session: { state: "armed" } });
    await tick(PROMPT_TIMEOUT_MS + 50); expect(x.svc.status().session!.state).toBe("armed");
  });
  it("lời gọi của việc cũ đang bị giữ KHÔNG được chạy sau rest", async () => {
    const x = await paused(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(5); x.svc.rest(); await tick(5);
    expect(await p).toMatchObject({ ok: false, code: "cancelled" }); expect(x.w.execs).toEqual(["move"]);
  });
  it("không có phiên hoặc phiên đã dừng: rest không làm gì", async () => {
    const x = world(); x.svc.rest(); expect(x.svc.status().session).toBeNull();
    await x.svc.start(); x.svc.stop(); x.svc.rest(); expect(x.svc.status().session!.state).toBe("stopped");
  });
});

describe("phiên mở mãi: mỗi đơn một ngân sách, cài đặt đổi là áp ngay", () => {
  it("dòng ngân sách đếm lại khi đơn xong lượt hoặc người dùng giao thêm; đơn sau không bị báo hết trần", async () => {
    const x = world({ level: "ask-high" }, { budget: () => ({ steps: 3, images: 150 }) }); await x.svc.start({ level: "ask-high" });
    const move = async () => { const r = await x.w.handle!(...tr("move", { x: 1, y: 1 })); return r.ok ? r.text : r.message; };
    await move(); await move(); expect(await move()).toMatch(/EXHAUSTED \(steps\)/);
    x.svc.rest(); expect(await move()).toContain("steps 1/3");
    await move(); x.svc.resume(); expect(await move()).toContain("steps 1/3");
  });
  it("đổi phím dừng giữa phiên: phím mới giữ trước, phím cũ bỏ sau; phím mới bấm là dừng", async () => {
    const x = world(); await x.svc.start(); x.calls.length = 0;
    x.set.hotkey = "Ctrl+Alt+Shift+Q"; x.svc.reconfigure();
    expect(x.calls).toEqual(["hotkey:Ctrl+Alt+Shift+Q", "unhotkey:Ctrl+Alt+Shift+S"]);
    expect(x.svc.status().hotkey).toBe("Ctrl+Alt+Shift+Q");
    x.w.press!(); expect(x.svc.status().session?.stopReason).toBe("hotkey"); expect(x.calls).toContain("unhotkey:Ctrl+Alt+Shift+Q");
  });
  it("phím mới bị chiếm: giữ phím cũ và báo đúng phím đang có tác dụng", async () => {
    const x = world(); await x.svc.start(); x.calls.length = 0;
    x.w.hotkeyOk = false; x.set.hotkey = "Ctrl+Alt+Shift+Q"; x.svc.reconfigure();
    expect(x.calls).toEqual(["hotkey:Ctrl+Alt+Shift+Q"]); expect(x.svc.status().hotkey).toBe("Ctrl+Alt+Shift+S");
  });
  it("đổi mức hỏi giữa phiên áp ngay; đổi cài đặt khác không đè mức người dùng chọn lúc bắt đầu", async () => {
    const x = world({ level: "ask-medium" }); await x.svc.start({ level: "ask-high" });
    x.set.maxActionsPerMin = 30; x.svc.reconfigure(); expect(x.svc.status().session!.level).toBe("ask-high");
    x.set.level = "ask-high"; x.svc.reconfigure(); x.set.level = "ask-medium"; x.svc.reconfigure(); expect(x.svc.status().session!.level).toBe("ask-medium");
    const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10); expect(x.svc.status().prompt).toMatchObject({ risk: "medium" });
    x.svc.stop(); await p;
  });
  it("trần thao tác mỗi phút đổi là áp ngay", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" });
    x.set.maxActionsPerMin = 1; x.svc.reconfigure();
    expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
    expect(await x.w.handle!(...tr("move", { x: 1, y: 1 }))).toMatchObject({ ok: false, code: "rate-limited" });
  });
  it("gửi xong chuột/phím thì trả chuột cho bong bóng ngay, không đợi ảnh chụp", async () => {
    let released = 0, sent: (() => void) | null = null;
    const x = world({}, { shield: { arm: () => undefined, release: () => { released++; } }, makeExecutor: (_h, _a, _v, done) => { sent = done; return { execute: async () => ({ text: "ok" }), focusInfo: async () => null, userState: async () => ({ user: false, secure: false }), mark: async () => undefined }; } });
    await x.svc.start(); released = 0; sent!(); expect(released).toBe(1);
  });
});
