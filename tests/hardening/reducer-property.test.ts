import { describe, expect, it } from "vitest";
import { reduce, tick } from "../../src/core/reducer";
import { normalizeHook } from "../../src/adapters/hooks";
import type { AgentEvent, EventType, Session } from "../../src/core/types";

/** PRNG có hạt giống (mulberry32): lỗi tìm được tái hiện được bằng cùng seed. */
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TYPES: EventType[] = ["session_start", "prompt", "tool_start", "tool_end", "notification", "turn_stop", "interrupt", "subagent_start", "subagent_stop", "session_end"];
const NOTIF = [undefined, "permission_prompt", "idle_prompt", "elicitation_dialog", "agent_needs_input"];

function randomEvents(r: () => number, n: number, base: number): AgentEvent[] {
  const out: AgentEvent[] = [];
  let ts = base;
  for (let i = 0; i < n; i++) {
    ts += Math.floor(r() * 2000);
    // ~15% đến sai thứ tự, ~10% trùng lặp nguyên văn
    const jitter = r() < 0.15 ? -Math.floor(r() * 5000) : 0;
    const type = TYPES[Math.floor(r() * TYPES.length)]!;
    const tool = `t${Math.floor(r() * 4)}`;
    const e: AgentEvent = {
      sessionId: "p", type, ts: ts + jitter, source: "cli", cwd: "C:\\w\\p",
      ...(type === "tool_start" || type === "tool_end" ? { toolName: "Bash", toolUseId: tool } : {}),
      ...(type === "notification" ? { notificationType: NOTIF[Math.floor(r() * NOTIF.length)] } : {}),
      ...(type.startsWith("subagent") ? { agentId: "a1" } : {}),
    };
    out.push(e);
    if (r() < 0.1) out.push({ ...e });
  }
  return out;
}

const STALE_MS = 120_000;

describe("reducer: thuộc tính (property test tự viết)", () => {
  it("không bao giờ kẹt running/waiting vô hạn khi agent im lặng và không biết PID", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      let s: Session | undefined;
      const evs = randomEvents(r, 5 + Math.floor(r() * 40), 1_000_000);
      for (const e of evs) s = reduce(s, e);
      const last = Math.max(...evs.map((e) => e.ts));
      // Đồng hồ tiến xa: nhiều lượt quét
      let cur = s!;
      for (const dt of [1, STALE_MS * 11, STALE_MS * 100, 24 * 3600_000]) cur = tick(cur, { now: last + dt, staleMs: STALE_MS });
      expect(["running", "waiting"], `seed ${seed}: ${cur.state}`).not.toContain(cur.state);
    }
  });

  it("PID đã chết thì luôn về ended, bất kể chuỗi sự kiện", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      let s: Session | undefined;
      const evs = randomEvents(r, 1 + Math.floor(r() * 30), 5_000);
      for (const e of evs) s = reduce(s, e);
      const n = tick(s!, { now: 10_000_000, staleMs: STALE_MS, pidAlive: false });
      expect(n.state, `seed ${seed}`).toBe("ended");
      expect(n.timeline.some((t) => t.open), `seed ${seed}: còn mục mở`).toBe(false);
    }
  });

  it("idempotent: áp lại toàn bộ chuỗi lần hai không đổi trạng thái", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const evs = randomEvents(r, 1 + Math.floor(r() * 30), 5_000);
      let s: Session | undefined;
      for (const e of evs) s = reduce(s, e);
      const once = s!;
      // Lặp lại đúng 10 sự kiện cuối (seen giữ 64 khóa gần nhất)
      for (const e of evs.slice(-10)) s = reduce(s, e);
      expect(s!.state, `seed ${seed}`).toBe(once.state);
      expect(s!.timeline.length, `seed ${seed}`).toBe(once.timeline.length);
    }
  });
});

describe("đồng hồ lệch", () => {
  it("hook gửi ts ở tương lai xa: chuẩn hóa về giờ hiện tại, không đóng băng phiên", () => {
    const now = Date.now();
    const e = normalizeHook({ v: 1, ts: now + 3 * 3600_000, payload: { hook_event_name: "UserPromptSubmit", session_id: "x", prompt: "a" } });
    expect(e!.ts).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  it("đồng hồ máy lùi lại: lượt quét đưa lastEventAt về hiện tại để sự kiện mới vẫn đổi trạng thái", () => {
    const t0 = 10_000_000;
    let s = reduce(undefined, { sessionId: "c", type: "prompt", ts: t0, source: "cli" });
    // Đồng hồ lùi 1 giờ
    const back = t0 - 3600_000;
    s = tick(s, { now: back, staleMs: STALE_MS });
    s = reduce(s, { sessionId: "c", type: "turn_stop", ts: back + 1000, source: "cli" });
    expect(s.state).toBe("done");
  });

  it("waiting với PID còn sống thì giữ nguyên (người dùng có thể trả lời muộn)", () => {
    let s = reduce(undefined, { sessionId: "w", type: "prompt", ts: 1000, source: "cli" });
    s = reduce(s, { sessionId: "w", type: "notification", ts: 2000, source: "cli", notificationType: "permission_prompt" });
    s = tick(s, { now: 2000 + 24 * 3600_000, staleMs: STALE_MS, pidAlive: true });
    expect(s.state).toBe("waiting");
  });
});
