/** `draw` đi qua ĐÚNG người gác như mọi thao tác chuột: rủi ro, duyệt, tần suất theo số nét, dừng, nhật ký. Kèm quy tắc "đợi xem người dùng có thật sự can thiệp". */
import { describe, expect, it, vi } from "vitest";
import { classifyAction, CuSession, describeAction, needsApproval, RateLimiter, type CuAuditRecord, type FocusInfo, type SessionLevel } from "../../src/core/cu";
import { createGuard, ExecError, type CuExecutor, type ExecOpts, type GuardDeps, type UserState, type Verdict } from "../../src/main/cu/guard";

const stroke = { points: [[10, 10], [60, 60]] };
const strokes = (n: number) => Array.from({ length: n }, () => stroke);

function rig(level: SessionLevel = "ask-high", maxPerMin = 60) {
  const clock = { t: 1_000_000 };
  const sess = new CuSession({ id: "abcdef123456", level, now: clock.t, durationMs: 30 * 60_000 });
  const audit: CuAuditRecord[] = [], executed: string[] = [], opts: Array<ExecOpts | undefined> = [], approvals: Array<Parameters<GuardDeps["approve"]>[0]> = [];
  const set = { verdict: "allow" as Verdict, focus: null as FocusInfo | null, states: [] as UserState[], error: null as Error | null };
  const ex: CuExecutor = {
    execute: vi.fn(async (a, o) => { if (set.error) throw set.error; executed.push(a.type); opts.push(o); return { text: "ok" }; }),
    focusInfo: async () => set.focus, userState: vi.fn(async () => set.states.shift() ?? { user: false, secure: false }), mark: async () => undefined,
  };
  let pauses = 0;
  const limiter = new RateLimiter({ maxPerMin, minGapMs: 0 });
  const g = createGuard({
    session: () => sess, executor: ex, limiter, approve: async (p) => { approvals.push(p); return set.verdict; }, audit: (r) => audit.push(r), now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, lang: () => "vi",
    current: () => undefined, userInput: () => { pauses++; sess.pause("user-input", clock.t); }, stop: (w) => { sess.stop(w); }, accepted: () => { sess.noteAction(clock.t); },
  });
  return { g, sess, audit, executed, opts, approvals, set, clock, limiter, ex, pauses: () => pauses };
}

describe("draw qua người gác", () => {
  it("rủi ro như kéo chuột: vừa; cửa sổ UAC/bảo mật/không rõ focus → cao; mô tả nêu số nét và vùng vẽ", () => {
    const a = { type: "draw", strokes: [{ kind: "path", points: [{ x: 10, y: 10 }, { x: 60, y: 80 }], smooth: false, closed: false }] } as const;
    const act = { ...a, strokes: [...a.strokes].map((s) => ({ ...s, points: [...s.points] })) };
    expect(classifyAction(act).risk).toBe("medium"); expect(needsApproval(classifyAction(act).risk, "ask-medium")).toBe("ask");
    for (const f of [{ windowTitle: "User Account Control" }, { windowTitle: "Windows Security" }, { unknown: true }]) expect(classifyAction(act, f).risk).toBe("high");
    expect(describeAction(act, { lang: "vi" })).toBe("Vẽ 1 nét trong vùng (10, 10)–(60, 80)"); expect(describeAction(act, { lang: "en" })).toMatch(/Draw 1 stroke within/);
  });
  it("mức ask-medium: phải hỏi; từ chối thì không vẽ; có nhật ký", async () => {
    const r = rig("ask-medium"); r.set.verdict = "deny";
    expect(await r.g.handle("draw", { strokes: strokes(3) })).toMatchObject({ ok: false, code: "denied" });
    expect(r.approvals[0]).toMatchObject({ risk: "medium", title: expect.stringMatching(/Vẽ 3 nét/) }); expect(r.executed).toEqual([]);
    r.set.verdict = "allow"; expect((await r.g.handle("draw", { strokes: strokes(3) })).ok).toBe(true);
    expect(r.audit.at(-1)).toMatchObject({ type: "draw", decision: "approved", risk: "medium", ok: true });
  });
  it("tần suất tính theo số nét: bản vẽ lớn không phải đường vòng cho hàng loạt cú nhấn; hoàn suất khi bị từ chối trước khi chạy", async () => {
    const r = rig("ask-high", 10);
    expect((await r.g.handle("draw", { strokes: strokes(40) })).ok).toBe(true); expect(r.limiter.count(r.clock.t)).toBe(8);
    expect(await r.g.handle("draw", { strokes: strokes(20) })).toMatchObject({ ok: false, code: "rate-limited" }); expect(r.executed).toEqual(["draw"]);
    expect((await r.g.handle("draw", { strokes: strokes(10) })).ok).toBe(true);
    const p = rig("ask-high", 10); p.set.states = [{ user: true, secure: false }]; await p.g.handle("draw", { strokes: strokes(40) }); expect(p.limiter.count(p.clock.t)).toBe(0);
    const s = rig("ask-high", 3); expect((await s.g.handle("draw", { strokes: strokes(100) })).ok).toBe(true); // trần thấp hơn chi phí: vẫn vẽ được khi còn nguyên suất
  });
  it("người dùng giành chuột GIỮA nét vẽ (executor báo paused) → phiên tạm dừng thật, không chỉ báo lỗi", async () => {
    const r = rig(); r.set.error = new ExecError("paused", "Stroke 2 of 5");
    const res = await r.g.handle("draw", { strokes: strokes(5) });
    expect(res).toMatchObject({ ok: false, code: "paused", message: expect.stringMatching(/Stroke 2 of 5/) }); expect(r.pauses()).toBe(1); expect(r.sess.state).toBe("paused"); expect(r.audit.at(-1)).toMatchObject({ type: "draw", decision: "paused" });
  });
  it("truyền tín hiệu hủy của bên gọi xuống executor (CLI chết giữa bản vẽ thì ngừng vẽ)", async () => {
    const r = rig(); const ac = new AbortController(); await r.g.handle("draw", { strokes: strokes(1) }, ac.signal); expect(r.opts[0]?.signal).toBe(ac.signal);
  });
  it("trong batch: đọc focus trước cả lô và duyệt gộp như các bước chuột khác", async () => {
    const r = rig("ask-medium"); const res = await r.g.handle("batch", { actions: [{ action: "left_click", coordinate: [5, 5] }, { action: "draw", strokes: strokes(2) }] });
    expect(res.ok).toBe(true); expect(r.approvals).toHaveLength(1); expect(r.approvals[0]!.steps).toEqual([expect.stringMatching(/Nhấp/), expect.stringMatching(/Vẽ 2 nét/)]); expect(r.executed).toEqual(["click", "draw"]);
  });
});

describe("người dùng chạm máy: phân biệt chạm nhẹ và can thiệp", () => {
  it("dấu hiệu CHƯA rõ (một phím tắt lẻ): đợi ngắn rồi làm tiếp, không tạm dừng", async () => {
    const r = rig(); r.set.states = [{ user: false, secure: false, maybe: true }, { user: false, secure: false, maybe: true }];
    expect((await r.g.handle("computer", { action: "left_click", coordinate: [1, 1] })).ok).toBe(true); expect(r.pauses()).toBe(0); expect(r.ex.userState).toHaveBeenCalledTimes(3);
  });
  it("dấu hiệu thành rõ ràng (đang gõ) → tạm dừng, KHÔNG thực thi", async () => {
    const r = rig(); r.set.states = [{ user: false, secure: false, maybe: true }, { user: true, secure: false }];
    expect(await r.g.handle("computer", { action: "left_click", coordinate: [1, 1] })).toMatchObject({ ok: false, code: "paused" }); expect(r.executed).toEqual([]); expect(r.pauses()).toBe(1);
  });
  it("chưa rõ mãi thì coi là can thiệp (đóng cửa), không đợi vô hạn", async () => {
    const r = rig(); r.set.states = Array.from({ length: 50 }, () => ({ user: false, secure: false, maybe: true })); const t0 = r.clock.t;
    expect(await r.g.handle("computer", { action: "left_click", coordinate: [1, 1] })).toMatchObject({ ok: false, code: "paused" }); expect(r.clock.t - t0).toBeLessThanOrEqual(2000);
  });
  it("phiên dừng trong lúc đợi → không thực thi", async () => {
    const r = rig(); (r.ex.userState as ReturnType<typeof vi.fn>).mockImplementation(async () => { r.sess.stop("hotkey"); return { user: false, secure: false, maybe: r.clock.t < 1_000_100 }; });
    expect(await r.g.handle("computer", { action: "left_click", coordinate: [1, 1] })).toMatchObject({ ok: false, code: "stopped" }); expect(r.executed).toEqual([]);
  });
});
