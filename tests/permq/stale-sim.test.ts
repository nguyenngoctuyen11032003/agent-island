import { describe, expect, it } from "vitest";
import { reduce, tick, TOOL_OPEN_STALE_FACTOR, TOOL_OPEN_STALE_MAX_MS } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

/**
 * Mô phỏng theo thời gian (đồng hồ giả, không ngủ thật): hook gửi sự kiện, store quét `tick` mỗi SWEEP.
 * Prompt 10.1: lệnh dài (PreToolUse chưa có PostToolUse) không được gắn "stale" khi PID còn sống.
 */
const STALE = 120_000;
const SWEEP = 5_000;
const MIN = 60_000;
const T0 = 1_700_000_000_000;

const ev = (type: AgentEvent["type"], ts: number, extra: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s", type, ts, source: "cli", cwd: "C:\\w\\p", ...extra });

/** Chạy đồng hồ giả: áp các sự kiện đúng lúc, quét mỗi SWEEP, trả lịch sử trạng thái theo mốc. */
function simulate(events: AgentEvent[], endAt: number, probe: (now: number) => { pidAlive?: boolean; transcriptMtime?: number }) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  let s: Session | undefined;
  let i = 0;
  const states: Array<[number, string]> = [];
  for (let now = sorted[0]!.ts; now <= endAt; now += SWEEP) {
    while (i < sorted.length && sorted[i]!.ts <= now) s = reduce(s, sorted[i++]!);
    if (s) {
      s = tick(s, { now, staleMs: STALE, ...probe(now) });
      states.push([now, s.state]);
    }
  }
  return { s: s!, states, stateAt: (t: number) => states.find(([n]) => n >= t)![1] };
}

describe("lệnh dài (build/test) và 'stale'", () => {
  const build = [ev("prompt", T0), ev("tool_start", T0 + 1_000, { toolName: "Bash", toolSummary: "npm run build", toolUseId: "b1" })];

  it("PID còn sống: 45 phút im lặng vẫn 'running' ở MỌI lần quét; PostToolUse đến thì vẫn running và tool đóng", () => {
    const end = T0 + 45 * MIN;
    const { states, s } = simulate([...build, ev("tool_end", end, { toolName: "Bash", toolUseId: "b1", ok: true })], end + MIN, () => ({ pidAlive: true }));
    expect(states.filter(([n]) => n < end).every(([, st]) => st === "running")).toBe(true);
    expect(s.timeline.find((t) => t.toolUseId === "b1")!.open).toBe(false);
    expect(s.state).toBe("running");
  });

  it("sau khi lệnh xong, im lặng quá ngưỡng thường (2 phút) thì mới 'stale'; không sớm hơn", () => {
    const end = T0 + 40 * MIN;
    const evs = [...build, ev("tool_end", end, { toolName: "Bash", toolUseId: "b1", ok: true })];
    const sim = simulate(evs, end + 5 * MIN, () => ({ pidAlive: true }));
    expect(sim.stateAt(end + STALE - SWEEP)).toBe("running");
    expect(sim.stateAt(end + STALE + 2 * SWEEP)).toBe("stale");
  });

  it("không rõ PID: ngưỡng kéo dài = hệ số x staleMs (có trần), stale sau đó; PostToolUse muộn đưa về running", () => {
    expect(TOOL_OPEN_STALE_FACTOR).toBe(10);
    const limit = Math.min(STALE * TOOL_OPEN_STALE_FACTOR, TOOL_OPEN_STALE_MAX_MS);
    const end = T0 + limit + 10 * MIN;
    const evs = [...build, ev("tool_end", end, { toolName: "Bash", toolUseId: "b1", ok: true })];
    const sim = simulate(evs, end + SWEEP, () => ({}));
    expect(sim.stateAt(T0 + limit - 2 * SWEEP)).toBe("running");
    expect(sim.stateAt(T0 + limit + 3 * SWEEP)).toBe("stale");
    expect(sim.s.state).toBe("running"); // sau PostToolUse
  });

  it("trần tuyệt đối: staleMs lớn (1 giờ) không kéo ngưỡng lên 10 giờ", () => {
    const s = [...build].reduce<Session | undefined>((a, e) => reduce(a, e), undefined)!;
    expect(tick(s, { now: T0 + 1_000 + TOOL_OPEN_STALE_MAX_MS + 1, staleMs: 3_600_000 }).state).toBe("stale");
    expect(tick(s, { now: T0 + 1_000 + TOOL_OPEN_STALE_MAX_MS - 1, staleMs: 3_600_000 }).state).toBe("running");
  });

  it("PID chết khi lệnh còn mở → ended ngay (không chờ ngưỡng)", () => {
    const sim = simulate(build, T0 + 10 * MIN, (now) => ({ pidAlive: now < T0 + 5 * MIN }));
    expect(sim.stateAt(T0 + 5 * MIN)).toBe("ended");
  });

  it("transcript vẫn được ghi: không stale dù hook im", () => {
    const end = T0 + 30 * MIN;
    const { states } = simulate([ev("prompt", T0)], end, (now) => ({ transcriptMtime: now - 30_000 }));
    expect(states.every(([, st]) => st === "running")).toBe(true);
  });
});

describe("nhiều tool mở song song (subagent)", () => {
  it("ba tool song song: đóng lần lượt, chỉ khi đóng HẾT mới trở lại ngưỡng thường", () => {
    const evs = [
      ev("prompt", T0),
      ev("tool_start", T0 + 1_000, { toolName: "Bash", toolUseId: "a" }),
      ev("tool_start", T0 + 2_000, { toolName: "Bash", toolUseId: "b", agentId: "sub1" }),
      ev("tool_start", T0 + 3_000, { toolName: "Task", toolUseId: "c", agentId: "sub2" }),
      ev("tool_end", T0 + 10 * MIN, { toolName: "Bash", toolUseId: "a", ok: true }),
      ev("tool_end", T0 + 20 * MIN, { toolName: "Bash", toolUseId: "b", agentId: "sub1", ok: true }),
      ev("tool_end", T0 + 30 * MIN, { toolName: "Task", toolUseId: "c", agentId: "sub2", ok: true }),
    ];
    const sim = simulate(evs, T0 + 40 * MIN, () => ({ pidAlive: true }));
    // Khoảng 10–30 phút còn tool mở: luôn running.
    expect(sim.states.filter(([n]) => n >= T0 + 10 * MIN && n < T0 + 30 * MIN).every(([, st]) => st === "running")).toBe(true);
    // Sau khi đóng hết và im lặng > 2 phút: stale.
    expect(sim.stateAt(T0 + 30 * MIN + STALE + 3 * SWEEP)).toBe("stale");
    expect(sim.s.timeline.some((t) => t.open)).toBe(false);
  });

  it("subagent chạy lâu (SubagentStart chưa có SubagentStop): PID sống thì không stale", () => {
    const evs = [ev("prompt", T0), ev("subagent_start", T0 + 1_000, { agentId: "g", agentType: "Explore" })];
    const sim = simulate(evs, T0 + 30 * MIN, () => ({ pidAlive: true }));
    expect(sim.states.every(([, st]) => st === "running")).toBe(true);
  });
});

describe("danh sách thời gian bị cắt không làm mất lệnh đang chạy", () => {
  it("lệnh dài mở từ đầu + 250 sự kiện của subagent sau đó: lệnh vẫn 'mở' → PID sống không stale", () => {
    let s: Session | undefined;
    s = reduce(s, ev("prompt", T0));
    s = reduce(s, ev("tool_start", T0 + 1_000, { toolName: "Bash", toolSummary: "npm run build", toolUseId: "long" }));
    for (let i = 0; i < 250; i++) {
      s = reduce(s, ev("tool_start", T0 + 2_000 + i * 10, { toolName: "Read", toolUseId: `r${i}`, agentId: "sub" }));
      s = reduce(s, ev("tool_end", T0 + 2_005 + i * 10, { toolName: "Read", toolUseId: `r${i}`, agentId: "sub", ok: true }));
    }
    expect(s.timeline.length).toBeLessThanOrEqual(200);
    expect(s.timeline.find((t) => t.toolUseId === "long")?.open).toBe(true);
    expect(tick(s, { now: T0 + 40 * MIN, staleMs: STALE, pidAlive: true }).state).toBe("running");
  });

  it("PostToolUse của lệnh đó đến muộn vẫn đóng đúng mục", () => {
    let s: Session | undefined;
    s = reduce(s, ev("prompt", T0));
    s = reduce(s, ev("tool_start", T0 + 1_000, { toolName: "Bash", toolUseId: "long" }));
    for (let i = 0; i < 250; i++) {
      s = reduce(s, ev("tool_start", T0 + 2_000 + i * 10, { toolName: "Read", toolUseId: `r${i}`, agentId: "sub" }));
      s = reduce(s, ev("tool_end", T0 + 2_005 + i * 10, { toolName: "Read", toolUseId: `r${i}`, agentId: "sub", ok: true }));
    }
    s = reduce(s, ev("tool_end", T0 + 50 * MIN, { toolName: "Bash", toolUseId: "long", ok: true }));
    expect(s.timeline.find((t) => t.toolUseId === "long")?.open).toBe(false);
  });
});

describe("PostToolUse không có tool_use_id", () => {
  it("đóng mục mở cùng tên tool (cùng subagent), không để mục mở mãi", () => {
    let s: Session | undefined;
    s = reduce(s, ev("prompt", T0));
    s = reduce(s, ev("tool_start", T0 + 1_000, { toolName: "Bash" }));
    s = reduce(s, ev("tool_end", T0 + 5_000, { toolName: "Bash", ok: true }));
    expect(s.timeline.filter((t) => t.kind === "tool")).toHaveLength(1);
    expect(s.timeline.some((t) => t.open)).toBe(false);
    // im lặng sau đó: ngưỡng thường (không còn bị coi là có tool mở)
    expect(tick(s, { now: T0 + 5_000 + STALE + 1, staleMs: STALE, pidAlive: true }).state).toBe("stale");
  });

  it("hai tool cùng tên mở song song: mỗi PostToolUse đóng đúng một mục (mục cũ nhất trước)", () => {
    let s: Session | undefined;
    s = reduce(s, ev("prompt", T0));
    s = reduce(s, ev("tool_start", T0 + 1_000, { toolName: "Bash" }));
    s = reduce(s, ev("tool_start", T0 + 2_000, { toolName: "Bash" }));
    s = reduce(s, ev("tool_end", T0 + 3_000, { toolName: "Bash", ok: true }));
    expect(s.timeline.filter((t) => t.open)).toHaveLength(1);
    s = reduce(s, ev("tool_end", T0 + 4_000, { toolName: "Bash", ok: true }));
    expect(s.timeline.filter((t) => t.open)).toHaveLength(0);
  });

  it("tool khác tên không bị đóng nhầm", () => {
    let s: Session | undefined;
    s = reduce(s, ev("prompt", T0));
    s = reduce(s, ev("tool_start", T0 + 1_000, { toolName: "Bash" }));
    s = reduce(s, ev("tool_end", T0 + 2_000, { toolName: "Read", ok: true }));
    expect(s.timeline.find((t) => t.toolName === "Bash")!.open).toBe(true);
  });
});

describe("chờ duyệt (waiting) và thẻ quyền", () => {
  it("chờ duyệt lâu + PID sống: không bao giờ stale; trả lời xong (PostToolUse) → running", () => {
    const evs = [
      ev("prompt", T0),
      ev("tool_start", T0 + 1_000, { toolName: "Bash", toolUseId: "x" }),
      ev("notification", T0 + 2_000, { notificationType: "permission_prompt", message: "cần quyền" }),
      ev("tool_end", T0 + 60 * MIN, { toolName: "Bash", toolUseId: "x", ok: true }),
    ];
    const sim = simulate(evs, T0 + 61 * MIN, () => ({ pidAlive: true }));
    expect(sim.states.filter(([n]) => n > T0 + 3_000 && n < T0 + 60 * MIN).every(([, st]) => st === "waiting")).toBe(true);
    expect(sim.s.state).toBe("running");
  });

  it("chờ duyệt không rõ PID: giữ 'chờ bạn' tối thiểu 6 giờ rồi mới stale (không kẹt mãi)", () => {
    const evs = [ev("prompt", T0), ev("tool_start", T0 + 1_000, { toolName: "Bash", toolUseId: "x" }), ev("notification", T0 + 2_000, { notificationType: "permission_prompt" })];
    // Sửa audit A8: không PID (Codex) chờ duyệt thì giữ "Cần bạn" ít nhất 6 giờ (trước đây 20 phút làm mất việc cần duyệt khi người dùng đi vắng).
    expect(simulate(evs, T0 + 40 * MIN, () => ({})).s.state).toBe("waiting");
    expect(simulate(evs, T0 + 7 * 60 * MIN, () => ({})).s.state).toBe("stale");
  });
});
