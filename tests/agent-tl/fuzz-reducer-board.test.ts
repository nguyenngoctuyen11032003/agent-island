import { describe, expect, it } from "vitest";
import { BOARD_STATUSES, buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce, tick } from "../../src/core/reducer";
import { MAX_SUBAGENTS_DONE, MAX_TIMELINE, type AgentEvent, type Session } from "../../src/core/types";
import { makeRng, type Rng } from "../qa/_pbt";

const SEED = Number(process.env.QA_SEED ?? 20261223);
const RUNS = Number(process.env.QA_RUNS ?? 300);
const TYPES: AgentEvent["type"][] = ["session_start", "prompt", "tool_start", "tool_end", "notification", "turn_stop", "interrupt", "subagent_start", "subagent_stop", "session_end"];
const NOTIFS = ["permission_prompt", "idle_prompt", "elicitation_dialog", "auth_success", "agent_needs_input"];
const STATES = new Set(["idle", "running", "waiting", "done", "stale", "ended"]);
const T0 = 1_700_000_000_000;

function genEvent(r: Rng, sid: string, clock: number): AgentEvent {
  const type = r.pick(TYPES);
  const agentId = r.bool(0.35) ? r.pick(["A", "B", "C"]) : undefined;
  // ts có thể lùi (sai thứ tự) hoặc nhảy xa (máy ngủ)
  const ts = clock + r.int(-4000, r.bool(0.05) ? 3_600_000 : 4000);
  return {
    sessionId: sid, type, ts, source: "cli", cwd: "C:\\work\\p" + r.int(1, 3), pid: r.bool(0.7) ? r.int(1, 3) * 100 : undefined,
    toolName: r.pick(["Bash", "Read", "Edit", "Task"]), toolUseId: r.bool(0.8) ? `t${r.int(1, 12)}` : undefined, agentId, agentType: agentId ? "general-purpose" : undefined,
    notificationType: type === "notification" ? r.pick(NOTIFS) : undefined, message: "m", ok: r.bool(0.8),
    followUp: type === "turn_stop" && r.bool(0.3) ? { kind: "question", excerpt: "hỏi gì đó?" } : undefined,
    backgroundTasks: type === "turn_stop" && r.bool(0.2) ? [] : undefined,
  } as AgentEvent;
}

describe("fuzz reducer + board: bất biến với chuỗi sự kiện ngẫu nhiên (audit G1)", () => {
  it(`${RUNS} chuỗi × 12 phiên × ~60 sự kiện: không ném lỗi, trần bộ nhớ, mỗi phiên đúng một trạng thái`, () => {
    for (let run = 0; run < RUNS; run++) {
      const r = makeRng(SEED + run);
      const sessions = new Map<string, Session>();
      let clock = T0;
      const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
      for (let i = 0; i < 60; i++) {
        clock += r.int(0, 3000);
        const sid = r.pick(ids);
        const e = genEvent(r, sid, clock);
        const next = reduce(sessions.get(sid), e); // không được ném
        sessions.set(sid, next);
        if (r.bool(0.1)) for (const [id, s] of sessions) sessions.set(id, tick(s, { now: clock + r.int(0, 600_000), staleMs: 120_000, pidAlive: r.bool(0.5) ? true : r.bool(0.5) ? false : undefined }));
      }
      for (const s of sessions.values()) {
        expect(STATES.has(s.state), `seed ${SEED + run}: state ${s.state}`).toBe(true);
        expect(s.timeline.length).toBeLessThanOrEqual(MAX_TIMELINE);
        expect(s.subagents.length).toBeLessThanOrEqual(MAX_SUBAGENTS_DONE + 50);
        if (s.state === "waiting") expect(s.waitingSince, `seed ${SEED + run}: waiting thiếu waitingSince`).toBeDefined();
        if (s.state === "ended") expect(s.timeline.some((t) => t.open), `seed ${SEED + run}: phiên ended còn mục mở`).toBe(false);
      }
      const now = clock + 5000;
      const list: BoardSessionInput[] = [...sessions.values()].map((s) => { const { seen: _seen, ...x } = s; return { ...x, displayName: x.projectName }; });
      const board = buildBoard(list, buildRoster(list as never, [], now), now, {});
      const alive = list.filter((s) => s.state !== "ended" && !s.hidden);
      const shown = new Set(board.items.map((i) => i.sessionId));
      expect(shown.size, `seed ${SEED + run}: phiên lặp trong bảng`).toBe(board.items.length);
      expect(board.items.length + board.background, `seed ${SEED + run}: số dòng + nền`).toBe(alive.length);
      for (const s of BOARD_STATUSES) expect(board.counts[s]).toBeGreaterThanOrEqual(0);
      expect(BOARD_STATUSES.reduce((n, s) => n + board.counts[s], 0)).toBe(board.items.length);
      for (const n of Object.values(board.needsByReason)) expect(n).toBeGreaterThanOrEqual(0);
    }
  });
});
