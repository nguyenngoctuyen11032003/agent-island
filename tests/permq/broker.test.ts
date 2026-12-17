import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionBroker, PERMISSION_HOLD_MS, type ClosedReason, type DecidedBy } from "../../src/main/permissions";
import type { PermissionView } from "../../src/core/types";
import type { DecideOptions } from "../../src/core/permission-info";

/** Kết nối giả của hook: đếm số lần ghi để chứng minh "không ghi gì" khi quyết định muộn. */
function fakeRes() {
  const r = new EventEmitter() as EventEmitter & { status?: number; body?: string; writes: number; destroyed?: boolean; writeHead(c: number): void; end(b: string): void };
  r.writes = 0;
  r.writeHead = (c) => { r.status = c; r.writes++; };
  r.end = (b) => { r.body = b; r.writes++; };
  return r;
}
const bash = (command: string, extra: Record<string, unknown> = {}) => ({ tool_name: "Bash", tool_input: { command }, ...extra });
const SUGGEST = { permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }] }] };

interface Seen { decided: Array<{ view: PermissionView; result: string; opts: DecideOptions; by: DecidedBy }>; closed: Array<{ view: PermissionView; reason: ClosedReason }> }
function wire(b: PermissionBroker): Seen {
  const seen: Seen = { decided: [], closed: [] };
  b.onDecided = (view, result, opts, by) => { seen.decided.push({ view, result, opts, by }); };
  b.onClosed = (view, reason) => { seen.closed.push({ view, reason }); };
  return seen;
}

describe("hàng đợi: thứ tự và hạn", () => {
  it("list() trả theo thứ tự đến trước-trước, id tăng dần", () => {
    const b = new PermissionBroker();
    const ids = ["a", "b", "c", "d"].map((c) => b.add("s", bash(c), fakeRes() as never).id);
    expect(b.list().map((p) => p.id)).toEqual(ids);
    expect([...ids].sort((x, y) => x - y)).toEqual(ids);
    b.decide(ids[1]!, "deny");
    expect(b.list().map((p) => p.id)).toEqual([ids[0], ids[2], ids[3]]);
  });

  it("mỗi view có expiresAt = createdAt + 590 s (đúng hạn chờ của hook)", () => {
    const b = new PermissionBroker();
    const q = b.add("s", bash("npm test"), fakeRes() as never);
    expect(PERMISSION_HOLD_MS).toBe(590_000);
    expect(q.expiresAt).toBe(q.createdAt + 590_000);
    expect(b.list()[0]!.expiresAt).toBe(q.expiresAt);
  });

  it("add() chép agent, envLabel (meta) và dangerInfo vào view; agent mặc định theo nguồn", () => {
    const b = new PermissionBroker();
    const q = b.add("s", bash("ls"), fakeRes() as never, "claude", { agent: "claude", envLabel: "WSL: Ubuntu" });
    expect(q).toMatchObject({ agent: "claude", envLabel: "WSL: Ubuntu" });
    expect(b.add("s", bash("ls"), fakeRes() as never, "codex").agent).toBe("codex");
    expect(b.add("s", bash("ls"), fakeRes() as never, "claude", { envLabel: "x" }).envLabel).toBe("x");
  });
});

describe("decide: by, alwaysChoice, nhật ký", () => {
  it("onDecided nhận view, kết quả, opts và người quyết (mặc định island)", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const q = b.add("s", bash("npm test"), fakeRes() as never);
    expect(b.decide(q.id, "allow")).toBe(true);
    expect(seen.decided).toHaveLength(1);
    expect(seen.decided[0]).toMatchObject({ result: "allow", by: "island" });
    expect(seen.decided[0]!.view.id).toBe(q.id);
    expect(seen.closed).toHaveLength(0);
  });

  it("by: phone được ghi nhận; giá trị lạ về island", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const q1 = b.add("s", bash("a"), fakeRes() as never); b.decide(q1.id, "deny", { by: "phone" });
    const q2 = b.add("s", bash("b"), fakeRes() as never); b.decide(q2.id, "allow", { by: "hacker" as never });
    expect(seen.decided.map((d) => [d.result, d.by])).toEqual([["deny", "phone"], ["allow", "island"]]);
  });

  it("terminal cũng báo onDecided; releaseAll báo by=system", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const q = b.add("s", bash("a"), fakeRes() as never); b.decide(q.id, "terminal");
    b.add("s", bash("b"), fakeRes() as never); b.add("s", bash("c"), fakeRes() as never);
    b.releaseAll();
    expect(seen.decided.map((d) => [d.result, d.by])).toEqual([["terminal", "island"], ["terminal", "system"], ["terminal", "system"]]);
  });

  it("alwaysChoice hợp lệ (không nguy hiểm, có always): trả lời allow SẠCH (không updatedPermissions) và onDecided nhận alwaysChoice", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes();
    const q = b.add("s", bash("npm test", SUGGEST), res as never);
    expect(b.decide(q.id, "allow", { alwaysChoice: { scope: "command", expiry: "1h" } })).toBe(true);
    const out = JSON.parse(res.body!);
    expect(out.hookSpecificOutput.decision).toEqual({ behavior: "allow" });
    expect(seen.decided[0]!.opts.alwaysChoice).toEqual({ scope: "command", expiry: "1h" });
  });

  it.each([
    ["lệnh nguy hiểm", bash("rm -rf /tmp/x", SUGGEST)],
    ["công cụ không cho quy tắc (view.always vắng): AskUserQuestion", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Chọn?", options: [{ label: "A" }] }] } } as never],
  ])("alwaysChoice bị từ chối (false, không ghi gì, yêu cầu còn nguyên): %s", (_n, payload) => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes();
    const q = b.add("s", payload, res as never);
    expect(b.decide(q.id, "allow", { alwaysChoice: { scope: "command", expiry: "1h" } })).toBe(false);
    expect(res.writes).toBe(0);
    expect(b.list()).toHaveLength(1);
    expect(seen.decided).toHaveLength(0);
  });

  it.each([
    ["phạm vi lạ", { scope: "everything", expiry: "1h" }],
    ["hạn lạ", { scope: "command", expiry: "10y" }],
    ["thiếu trường", { scope: "command" }],
    ["không phải đối tượng", "forever"],
    ["null", null],
  ])("alwaysChoice sai hình dạng (%s) → false, không ghi gì", (_n, choice) => {
    const b = new PermissionBroker();
    const res = fakeRes();
    const q = b.add("s", bash("npm test", SUGGEST), res as never);
    expect(b.decide(q.id, "allow", { alwaysChoice: choice as never })).toBe(false);
    expect(res.writes).toBe(0);
    expect(b.list()).toHaveLength(1);
  });

  it("alwaysChoice đi kèm deny/terminal → false (chỉ có nghĩa với allow)", () => {
    const b = new PermissionBroker();
    const q = b.add("s", bash("npm test", SUGGEST), fakeRes() as never);
    expect(b.decide(q.id, "deny", { alwaysChoice: { scope: "command", expiry: "1h" } })).toBe(false);
    expect(b.decide(q.id, "terminal", { alwaysChoice: { scope: "command", expiry: "1h" } })).toBe(false);
    expect(b.list()).toHaveLength(1);
  });

  it("alwaysChoice đi kèm câu hỏi (picked) → false", () => {
    const b = new PermissionBroker();
    const q = b.add("s", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "A?", header: "h", multiSelect: false, options: [{ label: "x" }, { label: "y" }] }] }, ...SUGGEST }, fakeRes() as never);
    expect(b.decide(q.id, "allow", { picked: [[0]], alwaysChoice: { scope: "command", expiry: "1h" } })).toBe(false);
  });

  it("callback ném lỗi không làm hỏng quyết định", () => {
    const b = new PermissionBroker();
    b.onDecided = () => { throw new Error("nhật ký hỏng"); };
    b.onClosed = () => { throw new Error("nhật ký hỏng"); };
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    expect(b.decide(q.id, "allow")).toBe(true);
    const r2 = fakeRes(); b.add("s", bash("b"), r2 as never);
    expect(() => r2.emit("close")).not.toThrow();
    expect(b.list()).toHaveLength(0);
  });
});

describe("onClosed và quyết định muộn", () => {
  it("hook đóng kết nối khi island chưa quyết (đã trả lời ở terminal) → onClosed, thẻ biến mất, KHÔNG onDecided", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    res.emit("close");
    expect(b.list()).toHaveLength(0);
    expect(seen.closed).toHaveLength(1);
    expect(seen.closed[0]!.view.id).toBe(q.id);
    expect(seen.closed[0]!.reason).toBe("closed");
    expect(seen.decided).toHaveLength(0);
  });

  it("island quyết trước rồi close tới sau: không onClosed (đã có onDecided)", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    b.decide(q.id, "allow"); res.emit("close");
    expect(seen.closed).toHaveLength(0);
    expect(seen.decided).toHaveLength(1);
  });

  it("quyết định muộn (hook đã đóng, 'close' chưa phát): decide=false, KHÔNG ghi gì, onClosed đúng một lần, không onDecided", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const q = b.add("s", bash("a"), fakeRes() as never);
    // kết nối chết giữa chừng sau khi đã giữ
    const live = fakeRes(); const q2 = b.add("s", bash("b"), live as never);
    live.destroyed = true;
    expect(b.decide(q2.id, "allow")).toBe(false);
    expect(live.writes).toBe(0);
    expect(seen.decided).toHaveLength(0);
    expect(seen.closed.map((c) => c.view.id)).toEqual([q2.id]);
    live.emit("close"); // sự kiện close tới muộn: không báo lần hai
    expect(seen.closed).toHaveLength(1);
    expect(b.list().map((p) => p.id)).toEqual([q.id]);
  });

  it("quyết định lần hai cùng id: false, không ghi thêm, không onDecided thêm", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    expect(b.decide(q.id, "allow", { by: "phone" })).toBe(true);
    const writes = res.writes;
    expect(b.decide(q.id, "deny", { by: "island" })).toBe(false);
    expect(res.writes).toBe(writes);
    expect(seen.decided).toHaveLength(1);
    expect(seen.decided[0]!.by).toBe("phone");
  });
});

describe("hết giờ: trả về terminal, không bao giờ allow/deny", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  it("hook (theo hạn 590 s) đóng kết nối → onClosed lý do 'expired'", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); b.add("s", bash("a"), res as never);
    vi.advanceTimersByTime(PERMISSION_HOLD_MS - 500);
    res.emit("close");
    expect(seen.closed[0]!.reason).toBe("expired");
  });

  it("người dùng trả lời ở terminal sớm → lý do 'closed'", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); b.add("s", bash("a"), res as never);
    vi.advanceTimersByTime(30_000);
    res.emit("close");
    expect(seen.closed[0]!.reason).toBe("closed");
  });

  it("hook không đóng (Codex không giết hook): island tự trả '{}' (terminal) sau hạn + 5 s, dọn thẻ, onClosed 'expired'", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); b.add("s", bash("a"), res as never);
    vi.advanceTimersByTime(PERMISSION_HOLD_MS + 4_000);
    expect(b.list()).toHaveLength(1);
    vi.advanceTimersByTime(2_000);
    expect(b.list()).toHaveLength(0);
    expect(res.body).toBe("{}");
    expect(seen.closed).toHaveLength(1);
    expect(seen.closed[0]!.reason).toBe("expired");
    expect(seen.decided).toHaveLength(0);
  });

  it("đã quyết thì hẹn giờ bị hủy: không ghi thêm", () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    b.decide(q.id, "deny");
    const writes = res.writes;
    vi.advanceTimersByTime(PERMISSION_HOLD_MS * 2);
    expect(res.writes).toBe(writes);
    expect(seen.closed).toHaveLength(0);
  });

  it("tùy chọn holdMs rút ngắn hạn (dùng cho thử nghiệm); expiresAt theo đó", () => {
    const b = new PermissionBroker({ holdMs: 1000 });
    const res = fakeRes(); const q = b.add("s", bash("a"), res as never);
    expect(q.expiresAt).toBe(q.createdAt + 1000);
    vi.advanceTimersByTime(6_100);
    expect(res.body).toBe("{}");
  });
});

describe("decideBatch", () => {
  const setup = () => {
    const b = new PermissionBroker(); const seen = wire(b);
    const add = (payload: Record<string, unknown>) => { const res = fakeRes(); const q = b.add("s", payload, res as never); return { q, res }; };
    return { b, seen, add };
  };
  const question = { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "A?", header: "h", multiSelect: false, options: [{ label: "x" }, { label: "y" }] }] } };
  const plan = { tool_name: "ExitPlanMode", tool_input: { plan: "làm A rồi B" } };

  it("allow: chỉ duyệt yêu cầu không nguy hiểm, không câu hỏi, không bị cắt, không phải kế hoạch; còn lại nằm trong skipped", () => {
    const { b, seen, add } = setup();
    const ok1 = add(bash("npm test")), ok2 = add(bash("git status"));
    const danger = add(bash("rm -rf /tmp/x")), trunc = add(bash("echo " + "a".repeat(600) + " && echo tail"));
    const ask = add(question), pl = add(plan);
    const ids = [ok1, danger, ok2, trunc, ask, pl].map((x) => x.q.id);
    const r = b.decideBatch(ids, "allow", { by: "island" });
    expect(r.done).toEqual([ok1.q.id, ok2.q.id]);
    expect(r.skipped).toEqual([danger.q.id, trunc.q.id, ask.q.id, pl.q.id]);
    expect(ok1.res.body).toContain('"allow"'); expect(ok2.res.body).toContain('"allow"');
    for (const x of [danger, trunc, ask, pl]) expect(x.res.writes).toBe(0);
    expect(b.list().map((p) => p.id)).toEqual([danger.q.id, trunc.q.id, ask.q.id, pl.q.id]);
    expect(seen.decided.map((d) => d.by)).toEqual(["island", "island"]);
  });

  it("deny: được với mọi yêu cầu không có câu hỏi (kể cả nguy hiểm/bị cắt/kế hoạch); câu hỏi nằm trong skipped", () => {
    const { b, add } = setup();
    const danger = add(bash("rm -rf /tmp/x")), trunc = add(bash("echo " + "a".repeat(600) + " && echo tail")), pl = add(plan), ask = add(question), ok = add(bash("ls"));
    const r = b.decideBatch([danger, trunc, pl, ask, ok].map((x) => x.q.id), "deny", { by: "phone" });
    expect(r.done).toEqual([danger.q.id, trunc.q.id, pl.q.id, ok.q.id]);
    expect(r.skipped).toEqual([ask.q.id]);
    expect(JSON.parse(danger.res.body!).hookSpecificOutput.decision.behavior).toBe("deny");
  });

  it("id không tồn tại, trùng, không phải số nguyên → skipped (trùng chỉ tính một lần); thứ tự theo đầu vào", () => {
    const { b, add } = setup();
    const a = add(bash("a")), c = add(bash("c"));
    const r = b.decideBatch([c.q.id, 9999, a.q.id, c.q.id, 1.5, NaN, -1], "allow");
    expect(r.done).toEqual([c.q.id, a.q.id]);
    expect(r.skipped).toEqual([9999, 1.5, NaN, -1]);
  });

  it("quyết định lạ ('terminal', rác) → không làm gì, tất cả skipped", () => {
    const { b, add } = setup();
    const a = add(bash("a"));
    expect(b.decideBatch([a.q.id], "terminal" as never)).toEqual({ done: [], skipped: [a.q.id] });
    expect(b.decideBatch([a.q.id], "yes" as never)).toEqual({ done: [], skipped: [a.q.id] });
    expect(a.res.writes).toBe(0);
  });

  it("hook đã đóng giữa chừng → skipped, không ghi", () => {
    const { b, add } = setup();
    const a = add(bash("a")), c = add(bash("c"));
    a.res.destroyed = true;
    const r = b.decideBatch([a.q.id, c.q.id], "allow");
    expect(r).toEqual({ done: [c.q.id], skipped: [a.q.id] });
    expect(a.res.writes).toBe(0);
  });

  it("không bao giờ ghi 'luôn cho phép': allow hàng loạt trả allow sạch dù yêu cầu có đề xuất", () => {
    const { b, seen, add } = setup();
    const a = add(bash("npm test", SUGGEST));
    b.decideBatch([a.q.id], "allow");
    expect(JSON.parse(a.res.body!).hookSpecificOutput.decision).toEqual({ behavior: "allow" });
    expect(seen.decided[0]!.opts.alwaysChoice).toBeUndefined();
  });

  it("đầu vào không phải mảng → rỗng", () => {
    const { b } = setup();
    expect(b.decideBatch(null as never, "allow")).toEqual({ done: [], skipped: [] });
  });
});
