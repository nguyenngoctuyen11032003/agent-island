// Phát lại chuỗi hook của Claude Code và Codex qua đúng đường thật (phong bì → kho phiên → hàng đợi quyền → bảng), gồm các tình huống xấu.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadFixture } from "../roster/replay";
import { hook, World } from "./world";

let dir = "", w: World;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "world-")); w = new World(join(dir, "s.json")); });
afterEach(() => { const p = w.problems; w.dispose(); rmSync(dir, { recursive: true, force: true }); expect(p.slice(0, 5)).toEqual([]); });
const st = (id = "a") => w.store.get(id)?.state;
const row = (id = "a") => w.board().items.find((i) => i.sessionId === id);
const H = (id: string, name: string, x: Record<string, unknown> = {}, env = {}) => w.send(hook(id, name, w.now, x, { claudePid: 100, ...env }));
const start = (id = "a", pid = 100) => { w.alive.add(pid); H(id, "SessionStart", { source: "startup" }, { claudePid: pid }); w.pass(500); H(id, "UserPromptSubmit", { prompt: "làm việc" }, { claudePid: pid }); w.pass(500); };
const bash = (id: string, use: string, x = {}) => H(id, "PreToolUse", { tool_name: "Bash", tool_use_id: use, tool_input: { command: "npm test" }, ...x });

describe("bản ghi hook thật của Claude Code", () => {
  for (const f of ["claude-2-subagents-permission.json", "claude-4-subagents-background.json", "claude-8-subagents-background.json"]) {
    const play = (order: (r: ReturnType<typeof loadFixture>) => ReturnType<typeof loadFixture>) => {
      const base = w.now; let at = 0;
      for (const r of order(loadFixture(f))) { if (r.dt > at) { w.pass(r.dt - at); at = r.dt; } w.send({ v: 1, ts: base + r.dt, env: { entrypoint: "sdk-cli" }, payload: r.payload }); }
      const s = w.store.all()[0]!;
      return { state: s.state, open: s.subagents.filter((x) => x.endedAt === undefined).length, tools: s.stats.toolCalls };
    };
    it(`${f}: nguyên bản, lặp đôi mọi sự kiện, đảo cặp liền kề → cùng một kết cục`, () => {
      const plain = play((r) => r);
      expect(plain.open).toBe(0);
      expect(["done", "ended"]).toContain(plain.state);
      const reset = () => { w.problems.length || w.dispose(); w = new World(join(dir, `x${Math.random()}.json`)); };
      reset(); expect(play((r) => r.flatMap((x) => [x, x]))).toEqual(plain);
      reset(); const swapped = play((r) => { const a = r.slice(); for (let i = 1; i + 1 < a.length; i += 2) if (a[i + 1]!.dt - a[i]!.dt < 400) [a[i], a[i + 1]] = [a[i + 1]!, a[i]!]; return a; });
      expect(swapped).toEqual(plain);
    });
  }
});

describe("mất sự kiện", () => {
  it("mất Stop: transcript cho biết lượt đã xong → 'xong' trong một lượt quét sau thời gian chờ", () => {
    start(); bash("a", "1"); w.pass(2000); H("a", "PostToolUse", { tool_name: "Bash", tool_use_id: "1" });
    w.pass(3000); w.transcripts.set("a", { tokens: 1, turnEndAt: w.now, turnEndText: "Xong." });
    for (let i = 0; i < 4; i++) { w.pass(20_000); w.sweep(); }
    expect(st()).toBe("done");
  });
  it("mất SessionEnd (đóng cửa sổ): PID không còn → kết thúc; phiên khác cùng thư mục không bị ảnh hưởng", () => {
    start("a", 100); start("b", 200);
    w.alive.delete(100); w.pass(20_000); w.sweep();
    expect([st("a"), st("b")]).toEqual(["ended", "running"]);
    expect(w.board().counts).toMatchObject({ running: 1, needs: 0 });
  });
  it("mất PostToolUse của lệnh đã duyệt: lệnh kế tiếp vẫn gỡ 'cần bạn'", () => {
    start(); bash("a", "1"); const id = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "npm test" } }));
    w.responses.get(id)!.close(); w.pass(5000); bash("a", "2");
    expect(st()).toBe("running");
  });
});

describe("resume, compact, clear", () => {
  it("compact giữa lượt không đổi trạng thái, không đặt lại thời gian đã chạy", () => {
    start(); const t = w.store.get("a")!.turnStartedAt; w.pass(60_000);
    H("a", "SessionStart", { source: "compact" });
    expect(st()).toBe("running"); expect(w.store.get("a")!.turnStartedAt).toBe(t);
  });
  it("clear: phiên cũ kết thúc, phiên mới id khác cùng tiến trình; quét PID không giết phiên mới", () => {
    start(); H("a", "Stop"); w.pass(100); H("a", "SessionEnd", { reason: "clear" }); w.pass(50); H("b", "SessionStart", { source: "clear" });
    w.pass(20_000); w.sweep();
    expect([st("a"), st("b")]).toEqual(["ended", "idle"]);
  });
  it("resume bằng tiến trình khác, SessionEnd của tiến trình cũ tới muộn", () => {
    start("a", 100); H("a", "Stop"); w.pass(1000);
    const old = hook("a", "SessionEnd", w.now, {}, { claudePid: 100 });
    w.pass(300); w.alive.add(300); H("a", "SessionStart", { source: "resume" }, { claudePid: 300 });
    w.pass(300); w.send(old); w.alive.delete(100); w.pass(20_000); w.sweep();
    expect(st()).not.toBe("ended");
  });
  it("PID được hệ điều hành cấp lại cho phiên khác: hai phiên không lẫn trạng thái", () => {
    start("a", 100); H("a", "Stop"); H("a", "SessionEnd"); w.pass(5000);
    start("b", 100); w.pass(20_000); w.sweep();
    expect([st("a"), st("b")]).toEqual(["ended", "running"]);
  });
});

describe("quyền trong subagent, subagent lồng và chạy nền", () => {
  it("hai subagent cùng xin quyền: hai thẻ, trả lời từng cái đúng phiên hook, hết cả hai mới hết 'cần bạn'", () => {
    start(); bash("a", "T1", { tool_name: "Agent" }); H("a", "SubagentStart", { agent_id: "x" }); H("a", "SubagentStart", { agent_id: "y" });
    const one = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "ls" }, agent_id: "x" })); w.pass(200);
    const two = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Write", tool_input: { file_path: "C:\\work\\demo\\a.txt", content: "x" }, agent_id: "y" }));
    expect(w.broker.list().map((p) => p.agentId)).toEqual(["x", "y"]);
    w.broker.decide(two, "allow"); w.check();
    expect(JSON.stringify(w.responses.get(two)!.body)).toContain("allow"); expect(w.responses.get(one)!.body).toBe("");
    expect(w.store.get("a")).toMatchObject({ state: "waiting", waitingAgentId: "x" });
    w.broker.decide(one, "deny"); w.check();
    expect(w.responses.get(one)!.body).toContain("deny");
    expect(st()).toBe("running");
  });
  it("agent chính đã xong, subagent nền xin quyền rồi được trả lời: về 'xong', không kẹt 'đang chạy'", () => {
    start(); H("a", "SubagentStart", { agent_id: "x" }); H("a", "Stop", { last_assistant_message: "Đã giao việc." }); w.pass(1000);
    const id = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "ls" }, agent_id: "x" }));
    expect(row()!.status).toBe("needs");
    w.broker.decide(id, "allow"); w.pass(1000); H("a", "PostToolUse", { tool_name: "Bash", tool_use_id: "q", agent_id: "x" }); H("a", "SubagentStop", { agent_id: "x" });
    expect(st()).toBe("done");
  });
});

describe("đồng hồ, máy ngủ, mở lại app", () => {
  it("lùi 1 giờ rồi tới 2 giờ giữa lượt: thời gian đã chạy không tụt, Stop vẫn được nhận", () => {
    start(); w.pass(30_000); w.sweep(); w.shiftWall(-3_600_000); w.pass(20_000); w.sweep(); w.shiftWall(7_200_000); w.pass(20_000); w.sweep();
    expect(st()).toBe("running"); H("a", "Stop"); expect(st()).toBe("done");
  });
  it("giờ máy nhảy tới 1 giờ khi đang chờ duyệt: trả lời ở terminal vẫn hết 'cần bạn' ngay, không bị coi là hết giờ", () => {
    start(); bash("a", "1"); const id = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "npm test" } }));
    w.pass(5000); w.shiftWall(3_600_000); w.sweep(); w.responses.get(id)!.close();
    expect(st()).toBe("running");
  });
  it("ngủ 9 tiếng khi đang chờ duyệt: dậy vẫn 'cần bạn' đúng một thẻ hoặc trả về terminal, không bao giờ tự cho phép", () => {
    start(); const id = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "npm publish" } }));
    w.pass(9 * 3_600_000); w.sweep();
    expect(w.responses.get(id)!.body).not.toContain("allow");
    expect(st()).toBe("waiting");
  });
  it("tắt app khi có yêu cầu quyền: trả về terminal; mở lại vẫn 'cần bạn'; trả lời ở terminal thì hết", () => {
    start(); bash("a", "1"); const id = w.ask(hook("a", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "npm test" } }));
    w.broker.releaseAll(); expect(w.responses.get(id)!.body).toBe("{}");
    w.restart(60_000);
    expect(st()).toBe("waiting"); expect(w.broker.list()).toHaveLength(0);
    H("a", "PostToolUse", { tool_name: "Bash", tool_use_id: "1" });
    expect(st()).toBe("running");
  });
  it("app tắt lâu, spool bù sự kiện theo đúng thứ tự kể cả bản trùng", () => {
    start(); const t0 = w.now; w.restart(45 * 60_000);
    const late = [hook("a", "PreToolUse", t0 + 1000, { tool_name: "Bash", tool_use_id: "9" }), hook("a", "PostToolUse", t0 + 4000, { tool_name: "Bash", tool_use_id: "9" }), hook("a", "Stop", t0 + 6000)];
    for (const e of [...late, ...late]) w.send({ ...e, claudePid: 100 });
    expect(st()).toBe("done"); expect(w.store.get("a")!.stats.toolCalls).toBe(1);
  });
});

describe("Codex", () => {
  const C = (id: string, name: string, x = {}) => w.send(hook(id, name, w.now, x, { agent: "codex" }));
  it("một lượt đủ: chạy → xin quyền → từ chối → xong; không dùng ppid để kết luận kết thúc", () => {
    C("c", "SessionStart"); C("c", "UserPromptSubmit", { prompt: "sửa lỗi" }); w.pass(1000);
    const id = w.ask(hook("c", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "npm test" } }, { agent: "codex" }));
    expect(w.board().needsByReason.permission).toBe(1);
    w.broker.decide(id, "deny"); w.pass(20_000); w.sweep();
    expect(st("c")).toBe("running");
    C("c", "Stop"); expect(st("c")).toBe("done");
  });
  it("người dùng ngắt lượt (rollout ghi turn_aborted, không có hook Stop)", () => {
    C("c", "UserPromptSubmit", { prompt: "x" }); w.pass(5000); w.transcripts.set("c", { tokens: 0, interruptedAt: w.now }); w.pass(15_000); w.sweep();
    expect(st("c")).toBe("idle");
  });
});

describe("dữ liệu hỏng hoặc khổng lồ", () => {
  it("phong bì sai kiểu, thiếu trường, chuỗi 2 MB, ts vô nghĩa: không ném lỗi, không tạo trạng thái lạ", () => {
    start();
    const big = "x".repeat(2_000_000);
    for (const e of [null, 5, {}, { payload: null }, { payload: [] }, { payload: { hook_event_name: "Stop" } }, { payload: { hook_event_name: 5, session_id: {} } }, { agent: "../x", payload: { hook_event_name: "Stop", session_id: "a" } }]) expect(() => w.send(e as never)).not.toThrow();
    for (const ts of [NaN, -1, Infinity, "abc", 0, 9e15]) expect(() => w.send(hook("a", "PreToolUse", ts as number, { tool_name: big, tool_use_id: big, tool_input: { command: big } }))).not.toThrow();
    expect(JSON.stringify(w.store.get("a")).length).toBeLessThan(60_000);
    H("a", "Stop", { last_assistant_message: big }); expect(st()).toBe("done");
  });
});

describe("20 phiên cùng lúc", () => {
  it("cùng thư mục, xen kẽ: mỗi phiên đúng trạng thái của nó, số đếm khớp", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `p${i}`);
    ids.forEach((id, i) => start(id, 1000 + i));
    ids.forEach((id, i) => bash(id, `u${i}`, {}));
    const perms = ids.slice(0, 5).map((id) => w.ask(hook(id, "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: `echo ${id}` } })));
    ids.slice(5, 12).forEach((id) => { H(id, "PostToolUse", { tool_name: "Bash", tool_use_id: `u${ids.indexOf(id)}` }, { claudePid: 1000 + ids.indexOf(id) }); H(id, "Stop", {}, { claudePid: 1000 + ids.indexOf(id) }); });
    ids.slice(12, 15).forEach((id) => H(id, "SessionEnd", {}, { claudePid: 1000 + ids.indexOf(id) }));
    expect(w.board().counts).toMatchObject({ needs: 5, running: 5, done: 7 });
    w.broker.decide(perms[2]!, "allow"); w.check();
    expect(perms.map((p) => w.responses.get(p)!.body.includes("allow"))).toEqual([false, false, true, false, false]);
    expect(w.board().counts).toMatchObject({ needs: 4, running: 6, done: 7 });
  });
});
