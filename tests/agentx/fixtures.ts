import { DEFAULT_AGENTS_SETTINGS, type AgentsSettings } from "../../src/core/agent-types";
import type { AgentEvent, Session, SessionView, TimelineItem } from "../../src/core/types";
import type { UsageInfo } from "../../src/core/usage";

export const NOW = 1_800_000_000_000;
export const MIN = 60_000;

export function sess(over: Partial<Session> = {}): Session {
  return {
    id: "s1", projectName: "proj", cwd: "C:\\code\\proj", source: "cli", state: "running", pid: 4242,
    startedAt: NOW - 90 * MIN, lastEventAt: NOW - 1 * MIN, turnStartedAt: NOW - 10 * MIN,
    timeline: [], subagents: [], stats: { toolCalls: 0, filesEdited: 0 }, seen: [], ...over,
  };
}

let n = 0;
export function item(over: Partial<TimelineItem> & { ts: number }): TimelineItem {
  return { id: `i${n++}`, kind: "tool", label: "Bash: npm test", toolName: "Bash", depth: 0, ok: true, ...over };
}
export const failing = (ts: number, label = "Bash: npm test"): TimelineItem => item({ ts, label, ok: false, endTs: ts + 1000 });
export const passing = (ts: number, label = "Bash: npm test"): TimelineItem => item({ ts, label, ok: true, endTs: ts + 1000 });
export const edit = (ts: number, link?: string, name = "Edit"): TimelineItem => item({ ts, label: `${name}: ${link ?? "file"}`, toolName: name, ...(link ? { link } : {}), ok: true, endTs: ts + 500 });
export const open = (ts: number, label = "Bash: npm run build"): TimelineItem => item({ ts, label, ok: undefined, open: true });
export const prompt = (ts: number): TimelineItem => item({ ts, kind: "prompt", label: "làm đi", toolName: undefined, ok: undefined });

export const settingsInsight = (over: Partial<AgentsSettings["insight"]> = {}): AgentsSettings["insight"] => ({
  ...DEFAULT_AGENTS_SETTINGS.insight, anomaly: { ...DEFAULT_AGENTS_SETTINGS.insight.anomaly }, ...over,
});

export const usageInfo = (agent: string, windows: UsageInfo["windows"], updated = NOW - 1 * MIN): UsageInfo => ({ agent, windows, updated });

export const stopEvent = (over: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type: "turn_stop", ts: NOW, source: "cli", message: "Đã sửa xong lỗi đăng nhập", ...over });

export function view(over: Partial<SessionView> = {}): SessionView {
  const { seen: _seen, ...s } = sess();
  return { ...s, displayName: "proj", ...over } as SessionView;
}
