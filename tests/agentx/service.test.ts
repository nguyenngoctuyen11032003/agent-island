import { describe, expect, it } from "vitest";
import { DEFAULT_AGENTS_SETTINGS, type AgentsSettings } from "../../src/core/agent-types";
import { CLEAR_AFTER_MS, cleanAlias, createAgentxService, GC_GRACE_MS, MAX_ALIASES, MAX_PINNED, MAX_SUMMARIES, type AgentxDeps, type AgentxNotice } from "../../src/main/agentx/service";
import type { Session } from "../../src/core/types";
import type { UsageInfo } from "../../src/core/usage";
import { edit, failing, MIN, NOW, passing, prompt, sess, stopEvent, usageInfo } from "./fixtures";

/** Dịch vụ với đối tượng giả và đồng hồ giả. */
function setup(over: { sessions?: Session[]; settings?: Partial<AgentsSettings>; usage?: UsageInfo[]; ctx?: Record<string, number | { pct: number; at: number }> } = {}) {
  const st = {
    now: NOW,
    sessions: over.sessions ?? [sess()],
    usage: over.usage ?? [],
    ctx: over.ctx ?? {},
    settings: { ...structuredClone(DEFAULT_AGENTS_SETTINGS), ...over.settings } as AgentsSettings,
    notices: [] as AgentxNotice[],
    writes: [] as AgentsSettings["sessions"][],
    pending: 0,
  };
  const deps: AgentxDeps = {
    settings: () => st.settings,
    sessions: () => st.sessions,
    contextOf: (id) => st.ctx[id],
    usage: () => st.usage,
    notify: (n) => st.notices.push(n),
    setSettings: (p) => { st.writes.push(p.sessions); st.settings = { ...st.settings, sessions: p.sessions }; },
    now: () => st.now,
    pendingPermissions: () => st.pending,
  };
  return { st, svc: createAgentxService(deps) };
}

describe("tick và cảnh báo", () => {
  it("báo mới đúng một lần dù tick nhiều lần; insights() trả danh sách hiện hành", () => {
    const { st, svc } = setup({ ctx: { s1: { pct: 88, at: NOW - 3 * MIN } } });
    expect(svc.tick()).toHaveLength(1);
    st.now += 5_000; svc.tick(); st.now += 5_000; svc.tick();
    expect(st.notices.filter((n) => n.type === "insight")).toHaveLength(1);
    expect(svc.insights()[0]).toMatchObject({ kind: "context-high", value: 88, ts: NOW - 3 * MIN });
  });
  it("contextOf trả số trần: vẫn dùng được (độ trễ lấy theo lúc phát hiện)", () => {
    const { svc } = setup({ ctx: { s1: 90 } });
    expect(svc.tick()[0]).toMatchObject({ kind: "context-high", ts: NOW });
  });
  it("dismiss: ẩn khỏi insights(), giữ trạng thái bỏ qua khi điều kiện còn, không báo lại", () => {
    const { st, svc } = setup({ ctx: { s1: 90 } });
    const id = svc.tick()[0]!.id;
    expect(svc.dismiss(id)).toBe(true);
    expect(svc.insights()).toEqual([]);
    st.now += 10 * MIN; st.ctx.s1 = 92;
    expect(svc.tick()).toEqual([]);
    expect(st.notices).toHaveLength(1);
  });
  it("dismiss khóa lạ / kiểu sai → false", () => {
    const { svc } = setup();
    expect(svc.dismiss("khong-co")).toBe(false);
    expect(svc.dismiss(5 as never)).toBe(false);
  });
  it("điều kiện hết đủ lâu (≥ 60 s) thì quên: tái diễn là cảnh báo mới, kể cả đã bỏ qua", () => {
    const { st, svc } = setup({ ctx: { s1: 90 } });
    svc.dismiss(svc.tick()[0]!.id);
    st.ctx.s1 = 40; st.now += 10_000; svc.tick();
    st.now += CLEAR_AFTER_MS; svc.tick();
    st.ctx.s1 = 91; st.now += 1000;
    expect(svc.tick()).toHaveLength(1);
    expect(st.notices.filter((n) => n.type === "insight")).toHaveLength(2);
  });
  it("nhấp nháy quanh ngưỡng trong < 60 s không làm báo lại và không bỏ trạng thái đã bỏ qua", () => {
    const { st, svc } = setup({ ctx: { s1: 90 } });
    svc.dismiss(svc.tick()[0]!.id);
    st.ctx.s1 = 79; st.now += 20_000; svc.tick();
    st.ctx.s1 = 81; st.now += 20_000;
    expect(svc.tick()).toEqual([]);
    expect(st.notices).toHaveLength(1);
  });
  it("hạn mức là của tài khoản: hai phiên cùng agent chỉ cho MỘT cảnh báo", () => {
    const a = sess({ id: "a", lastEventAt: NOW - 5 * MIN }), b = sess({ id: "b", lastEventAt: NOW - 1 * MIN });
    const { svc } = setup({ sessions: [a, b], usage: [usageInfo("claude", [{ minutes: 300, used: 90 }])] });
    const list = svc.tick();
    expect(list).toHaveLength(1);
    expect(list[0]!.sessionId).toBe("b");
  });
  it("bỏ qua phiên đã ẩn hoặc đã kết thúc", () => {
    const { svc } = setup({ sessions: [sess({ hidden: true }), sess({ id: "e", state: "ended" })], ctx: { s1: 99, e: 99 } });
    expect(svc.tick()).toEqual([]);
  });
  it("cảnh báo bất thường: lặp lệnh lỗi và chạy lâu", () => {
    const tl = [failing(NOW - 4 * MIN), failing(NOW - 3 * MIN), failing(NOW - 2 * MIN)];
    const { svc } = setup({ sessions: [sess({ timeline: tl }), sess({ id: "x", lastEventAt: NOW - 30 * MIN })] });
    expect(svc.tick().map((i) => i.kind).sort()).toEqual(["long-run", "repeat-fail"]);
  });
});

describe("tóm tắt khi xong lượt", () => {
  const done = (id = "s1") => sess({ id, state: "done", turnStartedAt: NOW - 3 * MIN, doneAt: NOW, timeline: [prompt(NOW - 3 * MIN), edit(NOW - 2 * MIN, "a.ts"), passing(NOW - MIN)] });

  it("lưu tóm tắt, thông báo, summaries() trả về", () => {
    const { st, svc } = setup({ sessions: [done()] });
    const s = svc.onTurnStop(done(), stopEvent(), sess())!;
    expect(s).toMatchObject({ outcome: "success", filesChanged: 1, toolCalls: 2 });
    expect(st.notices).toEqual([{ type: "summary", summary: s }]);
    expect(svc.summaries()).toEqual([s]);
  });
  it("sự kiện không phải turn_stop → null, không thông báo", () => {
    const { st, svc } = setup({ sessions: [done()] });
    expect(svc.onTurnStop(done(), stopEvent({ type: "prompt" }))).toBeNull();
    expect(st.notices).toEqual([]);
  });
  it("tắt completionSummary: không lưu, không thông báo", () => {
    const { st, svc } = setup({ sessions: [done()], settings: { insight: { ...DEFAULT_AGENTS_SETTINGS.insight, completionSummary: false } } });
    expect(svc.onTurnStop(done(), stopEvent())).toBeNull();
    expect(svc.summaries()).toEqual([]);
    expect(st.notices).toEqual([]);
  });
  it("mỗi phiên một tóm tắt (cái mới thay cái cũ); trần 50, bỏ cái cũ nhất", () => {
    const ids = Array.from({ length: MAX_SUMMARIES + 5 }, (_, i) => `p${i}`);
    const { svc } = setup({ sessions: ids.map((id) => done(id)) });
    for (const id of ids) svc.onTurnStop(done(id), stopEvent({ sessionId: id }));
    const list = svc.summaries();
    expect(list).toHaveLength(MAX_SUMMARIES);
    expect(list[0]!.sessionId).toBe("p5");
    svc.onTurnStop(done("p7"), stopEvent({ sessionId: "p7", message: "lần hai" }));
    expect(svc.summaries().filter((m) => m.sessionId === "p7")).toHaveLength(1);
    expect(svc.summaries().at(-1)!.line).toBe("lần hai");
  });
  it("lượt mới đã bắt đầu thì tóm tắt cũ không còn hiện; phiên mất khỏi kho thì bỏ", () => {
    const { st, svc } = setup({ sessions: [done()] });
    svc.onTurnStop(done(), stopEvent());
    st.sessions = [sess({ state: "running", turnStartedAt: NOW + 1000 })];
    expect(svc.summaries()).toEqual([]);
    st.sessions = [done()];
    expect(svc.summaries()).toHaveLength(1);
    st.sessions = [];
    svc.tick();
    st.sessions = [done()];
    expect(svc.summaries()).toEqual([]);
  });
  it("hỏi PermissionBroker: còn yêu cầu quyền đang chờ → cần bạn", () => {
    const { st, svc } = setup({ sessions: [done()] });
    st.pending = 2;
    expect(svc.onTurnStop(done(), stopEvent())!.outcome).toBe("needs-you");
  });
});

describe("ghim, đổi tên, ẩn phiên cũ", () => {
  it("pin/unpin ghi qua setSettings với đối tượng sessions đầy đủ", () => {
    const { st, svc } = setup();
    expect(svc.pin("s1", true)).toBe(true);
    expect(st.writes.at(-1)).toEqual({ ...DEFAULT_AGENTS_SETTINGS.sessions, pinned: ["s1"] });
    svc.pin("s1", true);
    expect(st.writes).toHaveLength(1); // đã ghim: không ghi lại
    svc.pin("s1", false);
    expect(st.settings.sessions.pinned).toEqual([]);
  });
  it("trần 100 ghim: từ chối cái mới, vẫn bỏ ghim được; id/kiểu sai bị từ chối", () => {
    const { st, svc } = setup();
    for (let i = 0; i < MAX_PINNED; i++) expect(svc.pin(`p${i}`, true)).toBe(true);
    expect(svc.pin("extra", true)).toBe(false);
    expect(svc.pin("p3", false)).toBe(true);
    expect(st.settings.sessions.pinned).toHaveLength(MAX_PINNED - 1);
    expect(svc.pin("", true)).toBe(false);
    expect(svc.pin("x".repeat(201), true)).toBe(false);
    expect(svc.pin("a", "yes" as never)).toBe(false);
  });
  it("rename: làm sạch, ≤ 60 ký tự, rỗng = xóa tên", () => {
    const { st, svc } = setup();
    expect(svc.rename("s1", "  Dự   án \n chính\u0007 ")).toBe(true);
    expect(st.settings.sessions.aliases).toEqual({ s1: "Dự án chính" });
    expect(svc.rename("s1", "x".repeat(100))).toBe(true);
    expect(st.settings.sessions.aliases.s1).toHaveLength(60);
    expect(svc.rename("s1", "   ")).toBe(true);
    expect(st.settings.sessions.aliases).toEqual({});
    const n = st.writes.length;
    svc.rename("s1", ""); // xóa cái không có: không ghi
    expect(st.writes).toHaveLength(n);
  });
  it("cleanAlias không cắt đôi ký tự ngoài BMP và bỏ ký tự điều khiển/đổi chiều", () => {
    expect(cleanAlias("😀".repeat(70))).toBe("😀".repeat(60));
    expect(cleanAlias("a\u202eb\u0000c")).toBe("a b c");
    expect(cleanAlias(42)).toBe("");
  });
  it("trần 200 tên: tên mới bị từ chối, đổi tên cái có sẵn vẫn được", () => {
    const { svc } = setup();
    for (let i = 0; i < MAX_ALIASES; i++) expect(svc.rename(`p${i}`, `n${i}`)).toBe(true);
    expect(svc.rename("moi", "x")).toBe(false);
    expect(svc.rename("p1", "sửa")).toBe(true);
  });
  it("hideOld: 0 = không ẩn; kẹp 1–720; từ chối số âm/NaN", () => {
    const { st, svc } = setup();
    expect(svc.hideOld(6)).toBe(true);
    expect(st.settings.sessions.hideOlderHours).toBe(6);
    svc.hideOld(99999);
    expect(st.settings.sessions.hideOlderHours).toBe(720);
    svc.hideOld(0.2);
    expect(st.settings.sessions.hideOlderHours).toBe(1);
    svc.hideOld(0);
    expect(st.settings.sessions.hideOlderHours).toBe(0);
    expect(svc.hideOld(-1)).toBe(false);
    expect(svc.hideOld(Number.NaN)).toBe(false);
  });
  it("setView: chỉ nhận boolean, không ghi khi không đổi", () => {
    const { st, svc } = setup();
    expect(svc.setView({ onlyNeedsMe: true })).toBe(true);
    expect(st.settings.sessions.onlyNeedsMe).toBe(true);
    const n = st.writes.length;
    svc.setView({ onlyNeedsMe: true });
    expect(st.writes).toHaveLength(n);
    expect(svc.setView({ onlyNeedsMe: "x" as never })).toBe(false);
    expect(svc.setView(null as never)).toBe(false);
  });
});

describe("dọn ghim/tên của phiên đã hết khỏi lịch sử", () => {
  it("chỉ dọn sau 10 phút vắng liên tục; còn trong lịch sử thì giữ", () => {
    const { st, svc } = setup({ sessions: [sess({ id: "live" })] });
    svc.pin("live", true); svc.pin("gone", true); svc.rename("gone", "cũ"); svc.rename("live", "mới");
    svc.tick();
    expect(st.settings.sessions.pinned).toEqual(["live", "gone"]);
    st.now += GC_GRACE_MS - 1000; svc.tick();
    expect(st.settings.sessions.pinned).toContain("gone");
    st.now += 2000; svc.tick();
    expect(st.settings.sessions.pinned).toEqual(["live"]);
    expect(st.settings.sessions.aliases).toEqual({ live: "mới" });
  });
  it("phiên quay lại trước hạn thì không bị dọn (app mới mở, kho chưa nạp xong)", () => {
    const { st, svc } = setup({ sessions: [] });
    svc.pin("a", true);
    st.now += GC_GRACE_MS - 1000; svc.tick();
    st.sessions = [sess({ id: "a" })];
    st.now += 1000; svc.tick();
    st.sessions = [];
    st.now += GC_GRACE_MS - 1000; svc.tick();
    expect(st.settings.sessions.pinned).toEqual(["a"]);
  });
  it("không ghi cài đặt khi không có gì để dọn", () => {
    const { st, svc } = setup();
    svc.tick(); svc.tick();
    expect(st.writes).toEqual([]);
  });
});
