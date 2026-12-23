import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CWD, FakeCodexServer, L, noCu, rig } from "./helpers";

/** Chen yêu cầu vào việc đang chạy ("vẽ thêm con gà"), nối tiếp, nhớ việc trước, lùi về codex exec. */
type Res = { convId: string; ok: boolean; text: string };
const setup = (over: Parameters<typeof rig>[0] = {}) => {
  const results: Res[] = [];
  const r = rig({ ...over, settings: { enabled: false, ...over.settings }, deps: { ...(over.deps ?? {}), chatResult: (x) => { results.push(x); } } });
  return { ...r, results };
};
let token = "t";
const cu = () => noCu({ available: () => true, active: () => true, mcp: () => ({ claudeArgs: ["--mcp-config", '{"mcpServers":{"agent-island-cu":{}}}', "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: [], env: { AGENT_ISLAND_CU_TOKEN: token } }) });
const work = { task: "vẽ con mèo", cwd: CWD, chat: true, level: "full", convId: "c1", provider: "claude" } as const;
const computer = { task: "mở Paint vẽ con mèo", cwd: CWD, cu: true, computer: true, convId: "c1", provider: "claude" } as const;
const user = (content: string) => ({ type: "user", message: { role: "user", content } });
const tick = () => vi.advanceTimersByTimeAsync(5);

beforeEach(() => { vi.useFakeTimers(); token = "t"; });
afterEach(() => { vi.useRealTimers(); });

for (const [name, inp] of [["work", work], ["computer", computer]] as const) describe(`chen lệnh khi đang làm — ${name}`, () => {
  it("vào đúng tiến trình đang chạy, không dừng, không xếp hàng, không mở CLI mới; một báo cáo chung", async () => {
    const r = setup({ cu: cu() });
    await r.svc.start(inp);
    const p = r.procs[0]!;
    p.out(L.replay(inp.task)); p.out(L.tool("1", "Bash", { command: "echo" }));
    expect(r.svc.steer("vẽ thêm con gà", "c1")).toEqual({ ok: true });
    expect(p.written.at(-1)).toEqual(user("vẽ thêm con gà"));
    expect(p.killed).toBe(0);
    expect(r.spawned).toHaveLength(1);
    expect(r.svc.activeTask()).toMatchObject({ convId: "c1", kind: name, provider: "claude", state: "running", task: inp.task, steers: ["vẽ thêm con gà"], queued: 0, steps: 1 });
    p.out(L.replay("vẽ thêm con gà")); p.out(L.end("đã vẽ mèo và gà"));
    expect(r.results.map((x) => x.text)).toEqual(["đã vẽ mèo và gà"]);
  });
  it("trợ lý giao lại bằng khối hành động cùng cuộc trò chuyện ⇒ cũng chen vào, không xếp hàng", async () => {
    const r = setup({ cu: cu() });
    await r.svc.start(inp);
    expect(await r.svc.start({ ...inp, provider: "auto", task: "vẽ thêm con gà" })).toMatchObject({ ok: true, steered: true });
    expect(r.procs[0]!.written.at(-1)).toEqual(user("vẽ thêm con gà"));
    expect(r.spawned).toHaveLength(1);
  });
  it("xong rồi nói tiếp ⇒ cùng phiên (còn nhớ)", async () => {
    const r = setup({ cu: cu() });
    await r.svc.start(inp);
    r.procs[0]!.out(L.end("xong"));
    expect(r.svc.activeTask()).toMatchObject({ state: "followup", lastText: "xong" });
    expect(r.svc.stopTask("c1")).toBe(false);
    expect((await r.svc.start({ ...inp, task: "tô màu vàng" })).ok).toBe(true);
    expect(r.spawned).toHaveLength(1);
    expect(r.svc.activeTask()).toMatchObject({ state: "running", task: "tô màu vàng", steers: [] });
  });
});

describe("nói/gõ thêm khi phiên điều khiển máy đang tạm dừng vì người dùng chạm máy", () => {
  it("lời của chính người dùng = làm tiếp (không phải bấm thêm Tiếp tục); trợ lý tự giao lại việc thì KHÔNG được mở lại phiên", async () => {
    let resumed = 0; const r = setup({ cu: { ...cu(), resume: () => { resumed++; return true; } } });
    await r.svc.start(computer); r.procs[0]!.out(L.replay(computer.task));
    expect(await r.svc.start({ ...computer, provider: "auto", task: "vẽ thêm con gà" })).toMatchObject({ steered: true }); expect(resumed).toBe(0);
    expect(r.svc.steer("đổi sang màu xanh", "c1")).toEqual({ ok: true }); expect(resumed).toBe(1);
    expect(r.svc.steer("", "c1").ok).toBe(false); expect(r.svc.steer("x", "c2").ok).toBe(false); expect(resumed).toBe(1); // không chen được thì cũng không làm tiếp
    // Từ chat, mô hình tự chọn "thêm vào việc đang chạy": một CÂU HỎI của người dùng không phải là đồng ý cho làm tiếp, thẻ Tiếp tục vẫn chờ. Gõ thẳng vào việc (không convId) thì có.
    expect(r.svc.steer("thời tiết Hà Nội thế nào?", "c1")).toEqual({ ok: true }); expect(resumed).toBe(1);
    expect(r.svc.steer("màu đó tên là gì?")).toEqual({ ok: true }); expect(resumed).toBe(2);
    // Lời bảo khoan/đợi/dừng không bao giờ là đồng ý làm tiếp, dù gõ ở đâu.
    for (const t of ["khoan đã", "đợi mình chút", "dừng lại đã", "Từ từ, để tôi xem", "wait a moment", "hold on"]) { r.svc.steer(t, "c1"); r.svc.steer(t); expect(resumed, t).toBe(2); }
    r.svc.steer("vẽ thêm cái đồng hồ chờ", "c1"); r.svc.steer("tô màu vàng", "c1"); expect(resumed).toBe(3);
  });
});

describe("chen lệnh — trường hợp biên", () => {
  it("chen sát lúc xong: chờ lượt kế rồi báo gộp một lần", async () => {
    const r = setup();
    await r.svc.start(work);
    const p = r.procs[0]!;
    p.out(L.replay("a")); r.svc.steer("thêm gà", "c1"); p.out(L.end("xong mèo"));
    expect(r.results).toEqual([]);
    expect(r.svc.activeTask()?.state).toBe("running");
    p.out(L.replay("thêm gà")); p.out(L.end("xong gà"));
    expect(r.results.map((x) => x.text)).toEqual(["xong mèo\n\nxong gà"]);
  });
  it("cuộc trò chuyện khác, câu trống, không có việc ⇒ không chen", async () => {
    const r = setup();
    expect(r.svc.steer("x", "c1")).toMatchObject({ ok: false, code: "not-running" });
    await r.svc.start(work);
    expect(r.svc.steer("x", "c2")).toMatchObject({ ok: false, code: "not-running" });
    expect(r.svc.steer("  ", "c1")).toMatchObject({ ok: false, code: "empty-task" });
    expect(r.procs[0]!.written).toHaveLength(1);
  });
  it("chen thêm ⇒ hạn thời gian tính lại; quá hạn vẫn dừng thật", async () => {
    const r = setup({ settings: { maxMinutes: 10 } });
    await r.svc.start(work);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    r.svc.steer("thêm", "c1");
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(r.procs[0]!.killed).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(r.procs[0]!.killed).toBeGreaterThan(0);
    expect(r.results[0]?.ok).toBe(false);
  });
  it("dừng việc của c1 không vứt việc đang xếp hàng của c2; phiên mới của c1 biết việc trước", async () => {
    const r = setup();
    await r.svc.start(work);
    r.svc.steer("thêm gà", "c1");
    await r.svc.start({ ...work, convId: "c2", task: "việc c2" });
    expect(r.svc.activeTask()?.queued).toBe(1);
    expect(r.svc.stopTask("c1")).toBe(true);
    await tick();
    expect(JSON.stringify(r.procs[1]!.written)).toContain("việc c2");
    expect(JSON.stringify(r.procs[1]!.written)).not.toContain("con mèo");
    r.procs[1]!.out(L.end("xong c2"));
    await r.svc.start({ ...work, task: "làm tiếp" });
    const first = JSON.stringify(r.procs[2]!.written[0]);
    for (const s of ["vẽ con mèo", "thêm gà", "làm tiếp", "previous_task"]) expect(first).toContain(s);
  });
  it("phiên điều khiển máy đã đổi khóa ⇒ mở phiên mới (kèm bối cảnh), không dùng tiến trình giữ khóa cũ", async () => {
    const r = setup({ cu: cu() });
    await r.svc.start(computer);
    r.procs[0]!.out(L.end("xong"));
    token = "t2";
    await r.svc.start({ ...computer, task: "vẽ thêm" });
    expect(r.spawned).toHaveLength(2);
    expect(r.spawned[1]!.env?.AGENT_ISLAND_CU_TOKEN).toBe("t2");
    expect(JSON.stringify(r.procs[1]!.written[0])).toContain("previous_task");
  });
  it("chi phí Claude là số cộng dồn của tiến trình ⇒ không cộng hai lần", async () => {
    const r = setup();
    await r.svc.start(work);
    r.procs[0]!.out(L.end("1", { total_cost_usd: 0.31 }));
    r.svc.steer("nữa", "c1");
    r.procs[0]!.out(L.end("2", { total_cost_usd: 0.32 }));
    expect(r.svc.view()?.usage.costUsd).toBeCloseTo(0.32);
  });
});

describe("Codex app-server trong dịch vụ", () => {
  const go = { ...work, provider: "codex" } as const;
  it("chen giữa lượt + nối tiếp trong cùng thread; dừng ⇒ ngắt lượt rồi mới giết", async () => {
    const r = setup();
    await r.svc.start(go);
    const s = new FakeCodexServer(r.procs[0]!).pump();
    expect(r.svc.steer("vẽ thêm con gà", "c1")).toEqual({ ok: true }); s.pump();
    expect(s.calls("turn/steer")).toHaveLength(1);
    s.say("mèo và gà"); s.end();
    expect(r.results.map((x) => x.text)).toEqual(["mèo và gà"]);
    await r.svc.start({ ...go, task: "tô màu" }); s.pump();
    expect(s.calls("turn/start")).toHaveLength(2);
    expect(r.spawned).toHaveLength(1);
    expect(r.svc.stopTask("c1")).toBe(true);
    expect(s.calls("turn/interrupt")).toHaveLength(1);
    expect(r.procs[0]!.killed).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(r.procs[0]!.killed).toBe(1);
  });
  it("lệnh nguy hiểm bọc trong powershell ⇒ hỏi người dùng dù mức full; lệnh thường tự chạy", async () => {
    const r = setup();
    await r.svc.start(go);
    const s = new FakeCodexServer(r.procs[0]!).pump();
    const req = (id: number, cmd: string) => r.procs[0]!.out({ id, method: "item/commandExecution/requestApproval", params: { threadId: "t1", itemId: `i${id}`, command: `"C:\\W\\powershell.exe" -Command '${cmd}'` } });
    req(1, "npm test"); await tick();
    expect(s.sent.at(-1)).toEqual({ id: 1, result: { decision: "accept" } });
    req(2, "Remove-Item -Recurse -Force C:\\Users\\me\\Documents"); await tick();
    expect(r.svc.activeTask()?.state).toBe("waiting");
    const perm = r.svc.view()!.items.find((i) => i.k === "perm" && i.state === "pending") as { permId: number; danger: boolean };
    expect(perm.danger).toBe(true);
    r.svc.decide(perm.permId, "deny", {}); await tick();
    expect(s.sent.at(-1)).toEqual({ id: 2, result: { decision: "decline" } });
  });
  it("app-server hỏng hoặc treo ⇒ lùi về codex exec, giữ cả yêu cầu chen; việc sau dùng thẳng exec", async () => {
    for (const how of ["lỗi", "treo"]) {
      const r = setup();
      await r.svc.start(go);
      r.svc.steer("vẽ thêm con gà", "c1");
      if (how === "lỗi") new FakeCodexServer(r.procs[0]!, { failAt: "initialize" }).pump(); else await vi.advanceTimersByTimeAsync(41_000);
      await tick();
      expect(r.procs[0]!.killed, how).toBeGreaterThan(0);
      expect(r.spawned[1]!.args[0], how).toBe("exec");
      expect(r.procs[1]!.text).toContain("vẽ con mèo");
      expect(r.procs[1]!.text).toContain("vẽ thêm con gà");
      expect(r.svc.steer("nữa", "c1")).toMatchObject({ ok: false, code: "no-steer" });
      expect(r.results).toEqual([]);
      r.procs[1]!.out({ type: "item.completed", item: { id: "m", type: "agent_message", text: "Xong." } }); r.procs[1]!.out({ type: "turn.completed", usage: {} }); r.procs[1]!.exit(0);
      await tick();
      expect(r.results.map((x) => x.text)).toEqual(["Xong."]);
      await r.svc.start({ ...go, convId: "c9" });
      expect(r.spawned[2]!.args[0]).toBe("exec");
    }
  });
});
