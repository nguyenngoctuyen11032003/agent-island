import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { normalizeHook, type HookEnvelope } from "../../src/adapters/hooks";
import { reduce } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";
import { PermissionBroker } from "../../src/main/permissions";
import { stalePerms } from "../../src/core/notify-class";

const env = (payload: Record<string, unknown>, ts = 1000): HookEnvelope => ({ v: 1, ts, payload: { session_id: "s1", cwd: "D:/proj/demo", ...payload } });
const ev = (payload: Record<string, unknown>, ts = 1000) => normalizeHook(env(payload, ts))!;
const run = (events: AgentEvent[]): Session => events.reduce<Session | undefined>((s, e) => reduce(s, e), undefined)!;

describe("hook Stop → followUp (chỉ tin nhắn cuối của agent chính đang hỏi/đề nghị)", () => {
  it("tin cuối có câu hỏi → followUp kèm câu trích ngắn", () => {
    const e = ev({ hook_event_name: "Stop", last_assistant_message: "Đã sửa xong. Bạn có muốn tôi chạy thêm test không?" });
    expect(e.type).toBe("turn_stop");
    expect(e.followUp?.excerpt).toContain("chạy thêm test");
  });
  it("tin cuối không hỏi → không có followUp", () => {
    expect(ev({ hook_event_name: "Stop", last_assistant_message: "Đã sửa xong, 24 test pass." }).followUp).toBeUndefined();
  });
  it("không có last_assistant_message (không đọc được) → chưa biết, không báo", () => {
    expect(ev({ hook_event_name: "Stop" }).followUp).toBeUndefined();
  });
  it("Stop mang agent_id (của subagent) không phải lượt của agent chính → không followUp", () => {
    expect(ev({ hook_event_name: "Stop", agent_id: "a1", last_assistant_message: "Bạn có muốn tiếp tục không?" }).followUp).toBeUndefined();
  });
  it("StopFailure không bao giờ là followUp (đi đường lỗi riêng)", () => {
    expect(ev({ hook_event_name: "StopFailure", reason: "rate limit" }).followUp).toBeUndefined();
  });
  it("prompt là <task-notification> của tác vụ nền được đánh dấu synthetic; prompt người dùng thì không", () => {
    expect(ev({ hook_event_name: "UserPromptSubmit", prompt: "<task-notification>done</task-notification>" }).synthetic).toBe(true);
    expect(ev({ hook_event_name: "UserPromptSubmit", prompt: "<system-reminder>x</system-reminder>\n<task-notification>done" }).synthetic).toBe(true);
    expect(ev({ hook_event_name: "UserPromptSubmit", prompt: "sửa lỗi đăng nhập" }).synthetic).toBeUndefined();
  });
  it("không giữ cả tin nhắn: followUp chỉ chứa câu trích ≤ 140 ký tự", () => {
    const long = `${"Nội dung rất dài. ".repeat(200)}Bạn có muốn tôi tiếp tục không?`;
    const e = ev({ hook_event_name: "Stop", last_assistant_message: long });
    expect(JSON.stringify(e).length).toBeLessThan(1500);
    expect(e.followUp!.excerpt.length).toBeLessThanOrEqual(140);
  });
});

describe("reducer: Session.followUp theo vòng đời", () => {
  const prompt = (ts: number) => ev({ hook_event_name: "UserPromptSubmit", prompt: "làm việc" }, ts);
  const stop = (ts: number, msg: string) => ev({ hook_event_name: "Stop", last_assistant_message: msg }, ts);
  it("Stop hỏi → state done + followUp; người dùng gõ prompt mới → xóa", () => {
    const a = run([prompt(1000), stop(2000, "Bạn có muốn tôi commit không?")]);
    expect(a.state).toBe("done");
    expect(a.followUp).toMatchObject({ at: 2000, kind: "question" });
    const b = reduce(a, prompt(3000));
    expect(b.followUp).toBeUndefined();
    expect(b.state).toBe("running");
  });
  it("agent chính làm tiếp (PreToolUse không agent_id) → xóa; subagent nền chạy công cụ thì KHÔNG xóa", () => {
    const a = run([prompt(1000), stop(2000, "Shall I proceed?")]);
    const sub = reduce(a, ev({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "a.ts" }, agent_id: "sub1" }, 2500));
    expect(sub.followUp).toBeDefined();
    const main = reduce(a, ev({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "a.ts" } }, 2600));
    expect(main.followUp).toBeUndefined();
  });
  it("Stop không hỏi ở lượt sau xóa câu hỏi của lượt trước; ngắt/kết thúc phiên cũng xóa", () => {
    const a = run([prompt(1000), stop(2000, "Bạn muốn tôi tiếp tục chứ?")]);
    const b = reduce(reduce(a, prompt(3000)), stop(4000, "Xong rồi."));
    expect(b.followUp).toBeUndefined();
    expect(reduce(a, ev({ hook_event_name: "Interrupt" }, 2500)).followUp).toBeUndefined();
    expect(reduce(a, ev({ hook_event_name: "SessionEnd" }, 2500)).followUp).toBeUndefined();
  });
  it("lượt lỗi (StopFailure) không mang followUp nhưng có failure", () => {
    const a = run([prompt(1000), ev({ hook_event_name: "StopFailure", reason: "overloaded" }, 2000)]);
    expect(a.followUp).toBeUndefined();
    expect(a.failure).toBeDefined();
  });
  it("idle_prompt sau Stop-hỏi: không đổi trạng thái, không xóa/không thêm câu hỏi (không báo trùng)", () => {
    const a = run([prompt(1000), stop(2000, "Do you want me to run the tests?")]);
    const b = reduce(a, ev({ hook_event_name: "Notification", notification_type: "idle_prompt", message: "Claude is waiting for your input" }, 62_000));
    expect(b.state).toBe("done");
    expect(b.followUp).toEqual(a.followUp);
  });
  it("SubagentStart/SubagentStop không đổi followUp của agent chính", () => {
    const a = run([prompt(1000), stop(2000, "Shall I continue?")]);
    const b = reduce(reduce(a, ev({ hook_event_name: "SubagentStart", agent_id: "x", agent_type: "Explore" }, 2100)), ev({ hook_event_name: "SubagentStop", agent_id: "x", agent_type: "Explore" }, 2200));
    expect(b.followUp).toEqual(a.followUp);
    expect(b.state).toBe("done");
  });
});

function fakeRes() {
  const r = new EventEmitter() as EventEmitter & { body?: string; destroyed?: boolean; writableEnded?: boolean; writeHead(c: number): void; end(b: string): void };
  r.writeHead = () => {};
  r.end = (b) => { r.body = b; r.writableEnded = true; };
  return r;
}
const bash = (command: string, extra: Record<string, unknown> = {}) => ({ tool_name: "Bash", tool_input: { command }, ...extra });

describe("broker.release: gỡ thẻ đã được trả lời ở terminal, không bao giờ tự duyệt", () => {
  it("trả {} cho hook (terminal tự hỏi), gỡ khỏi hàng đợi, ghi nhận 'closed'", () => {
    const b = new PermissionBroker();
    const closed: string[] = [];
    b.onClosed = (_v, reason) => { closed.push(reason); };
    let decided = 0; b.onDecided = () => { decided++; };
    const res = fakeRes();
    const q = b.add("s1", bash("npm test"), res as never);
    expect(b.release(q.id)).toBe(true);
    expect(res.body).toBe("{}");
    expect(b.list()).toHaveLength(0);
    expect(closed).toEqual(["closed"]);
    expect(decided).toBe(0);
    expect(b.release(q.id)).toBe(false); // lần hai: đã gỡ
  });
  it("chuỗi thật: 3 quyền subagent + 1 quyền agent chính; PostToolUse của đúng lệnh gỡ đúng một thẻ, lời nhắc mới gỡ phần còn lại", () => {
    const b = new PermissionBroker();
    const r1 = fakeRes(), r2 = fakeRes(), r3 = fakeRes(), r4 = fakeRes();
    b.add("s1", bash("npm test", { agent_id: "a1", agent_type: "general-purpose" }), r1 as never);
    b.add("s1", bash("npm run lint", { agent_id: "a1", agent_type: "general-purpose" }), r2 as never);
    b.add("s1", bash("git status", { agent_id: "a2", agent_type: "Explore" }), r3 as never);
    b.add("s1", bash("npm run build"), r4 as never);
    const pend = () => b.list().map((p) => ({ id: p.id, sessionId: p.sessionId, tool: p.tool, target: p.target, createdAt: p.createdAt, ...(p.agentId ? { agentId: p.agentId } : {}) }));
    expect(b.list().filter((p) => p.agentId)).toHaveLength(3);
    // PostToolUse(Bash "npm run lint") của subagent a1: chỉ thẻ đó đã qua.
    for (const id of stalePerms("tool_end", { sessionId: "s1", agentId: "a1", toolName: "Bash", toolSummary: "npm run lint" }, pend())) b.release(id);
    expect(b.list().map((p) => p.target)).toEqual(["npm test", "git status", "npm run build"]);
    expect(r2.body).toBe("{}");
    expect(r1.body).toBeUndefined();
    // Stop của agent chính: chỉ thẻ của agent chính; thẻ subagent nền còn nguyên.
    for (const id of stalePerms("turn_stop", { sessionId: "s1" }, pend())) b.release(id);
    expect(b.list().map((p) => p.target)).toEqual(["npm test", "git status"]);
    // Người dùng nhắn lời mới: mọi thẻ còn lại của phiên đã qua.
    for (const id of stalePerms("prompt", { sessionId: "s1" }, pend())) b.release(id);
    expect(b.list()).toHaveLength(0);
    for (const r of [r1, r2, r3, r4]) expect(r.body).toBe("{}"); // KHÔNG bao giờ có allow/deny
  });
  it("hook đóng kết nối trước (hủy khi trả lời ở terminal) → thẻ tự gỡ qua 'close' (đường chính, không cần đoán)", () => {
    const b = new PermissionBroker();
    const closed: string[] = []; b.onClosed = (_v, r) => { closed.push(r); };
    const res = fakeRes();
    b.add("s1", bash("npm test"), res as never);
    res.emit("close");
    expect(b.list()).toHaveLength(0);
    expect(closed).toEqual(["closed"]);
  });
});
