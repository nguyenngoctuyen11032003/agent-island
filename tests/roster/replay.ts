// Phát lại chuỗi hook THẬT của Claude Code 2.1.348 (đã ghi bằng `claude -p --settings` + hook bắt sự kiện, xem NOTES/agent-roster.md).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeHook, type HookEnvelope } from "../../src/adapters/hooks";
import { reduce } from "../../src/core/reducer";
import type { AgentEvent, PermissionView, Session } from "../../src/core/types";

export const BASE = 1_700_000_000_000;

export interface Recorded { dt: number; payload: Record<string, unknown> }
export const loadFixture = (name: string): Recorded[] => JSON.parse(readFileSync(join(__dirname, "fixtures", name), "utf8")) as Recorded[];

export function envelopeOf(r: Recorded, base = BASE): HookEnvelope {
  return { v: 1, ts: base + r.dt, env: { entrypoint: "sdk-cli" }, payload: r.payload };
}

export interface Step { rec: Recorded; ev: AgentEvent | null; session: Session | undefined; now: number }

/** Phát lại từng sự kiện qua normalizeHook → reduce, trả trạng thái SAU mỗi bước. */
export function replay(name: string): Step[] {
  let s: Session | undefined;
  return loadFixture(name).map((rec) => {
    const ev = normalizeHook(envelopeOf(rec));
    if (ev) s = reduce(s, ev);
    return { rec, ev, session: s, now: BASE + rec.dt };
  });
}

/** Đáp án độc lập với reducer: số subagent đang mở suy thẳng từ chuỗi SubagentStart/Stop theo agent_id. */
export function oracleOpen(steps: Step[], upTo: number): string[] {
  const open = new Set<string>();
  for (let i = 0; i <= upTo; i++) {
    const p = steps[i]!.rec.payload;
    if (p.hook_event_name === "SubagentStart") open.add(String(p.agent_id));
    if (p.hook_event_name === "SubagentStop") open.delete(String(p.agent_id));
  }
  return [...open];
}

export const ev = (type: AgentEvent["type"], ts: number, extra: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type, ts, source: "cli", cwd: "C:\\work\\demo", ...extra });
export const run = (events: AgentEvent[], from?: Session): Session => events.reduce<Session | undefined>((s, e) => reduce(s, e), from)!;

let permSeq = 0;
export const perm = (sessionId: string, tool: string, createdAt: number, agentId?: string, agentType?: string): PermissionView => ({
  id: ++permSeq, sessionId, tool, target: tool, detail: tool, danger: false, createdAt, ...(agentId ? { agentId } : {}), ...(agentType ? { agentType } : {}),
});
