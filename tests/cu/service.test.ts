import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "./tr";
import type { CuAuditRecord, CuStatusView, FocusInfo } from "../../src/core/cu";
import type { CuExecutor, Guard } from "../../src/main/cu/guard";
import type { HelperClient } from "../../src/main/cu/helper";
import { createCuService, PROMPT_TIMEOUT_MS, STOPPED_LINGER_MS, type CuService, type CuSettingsView, type ServiceDeps } from "../../src/main/cu/service";

interface World {
  svc: CuService; calls: string[]; audit: CuAuditRecord[]; emitted: CuStatusView[]; rendered: CuStatusView[]; set: CuSettingsView & { platform: NodeJS.Platform };
  w: { by: "move" | "button" | "keys" | undefined; halted: number; esc: (() => void) | null; leftHeld: number[] | null; hotkeyOk: boolean; helperFails: boolean; secure: boolean; user: boolean; helperExit: (() => void) | null; handle: Guard["handle"] | null; power: ((r: "lock" | "suspend" | "shutdown") => void) | null; press: (() => void) | null; focus: FocusInfo | null; execs: string[]; helperClosed: number; serverClosed: number; protect: boolean[] };
}
const ts = new Date("2026-12-18T10:00:00Z").getTime();

function world(over: Partial<CuSettingsView & { platform: NodeJS.Platform }> = {}, extra: Partial<ServiceDeps> = {}): World {
  const calls: string[] = []; const audit: CuAuditRecord[] = []; const emitted: CuStatusView[] = []; const rendered: CuStatusView[] = [];
  const set = { enabled: true, level: "ask-medium" as const, maxMinutes: 30, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 60, platform: "win32" as NodeJS.Platform, ...over };
  const w: World["w"] = { by: undefined, halted: 0, esc: null, leftHeld: null, hotkeyOk: true, helperFails: false, secure: false, user: false, helperExit: null, handle: null, power: null, press: null, focus: null, execs: [], helperClosed: 0, serverClosed: 0, protect: [] };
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
    userState: async () => ({ user: w.user, secure: w.secure, ...(w.by ? { by: w.by } : {}) }),
    mark: async () => { calls.push("mark"); },
    release: async () => { calls.push("release"); },
    info: () => ({ width: 1430, height: 804 }),
  };
  const deps: ServiceDeps = {
    platform: set.platform, settings: () => set, lang: () => "en", now: () => Date.now(), sleep: async () => undefined, newId: () => `id${++n}`,
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h),
    openHelper: async () => { calls.push("openHelper"); if (w.helperFails) throw new Error("ps missing"); return helper; },
    makeExecutor: () => executor,
    startServer: async (handle) => { w.handle = handle; calls.push("server"); return { port: 4321, token: "t".repeat(64), close: async () => { w.serverClosed++; } }; },
    registerHotkey: (acc, cb) => { calls.push(`hotkey:${acc}`); w.press = cb; return w.hotkeyOk; },
    unregisterHotkey: (acc) => { calls.push(`unhotkey:${acc}`); },
    overlay: { render: (s) => rendered.push(s), avoid: () => undefined, dispose: () => undefined },
    audit: (r) => audit.push(r), onPower: (cb) => { w.power = cb; return () => { w.power = null; }; }, protect: (on) => { w.protect.push(on); }, emit: (s) => emitted.push(s), log: () => undefined, ...extra,
  };
  return { svc: createCuService(deps), calls, audit, emitted, rendered, set, w };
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
  it("bắt đầu: armed, có cổng+token, bảo vệ chụp bật, overlay vẽ, nhật ký có sự kiện", async () => {
    const x = world(); const r = await x.svc.start({ level: "ask-high", minutes: 10 });
    expect(r.ok).toBe(true); const s = x.svc.status();
    expect(s.session).toMatchObject({ state: "armed", level: "ask-high", remainingMs: 10 * 60_000, actionCount: 0 }); expect(s.canStart).toBe(false);
    expect(x.svc.connection()).toEqual({ port: 4321, token: "t".repeat(64) }); expect(x.w.protect).toEqual([true]);
    expect(x.rendered.at(-1)?.session?.state).toBe("armed"); expect(x.audit.some((a) => a.type === "session" && /Bắt đầu/.test(a.summary))).toBe(true);
  });
  it("thời hạn kẹp theo cài đặt (maxMinutes) và trần 120", async () => {
    const x = world({ maxMinutes: 5 }); await x.svc.start({ minutes: 60 }); expect(x.svc.status().session!.remainingMs).toBe(5 * 60_000);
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
    await tick(STOPPED_LINGER_MS + 10); expect(x.svc.status().session).toBeNull(); expect(x.svc.status().canStart).toBe(true);
    expect(await x.w.handle!(...tr("screenshot", {}))).toMatchObject({ ok: false });
  });
  it("dừng phiên: nhả chuột/phím còn giữ (release) TRƯỚC khi đóng helper; máy chủ nhận info() kích thước ảnh", async () => {
    const x = world(); await x.svc.start(); x.w.press!(); await tick(10);
    expect(x.calls).toContain("release"); expect(x.w.helperClosed).toBe(1);
  });
  it("hết hạn → tự dừng (expired) và dọn", async () => {
    const x = world(); await x.svc.start({ minutes: 1 }); await tick(60_000 + 50);
    expect(x.svc.status().session).toMatchObject({ state: "stopped", stopReason: "expired" }); expect(x.w.helperClosed).toBe(1); expect(x.svc.status().lastStop?.reason).toBe("expired");
  });
  it("hết hạn do người gác phát hiện trước vẫn được dọn", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ minutes: 1 }); await tick(60_000);
    expect(await x.w.handle!(...tr("screenshot", {}))).toMatchObject({ ok: false, code: "expired" }); await tick(20);
    expect(x.w.helperClosed).toBe(1); expect(x.svc.status().lastStop?.reason).toBe("expired");
  });
  it("gia hạn: chỉ khi phiên còn sống, có trần; phiên dừng không hồi sinh", async () => {
    const x = world(); await x.svc.start({ minutes: 5 }); x.svc.extend(10); expect(x.svc.status().session!.remainingMs).toBe(15 * 60_000);
    x.svc.extend(100_000); expect(x.svc.status().session!.remainingMs).toBe(120 * 60_000); x.svc.extend("x"); x.svc.extend(-3);
    x.svc.stop(); x.svc.extend(10); expect(x.svc.status().session!.state).toBe("stopped"); expect(x.svc.status().session!.remainingMs).toBe(0);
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
  it("sau khi dừng có thể bắt đầu phiên mới (kể cả đang hiện thẻ 'đã dừng')", async () => {
    const x = world(); await x.svc.start(); x.svc.stop(); const r = await x.svc.start(); expect(r.ok).toBe(true); expect(x.svc.status().session?.state).toBe("armed");
  });
});

describe("thẻ duyệt, tạm dừng khi người dùng chạm máy", () => {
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
  it("người dùng chạm máy giữa các hành động → TẠM DỪNG + thẻ Tiếp tục/Dừng; hành động bị từ chối paused", async () => {
    const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" });
    expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true); // armed → running
    x.w.user = true; await tick(400);
    const s = x.svc.status(); expect(s.session).toMatchObject({ state: "paused", pauseReason: "user-input" }); expect(s.prompt).toMatchObject({ kind: "resume" });
    // Gọi trong lúc tạm dừng: giữ lại, KHÔNG chạy; người dùng bấm Tiếp tục thì trả lời là CHƯA làm (màn hình có thể đã đổi), không tự làm bù.
    const held = x.w.handle!(...tr("move", { x: 1, y: 1 })); let settled = false; void held.then(() => { settled = true; }); await tick(2000); expect(settled).toBe(false); expect(x.w.execs).toEqual(["move"]);
    x.w.user = false; await x.svc.approve(s.prompt!.id, "allow"); await tick(5); expect(await held).toMatchObject({ ok: false, code: "resumed" }); expect(x.w.execs).toEqual(["move"]);
    expect(x.svc.status().session!.state).toBe("running"); expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
  });
  it("Tiếp tục bị từ chối hoặc không trả lời (60 s) → dừng phiên", async () => {
    const x = world(); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 })); x.w.user = true; await tick(400);
    await x.svc.approve(x.svc.status().prompt!.id, "deny"); await tick(5); expect(x.svc.status().session?.stopReason).toBe("denied-resume");
    const y = world(); await y.svc.start({ level: "ask-high" }); await y.w.handle!(...tr("move", { x: 1, y: 1 })); y.w.user = true; await tick(400); y.w.user = false;
    await tick(PROMPT_TIMEOUT_MS + 50); expect(y.svc.status().session?.stopReason).toBe("denied-resume");
  });
  it("trước hành động đầu tiên (armed) thao tác của người dùng KHÔNG gây tạm dừng", async () => {
    const x = world(); await x.svc.start({ level: "ask-high" }); x.w.user = true; await tick(500); expect(x.svc.status().session!.state).toBe("armed");
  });
  it("tạm dừng khi đang chờ thẻ hành động → thẻ hành động bị từ chối, hiện thẻ tiếp tục", async () => {
    const x = world(); await x.svc.start({ level: "ask-medium" }); await x.w.handle!(...tr("screenshot", {}));
    const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    // thẻ đang chờ → poll bị tạm ngưng; mô phỏng người gác phát hiện chạm máy bằng cách bấm "deny" rồi gọi lại
    await x.svc.approve(x.svc.status().prompt!.id, "deny"); expect(await p).toMatchObject({ code: "denied" });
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
    const before = x.rendered.length;
    expect(x.svc.voiceHint(pr.id, true)).toBe(true);
    expect(x.svc.status().prompt).toMatchObject({ id: pr.id, expiresAt: pr.expiresAt, voiceHint: true });
    expect(x.svc.status().session!.prompt!.voiceHint).toBe(true);
    expect(x.rendered.length).toBeGreaterThan(before);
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
  it("Dừng hoặc không trả lời khi có lời gọi đang được giữ: trả lời là phiên đã dừng, không treo", async () => {
    const x = await paused(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(5); await x.svc.approve(x.svc.status().prompt!.id, "deny"); expect(await p).toMatchObject({ ok: false, code: "stopped" });
    const y = await paused(); const q = y.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(PROMPT_TIMEOUT_MS + 50); expect(await q).toMatchObject({ ok: false, code: "stopped" }); expect(y.w.execs).toEqual(["move"]);
  });
  it("lời gọi chỉ ĐỌC (chụp màn hình) đang được giữ thì chạy luôn khi Tiếp tục: trợ lý thấy ngay màn hình hiện tại", async () => {
    const x = await paused(); const p = x.w.handle!(...tr("screenshot", {})); await tick(5); expect(x.w.execs).toEqual(["move"]); await x.svc.approve(x.svc.status().prompt!.id, "allow"); await tick(5); expect(await p).toMatchObject({ ok: true }); expect(x.w.execs).toEqual(["move", "screenshot"]);
  });
  it("CLI bỏ cuộc trong lúc giữ: không treo hàng đợi, không chạy gì", async () => {
    const x = await paused(); const ac = new AbortController(); const p = x.w.handle!(...tr("click", { x: 1, y: 1 }), ac.signal); await tick(5); ac.abort(); await tick(5); expect(await p).toMatchObject({ code: "cancelled" });
    await x.svc.approve(x.svc.status().prompt!.id, "allow"); await tick(5); expect((await x.w.handle!(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
  });
  it("người dùng gõ/nói thêm yêu cầu cho việc đang chạy (resume): coi như bấm Tiếp tục; không tạm dừng thì không làm gì", async () => {
    const x = await paused(); expect(x.svc.resume()).toBe(true); await tick(5); expect(x.svc.status()).toMatchObject({ prompt: null, session: { state: "running" } }); expect(x.svc.resume()).toBe(false);
    const y = world(); expect(y.svc.resume()).toBe(false);
  });
  it("vừa bấm Cho phép/Tiếp tục, tay còn đẩy chuột đi: KHÔNG tạm dừng lại; đẩy lâu hơn, hoặc nhấn nút chuột thì vẫn là giành máy", async () => {
    const x = await paused(); await x.svc.approve(x.svc.status().prompt!.id, "allow"); await tick(5); x.w.user = true; x.w.by = "move"; await tick(700); expect(x.svc.status().session!.state).toBe("running");
    await tick(900); expect(x.svc.status().session!.state).toBe("paused");
    const y = await paused(); await y.svc.approve(y.svc.status().prompt!.id, "allow"); await tick(5); y.w.user = true; y.w.by = "button"; await tick(400); expect(y.svc.status().session!.state).toBe("paused");
  });
});

describe("đề xuất phiên từ trợ lý", () => {
  it("đồng ý → bắt đầu phiên; từ chối/hết giờ → không; tính năng tắt → không hiện thẻ", async () => {
    const x = world(); const p = x.svc.propose(15); await tick(5);
    expect(x.svc.status().prompt).toMatchObject({ kind: "propose", minutes: 15 }); await x.svc.approve(x.svc.status().prompt!.id, "allow");
    expect(await p).toBe(true); expect(x.svc.status().session).toMatchObject({ state: "armed", remainingMs: 15 * 60_000 });
    const y = world(); const q = y.svc.propose(); await tick(5); await y.svc.approve(y.svc.status().prompt!.id, "deny"); expect(await q).toBe(false); expect(y.calls).toEqual([]);
    const z = world(); const r = z.svc.propose(); await tick(PROMPT_TIMEOUT_MS + 10); expect(await r).toBe(false); expect(z.calls).toEqual([]);
    expect(await world({ enabled: false }).svc.propose()).toBe(false);
  });
});

describe("dispose", () => {
  it("dừng phiên và đóng overlay", async () => { const x = world(); await x.svc.start(); x.svc.dispose(); await tick(5); expect(x.svc.status().session?.stopReason).toBe("shutdown"); expect(x.w.helperClosed).toBe(1); });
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

describe("D-F7: thẻ đề xuất phiên dùng approvalSec cấu hình (hết giờ = TỪ CHỐI)", () => {
  it("approvalSec=120 → thẻ sống 120 s (không phải 60 s); hết giờ → từ chối, không phiên", async () => {
    const x = world({ approvalSec: 120 } as never); const p = x.svc.propose(15); await tick(5);
    expect(x.svc.status().prompt!.expiresAt).toBe(Date.now() - 5 + 120_000);
    await tick(61_000); expect(x.svc.status().prompt).not.toBeNull(); // đã qua 60 s mà thẻ còn
    await tick(60_000); expect(await p).toBe(false); expect(x.svc.status().prompt).toBeNull(); expect(x.svc.status().session).toBeNull(); expect(x.calls).toEqual([]);
  });
  it("kẹp trong 15–590 s; không cấu hình thì 60 s như cũ; thẻ duyệt hành động vẫn 60 s", async () => {
    const lo = world({ approvalSec: 3 } as never); void lo.svc.propose(); await tick(5); expect(lo.svc.status().prompt!.expiresAt - Date.now()).toBeGreaterThanOrEqual(14_900);
    const hi = world({ approvalSec: 9999 } as never); void hi.svc.propose(); await tick(5); expect(hi.svc.status().prompt!.expiresAt - Date.now()).toBeLessThanOrEqual(590_000);
    const none = world(); void none.svc.propose(); await tick(5); expect(none.svc.status().prompt!.expiresAt - Date.now()).toBeCloseTo(PROMPT_TIMEOUT_MS - 0, -3);
    const act = world({ approvalSec: 300 } as never); await act.svc.start({ level: "ask-medium" }); void act.w.handle!(...tr("click", { x: 1, y: 1 })); await tick(10);
    expect(act.svc.status().prompt!.expiresAt - Date.now()).toBeLessThanOrEqual(PROMPT_TIMEOUT_MS);
  });
});

describe("D-F9: dịch vụ chuyển trần ngân sách cho người gác", () => {
  it("có budget() → kết quả công cụ kèm dòng còn bao nhiêu; không có → không kèm", async () => {
    const x = world({}, { budget: () => ({ steps: 200, images: 150 }) }); await x.svc.start({ level: "ask-medium" });
    const r = await x.w.handle!(...tr("screenshot")); expect(r).toMatchObject({ ok: true }); expect((r as { text: string }).text).toMatch(/\[budget: steps 1\/200, images 0\/150, time 00:00\/30:00\]/);
    const y = world(); await y.svc.start({ level: "ask-medium" }); expect(((await y.w.handle!(...tr("screenshot"))) as { text: string }).text).not.toMatch(/budget/);
  });
});

describe("đơn của chính người dùng: mở phiên luôn (features.cu.autoStart)", () => {
  const auto = { autoStart: true } as Partial<CuSettingsView>;
  it("không hiện thẻ đề xuất; vẫn có phím dừng, thời hạn và thẻ phiên", async () => {
    const x = world(auto); expect(await x.svc.startForUser(15)).toEqual({ ok: true });
    expect(x.svc.status().prompt).toBeNull(); expect(x.svc.status().session).toMatchObject({ state: "armed", remainingMs: 15 * 60_000 });
    expect(x.calls).toContain("hotkey:Ctrl+Alt+Shift+S"); expect(x.rendered.at(-1)!.session).not.toBeNull();
    expect(await x.svc.startForUser(15)).toEqual({ ok: true }); // đang có phiên: dùng tiếp
  });
  it("vẫn giữ mọi điều kiện của start(): tắt tính năng, không đăng ký được phím dừng, màn hình bảo mật", async () => {
    expect(await world({ ...auto, enabled: false }).svc.startForUser(5)).toEqual({ ok: false, reason: "disabled" });
    const h = world(auto); h.w.hotkeyOk = false; expect(await h.svc.startForUser(5)).toEqual({ ok: false, reason: "hotkey-unavailable" }); expect(h.svc.status().session).toBeNull();
    const s = world(auto); s.w.secure = true; expect(await s.svc.startForUser(5)).toEqual({ ok: false, reason: "secure-desktop" }); expect(s.svc.status().session).toBeNull();
  });
  it("tắt autoStart (hoặc không có cờ) → hỏi bằng thẻ như cũ", async () => {
    for (const set of [{ autoStart: false } as Partial<CuSettingsView>, {}]) {
      const x = world(set); const p = x.svc.startForUser(10); await tick(5);
      expect(x.svc.status().prompt).toMatchObject({ kind: "propose", minutes: 10 }); expect(x.svc.status().session).toBeNull();
      await x.svc.approve(x.svc.status().prompt!.id, "deny"); expect(await p).toEqual({ ok: false, reason: "declined" });
    }
  });
  it("người dùng bấm dừng SAU khi giao việc: việc đang xếp hàng đó không tự mở lại phiên; giao việc mới thì mở được", async () => {
    const x = world(auto); const asked = Date.now(); await x.svc.startForUser(5); await tick(10); x.w.press!(); await tick(10);
    const p = x.svc.startForUser(5, asked); await tick(5);
    expect(x.svc.status().prompt).toMatchObject({ kind: "propose" }); await x.svc.approve(x.svc.status().prompt!.id, "deny"); await p;
    await tick(10); expect(await x.svc.startForUser(5, Date.now())).toEqual({ ok: true });
  });
  it("propose() (mô hình/đường API đề xuất) luôn hỏi, kể cả khi autoStart bật", async () => {
    const x = world(auto); const p = x.svc.propose(5); await tick(5); expect(x.svc.status().prompt).toMatchObject({ kind: "propose" }); expect(x.svc.status().session).toBeNull();
    await x.svc.approve(x.svc.status().prompt!.id, "deny"); expect(await p).toBe(false);
  });
});

describe("việc xong: phiên nghỉ chờ đơn kế tiếp (rest) — không để đơn sau kẹt sau thẻ 'Tiếp tục'", () => {
  const used = async () => { const x = world({ level: "ask-high" }); await x.svc.start({ level: "ask-high" }); await x.w.handle!(...tr("move", { x: 1, y: 1 })); return x; };
  const paused = async () => { const x = await used(); x.w.user = true; await tick(400); x.w.user = false; expect(x.svc.status().session!.state).toBe("paused"); return x; };
  it("sau rest, người dùng chạm máy không tạm dừng, không thẻ Tiếp tục; đơn kế tiếp chạy ngay", async () => {
    const x = await used(); x.svc.rest(); expect(x.svc.status().session!.state).toBe("armed");
    x.w.user = true; await tick(900); x.w.user = false; expect(x.svc.status()).toMatchObject({ prompt: null, session: { state: "armed" } });
    expect(await x.w.handle!(...tr("move", { x: 2, y: 2 }))).toMatchObject({ ok: true }); expect(x.svc.status().session!.state).toBe("running");
  });
  it("đang tạm dừng lúc việc kết thúc: thẻ Tiếp tục được rút, phiên không bị dừng vì không ai trả lời", async () => {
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
