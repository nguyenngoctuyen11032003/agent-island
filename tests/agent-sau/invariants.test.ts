// Bất biến với luồng hook ngẫu nhiên CÓ HẠT GIỐNG và đáp án độc lập. Mặc định 12 thế giới mỗi ca cho nhanh; quét rộng: QA_RUNS=1000.
// Chạy lại đúng một ca, in chuỗi sự kiện: QA_SEED=… QA_RUNS=1 QA_TRACE=1 npx vitest run tests/agent-sau/invariants.test.ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { makeRng, type Rng } from "../qa/_pbt";
import { hook, World } from "./world";

const SEED = Number(process.env.QA_SEED ?? 20261223);
const RUNS = Number(process.env.QA_RUNS ?? 12);
let dir = "";
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "inv-")); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Truth = "idle" | "running" | "waiting" | "done" | "ended";
/** Agent chính hoặc một agent phụ: mỗi bên chạy tuần tự một công cụ, có thể đang bị chặn vì xin quyền. */
interface Actor { id?: string; tool?: string; name: string; input: Record<string, unknown>; perm?: number; background?: boolean; parentTool?: string }
/** Phiên "thật" ngoài đời: tự biết mình đang ở đâu; island chỉ nghe hook. */
class Agent {
  turn: "idle" | "running" | "done" | "ended" = "idle"; seq = 0; codex: boolean;
  main: Actor = { name: "", input: {} }; subs: Actor[] = [];
  constructor(readonly w: World, readonly r: Rng, readonly id: string, readonly pid: number, readonly chaos: Chaos) {
    this.codex = r.bool(0.25); w.alive.add(pid); this.emit("SessionStart", { source: "startup" });
  }
  get truth(): Truth { return this.turn === "ended" ? "ended" : [this.main, ...this.subs].some((a) => a.perm !== undefined) ? "waiting" : this.turn; }
  private env() { return this.codex ? { agent: "codex" as const } : { claudePid: this.pid }; }
  emit(name: string, x: Record<string, unknown> = {}, lossy = false) { this.chaos.deliver(hook(this.id, name, this.w.now, x, this.env()), lossy); }
  private who = (a: Actor) => (a.id ? { agent_id: a.id, agent_type: "Explore" } : {});
  step() {
    const { r } = this;
    if (this.turn === "ended") return;
    if (this.subs.length && r.bool(0.5)) return this.stepSub(r.pick(this.subs));
    if (this.turn === "idle" || this.turn === "done") {
      if (!this.subs.length && r.bool(0.08)) { this.turn = "ended"; this.emit("SessionEnd", { reason: "exit" }); this.w.alive.delete(this.pid); return; }
      if (this.truth !== "waiting" && r.bool(0.5)) this.prompt(`việc ${++this.seq}`);
      return;
    }
    const m = this.main;
    if (m.perm !== undefined) return this.answer(m);
    if (m.tool && !m.parentTool) return void (r.bool(0.7) && this.endTool(m));
    if (m.parentTool) return; // đợi agent phụ xong
    const k = r.int(0, 10);
    if (k <= 4) return this.startTool(m);
    if (k <= 6 && !this.codex) return this.spawn(r.bool(0.5));
    if (k <= 8) { this.turn = "done"; this.w.transcripts.set(this.id, { tokens: 0, turnEndAt: this.w.now, turnEndText: "Xong." }); this.emit("Stop", { last_assistant_message: "Xong." }, true); }
    else if (k === 9) { this.turn = "idle"; this.w.transcripts.set(this.id, { tokens: 0, interruptedAt: this.w.now }); } // Esc: không có hook nào
    else if (!this.subs.some((s) => s.perm !== undefined)) { this.turn = "ended"; this.w.alive.delete(this.pid); if (this.codex) this.emit("SessionEnd"); } // đóng cửa sổ: mất SessionEnd
  }
  private prompt(text: string) { this.turn = "running"; this.main = { name: "", input: {} }; this.w.transcripts.delete(this.id); this.emit("UserPromptSubmit", { prompt: text }); }
  private startTool(a: Actor) {
    a.tool = `${this.id}-t${++this.seq}`; a.name = this.r.pick(["Bash", "Read", "Edit"]);
    a.input = a.name === "Bash" ? { command: `cmd ${this.seq}` } : { file_path: `C:\\work\\demo\\f${this.seq}.ts` };
    this.emit("PreToolUse", { tool_name: a.name, tool_use_id: a.tool, tool_input: a.input, ...this.who(a) });
    if (a.name === "Read" || !this.r.bool(0.45)) return;
    this.w.pass(this.r.int(20, 200)); this.chaos.flush(false);
    a.perm = this.w.ask(hook(this.id, "PermissionRequest", this.w.now, { tool_name: a.name, tool_input: a.input, ...this.who(a) }, this.env()));
  }
  /** Trả lời trên island, hoặc ở terminal (hook đóng kết nối). Từ chối thì Claude Code KHÔNG bắn PostToolUse/PostToolUseFailure. */
  private answer(a: Actor) {
    const { r, w } = this;
    if (r.bool(0.4)) return;
    const id = a.perm!, res = w.responses.get(id)!;
    const how = w.broker.list().some((p) => p.id === id) ? r.pick(["allow", "deny", "terminal"] as const) : "gone";
    a.perm = undefined;
    if (how === "allow" || how === "deny") { w.broker.decide(id, how); if (!res.body.includes(`"${how}"`)) w.problems.push("trả lời không tới đúng hook"); }
    else res.close();
    w.check();
    // App vừa mở lại nên không giữ thẻ này nữa: chỉ khi công cụ chạy xong island mới biết bạn đã trả lời.
    if (how === "deny") a.tool = undefined; else if (how === "gone" || r.bool(0.5)) this.endTool(a);
  }
  private endTool(a: Actor) { this.emit(this.r.bool(0.9) ? "PostToolUse" : "PostToolUseFailure", { tool_name: a.name, tool_use_id: a.tool, tool_input: a.input, ...this.who(a) }); a.tool = undefined; }
  private spawn(background: boolean) {
    const a: Actor = { id: `${this.id}-x${++this.seq}`, name: "", input: {}, background }, use = `${this.id}-t${++this.seq}`;
    this.emit("PreToolUse", { tool_name: "Agent", tool_use_id: use, tool_input: { description: "tìm" } });
    this.w.pass(this.r.int(20, 200)); this.chaos.flush(false);
    this.emit("SubagentStart", { ...this.who(a) });
    this.subs.push(a);
    if (background) { this.w.pass(this.r.int(20, 200)); this.chaos.flush(false); this.emit("PostToolUse", { tool_name: "Agent", tool_use_id: use, tool_input: { description: "tìm" } }); }
    else { this.main.tool = this.main.parentTool = use; }
  }
  private stepSub(a: Actor) {
    if (a.perm !== undefined) return this.answer(a);
    if (a.tool) return void (this.r.bool(0.7) && this.endTool(a));
    if (this.r.bool(0.7)) return this.startTool(a);
    this.subs = this.subs.filter((s) => s !== a);
    this.emit("SubagentStop", { ...this.who(a) });
    this.w.pass(this.r.int(350, 900)); this.chaos.flush(false);
    if (!a.background) { this.emit("PostToolUse", { tool_name: "Agent", tool_use_id: this.main.parentTool, tool_input: { description: "tìm" } }); this.main.tool = this.main.parentTool = undefined; }
    else if (this.turn !== "running" && this.truth !== "waiting") this.prompt("<task-notification>xong</task-notification>");
  }
}

/** Đường truyền xấu: trễ (đảo thứ tự), lặp, và mất Stop. */
class Chaos {
  private queue: Array<{ at: number; env: HookEnvelope }> = [];
  lost = 0;
  constructor(readonly w: World, readonly r: Rng, readonly level: number, readonly background = false) {}
  deliver(env: HookEnvelope, lossy: boolean) {
    if (lossy && this.r.bool(0.15 * this.level)) { this.lost++; return; }
    // Hook chạy nền: mỗi tiến trình khởi động nhanh chậm khác nhau, Pre/PostToolUse tới lộn xộn (đã thấy với Claude Code thật).
    if (this.background && /^P(re|ost)ToolUse/.test(String(env.payload.hook_event_name)) && this.r.bool(0.6)) { this.queue.push({ at: this.w.now + this.r.int(1, 9000), env }); return; }
    if (this.r.bool(0.2 * this.level)) this.queue.push({ at: this.w.now + this.r.int(1, 300), env }); else this.w.send(env);
    if (this.r.bool(0.1 * this.level)) this.queue.push({ at: this.w.now + this.r.int(1, 30_000), env }); // bản trùng từ spool
  }
  flush(all = true) { const due = this.queue.filter((q) => all || q.at <= this.w.now); this.queue = this.queue.filter((q) => !due.includes(q)); for (const q of due.sort((a, b) => a.at - b.at)) this.w.send(q.env); }
}

function play(seed: number, o: { level: number; clock?: boolean; restart?: boolean; background?: boolean; agents?: number; steps?: number }) {
  const r = makeRng(seed), w = new World(join(dir, `${seed}-${o.level}.json`)), chaos = new Chaos(w, r, o.level, o.background);
  const agents = Array.from({ length: o.agents ?? r.int(2, 6) }, (_, i) => new Agent(w, r, `s${i}`, 1000 + i, chaos));
  let mono = w.mono;
  const log: string[] = []; // QA_TRACE=1: in chuỗi sự kiện của phiên sai
  if (process.env.QA_TRACE) {
    const send = w.send.bind(w), t0 = w.now;
    w.send = (e) => { const ev = send(e), p = e.payload, s = w.store.get(String(p.session_id)); log.push(`${w.now - t0} ts=${e.ts - t0} ${p.session_id} ${p.hook_event_name} ${p.tool_use_id ?? ""} ${p.agent_id ?? ""} → ${s?.state} wait=${s?.waitingAgentId ?? "-"}/${s?.waitingPerm ?? "-"} mở=${s?.timeline.filter((t) => t.open).map((t) => t.toolUseId ?? t.agentId).join(",")}`); return ev; };
  }
  for (let i = 0; i < (o.steps ?? 120); i++) {
    w.pass(r.int(350, 6000)); chaos.flush(false);
    if (w.mono - mono >= 20_000) { mono = w.mono; w.sweep(); }
    r.pick(agents).step();
    if (o.clock && r.bool(0.03)) { chaos.flush(); const d = r.pick([-3_600_000, -30_000, -2000, 2000, 45_000, 3_600_000]); w.shiftWall(d);
      // Không mô phỏng: mất Stop ĐÚNG lúc giờ máy nhảy (mốc trong transcript theo giờ cũ).
      for (const t of w.transcripts.values()) { if (t.turnEndAt) t.turnEndAt += d; if (t.interruptedAt) t.interruptedAt += d; }
      w.sweep(); } 
    if (o.clock && r.bool(0.01)) { chaos.flush(); w.pass(r.int(1, 6) * 3_600_000); w.sweep(); }
    if (o.restart && r.bool(0.02)) { chaos.flush(); w.restart(r.int(2, 20) * 1000); }
  }
  // Lắng xuống: mọi sự kiện đã tới, vài lượt quét.
  chaos.flush();
  for (let i = 0; i < 4; i++) { w.pass(20_000); w.sweep(); }
  const wrong = agents.flatMap((a) => {
    const s = w.store.get(a.id), subs = s?.subagents.filter((x) => x.endedAt === undefined).length ?? 0, t = a.truth, out: string[] = [];
    // Phiên đã kết thúc quá 24 giờ thì được dọn; im lặng lâu hiện "không có tín hiệu" vẫn là đang chạy.
    if (!s ? t !== "ended" : !(s.state === t || (t === "running" && s.state === "stale"))) out.push(`thật ${t}, island nói ${s?.state}`);
    if (t !== "ended" && subs !== a.subs.length) out.push(`thật ${a.subs.length} agent phụ, island nói ${subs}`);
    return out.map((m) => `${a.id}${a.codex ? "(codex)" : ""}: ${m}`);
  });
  if (process.env.QA_TRACE) console.log(log.filter((l) => wrong.some((m) => l.includes(` ${m.split(/[(:]/)[0]} `))).slice(-45).join("\n"));
  const problems = w.problems.slice(0, 4);
  w.dispose();
  return { wrong, problems };
}

describe("bất biến theo dõi agent (ngẫu nhiên có hạt giống)", () => {
  const each = (name: string, o: Parameters<typeof play>[1], runs = RUNS) => it(`${name}: ${runs} thế giới`, () => {
    for (let i = 0; i < runs; i++) expect({ seed: SEED + i, ...play(SEED + i, o) }).toEqual({ seed: SEED + i, wrong: [], problems: [] });
  }, 120_000 + runs * 1000);
  each("đường truyền sạch", { level: 0 });
  each("trễ, đảo thứ tự, trùng, mất Stop", { level: 1 });
  each("thêm chỉnh giờ máy và máy ngủ", { level: 1, clock: true });
  each("thêm tắt mở app giữa chừng", { level: 1, restart: true });
  each("hook quanh công cụ chạy nền, tới rất lộn xộn", { level: 1, background: true });
  each("20 phiên cùng lúc", { level: 1, agents: 20, steps: 400 }, Math.max(2, Math.min(20, Math.round(RUNS / 6))));
});
