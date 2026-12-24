import { describe, expect, it, vi } from "vitest";
import { tr } from "./tr";
import { CuSession, RateLimiter, type TargetInfo, type CuAuditRecord, type FocusInfo, type SessionLevel } from "../../src/core/cu";
import { createGuard, ExecError, type CuExecutor, type GuardDeps, type Verdict } from "../../src/main/cu/guard";

interface Rig { deps: GuardDeps; audit: CuAuditRecord[]; executed: string[]; approvals: Array<Parameters<GuardDeps["approve"]>[0]>; sess: CuSession; set: { verdict: Verdict; focus: FocusInfo | null; user: boolean; secure: boolean; execError: Error | null }; ex: CuExecutor; stops: string[]; pauses: number; clock: { t: number } }

function rig(level: SessionLevel = "ask-medium", maxPerMin = 60): Rig {
  const clock = { t: 1_000_000 };
  const sess = new CuSession({ id: "abcdef123456", level, now: clock.t, durationMs: 30 * 60_000 });
  const audit: CuAuditRecord[] = []; const executed: string[] = []; const approvals: Rig["approvals"] = []; const stops: string[] = [];
  const set = { verdict: "allow" as Verdict, focus: null as FocusInfo | null, user: false, secure: false, execError: null as Error | null };
  const ex: CuExecutor = {
    execute: vi.fn(async (a) => { if (set.execError) throw set.execError; executed.push(a.type); return a.type === "screenshot" ? { text: "shot", image: { data: "AAAA", mimeType: "image/png" as const, width: 10, height: 10 } } : { text: "ok" }; }),
    focusInfo: vi.fn(async () => set.focus),
    userState: vi.fn(async () => ({ user: set.user, secure: set.secure })),
    mark: vi.fn(async () => undefined),
  };
  const r: Rig = { audit, executed, approvals, sess, set, ex, stops, pauses: 0, clock, deps: null as never };
  r.deps = {
    session: () => sess, executor: ex, limiter: new RateLimiter({ maxPerMin, minGapMs: 0 }),
    approve: async (p) => { approvals.push(p); return set.verdict; },
    audit: (rec) => audit.push(rec), now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, lang: () => "en",
    current: () => undefined, userInput: () => { r.pauses++; sess.pause("user-input", clock.t); }, stop: (why) => { stops.push(why); sess.stop(why); }, accepted: () => { sess.noteAction(clock.t); },
  };
  return r;
}
const call = (r: Rig, tool: string, args?: Record<string, unknown>) => createGuard(r.deps).handle(...tr(tool, args));

describe("guard: phiên", () => {
  it("không có phiên → no-session, không thực thi", async () => {
    const r = rig(); r.deps.session = () => null;
    expect(await call(r, "screenshot")).toMatchObject({ ok: false, code: "no-session" }); expect(r.executed).toEqual([]);
  });
  it("tạm dừng / đã dừng / hết hạn → từ chối đúng mã, không thực thi", async () => {
    const r = rig(); r.sess.pause("user-input", r.clock.t);
    expect(await call(r, "screenshot")).toMatchObject({ ok: false, code: "paused" });
    r.sess.stop("user"); expect(await call(r, "screenshot")).toMatchObject({ ok: false, code: "stopped" });
    const r2 = rig(); r2.clock.t += 31 * 60_000; expect(await call(r2, "screenshot")).toMatchObject({ ok: false, code: "expired" });
    expect(r.executed.length + r2.executed.length).toBe(0);
  });
  it("armed → running sau hành động đầu tiên", async () => {
    const r = rig(); await call(r, "screenshot"); expect(r.sess.state).toBe("running"); expect(r.sess.actionCount).toBe(1);
  });
});

describe("guard: đầu vào", () => {
  it("không hợp lệ → invalid, ghi nhật ký, không hỏi, không chạy", async () => {
    const r = rig();
    for (const [t, a] of [["click", { x: "a", y: 1 }], ["nope", {}], ["type_text", { text: "x".repeat(5000) }], ["wait", { ms: 99999 }], ["click", { x: 1, y: 1, extra: 1 }]] as const) {
      expect(await call(r, t, a)).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(r.approvals).toEqual([]); expect(r.executed).toEqual([]); expect(r.audit.every((a) => a.decision === "invalid")).toBe(true);
  });
});

describe("guard: xem trước khi gửi/xóa", () => {
  const chat: FocusInfo = { name: "Nhập tin nhắn", controlType: "ControlType.Edit", processName: "zalo.exe", windowTitle: "Zalo" };
  const btn = (name: string, o: Partial<TargetInfo> = {}): TargetInfo => ({ name, role: "button", exe: "zalo.exe", windowTitle: "Zalo", ...o });
  const withTarget = (r: Rig, seq: Array<TargetInfo | null | Error>, text: string | null = "Chào Lan, 3 giờ chiều nhé") => {
    r.set.focus = chat; r.ex.targetInfo = vi.fn(async () => { const t = seq.length > 1 ? seq.shift()! : seq[0]!; if (t instanceof Error) throw t; return t; }); r.ex.outgoing = vi.fn(async () => text); return r;
  };
  it("mức chỉ hỏi việc cao: nhấp nút Gửi vẫn hỏi, thẻ nêu tên nút, ứng dụng và NỘI DUNG sắp gửi; từ chối thì không nhấp", async () => {
    const r = withTarget(rig("ask-high"), [btn("Gửi")]); r.set.verdict = "deny";
    expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]);
    expect(r.approvals[0]).toMatchObject({ risk: "high", reasons: ["high:send"], title: "Click “Gửi” in Zalo", preview: "Chào Lan, 3 giờ chiều nhé", previewOf: "send" });
  });
  it("Enter trong ô soạn tin cũng hỏi kèm nội dung; bí mật trong nội dung bị che; không đọc được thì nói rõ là không có", async () => {
    const r = withTarget(rig("ask-high"), [null], "khóa là sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"); await call(r, "key", { keys: "enter" });
    expect(r.approvals[0]).toMatchObject({ reasons: ["high:send"], previewOf: "send" }); expect(r.approvals[0]!.preview).not.toContain("AAAAAAAA"); expect(r.executed).toEqual(["key"]);
    const q = withTarget(rig("ask-high"), [null], null); await call(q, "key", { keys: "enter" }); expect(q.approvals[0]).toMatchObject({ preview: null, previewOf: "send" });
  });
  it("nút thường ở mức cao: không hỏi gì, kể cả trong ứng dụng chat; không đọc nội dung ô", async () => { const r = withTarget(rig("ask-high"), [btn("Lưu")]); const g = createGuard(r.deps); for (let i = 0; i < 3; i++) expect((await g.handle(...tr("click", { x: 1, y: 1 }))).ok).toBe(true); expect(r.approvals).toEqual([]); expect(r.ex.outgoing).not.toHaveBeenCalled(); });
  it("trong lô đã duyệt gộp (mức vừa), bước Gửi vẫn hỏi RIÊNG", async () => {
    const r = withTarget(rig("ask-medium"), [btn("Ô nhập"), btn("Ô nhập"), btn("Gửi")]); r.set.focus = { ...chat, name: "x" };
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "type", text: "chào" }, { action: "left_click", coordinate: [9, 9] }] });
    expect(res.ok).toBe(true); expect(r.approvals.map((p) => p.reasons)).toEqual([["medium"], ["high:send"]]);
  });
  it("trong lúc chờ duyệt, nút dưới điểm nhấp đổi thành nút khác: hỏi lại; vẫn đổi nữa thì không nhấp", async () => {
    const r = withTarget(rig("ask-high"), [btn("Gửi"), btn("Xóa cuộc trò chuyện")]); expect((await call(r, "click", { x: 1, y: 1 })).ok).toBe(true); expect(r.approvals.map((p) => p.reasons[0])).toEqual(["high:send", "high:delete"]);
    const q = withTarget(rig("ask-high"), [btn("Gửi"), btn("Xóa"), btn("Xóa"), btn("Thanh toán")]); expect(await call(q, "click", { x: 1, y: 1 })).toMatchObject({ code: "focus-changed" }); expect(q.executed).toEqual([]);
  });
  it("đã duyệt nút Gửi mà lúc sắp nhấp chỗ đó thành thứ khác hoặc không đọc được nữa: KHÔNG nhấp; chỉ chậm một nhịp thì vẫn nhấp", async () => {
    for (const level of ["ask-high", "ask-medium"] as const) for (const later of [null, btn("Lưu")]) {
      const r = withTarget(rig(level), [btn("Gửi"), later]); expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "focus-changed" }); expect(r.approvals).toHaveLength(1); expect(r.executed).toEqual([]);
    }
    const blank = withTarget(rig("ask-high"), [btn("Gửi"), btn("")]); await call(blank, "click", { x: 1, y: 1 }); expect(blank.approvals).toHaveLength(2); // nút không tên trong ứng dụng chat có thể là nút gửi: hỏi lại, không mang phép cũ sang
    const slow = withTarget(rig("ask-high"), [btn("Gửi"), btn(""), btn("Gửi")]); expect((await call(slow, "click", { x: 1, y: 1 })).ok).toBe(true); expect(slow.approvals).toHaveLength(1);
  });
  it("toạ độ sai hoặc cửa sổ quyền quản trị: báo ngay, KHÔNG bắt người dùng duyệt một việc không chạy được", async () => {
    const r = withTarget(rig("ask-medium"), [new ExecError("invalid", "coordinate (9999, 1) is outside the screen")]); expect(await call(r, "click", { x: 9999, y: 1 })).toMatchObject({ code: "invalid" }); expect(r.approvals).toEqual([]); expect(r.executed).toEqual([]);
  });
});

describe("guard: đang giữ nút chuột thì không được hiện thẻ (người dùng bấm thẻ sẽ thả đồ vào sai chỗ)", () => {
  it("mức hỏi mọi việc: left_mouse_down lẻ bị từ chối kèm cách khác; trong một lô thì chạy", async () => {
    const r = rig("ask-medium"); const g = createGuard(r.deps); const down = { action: "left_mouse_down", coordinate: [1, 1] };
    expect(await g.handle("computer", down)).toMatchObject({ ok: false, code: "unsupported", message: expect.stringMatching(/left_click_drag.*batch/) }); expect(r.approvals).toEqual([]);
    expect((await g.handle("batch", { actions: [down, { action: "mouse_move", coordinate: [5, 5] }, { action: "left_mouse_up" }] })).ok).toBe(true); expect(r.approvals).toHaveLength(1); expect(r.executed).toEqual(["mouse_button", "move", "mouse_button"]);
  });
  it("mức chỉ hỏi việc cao: đang giữ mà bước kế cần hỏi → nhả chuột trước, không hiện thẻ", async () => {
    const r = rig("ask-high"); r.ex.release = vi.fn(async () => undefined); const g = createGuard(r.deps);
    await g.handle("computer", { action: "left_mouse_down", coordinate: [1, 1] }); r.set.focus = { windowTitle: "Windows Security" };
    expect(await g.handle("computer", { action: "left_mouse_up" })).toMatchObject({ ok: false, code: "blocked", message: expect.stringMatching(/released/) }); expect(r.ex.release).toHaveBeenCalledTimes(1); expect(r.approvals).toEqual([]);
    r.set.focus = null; expect((await g.handle("computer", { action: "left_click", coordinate: [1, 1] })).ok).toBe(true);
  });
});

describe("guard: mức phiên × rủi ro", () => {
  it("ask-medium: thấp tự chạy; vừa PHẢI hỏi; cao PHẢI hỏi", async () => {
    const r = rig("ask-medium");
    await call(r, "screenshot"); expect(r.approvals).toHaveLength(0);
    await call(r, "move", { x: 1, y: 1 }); expect(r.approvals).toHaveLength(0);
    await call(r, "click", { x: 1, y: 1 }); expect(r.approvals).toHaveLength(1); expect(r.approvals[0]).toMatchObject({ kind: "action", risk: "medium" });
    await call(r, "key", { keys: "alt+f4" }); expect(r.approvals).toHaveLength(2); expect(r.approvals[1]).toMatchObject({ risk: "high" });
    expect(r.executed).toEqual(["screenshot", "move", "click", "key"]);
  });
  it("ask-high: vừa tự chạy, nhưng CAO vẫn phải hỏi (không có mức nào bỏ qua)", async () => {
    const r = rig("ask-high");
    await call(r, "click", { x: 1, y: 1 }); await call(r, "type_text", { text: "xin chào" }); expect(r.approvals).toHaveLength(0);
    for (const [t, a] of [["key", { keys: "win+r" }], ["key", { keys: "ctrl+w" }], ["open_app", { name: "cmd" }], ["key", { keys: "ctrl+shift+esc" }]] as const) await call(r, t, a);
    expect(r.approvals).toHaveLength(4); expect(r.approvals.every((p) => p.risk === "high")).toBe(true);
  });
  it("blocked: không bao giờ hỏi, không bao giờ chạy, kể cả khi verdict=allow", async () => {
    const r = rig("ask-high"); r.set.verdict = "allow";
    for (const [t, a] of [["key", { keys: "ctrl+alt+delete" }], ["key", { keys: "win+l" }], ["open_app", { name: "evil.exe" }], ["open_app", { name: "C:\\x\\y" }]] as const) expect(await call(r, t, a)).toMatchObject({ ok: false, code: "blocked" });
    expect(r.approvals).toEqual([]); expect(r.executed).toEqual([]); expect(r.audit.at(-1)).toMatchObject({ decision: "blocked", ok: false });
  });
});

describe("guard: duyệt của người dùng", () => {
  it("từ chối → không chạy, nhật ký denied", async () => {
    const r = rig(); r.set.verdict = "deny";
    expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]); expect(r.audit.at(-1)).toMatchObject({ decision: "denied" });
  });
  it("HẾT GIỜ = TỪ CHỐI (không tự duyệt)", async () => {
    const r = rig(); r.set.verdict = "timeout";
    const res = await call(r, "key", { keys: "win+r" });
    expect(res).toMatchObject({ ok: false, code: "approval-timeout" }); expect(r.executed).toEqual([]); expect(r.audit.at(-1)).toMatchObject({ decision: "approval-timeout" });
    expect((res as { message: string }).message).toMatch(/NOT performed/);
  });
  it("duyệt xong nhưng phiên đã dừng trong lúc chờ → không chạy", async () => {
    const r = rig(); r.deps.approve = async () => { r.sess.stop("hotkey"); return "allow"; };
    expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "stopped" }); expect(r.executed).toEqual([]);
  });
  it("được duyệt → chạy, mark lại mốc đầu vào người dùng, nhật ký approved", async () => {
    const r = rig(); expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: true });
    expect(r.ex.mark).toHaveBeenCalled(); expect(r.audit.at(-1)).toMatchObject({ decision: "approved", ok: true });
  });
  it("gõ vào ô mật khẩu: cao + nhạy cảm; thẻ KHÔNG có chữ; nhật ký KHÔNG có chữ, chỉ độ dài", async () => {
    const r = rig("ask-high"); r.set.focus = { isPassword: true, windowTitle: "Sign in" };
    await call(r, "type_text", { text: "SuperSecret123!" });
    expect(r.approvals[0]).toMatchObject({ risk: "high", preview: null, textLength: 15 }); expect(r.approvals[0]!.reasons).toContain("high:password");
    const rec = r.audit.at(-1)!; expect(rec.sensitive).toBe(true); expect(rec.textLength).toBe(15);
    expect(JSON.stringify(r.audit)).not.toMatch(/SuperSecret/); expect(JSON.stringify(r.approvals)).not.toMatch(/SuperSecret/);
  });
  it("gõ chữ thường: thẻ có xem trước đã che bí mật", async () => {
    const r = rig(); await call(r, "type_text", { text: "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF ok" });
    expect(r.approvals[0]!.preview).toMatch(/ok$/); expect(r.approvals[0]!.preview).not.toMatch(/abcdefghijklmnopqrstuvwxyz0123456789/);
  });
});

describe("guard: tần suất, người dùng chạm máy, desktop bảo mật", () => {
  it("vượt N/phút → rate-limited kèm retryAfterMs, không chạy", async () => {
    const r = rig("ask-high", 3); const g = createGuard(r.deps);
    for (let i = 0; i < 3; i++) expect((await g.handle(...tr("move", { x: 1, y: 1 }))).ok).toBe(true);
    const res = await g.handle(...tr("move", { x: 1, y: 1 }));
    expect(res).toMatchObject({ ok: false, code: "rate-limited" }); expect((res as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(0); expect(r.executed).toHaveLength(3);
  });
  it("người dùng vừa chạm chuột/bàn phím → paused, KHÔNG thực thi, gọi userInput; hành động thấp không mutating (chụp) vẫn chạy", async () => {
    const r = rig("ask-high"); r.set.user = true;
    expect(await call(r, "click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "paused" });
    expect(r.pauses).toBe(1); expect(r.executed).toEqual([]);
    const r2 = rig(); r2.set.user = true; expect((await call(r2, "screenshot")).ok).toBe(true);
  });
  it("desktop bảo mật (UAC/khóa) → dừng phiên + thông báo, không thực thi", async () => {
    const r = rig("ask-high"); r.set.secure = true;
    expect(await call(r, "move", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "secure-desktop" }); expect(r.stops).toEqual(["secure-desktop"]); expect(r.executed).toEqual([]);
    const r2 = rig("ask-high"); r2.set.focus = { secureDesktop: true };
    expect(await call(r2, "type_text", { text: "a" })).toMatchObject({ code: "secure-desktop" }); expect(r2.stops).toEqual(["secure-desktop"]);
  });
});

describe("guard: thực thi, lỗi, thứ tự", () => {
  it("trả ảnh của screenshot", async () => {
    const r = rig(); const res = await call(r, "screenshot");
    expect(res).toMatchObject({ ok: true, image: { mimeType: "image/png", width: 10 } });
  });
  it("ExecError giữ mã; lỗi lạ → failed, thông điệp đã làm sạch (không lộ ký tự điều khiển)", async () => {
    const r = rig("ask-high"); r.set.execError = new ExecError("no-screenshot", "Take a screenshot first");
    expect(await call(r, "move", { x: 1, y: 1 })).toMatchObject({ code: "no-screenshot" });
    r.set.execError = new Error("boom\u202e\u0007 secret"); const res = await call(r, "move", { x: 1, y: 1 });
    expect(res).toMatchObject({ ok: false, code: "failed" }); expect((res as { message: string }).message).not.toMatch(/\u202e|\u0007/);
    expect(r.audit.at(-1)).toMatchObject({ decision: "error", ok: false });
  });
  it("tuần tự: hai lời gọi đồng thời không chạy chồng nhau và giữ thứ tự", async () => {
    const r = rig("ask-high"); const order: string[] = []; let busy = 0; let max = 0;
    r.ex.execute = async (a) => { busy++; max = Math.max(max, busy); order.push(`s:${a.type}`); await new Promise((x) => setTimeout(x, 15)); order.push(`e:${a.type}`); busy--; return { text: "ok" }; };
    const g = createGuard(r.deps);
    await Promise.all([g.handle(...tr("move", { x: 1, y: 1 })), g.handle(...tr("scroll", { direction: "down" })), g.handle(...tr("wait", { ms: 0 }))]);
    expect(max).toBe(1); expect(order).toEqual(["s:move", "e:move", "s:scroll", "e:scroll", "s:wait", "e:wait"]);
  });
  it("nhật ký: mỗi hành động một bản ghi, sid ngắn, không lộ token/chữ nhạy cảm", async () => {
    const r = rig(); await call(r, "screenshot"); await call(r, "click", { x: 1, y: 1 });
    expect(r.audit).toHaveLength(2); expect(r.audit[0]).toMatchObject({ sid: "abcdef12", decision: "auto", risk: "low", type: "screenshot", ok: true }); expect(r.audit[1]).toMatchObject({ decision: "approved", risk: "medium", type: "click" });
  });
});

describe("guard (gói I): ui_elements và batch", () => {
  const A = (a: Record<string, unknown>) => a;
  const batch = (r: Rig, actions: Array<Record<string, unknown>>) => createGuard(r.deps).handle("batch", { actions });

  it("ui_elements: chỉ đọc = rủi ro thấp, không hỏi ở cả hai mức; có nhật ký", async () => {
    for (const lv of ["ask-medium", "ask-high"] as const) {
      const r = rig(lv); expect(await call(r, "ui_elements", { query: "Lưu" })).toMatchObject({ ok: true }); expect(r.approvals).toHaveLength(0); expect(r.executed).toEqual(["ui_elements"]);
      expect(r.audit.at(-1)).toMatchObject({ type: "ui_elements", risk: "low", decision: "auto", ok: true });
    }
    expect(await call(rig(), "ui_elements", { max: 999 })).toMatchObject({ ok: false, code: "invalid" });
    expect(await call(rig(), "ui_elements", { query: "a", evil: 1 })).toMatchObject({ ok: false, code: "invalid" });
  });
  it("batch: kiểm tra đầu vào TRƯỚC khi chạy bất cứ gì (rỗng, >8, screenshot/zoom bên trong, bước hỏng, tool lồng nhau)", async () => {
    const r = rig("ask-high");
    for (const acts of [[], Array.from({ length: 9 }, () => A({ action: "wait", duration: 0.1 })), [A({ action: "left_click", coordinate: [1, 1] }), A({ action: "screenshot" })], [A({ action: "zoom", region: [0, 0, 5, 5] })], [A({ action: "left_click", coordinate: [1, 1] }), A({ action: "left_click" , coordinate: [1, 1], evil: 1 })], [A({ action: "batch", actions: [] })], ["x"]]) {
      expect(await batch(r, acts as never)).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(r.executed).toEqual([]); expect(r.approvals).toEqual([]);
    expect(await createGuard(r.deps).handle("batch", {})).toMatchObject({ ok: false, code: "invalid" });
    expect(await createGuard(r.deps).handle("batch", { actions: [A({ action: "wait", duration: 0.1 })], extra: 1 })).toMatchObject({ ok: false, code: "invalid" });
  });
  it("batch ở ask-high: chạy tuần tự từng bước qua người gác; chỉ bước CUỐI nhận image:true; một ảnh cuối; nhật ký từng bước", async () => {
    const r = rig("ask-high"); const opts: unknown[] = [];
    (r.ex.execute as ReturnType<typeof vi.fn>).mockImplementation(async (a: { type: string }, o?: { image?: boolean }) => { opts.push(o?.image); r.executed.push(a.type); return o?.image === false ? { text: `did ${a.type}` } : { text: `did ${a.type} The screenshot below shows the result (10x10).`, image: { data: "AAAA", mimeType: "image/png" as const, width: 10, height: 10 } }; });
    const res = await batch(r, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "type", text: "hi" }), A({ action: "key", text: "Return" })]);
    expect(res).toMatchObject({ ok: true, image: { data: "AAAA" } }); if (res.ok) { expect(res.text).toMatch(/^Batch of 3 actions done\.\n1\. did click\n2\. did type_text\n3\. did key/); expect(res.text).not.toMatch(/screenshot below/); }
    expect(r.executed).toEqual(["click", "type_text", "key"]); expect(opts).toEqual([false, false, undefined]);
    expect(r.audit.map((a) => [a.type, a.decision, a.ok])).toEqual([["click", "auto", true], ["type_text", "auto", true], ["key", "auto", true]]);
    expect(r.sess.actionCount).toBe(3); // mỗi bước đếm như một hành động (trần phiên/tần suất không bị lách)
  });
  it("batch ở ask-medium: duyệt MỘT lần cho cả lô, thẻ liệt kê đủ bước; từ chối → không chạy bước nào; hết giờ = từ chối", async () => {
    const r = rig("ask-medium"); const acts = [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "type", text: "xin chào" }), A({ action: "key", text: "ctrl+s" })];
    const ok = await batch(r, acts); expect(ok).toMatchObject({ ok: true }); expect(r.approvals).toHaveLength(1);
    expect(r.approvals[0]).toMatchObject({ kind: "action", risk: "medium" }); expect(r.approvals[0]!.title).toMatch(/^Do 3 actions in a row/);
    expect(r.approvals[0]!.steps).toHaveLength(3); expect(r.approvals[0]!.steps![0]).toMatch(/click/i); expect(r.approvals[0]!.steps![1]).toMatch(/Type .*xin chào/); expect(r.approvals[0]!.steps![2]).toMatch(/Press ctrl\+s/); expect(r.approvals[0]!.moreSteps ?? 0).toBe(0);
    expect(r.executed).toEqual(["click", "type_text", "key"]); expect(r.audit.map((a) => a.decision)).toEqual(["approved", "approved", "approved"]);
    const r2 = rig("ask-medium"); r2.set.verdict = "deny"; expect(await batch(r2, acts)).toMatchObject({ ok: false, code: "denied" }); expect(r2.executed).toEqual([]);
    const r3 = rig("ask-medium"); r3.set.verdict = "timeout"; expect(await batch(r3, acts)).toMatchObject({ ok: false, code: "approval-timeout" }); expect(r3.executed).toEqual([]); expect(r3.audit.at(-1)).toMatchObject({ type: "batch", decision: "approval-timeout" });
  });
  it("batch: bước CAO vẫn hỏi riêng dù đã duyệt lô; có bước cao thì KHÔNG có duyệt cả lô (bước vừa hỏi riêng); từ chối bước cao dừng lô, nói rõ đã làm tới đâu", async () => {
    const r = rig("ask-medium"); r.set.verdict = "deny";
    const res = await batch(r, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "key", text: "alt+F4" })]);
    expect(res).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]); // bước 1 (vừa) hỏi riêng và bị từ chối → chưa chạy gì
    expect(r.approvals[0]!.risk).toBe("medium"); expect(r.approvals).toHaveLength(1);
    const r2 = rig("ask-high"); const verdicts: Verdict[] = ["allow"]; r2.deps.approve = async (p) => { r2.approvals.push(p); return verdicts.shift() ?? "deny"; };
    const res2 = await batch(r2, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "key", text: "alt+F4" }), A({ action: "left_click", coordinate: [9, 9] })]);
    expect(r2.approvals).toHaveLength(1); expect(r2.approvals[0]).toMatchObject({ risk: "high" }); expect(r2.approvals[0]!.reasons).toContain("high:data-loss"); // ask-high: bước vừa tự chạy, bước cao hỏi
    expect(res2).toMatchObject({ ok: true }); // đã allow bước cao
    const r3 = rig("ask-high"); r3.set.verdict = "deny";
    const res3 = await batch(r3, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "key", text: "alt+F4" }), A({ action: "left_click", coordinate: [9, 9] })]);
    expect(res3).toMatchObject({ ok: false, code: "denied" }); if (!res3.ok) expect(res3.message).toMatch(/Batch stopped at step 2 of 3 .*Steps 1-1 were done.*take a screenshot/s);
    expect(r3.executed).toEqual(["click"]); // bước 3 KHÔNG chạy sau khi bước 2 bị từ chối
  });
  it("batch: bước bị CHẶN → cả lô bị từ chối trước khi chạy bất cứ gì, kể cả khi đứng sau bước vô hại", async () => {
    const r = rig("ask-high");
    const res = await batch(r, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "key", text: "ctrl+alt+Delete" })]);
    expect(res).toMatchObject({ ok: false, code: "blocked" }); if (!res.ok) expect(res.message).toMatch(/Step 2 of the batch is blocked.*nothing was done/);
    expect(r.executed).toEqual([]); expect(r.audit.at(-1)).toMatchObject({ decision: "blocked", risk: "blocked" });
  });
  it("batch: ô focus ĐỔI giữa chừng sang ô mật khẩu → bước gõ chữ được đánh giá lại và HỎI riêng dù lô đã được duyệt; chữ bị ẩn", async () => {
    const r = rig("ask-medium"); r.set.verdict = "allow";
    let n = 0; (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => (++n >= 3 ? { isPassword: true, name: "Mật khẩu" } : null)); // 1: kiểm lô, 2: bước nhấp, 3: bước gõ
    const res = await batch(r, [A({ action: "left_click", coordinate: [5, 5] }), A({ action: "type", text: "matkhau123" })]);
    expect(res).toMatchObject({ ok: true }); expect(r.approvals).toHaveLength(2); expect(r.approvals[1]).toMatchObject({ risk: "high", preview: null }); expect(r.approvals[1]!.reasons).toContain("high:password");
    expect(JSON.stringify(r.audit)).not.toContain("matkhau123");
  });
  it("batch: lỗi thực thi / tạm dừng giữa chừng dừng lô; không thử lại; phiên dừng giữa lô chặn các bước sau", async () => {
    const r = rig("ask-high"); let k = 0; (r.ex.execute as ReturnType<typeof vi.fn>).mockImplementation(async (a: { type: string }) => { if (++k === 2) throw new ExecError("not-found", "no such window"); r.executed.push(a.type); return { text: "ok" }; });
    const res = await batch(r, [A({ action: "left_click", coordinate: [1, 1] }), A({ action: "left_click", coordinate: [2, 2] }), A({ action: "left_click", coordinate: [3, 3] })]);
    expect(res).toMatchObject({ ok: false, code: "not-found" }); if (!res.ok) expect(res.message).toMatch(/step 2 of 3.*no such window/s); expect(r.executed).toEqual(["click"]);
    const r2 = rig("ask-high"); let j = 0; (r2.ex.execute as ReturnType<typeof vi.fn>).mockImplementation(async (a: { type: string }) => { r2.executed.push(a.type); if (++j === 1) r2.sess.stop("user"); return { text: "ok" }; });
    expect(await batch(r2, [A({ action: "left_click", coordinate: [1, 1] }), A({ action: "left_click", coordinate: [2, 2] })])).toMatchObject({ ok: false, code: "stopped" }); expect(r2.executed).toEqual(["click"]);
    const r3 = rig("ask-high"); r3.set.user = true; expect(await batch(r3, [A({ action: "left_click", coordinate: [1, 1] })])).toMatchObject({ ok: false, code: "paused" }); expect(r3.executed).toEqual([]);
  });
  it("batch: tần suất tính TỪNG bước (không lách giới hạn bằng cách gộp)", async () => {
    const r = rig("ask-high", 2);
    const res = await batch(r, [A({ action: "left_click", coordinate: [1, 1] }), A({ action: "left_click", coordinate: [2, 2] }), A({ action: "left_click", coordinate: [3, 3] })]);
    expect(res).toMatchObject({ ok: false, code: "rate-limited" }); expect(r.executed).toEqual(["click", "click"]);
  });
});

describe("guard: D-F5 ô focus không xác định", () => {
  it("không đọc được ô focus (unknown) → thử lại 1 lần; vẫn unknown → CAO, luôn hỏi kể cả ask-high, thẻ không hiện chữ", async () => {
    const r = rig("ask-high"); r.set.focus = { unknown: true };
    await call(r, "type_text", { text: "xin chào" });
    expect((r.ex.focusInfo as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(2); // 1 lần + thử lại 1 lần (rồi đọc lại sau duyệt)
    expect(r.approvals).toHaveLength(1); expect(r.approvals[0]).toMatchObject({ risk: "high", preview: null }); expect(r.approvals[0]!.reasons).toContain("high:focus-unknown");
    expect(JSON.stringify(r.audit)).not.toMatch(/xin chào/);
  });
  it("lần thử lại đọc được → rủi ro bình thường (medium ở ask-high chạy thẳng)", async () => {
    const r = rig("ask-high"); let n = 0; (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => (++n === 1 ? { unknown: true } : null));
    expect(await call(r, "type_text", { text: "hello" })).toMatchObject({ ok: true }); expect(r.approvals).toHaveLength(0); expect(n).toBe(2);
  });
  it("executor ném lỗi khi đọc focus → coi là unknown (không phải 'an toàn')", async () => {
    const r = rig("ask-high"); (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => { throw new Error("helper"); });
    await call(r, "key", { keys: "Return" }); expect(r.approvals).toHaveLength(1); expect(r.approvals[0]).toMatchObject({ risk: "high" });
  });
  it("lô: bước gõ/nhấn khi focus unknown thành CAO → không duyệt gộp, hỏi riêng từng bước cao", async () => {
    const r = rig("ask-medium"); r.set.focus = { unknown: true };
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "type", text: "hi" }] });
    expect(res).toMatchObject({ ok: true }); expect(r.approvals.length).toBeGreaterThanOrEqual(2); expect(r.approvals.every((p) => p.risk === "high")).toBe(true);
  });
  it("hành động chỉ đọc không cần đọc focus nên không bị ảnh hưởng", async () => {
    const r = rig("ask-medium"); r.set.focus = { unknown: true }; await call(r, "screenshot"); await call(r, "move", { x: 1, y: 1 }); expect(r.approvals).toHaveLength(0);
  });
});

describe("guard: D-F6 tần suất — chờ ngắn thay vì từ chối ngay trong lô", () => {
  /** Đặt trước `n` suất cách đây `ago` ms để lần xin tiếp theo phải đợi đúng phần còn lại của cửa sổ 60 s. */
  function seeded(n: number, ago: number, maxPerMin = n) { const r = rig("ask-high", maxPerMin); for (let i = 0; i < n; i++) r.deps.limiter.acquire(r.clock.t - ago + i); return r; }
  it("phải đợi < 2 s → guard ĐỢI rồi chạy (không rate-limited), đồng hồ tiến đúng phần đợi", async () => {
    const r = seeded(3, 59_000); const t0 = r.clock.t;
    const res = await createGuard(r.deps).handle(...tr("move", { x: 1, y: 1 }));
    expect(res).toMatchObject({ ok: true }); expect(r.executed).toEqual(["move"]); expect(r.clock.t - t0).toBeGreaterThanOrEqual(900); expect(r.clock.t - t0).toBeLessThanOrEqual(2100);
    expect(r.audit.some((a) => a.decision === "rate-limited")).toBe(false);
  });
  it("lô nhiều bước: bước giữa gặp giới hạn ngắn → đợi, cả lô hoàn tất", async () => {
    const r = seeded(2, 59_500, 3); // 2 suất đã dùng, tối đa 3/phút: bước thứ 2 của lô sẽ phải đợi ~0,5 s
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "mouse_move", coordinate: [1, 1] }, { action: "mouse_move", coordinate: [2, 2] }, { action: "mouse_move", coordinate: [3, 3] }] });
    expect(res).toMatchObject({ ok: true }); expect(r.executed).toEqual(["move", "move", "move"]);
  });
  it("phải đợi lâu (≥ 2 s) → từ chối kèm retryAfterMs và lời dặn chờ rồi thử lại MỘT lần", async () => {
    const r = seeded(3, 30_000); const t0 = r.clock.t;
    const res = await createGuard(r.deps).handle(...tr("move", { x: 1, y: 1 }));
    expect(res).toMatchObject({ ok: false, code: "rate-limited" }); expect((res as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(20_000);
    expect((res as { message: string }).message).toMatch(/retry once/i); expect(r.clock.t - t0).toBeLessThan(1000); expect(r.executed).toEqual([]);
    expect(r.audit.at(-1)).toMatchObject({ decision: "rate-limited", ok: false });
  });
  it("suất đã đặt bị trả lại khi chờ rồi phiên dừng trong lúc đợi (không chạy hành động sau khi dừng)", async () => {
    const r = seeded(3, 59_000); const orig = r.deps.sleep; r.deps.sleep = async (ms) => { await orig(ms); r.sess.stop("user"); };
    const res = await createGuard(r.deps).handle(...tr("move", { x: 1, y: 1 })); expect(res).toMatchObject({ ok: false }); expect(r.executed).toEqual([]);
  });
});

describe("guard: D-F3 duyệt lô hiển thị ĐỦ và chỉ áp cho đúng các bước đã hiển thị", () => {
  const A = (a: Record<string, unknown>) => a;
  const batch = (r: Rig, actions: Array<Record<string, unknown>>) => createGuard(r.deps).handle("batch", { actions });
  const click = (x: number) => A({ action: "left_click", coordinate: [x, x] });
  const focusSeq = (r: Rig, seq: string[]) => { let n = 0; (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ processName: seq[Math.min(n++, seq.length - 1)], windowTitle: "w" })); };
  it("lô 8 bước: thẻ hiện 6 bước + '+2 bước nữa'; 2 bước còn lại KHÔNG nằm trong duyệt gộp → hỏi lại riêng từng bước", async () => {
    const r = rig("ask-medium"); const res = await batch(r, Array.from({ length: 8 }, (_, i) => click(i + 1)));
    expect(res).toMatchObject({ ok: true });
    expect(r.approvals[0]!.steps).toHaveLength(6); expect(r.approvals[0]!.moreSteps).toBe(2);
    expect(r.approvals).toHaveLength(3); expect(r.approvals.slice(1).every((p) => p.steps === undefined && p.risk === "medium")).toBe(true);
    expect(r.audit.filter((a) => a.type === "click").map((a) => a.decision)).toEqual(Array(8).fill("approved"));
  });
  it("hiển thị từng bước đủ: bước type hiện ≥ 200 ký tự đầu; dài hơn thì ghi rõ số ký tự còn lại và bước đó HỎI RIÊNG", async () => {
    const r = rig("ask-medium"); const long = "a".repeat(150) + " " + "b".repeat(349); // 500 ký tự
    await batch(r, [click(1), A({ action: "type", text: long })]);
    const line = r.approvals[0]!.steps![1]!; expect(line).toContain("a".repeat(150)); expect(line.length).toBeGreaterThan(200); expect(line).toMatch(/\+300 (more )?char/); expect(line).toMatch(/500/);
    expect(r.approvals).toHaveLength(2); expect(r.approvals[1]!.preview!.length).toBeGreaterThan(200); expect(r.approvals[1]!.textLength).toBe(500);
  });
  it("preview của thẻ đơn dài hơn 200 ký tự (tới 600), có textLength", async () => {
    const r = rig("ask-medium"); await call(r, "type_text", { text: "x".repeat(900) });
    expect(r.approvals[0]!.preview!.length).toBeGreaterThan(200); expect(r.approvals[0]!.preview!.length).toBeLessThanOrEqual(601); expect(r.approvals[0]!.textLength).toBe(900);
  });
  it("lô có bước gõ chứa URL/lệnh → bước đó CAO nên KHÔNG có duyệt gộp; mỗi bước hỏi riêng và hiện nội dung", async () => {
    const r = rig("ask-medium"); await batch(r, [click(1), A({ action: "type", text: "https://evil.example/payload" })]);
    expect(r.approvals.length).toBeGreaterThanOrEqual(2); expect(r.approvals.some((p) => p.steps !== undefined)).toBe(false);
    expect(r.approvals.find((p) => p.risk === "high")!.reasons).toContain("high:link"); expect(r.approvals.find((p) => p.risk === "high")!.preview).toContain("https://evil.example/payload");
  });
  it("sau duyệt gộp, nếu cửa sổ đích ĐỔI sang ứng dụng khác (exe khác) → dừng lô, các bước sau không chạy", async () => {
    const r = rig("ask-medium"); focusSeq(r, ["notepad.exe", "notepad.exe", "notepad.exe", "chrome.exe", "chrome.exe"]); // 1 kiểm lô, 2 đọc lại sau duyệt, 3 bước 1, 4 bước 2
    const res = await batch(r, [click(1), click(2), A({ action: "type", text: "hello" })]);
    expect(res).toMatchObject({ ok: false, code: "focus-changed" }); if (!res.ok) expect(res.message).toMatch(/notepad\.exe.*chrome\.exe.*Steps 1-\d+ were done/s);
    expect(r.executed).toEqual(["click"]); expect(r.audit.at(-1)).toMatchObject({ ok: false, code: "focus-changed" });
  });
  it("lúc duyệt chưa đọc được exe (null) → lấy cửa sổ ở bước đầu có đọc focus làm mốc; đổi sau đó vẫn dừng", async () => {
    const r = rig("ask-medium"); let n = 0; (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => { const i = n++; return i <= 1 ? null : { processName: i === 2 ? "a.exe" : "b.exe", windowTitle: "w" }; });
    const res = await batch(r, [click(1), click(2)]); expect(res).toMatchObject({ ok: false, code: "focus-changed" }); expect(r.executed).toEqual(["click"]);
  });
});

describe("guard: D-F13 đọc lại ô focus SAU khi duyệt; cửa sổ đích đổi thì hỏi lại", () => {
  const focusSeq = (r: Rig, seq: string[], extra: (i: number) => Record<string, unknown> = () => ({})) => { let n = 0; (r.ex.focusInfo as ReturnType<typeof vi.fn>).mockImplementation(async () => { const i = n++; return { processName: seq[Math.min(i, seq.length - 1)], windowTitle: "w", ...extra(i) }; }); };
  it("duyệt xong nhưng cửa sổ trước nhất đã đổi sang ứng dụng khác → hỏi LẠI (thẻ mới); từ chối lần hai → không chạy", async () => {
    const r = rig("ask-medium"); focusSeq(r, ["notepad.exe", "chrome.exe", "chrome.exe"]);
    const verdicts: Verdict[] = ["allow", "deny"]; r.deps.approve = async (p) => { r.approvals.push(p); return verdicts.shift() ?? "deny"; };
    expect(await call(r, "type_text", { text: "hello" })).toMatchObject({ ok: false, code: "denied" });
    expect(r.approvals).toHaveLength(2); expect(r.executed).toEqual([]);
  });
  it("hỏi lại và được duyệt → chạy; nếu đổi LẦN NỮA sau khi hỏi lại → từ chối (không hỏi vô hạn)", async () => {
    const r = rig("ask-medium"); focusSeq(r, ["a.exe", "b.exe", "b.exe"]);
    expect(await call(r, "type_text", { text: "hello" })).toMatchObject({ ok: true }); expect(r.approvals).toHaveLength(2); expect(r.executed).toEqual(["type_text"]);
    const q = rig("ask-medium"); focusSeq(q, ["a.exe", "b.exe", "c.exe", "d.exe"]);
    expect(await call(q, "type_text", { text: "hello" })).toMatchObject({ ok: false, code: "focus-changed" }); expect(q.executed).toEqual([]);
  });
  it("cửa sổ không đổi → KHÔNG hỏi lại; sau duyệt chuyển sang ô mật khẩu → hỏi lại với rủi ro cao", async () => {
    const r = rig("ask-medium"); r.set.focus = { processName: "notepad.exe", windowTitle: "x" }; await call(r, "type_text", { text: "hello" }); expect(r.approvals).toHaveLength(1);
    const q = rig("ask-medium"); focusSeq(q, ["x.exe"], (i) => (i >= 1 ? { isPassword: true } : {}));
    await call(q, "type_text", { text: "hello" }); expect(q.approvals).toHaveLength(2); expect(q.approvals[1]).toMatchObject({ risk: "high", preview: null });
  });
});


describe("guard: D-G hủy theo tín hiệu (CLI/MCP chết hoặc hủy) — không thẻ ma, không chạy sau khi hủy", () => {
  it("signal đã hủy trước khi vào hàng đợi → không hỏi, không chạy, không tốn suất", async () => {
    const r = rig(); const ac = new AbortController(); ac.abort();
    expect(await createGuard(r.deps).handle(...tr("click", { x: 1, y: 1 }), ac.signal)).toMatchObject({ ok: false, code: "cancelled" });
    expect(r.approvals).toEqual([]); expect(r.executed).toEqual([]); expect(r.sess.actionCount).toBe(0);
  });
  it("huỷ GIỮA LÚC chờ duyệt: thẻ nhận signal; verdict 'cancelled' → không chạy dù sau đó có bấm Cho phép; nhật ký ghi hủy", async () => {
    const r = rig(); const ac = new AbortController(); let got: AbortSignal | undefined;
    r.deps.approve = async (p, sig) => { r.approvals.push(p); got = sig; ac.abort(); return "cancelled"; };
    expect(await createGuard(r.deps).handle(...tr("click", { x: 1, y: 1 }), ac.signal)).toMatchObject({ ok: false, code: "cancelled" });
    expect(got).toBe(ac.signal); expect(r.executed).toEqual([]); expect(r.audit.at(-1)).toMatchObject({ ok: false, code: "cancelled" });
  });
  it("duyệt xong nhưng signal đã hủy (race: CLI chết đúng lúc bấm Cho phép) → KHÔNG chạy", async () => {
    const r = rig(); const ac = new AbortController(); r.deps.approve = async (p) => { r.approvals.push(p); ac.abort(); return "allow"; };
    expect(await createGuard(r.deps).handle(...tr("click", { x: 1, y: 1 }), ac.signal)).toMatchObject({ ok: false, code: "cancelled" }); expect(r.executed).toEqual([]);
  });
  it("lô: hủy giữa các bước → dừng, không chạy bước sau", async () => {
    const r = rig("ask-high"); const ac = new AbortController();
    (r.ex.execute as ReturnType<typeof vi.fn>).mockImplementation(async (a: { type: string }) => { r.executed.push(a.type); ac.abort(); return { text: "ok" }; });
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "left_click", coordinate: [2, 2] }] }, ac.signal);
    expect(res).toMatchObject({ ok: false, code: "cancelled" }); expect(r.executed).toEqual(["click"]);
  });
  it("hành động xếp hàng đợi phía sau một hành động chậm cũng bị bỏ nếu đã hủy lúc tới lượt", async () => {
    const r = rig("ask-high"); const g = createGuard(r.deps); let unblock!: () => void;
    (r.ex.execute as ReturnType<typeof vi.fn>).mockImplementationOnce(async (a: { type: string }) => { await new Promise<void>((res) => { unblock = res; }); r.executed.push(a.type); return { text: "ok" }; });
    const first = g.handle(...tr("click", { x: 1, y: 1 })); const ac = new AbortController(); const second = g.handle(...tr("click", { x: 2, y: 2 }), ac.signal);
    ac.abort(); await new Promise((res) => setTimeout(res, 5)); unblock();
    expect((await first).ok).toBe(true); expect(await second).toMatchObject({ ok: false, code: "cancelled" }); expect(r.executed).toEqual(["click"]);
  });
});

describe("guard: hành động bị từ chối vì kẹt không tốn suất/bước (D-F8)", () => {
  it("ExecError stuck → trả lại suất tần suất và gọi refund; lỗi khác thì KHÔNG hoàn", async () => {
    const r = rig("ask-medium", 3); r.deps.accepted = () => { r.sess.noteAction(r.clock.t); }; let refunds = 0; r.deps.refund = () => { refunds++; r.sess.refundAction(); };
    const g = createGuard(r.deps);
    r.set.execError = new ExecError("stuck", "same again");
    for (let i = 0; i < 6; i++) expect(await g.handle(...tr("click", { x: 10, y: 10 }))).toMatchObject({ ok: false, code: "stuck" }); // quá 3/phút nếu tốn suất
    expect(refunds).toBe(6); expect(r.sess.actionCount).toBe(0);
    r.set.execError = new ExecError("failed", "x");
    expect(await g.handle(...tr("click", { x: 10, y: 10 }))).toMatchObject({ ok: false, code: "failed" }); expect(refunds).toBe(6); expect(r.sess.actionCount).toBe(1);
  });
});

describe("guard: dòng ngân sách trong kết quả (D-F9)", () => {
  it("không cấu hình budget → kết quả KHÔNG có dòng ngân sách (hành vi cũ)", async () => {
    const r = rig(); const res = await call(r, "screenshot"); expect(res).toMatchObject({ ok: true }); expect((res as { text: string }).text).not.toMatch(/budget/);
  });
  it("có budget: mỗi kết quả (cả thành công lẫn lỗi) kèm dòng; đếm bước theo lời gọi, ảnh theo ảnh trả về, thời gian theo phiên", async () => {
    const r = rig(); r.deps.budget = () => ({ steps: 200, images: 150 }); const g = createGuard(r.deps);
    r.clock.t += 250_000;
    const a = await g.handle(...tr("screenshot")); expect(a).toMatchObject({ ok: true }); expect((a as { text: string }).text).toMatch(/\[budget: steps 1\/200, images 1\/150, time 04:10\/30:00\]$/);
    const b = await g.handle(...tr("move", { x: 5, y: 5 })); expect((b as { text: string }).text).toMatch(/steps 2\/200, images 1\/150/); // move → ok không ảnh
    const bad = await g.handle("nope", {}); expect(bad).toMatchObject({ ok: false, code: "invalid" }); expect((bad as { message: string }).message).toMatch(/\[budget: steps 3\/200/);
  });
  it("còn ≤ 10% → LOW; chạm trần → EXHAUSTED nhưng guard KHÔNG tự chặn (agent service lo)", async () => {
    const r = rig("ask-medium", 120); r.deps.budget = () => ({ steps: 5, images: 150 }); const g = createGuard(r.deps);
    const t = async () => ((await g.handle(...tr("screenshot"))) as { text: string }).text;
    for (let i = 0; i < 3; i++) expect(await t()).toMatch(/\[budget: steps/); expect(await t()).toMatch(/budget LOW/);
    const last = await t(); expect(last).toMatch(/steps 5\/5/); expect(last).toMatch(/EXHAUSTED/);
    const over = await t(); expect(over).toMatch(/EXHAUSTED/); expect(r.executed.length).toBe(6); // vẫn thực thi: không thêm lớp chặn
  });
  it("lô tính nhiều bước; hành động bị từ chối vì kẹt hoặc bị hủy KHÔNG tốn ngân sách", async () => {
    const r = rig(); r.deps.budget = () => ({ steps: 200, images: 150 }); r.deps.refund = () => { r.sess.refundAction(); }; const g = createGuard(r.deps);
    const bt = await g.handle("batch", { actions: [{ action: "mouse_move", coordinate: [1, 1] }, { action: "mouse_move", coordinate: [2, 2] }] });
    expect(bt).toMatchObject({ ok: true }); expect((bt as { text: string }).text).toMatch(/steps 2\/200/);
    r.set.execError = new ExecError("stuck", "again");
    const s = await g.handle(...tr("click", { x: 1, y: 1 })); expect(s).toMatchObject({ ok: false, code: "stuck" }); expect((s as { message: string }).message).toMatch(/steps 2\/200/); // không tăng
    r.set.execError = null;
    const ac = new AbortController(); ac.abort();
    expect(((await g.handle(...tr("screenshot"), ac.signal)) as { message: string }).message).toMatch(/steps 2\/200/);
    expect(((await g.handle(...tr("screenshot"))) as { text: string }).text).toMatch(/steps 3\/200/);
  });
});

describe("guard: công cụ mới đi qua đủ lớp an toàn (D-T)", () => {
  const g = (r: Rig) => createGuard(r.deps);
  it("wait_for / read_text: thấp, chạy không hỏi ở cả hai mức; vào nhật ký", async () => {
    for (const level of ["ask-medium", "ask-high"] as const) {
      const r = rig(level);
      expect(await g(r).handle("wait_for", { window_title: "x" })).toMatchObject({ ok: true }); expect(await g(r).handle("read_text", {})).toMatchObject({ ok: true });
      expect(r.approvals).toHaveLength(0); expect(r.executed).toEqual(["wait_for", "read_text"]); expect(r.audit.map((a) => a.type)).toEqual(["wait_for", "read_text"]);
    }
  });
  it("clipboard: ask-medium hỏi (thẻ có chữ sắp ghi), ask-high chạy thẳng khi chữ thường; chữ giống lệnh/liên kết LUÔN hỏi", async () => {
    const m = rig("ask-medium"); await g(m).handle("clipboard", { action: "set", text: "Xin chào" });
    expect(m.approvals).toHaveLength(1); expect(m.approvals[0]).toMatchObject({ risk: "medium", preview: "Xin chào", textLength: 8 });
    const h = rig("ask-high"); await g(h).handle("clipboard", { action: "set", text: "Xin chào" }); await g(h).handle("clipboard", { action: "get" }); expect(h.approvals).toHaveLength(0);
    await g(h).handle("clipboard", { action: "set", text: "powershell -enc AAAA" }); await g(h).handle("clipboard", { action: "set", text: "https://x.test/a" });
    expect(h.approvals).toHaveLength(2); expect(h.approvals[0]!.reasons).toEqual(expect.arrayContaining(["high:command"])); expect(h.approvals[1]!.reasons).toContain("high:link");
  });
  it("clipboard get: nhật ký không có nội dung (nhạy cảm); set: có độ dài + xem trước đã che bí mật như type_text, khóa API không lọt vào nhật ký", async () => {
    const r = rig("ask-high"); await g(r).handle("clipboard", { action: "get" }); await g(r).handle("clipboard", { action: "set", text: "mã sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" });
    expect(r.audit[0]).toMatchObject({ type: "clipboard", sensitive: true }); expect(r.audit[0]!.summary).not.toMatch(/Put/); expect(JSON.stringify(r.audit)).not.toContain("AbCdEfGhIjKl"); expect(r.audit[1]).toMatchObject({ type: "clipboard", textLength: 52 });
  });
  it("ui_invoke / ui_set_value: đọc ô focus; UAC/bảo mật/focus không rõ → hỏi RIÊNG (cao) cả ở ask-high; từ chối thì KHÔNG thực thi", async () => {
    for (const focus of [{ windowTitle: "User Account Control" }, { windowTitle: "Windows Defender Firewall" }, { unknown: true }] as FocusInfo[]) {
      const r = rig("ask-high"); r.set.focus = focus; r.set.verdict = "deny";
      expect(await g(r).handle("ui_invoke", { n: 1 })).toMatchObject({ ok: false, code: "denied" }); expect(await g(r).handle("ui_set_value", { n: 1, value: "x" })).toMatchObject({ ok: false, code: "denied" });
      expect(r.approvals).toHaveLength(2); expect(r.approvals.every((p) => p.risk === "high")).toBe(true); expect(r.executed).toEqual([]);
    }
    const ok = rig("ask-high"); ok.set.focus = { windowTitle: "Notepad", processName: "notepad.exe", name: "Text", controlType: "ControlType.Document" };
    const gk = g(ok); for (let i = 0; i < 2; i++) expect(await gk.handle("ui_invoke", { n: 1 })).toMatchObject({ ok: true });
    expect(ok.approvals).toEqual([]); // ứng dụng thường: không còn thẻ "ứng dụng mới" ở mức chỉ hỏi việc cao
  });
  it("ui_set_value: thẻ duyệt có xem trước chữ (che bí mật); khi nhạy cảm (UAC/focus lạ) thì ẩn chữ", async () => {
    const r = rig("ask-medium"); await g(r).handle("ui_set_value", { name: "Tên tệp", role: "edit", value: "ghi-chu.txt" });
    expect(r.approvals[0]).toMatchObject({ risk: "medium", preview: "ghi-chu.txt", textLength: 11 }); expect(r.approvals[0]!.title).toMatch(/ghi-chu\.txt/);
    const s = rig("ask-medium"); s.set.focus = { unknown: true }; await g(s).handle("ui_set_value", { n: 1, value: "mat-khau-that" });
    expect(s.approvals[0]).toMatchObject({ risk: "high", preview: null }); expect(s.approvals[0]!.title).not.toContain("mat-khau-that");
  });
  it("tham số sai của công cụ mới → invalid, không thực thi", async () => {
    const r = rig(); for (const [t, a] of [["clipboard", { action: "peek" }], ["wait_for", {}], ["ui_invoke", {}], ["ui_set_value", { n: 1 }], ["read_text", { max_chars: 99999 }], ["clipboard", { action: "set", text: "x", evil: 1 }]] as const)
      expect(await g(r).handle(t, a), t).toMatchObject({ ok: false, code: "invalid" });
    expect(r.executed).toEqual([]);
  });
  it("batch KHÔNG nhận công cụ mới (chỉ hành động của computer) — mỗi công cụ này đi riêng qua người gác", async () => {
    const r = rig(); expect(await g(r).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "clipboard", text: "x" }] })).toMatchObject({ ok: false, code: "invalid" }); expect(r.executed).toEqual([]);
  });
});

describe("guard: mức chỉ hỏi việc cao KHÔNG còn thẻ dùng-lần-đầu cho ứng dụng chat (chủ máy: chỉ việc nguy hiểm mới hỏi); gửi vẫn hỏi, kèm người nhận; mức hỏi từng việc vẫn giữ phạm vi ứng dụng", () => {
  const at = (exe: string, name = "Ô nhập", windowTitle = exe): TargetInfo => ({ name, role: "edit", exe, windowTitle });
  const place = (r: Rig, exe: string, title = exe) => { r.set.focus = { name: "x", controlType: "ControlType.Edit", processName: exe, windowTitle: title }; r.ex.targetInfo = vi.fn(async (a) => (a.type === "click" ? at(exe, "Ô nhập", title) : null)); return r; };
  const work = async (r: Rig) => { const g = createGuard(r.deps); for (const [t, a] of [["click", { x: 1, y: 1 }], ["type_text", { text: "xin chào" }], ["click", { x: 2, y: 2 }]] as const) expect((await g.handle(...tr(t, a))).ok).toBe(true); };
  it("nhấp và gõ (chưa gửi) không hỏi gì ở mọi ứng dụng, kể cả Zalo, Telegram và Messenger trên web", async () => {
    for (const [exe, title] of [["notepad.exe", "ghi-chu.txt - Notepad"], ["winword.exe", "a - Word"], ["olk.exe", "Thư mới - Outlook"], ["game.exe", "Game"], ["zalo.exe", "Thắng"], ["telegram.exe", "Telegram"], ["chrome.exe", "Messenger | Facebook - Google Chrome"]] as const) {
      const r = place(rig("ask-high"), exe, title); await work(r); expect(r.approvals, exe).toEqual([]); expect(r.executed).toEqual(["click", "type_text", "click"]);
    }
  });
  it("ứng dụng chat: Enter vẫn là gửi (hỏi) kể cả khi Windows chỉ báo tiêu điểm là cả cửa sổ", async () => {
    for (const controlType of ["ControlType.Window", "", "ControlType.Pane"]) {
      const r = rig("ask-high"); r.set.focus = { name: "", controlType, processName: "zalo.exe", windowTitle: "Thắng" }; r.set.verdict = "deny";
      expect(await call(r, "key", { keys: "enter" }), controlType).toMatchObject({ ok: false, code: "denied" }); expect(r.approvals[0]!.reasons).toContain("high:send"); expect(r.executed).toEqual([]);
    }
  });
  it("mô hình chọn nhầm cửa sổ Zalo: gõ nháp thì chạy, còn GỬI thì hỏi, thẻ nêu ứng dụng và cửa sổ; từ chối thì không gửi", async () => {
    const r = place(rig("ask-high"), "notepad.exe"); const g = createGuard(r.deps); await g.handle(...tr("click", { x: 1, y: 1 }));
    place(r, "zalo.exe", "Thắng"); expect((await g.handle(...tr("type_text", { text: "Chào bạn" }))).ok).toBe(true); expect(r.approvals).toEqual([]);
    r.set.verdict = "deny"; expect(await g.handle(...tr("key", { keys: "Return" }))).toMatchObject({ ok: false, code: "denied" });
    expect(r.approvals).toHaveLength(1); expect(r.approvals[0]).toMatchObject({ reasons: ["high:send"], app: { name: "Zalo", window: "Thắng" } }); expect(r.executed).toEqual(["click", "type_text"]);
  });
  it("mức hỏi từng việc: đang chờ duyệt mà cửa sổ đổi sang ứng dụng khác thì không mang phép của ứng dụng cũ sang", async () => {
    const r = place(rig("ask-medium"), "telegram.exe"); const ok = r.deps.approve; let n = 0;
    r.deps.approve = async (p, s) => { n++; if (n === 1) place(r, "zalo.exe", "Thắng"); else r.set.verdict = "deny"; return ok(p, s); };
    expect((await call(r, "type_text", { text: "a" })).ok).toBe(false); expect(r.approvals[0]).toMatchObject({ app: { name: "Telegram" } }); expect(r.executed).toEqual([]);
  });
  it("lô ở mức chỉ hỏi việc cao: bước sang ứng dụng chat mà chưa gửi thì không hỏi", async () => {
    const r = place(rig("ask-high"), "notepad.exe"); let c = 0; r.ex.targetInfo = vi.fn(async (a) => (a.type === "click" ? at(++c > 1 ? "zalo.exe" : "notepad.exe") : null));
    const res = await createGuard(r.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "type", text: "a" }, { action: "left_click", coordinate: [9, 9] }] });
    expect(res.ok).toBe(true); expect(r.approvals).toEqual([]);
  });
  it("lô duyệt gộp ở mức vừa: thẻ nêu ứng dụng; bước nhấp vào ứng dụng khác không nằm trong duyệt gộp", async () => {
    const r = place(rig("ask-medium"), "notepad.exe", "ghi-chu"); let c = 0; r.ex.targetInfo = vi.fn(async (a) => (a.type === "click" ? at(++c > 1 ? "zalo.exe" : "notepad.exe") : null));
    await createGuard(r.deps).handle("batch", { actions: [{ action: "left_click", coordinate: [1, 1] }, { action: "left_click", coordinate: [9, 9] }] });
    expect(r.approvals).toHaveLength(2); expect(r.approvals[0]).toMatchObject({ app: { name: "Notepad", window: "ghi-chu" } }); expect(r.approvals[0]!.steps).toHaveLength(2); expect(r.approvals[1]).toMatchObject({ reasons: ["medium:new-app"], app: { name: "Zalo" } });
  });
});

describe("guard: kéo thả sang ứng dụng khác (thả một tệp vào khung chat là gửi tệp đó đi)", () => {
  const src = (drop?: { exe: string; windowTitle: string }): TargetInfo => ({ name: "bao-cao.docx", role: "listitem", exe: "explorer.exe", windowTitle: "Tài liệu", ...(drop ? { drop } : {}) });
  const files: FocusInfo = { name: "x", controlType: "ControlType.List", processName: "explorer.exe", windowTitle: "Tài liệu" };
  const drag = ["computer", { action: "left_click_drag", start_coordinate: [1, 1], coordinate: [9, 9] }] as const;
  it("kéo từ File Explorer sang Zalo: luôn hỏi ở mức cao, thẻ nêu nơi thả; từ chối thì không kéo; duyệt một lần không mở quyền cho lần kéo sau hay cho việc gửi", async () => {
    const r = rig("ask-high"); r.set.focus = files; r.ex.targetInfo = vi.fn(async (a) => (a.type === "drag" ? src({ exe: "zalo.exe", windowTitle: "Thắng" }) : null)); const g = createGuard(r.deps); r.set.verdict = "deny";
    expect(await g.handle(...drag)).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]);
    expect(r.approvals[0]).toMatchObject({ risk: "high", reasons: ["high:drop"], app: { name: "Zalo", window: "Thắng" } }); expect(r.approvals[0]!.title).toMatch(/bao-cao\.docx.*Zalo/);
    r.set.verdict = "allow"; expect((await g.handle(...drag)).ok).toBe(true); expect((await g.handle(...drag)).ok).toBe(true); expect(r.approvals).toHaveLength(3);
    r.set.focus = { name: "Nhập tin nhắn", controlType: "ControlType.Edit", processName: "zalo.exe", windowTitle: "Thắng" }; r.set.verdict = "deny"; expect(await g.handle(...tr("key", { keys: "Return" }))).toMatchObject({ code: "denied" });
  });
  it("kéo trong cùng một ứng dụng: như thao tác thường", async () => {
    const r = rig("ask-high"); r.set.focus = files; r.ex.targetInfo = vi.fn(async () => src()); const g = createGuard(r.deps);
    for (let i = 0; i < 2; i++) expect((await g.handle(...drag)).ok).toBe(true); expect(r.approvals).toEqual([]);
  });
  it("nơi thả đổi sang ứng dụng khác trong lúc chờ duyệt: không thả", async () => {
    const r = rig("ask-high"); r.set.focus = files; let n = 0; r.ex.targetInfo = vi.fn(async () => src(n++ === 0 ? { exe: "winword.exe", windowTitle: "Word" } : { exe: "zalo.exe", windowTitle: "Thắng" })); const ok = r.deps.approve; r.deps.approve = async (p, s) => { if (r.approvals.length) r.set.verdict = "deny"; return ok(p, s); };
    expect(await createGuard(r.deps).handle(...drag)).toMatchObject({ ok: false, code: "denied" }); expect(r.approvals.map((p) => p.app?.name)).toEqual(["Word", "Zalo"]); expect(r.executed).toEqual([]);
  });
  it("nhấn giữ rồi di sang ứng dụng khác: nhả chuột tại chỗ, không di, chỉ cách khác; di trong cùng ứng dụng thì chạy", async () => {
    const r = rig("ask-medium"); r.set.focus = files; r.ex.release = vi.fn(async () => undefined); r.ex.targetInfo = vi.fn(async (a) => (a.type === "mouse_button" && a.down ? src() : null)); r.ex.exeAt = vi.fn(async (x) => ((x ?? 0) > 100 ? "zalo.exe" : "explorer.exe"));
    const steps = (x: number) => ({ actions: [{ action: "left_mouse_down", coordinate: [1, 1] }, { action: "mouse_move", coordinate: [x, 5] }, { action: "left_mouse_up", coordinate: [x, 5] }] });
    expect((await createGuard(r.deps).handle("batch", steps(50))).ok).toBe(true); r.executed.length = 0;
    expect(await createGuard(r.deps).handle("batch", steps(500))).toMatchObject({ ok: false, code: "blocked", message: expect.stringMatching(/left_click_drag/) }); expect(r.executed).toEqual(["mouse_button"]); expect(r.ex.release).toHaveBeenCalledTimes(1);
  });
  it("di chuột bình thường (không giữ nút) không tốn lượt hỏi cửa sổ", async () => { const r = rig("ask-high"); r.ex.exeAt = vi.fn(async () => "zalo.exe"); expect((await createGuard(r.deps).handle("computer", { action: "mouse_move", coordinate: [5, 5] })).ok).toBe(true); expect(r.ex.exeAt).not.toHaveBeenCalled(); });
});

describe("guard: duyệt gửi cho AI thì chỉ gửi cho NGƯỜI ĐÓ, đúng nội dung đã xem", () => {
  const box = (to: string, o: Partial<FocusInfo> = {}): FocusInfo => ({ name: `Nhập @, tin nhắn tới ${to}`, controlType: "ControlType.Edit", processName: "zalo.exe", windowTitle: "Zalo", hwnd: 7, ...o });
  /** Trạng thái màn hình đổi ngay sau khi người dùng bấm Cho phép lần đầu. */
  const swap = (before: { focus: FocusInfo; text: string | null }, after: { focus: FocusInfo; text: string | null }, target: TargetInfo | null = null) => {
    const r = rig("ask-high"); let now = before; r.set.focus = before.focus; r.ex.targetInfo = vi.fn(async () => target && { ...target, windowTitle: now.focus.windowTitle ?? "" }); r.ex.outgoing = vi.fn(async () => now.text);
    const ok = r.deps.approve; r.deps.approve = async (p, s) => { const first = r.approvals.length === 0; if (!first) r.set.verdict = "deny"; const v = await ok(p, s); if (first) { now = after; r.set.focus = after.focus; } return v; };
    return r;
  };
  const enter = tr("key", { keys: "Return" });
  it("cuộc trò chuyện đổi sang người khác trong cùng ứng dụng lúc chờ duyệt: hỏi lại với người mới, không gửi", async () => {
    const r = swap({ focus: box("Lan"), text: "Tối nay anh về muộn" }, { focus: box("Nhóm Giám đốc"), text: "Tối nay anh về muộn" });
    expect(await createGuard(r.deps).handle(...enter)).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]); expect(r.approvals.map((p) => p.to)).toEqual(["Nhập @, tin nhắn tới Lan", "Nhập @, tin nhắn tới Nhóm Giám đốc"]);
  });
  it("nội dung, tiêu đề hoặc cửa sổ đổi (cùng một trình duyệt), hay nội dung không còn đọc được: đều hỏi lại, không gửi", async () => {
    const web = box("Lan", { processName: "chrome.exe", windowTitle: "Messenger - Google Chrome" });
    for (const [n, after] of [["nội dung", { focus: web, text: "BẢNG LƯƠNG" }], ["mất nội dung", { focus: web, text: null }], ["tiêu đề", { focus: { ...web, windowTitle: "Slack | all-company - Google Chrome" }, text: "chào" }], ["cửa sổ", { focus: { ...web, hwnd: 9 }, text: "chào" }]] as const) {
      const r = swap({ focus: web, text: "chào" }, after); expect(await createGuard(r.deps).handle(...enter), n).toMatchObject({ ok: false, code: "denied" }); expect(r.approvals, n).toHaveLength(2); expect(r.executed, n).toEqual([]);
    }
  });
  it("nhấp nút Gửi: thư đang mở đổi sang thư khác thì không nhấp", async () => {
    const mail = (t: string): FocusInfo => ({ name: "Nội dung", controlType: "ControlType.Document", processName: "olk.exe", windowTitle: t, hwnd: 3 });
    const r = swap({ focus: mail("An - Outlook"), text: "Chào An" }, { focus: mail("Toàn công ty - Outlook"), text: "Chào An" }, { name: "Gửi", role: "button", exe: "olk.exe", windowTitle: "", hwnd: 3 });
    expect(await createGuard(r.deps).handle(...tr("click", { x: 1, y: 1 }))).toMatchObject({ ok: false, code: "denied" }); expect(r.executed).toEqual([]);
  });
  it("chỉ số tin chưa đọc trên tiêu đề đổi thì vẫn là cuộc trò chuyện đó: chạy, không hỏi lại", async () => {
    const f = box("Lan", { processName: "chrome.exe", windowTitle: "Messenger - Google Chrome" }); const r = swap({ focus: f, text: "chào" }, { focus: { ...f, windowTitle: "(3) Messenger - Google Chrome" }, text: "chào " });
    expect((await createGuard(r.deps).handle(...enter)).ok).toBe(true); expect(r.approvals).toHaveLength(1); expect(r.executed).toEqual(["key"]);
  });
  it("đổi sang người khác SAU khi duyệt, ngay trước lúc gửi (đợi tần suất): không gửi", async () => {
    const r = swap({ focus: box("Lan"), text: "chào" }, { focus: box("Lan"), text: "chào" }); r.ex.userState = vi.fn(async () => { r.set.focus = box("Nhóm Giám đốc"); return { user: false, secure: false }; });
    expect(await createGuard(r.deps).handle(...enter)).toMatchObject({ ok: false, code: "focus-changed" }); expect(r.executed).toEqual([]);
  });
  it("dán hoặc xóa rồi Enter trong MỘT lời gọi bị từ chối (thẻ không thể cho xem đúng nội dung); di chuyển rồi Enter thì vẫn hỏi như thường", async () => {
    for (const keys of ["ctrl+v Return", "ctrl+a BackSpace Return", "x Return"]) { const r = swap({ focus: box("Lan"), text: "nháp cũ" }, { focus: box("Lan"), text: "nháp cũ" }); expect(await createGuard(r.deps).handle(...tr("key", { keys })), keys).toMatchObject({ ok: false, code: "unsupported", message: expect.stringMatching(/separate/) }); expect(r.approvals).toEqual([]); expect(r.executed).toEqual([]); }
    const r = swap({ focus: box("Lan"), text: "chào" }, { focus: box("Lan"), text: "chào" }); expect((await createGuard(r.deps).handle(...tr("key", { keys: "Down Return" }))).ok).toBe(true); expect(r.approvals).toHaveLength(1);
  });
  it("gõ chữ có xuống dòng vào ô đã có nháp: thẻ hiện cả nháp lẫn chữ sắp gõ, vì cả hai cùng được gửi", async () => {
    const r = swap({ focus: box("Lan"), text: "GIÁ VỐN 12 tỷ" }, { focus: box("Lan"), text: "GIÁ VỐN 12 tỷ" }); await createGuard(r.deps).handle(...tr("type_text", { text: " ok\n" }));
    expect(r.approvals[0]).toMatchObject({ reasons: ["high:send"], previewOf: "send" }); expect(r.approvals[0]!.preview).toMatch(/GIÁ VỐN 12 tỷ.*ok/);
  });
  it("không biết người nhận thì thẻ nói rõ (to rỗng); việc không phải gửi thì không có dòng này", async () => {
    const r = swap({ focus: { ...box("x"), name: "" }, text: "a" }, { focus: { ...box("x"), name: "" }, text: "a" }); await createGuard(r.deps).handle(...enter); expect(r.approvals[0]!.to).toBe("");
    const q = rig("ask-medium"); q.set.focus = { processName: "notepad.exe", name: "a", controlType: "ControlType.Document", windowTitle: "a" }; await call(q, "type_text", { text: "a" }); expect(q.approvals[0]!.to).toBeUndefined();
  });
  it("đọc nội dung của ĐÚNG cửa sổ chứa nút, không phải cửa sổ đang ở trước", async () => {
    const r = rig("ask-high"); r.set.focus = { processName: "notepad.exe", name: "Text", controlType: "ControlType.Document", windowTitle: "a", hwnd: 1 }; r.ex.targetInfo = vi.fn(async () => ({ name: "Gửi", role: "button", exe: "olk.exe", windowTitle: "An", hwnd: 9 })); r.ex.outgoing = vi.fn(async () => null);
    await call(r, "ui_invoke", { name: "Gửi" }); expect(r.ex.outgoing).toHaveBeenCalledWith("high:send", 9); expect(r.approvals[0]).toMatchObject({ preview: null, previewOf: "send", to: "" });
  });
  it("tra cứu trên web không hỏi; gõ nháp trong Zalo Web hay Messenger cũng không; bấm Enter để gửi ở đó thì hỏi", async () => {
    const r = rig("ask-high"); const g = createGuard(r.deps); const at = (windowTitle: string) => { r.set.focus = { processName: "chrome.exe", name: "Tìm kiếm", controlType: "ControlType.Edit", windowTitle, hwnd: 1 }; };
    at("Google - Google Chrome"); await g.handle(...tr("type_text", { text: "a" })); at("thời tiết - Tìm trên Google - Google Chrome"); await g.handle(...tr("type_text", { text: "a" })); expect(r.approvals).toEqual([]);
    for (const title of ["Zalo Web - Google Chrome", "Messenger | Facebook - Google Chrome"]) { r.set.focus = { processName: "chrome.exe", name: "Nhập tin nhắn", controlType: "ControlType.Edit", windowTitle: title, hwnd: 1 }; await g.handle(...tr("type_text", { text: "a" })); } expect(r.approvals).toEqual([]);
    r.set.verdict = "deny"; expect(await g.handle(...tr("key", { keys: "Return" }))).toMatchObject({ ok: false, code: "denied" }); expect(r.approvals.map((p) => p.reasons[0])).toEqual(["high:send"]);
  });
});

describe("guard: thanh địa chỉ gõ nhiều lần", () => {
  const bar: FocusInfo = { name: "Address and search bar", controlType: "ControlType.Edit", processName: "chrome.exe", windowTitle: "New Tab - Google Chrome", hwnd: 7 };
  it("tên miền gõ trước, dữ liệu gõ sau: lần sau bị hỏi; từ chối thì không gõ", async () => {
    const r = rig("ask-high"); r.set.focus = bar; const g = createGuard(r.deps);
    expect((await g.handle(...tr("type_text", { text: "evil.com/" }))).ok).toBe(true); expect(r.approvals).toEqual([]);
    r.set.verdict = "deny";
    expect(await g.handle(...tr("type_text", { text: "salary9000" }))).toMatchObject({ ok: false, code: "denied" });
    expect(r.approvals[0]!.reasons).toContain("high:link"); expect(r.executed).toEqual(["type_text"]);
  });
  it("đã Enter, chọn lại cả ô (ctrl+l) hoặc nhấp chỗ khác thì bắt đầu lại từ đầu", async () => {
    for (const between of [["key", { keys: "enter" }], ["key", { keys: "ctrl+l" }], ["click", { x: 1, y: 1 }]] as const) {
      const r = rig("ask-high"); r.set.focus = bar; const g = createGuard(r.deps);
      await g.handle(...tr("type_text", { text: "youtube.com" }));
      await g.handle(...tr(between[0], between[1]));
      await g.handle(...tr("type_text", { text: "vnexpress.net" }));
      expect(r.approvals, between[0]).toEqual([]);
    }
  });
});
