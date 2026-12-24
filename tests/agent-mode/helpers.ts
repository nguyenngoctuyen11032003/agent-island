import { AGENT_DEFAULTS, type AgentModeSettings, type AgentRunView, type ProviderProbe } from "../../src/core/agent-mode";
import type { AgentImage } from "../../src/core/agent-mode-parse";
import { PermissionBroker } from "../../src/main/permissions";
import type { CuLink } from "../../src/main/providers/agent/cu-link";
import type { AgentProc, AgentProcOpts } from "../../src/main/providers/agent/process";
import { AgentService, type ServiceDeps } from "../../src/main/providers/agent/service";

export class FakeProc implements AgentProc {
  pid: number | undefined = 4242;
  written: unknown[] = [];
  text = "";
  killed = 0;
  inputEnded = false;
  exited: Promise<{ code: number | null; stderr: string; error?: string; truncated: boolean }>;
  private resolve!: (e: { code: number | null; stderr: string; error?: string; truncated: boolean }) => void;
  constructor(public o: AgentProcOpts) { this.exited = new Promise((r) => { this.resolve = r; }); }
  writeLine(obj: unknown) { if (this.inputEnded) return false; this.written.push(obj); return true; }
  writeText(t: string) { this.text += t; return true; }
  endInput() { this.inputEnded = true; }
  kill() { this.killed++; this.resolve({ code: null, stderr: "", truncated: false }); }
  /** Dòng đầu ra của CLI. */
  out(o: unknown) { this.o.onLine(typeof o === "string" ? o : JSON.stringify(o)); }
  exit(code: number | null, stderr = "") { this.resolve({ code, stderr, truncated: false }); }
}

export const noCu = (over: Partial<CuLink> = {}): CuLink => ({ available: () => false, active: () => false, start: async () => ({ ok: false, reason: "unsupported" }), startForUser: async () => ({ ok: false, reason: "unsupported" }), mcp: () => null, exec: () => null, ...over });

export interface Rig { svc: AgentService; deps: ServiceDeps; broker: PermissionBroker; procs: FakeProc[]; views: AgentRunView[]; settings: AgentModeSettings; spawned: AgentProcOpts[] }

export function rig(over: { settings?: Partial<AgentModeSettings>; probes?: { claude?: ProviderProbe; codex?: ProviderProbe }; cu?: CuLink; deps?: Partial<ServiceDeps>; holdMs?: number } = {}): Rig {
  const settings: AgentModeSettings = { ...AGENT_DEFAULTS, enabled: true, ...over.settings };
  const broker = new PermissionBroker({ holdMs: over.holdMs });
  const procs: FakeProc[] = [];
  const views: AgentRunView[] = [];
  const spawned: AgentProcOpts[] = [];
  const deps: ServiceDeps = {
    settings: () => settings,
    lang: () => "vi",
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    binary: async (p) => ({ exe: p === "claude" ? "C:/bin/claude.exe" : "C:/bin/codex.exe", via: "path" }),
    probes: async () => over.probes ?? { claude: { installed: true, loggedIn: true }, codex: { installed: true, loggedIn: true } },
    spawn: (o) => { spawned.push(o); const p = new FakeProc(o); procs.push(p); return p; },
    broker,
    cu: over.cu ?? noCu(),
    thumb: (_i: AgentImage) => "data:image/jpeg;base64,AAAA",
    emit: (v) => { views.push(v); },
    existsDir: () => true,
    home: "C:/Users/me",
    log: () => undefined,
    ...over.deps,
  };
  return { svc: new AgentService(deps), deps, broker, procs, views, settings, spawned };
}

export const CWD = "C:/work/proj";

type Rpc = { id?: unknown; method?: string; params?: Record<string, unknown>; result?: unknown };
/** `codex app-server` giả: trả lời các yêu cầu app đã gửi, theo đúng thứ tự thông báo của codex-cli 0.166.0. */
export class FakeCodexServer {
  private done = 0;
  turns = 0;
  constructor(public p: FakeProc, public o: { config?: unknown; failAt?: string; steerFails?: boolean } = {}) {}
  get sent(): Rpc[] { return this.p.written as Rpc[]; }
  calls(method: string): Rpc[] { return this.sent.filter((x) => x.method === method); }
  /** Trả lời mọi yêu cầu chưa trả lời (kể cả yêu cầu phát sinh). */
  pump(): this {
    while (this.done < this.p.written.length) {
      const m = this.sent[this.done++]!;
      if (m.id === undefined || !m.method) continue;
      if (m.method === this.o.failAt) { this.p.out({ id: m.id, error: { code: -32600, message: "hỏng" } }); continue; }
      switch (m.method) {
        case "config/read": this.p.out({ id: m.id, result: { config: this.o.config ?? {} } }); break;
        case "thread/start": this.p.out({ id: m.id, result: { thread: { id: "t1" }, model: "gpt-x" } }); break;
        case "turn/start": { const id = `turn${++this.turns}`; this.p.out({ id: m.id, result: { turn: { id } } }); this.p.out({ method: "turn/started", params: { threadId: "t1", turn: { id } } }); break; }
        case "turn/steer": this.p.out(this.o.steerFails ? { id: m.id, error: { code: -32600, message: "no active turn" } } : { id: m.id, result: { turnId: `turn${this.turns}` } }); break;
        default: this.p.out({ id: m.id, result: {} });
      }
    }
    return this;
  }
  item(item: Record<string, unknown>, finished = true) { this.p.out({ method: finished ? "item/completed" : "item/started", params: { threadId: "t1", turnId: `turn${this.turns}`, item } }); }
  say(text: string) { this.item({ type: "agentMessage", id: `m${Math.random()}`, text }); }
  tokens(total: number) { this.p.out({ method: "thread/tokenUsage/updated", params: { threadId: "t1", tokenUsage: { total: { totalTokens: total } } } }); }
  end(status = "completed", error: unknown = null) { this.p.out({ method: "turn/completed", params: { threadId: "t1", turn: { id: `turn${this.turns}`, status, error } } }); }
}

/** Dòng JSON mẫu theo định dạng claude thật. */
export const L = {
  /** CLI phát lại tin người dùng khi nhận nó (`--replay-user-messages`). */
  replay: (text: string) => ({ type: "user", message: { role: "user", content: text }, isReplay: true }),
  init: { type: "system", subtype: "init", session_id: "s", model: "claude-x" },
  delta: (text: string, id = "m1") => [
    { type: "stream_event", event: { type: "message_start", message: { id } } },
    { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } },
  ],
  tool: (id: string, name: string, input: Record<string, unknown>) => ({ type: "assistant", message: { id: `a${id}`, content: [{ type: "tool_use", id, name, input }] }, parent_tool_use_id: null }),
  result: (id: string, content: unknown, is_error = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] }, parent_tool_use_id: null }),
  perm: (requestId: string, tool: string, input: Record<string, unknown>, toolUseId?: string) => ({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: tool, input, tool_use_id: toolUseId } }),
  end: (text = "xong", extra: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", is_error: false, result: text, num_turns: 3, total_cost_usd: 0.02, usage: { input_tokens: 10, output_tokens: 5 }, ...extra }),
};
