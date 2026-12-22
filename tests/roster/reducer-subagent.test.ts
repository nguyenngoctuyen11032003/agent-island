import { describe, expect, it } from "vitest";
import { normalizeHook, parseBackgroundTasks } from "../../src/adapters/hooks";
import { reduce, tick, waitReasonOf } from "../../src/core/reducer";
import { MAX_SUBAGENTS_DONE, type Session } from "../../src/core/types";
import { BASE, ev, oracleOpen, replay, run } from "./replay";

describe("hook thật: 8 subagent nền (claude-8-subagents-background)", () => {
  const steps = replay("claude-8-subagents-background.json");
  const open = (s: Session | undefined) => (s?.subagents ?? []).filter((x) => !x.endedAt).map((x) => x.id).sort();

  it("mọi SubagentStart/Stop đều được chuẩn hóa kèm agent_id và agent_type", () => {
    const subs = steps.filter((x) => x.rec.payload.hook_event_name === "SubagentStart" || x.rec.payload.hook_event_name === "SubagentStop");
    expect(subs.length).toBe(16);
    for (const x of subs) { expect(x.ev?.agentId).toBeTruthy(); expect(x.ev?.agentType).toBe("general-purpose"); }
  });
  it("tool bên trong subagent mang agentId; tool của agent chính thì không", () => {
    const inner = steps.filter((x) => x.rec.payload.hook_event_name === "PreToolUse" && x.rec.payload.tool_name === "Read");
    expect(inner.length).toBe(8);
    for (const x of inner) expect(x.ev?.agentId).toBeTruthy();
    const launches = steps.filter((x) => x.rec.payload.hook_event_name === "PreToolUse" && x.rec.payload.tool_name === "Agent");
    for (const x of launches) expect(x.ev?.agentId).toBeUndefined();
  });
  it("số subagent mở theo reducer == đáp án độc lập (suy từ chuỗi hook) ở MỌI bước, tối đa 7 đồng thời", () => {
    let max = 0;
    steps.forEach((x, i) => {
      expect(open(x.session), `bước ${i} ${String(x.rec.payload.hook_event_name)}`).toEqual(oracleOpen(steps, i).sort());
      max = Math.max(max, open(x.session).length);
    });
    expect(max).toBe(7);
    expect(open(steps.at(-1)!.session)).toEqual([]);
    expect(steps.at(-1)!.session!.subagents.length).toBe(8);
  });
  it("hook Stop bắn khi 4 subagent còn chạy: phiên 'done' nhưng 4 subagent VẪN mở, mục timeline của chúng KHÔNG bị đóng", () => {
    const i = steps.findIndex((x) => x.rec.payload.hook_event_name === "Stop");
    const s = steps[i]!.session!;
    expect(s.state).toBe("done");
    expect(open(s).length).toBe(4);
    const openItems = s.timeline.filter((t) => t.kind === "subagent" && t.open);
    expect(openItems.length).toBe(4);
    expect(openItems.map((t) => t.agentId).sort()).toEqual(open(s));
  });
  it("SubagentStop của subagent B đóng đúng mục của B (không phải mục mở đầu tiên)", () => {
    const stops = steps.filter((x) => x.rec.payload.hook_event_name === "SubagentStop");
    const second = stops[1]!;
    const id = String(second.rec.payload.agent_id);
    const item = second.session!.timeline.find((t) => t.kind === "subagent" && t.agentId === id && t.label.endsWith("bắt đầu"))!;
    expect(item.open).toBe(false);
    // subagent chưa dừng ở thời điểm đó vẫn mở
    const still = open(second.session);
    for (const sid of still) expect(second.session!.timeline.find((t) => t.agentId === sid && t.label.endsWith("bắt đầu"))!.open).toBe(true);
  });
  it("Stop kèm background_tasks: khớp đúng danh sách đang chạy (không đóng nhầm)", () => {
    const i = steps.findIndex((x) => x.rec.payload.hook_event_name === "Stop");
    const bg = (steps[i]!.rec.payload.background_tasks as Array<{ id: string }>).map((b) => b.id).sort();
    expect(open(steps[i]!.session)).toEqual(bg);
  });
});

describe("hook thật: 4 subagent + Stop nhiều lần", () => {
  const steps = replay("claude-4-subagents-background.json");
  it("phiên đi done → running (task-notification) → done nhiều lần mà số subagent mở vẫn đúng đáp án", () => {
    steps.forEach((x, i) => expect((x.session?.subagents ?? []).filter((s) => !s.endedAt).length, `bước ${i}`).toBe(oracleOpen(steps, i).length));
    const states = steps.map((x) => x.session!.state);
    expect(states.filter((s) => s === "done").length).toBeGreaterThan(0);
  });
});

describe("hook thật: PermissionRequest trong subagent mang agent_id", () => {
  const steps = replay("claude-2-subagents-permission.json");
  it("payload PermissionRequest có agent_id/agent_type (đầu vào cho broker)", () => {
    const p = steps.find((x) => x.rec.payload.hook_event_name === "PermissionRequest")!.rec.payload;
    expect(p.agent_id).toBeTruthy();
    expect(p.agent_type).toBe("general-purpose");
  });
  it("subagent chạy foreground: SubagentStop đến TRƯỚC PostToolUse của chính lệnh Agent", () => {
    const stop = steps.findIndex((x) => x.rec.payload.hook_event_name === "SubagentStop");
    const post = steps.findIndex((x, i) => i > 0 && x.rec.payload.hook_event_name === "PostToolUse" && x.rec.payload.tool_name === "Agent");
    expect(stop).toBeGreaterThanOrEqual(0);
    expect(stop).toBeLessThan(post);
    expect(steps.at(-1)!.session!.subagents.every((x) => x.endedAt)).toBe(true);
  });
});

describe("mất sự kiện hook", () => {
  it("mất SubagentStart: tool của subagent dựng lại nó (đang chạy), SubagentStop sau đó đóng nó", () => {
    let s = run([ev("prompt", BASE), ev("tool_start", BASE + 10, { toolName: "Read", toolUseId: "t1", agentId: "x1", agentType: "Explore" })]);
    expect(s.subagents).toHaveLength(1);
    expect(s.subagents[0]).toMatchObject({ id: "x1", type: "Explore", inferred: true });
    expect(s.subagents[0]!.endedAt).toBeUndefined();
    s = reduce(s, ev("subagent_stop", BASE + 50, { agentId: "x1", agentType: "Explore" }));
    expect(s.subagents[0]!.endedAt).toBe(BASE + 50);
    expect(s.subagents[0]!.endReason).toBe("stop");
  });
  it("mất cả SubagentStart: SubagentStop vẫn ghi một subagent đã xong (số 'xong' không hụt)", () => {
    const s = run([ev("prompt", BASE), ev("subagent_stop", BASE + 5, { agentId: "ghost", agentType: "Plan" })]);
    expect(s.subagents).toHaveLength(1);
    expect(s.subagents[0]).toMatchObject({ id: "ghost", endedAt: BASE + 5, endReason: "stop", inferred: true });
  });
  it("mất SubagentStop: hook Stop kèm background_tasks rỗng đóng mọi subagent còn mở (reconciled)", () => {
    const s = run([
      ev("prompt", BASE), ev("subagent_start", BASE + 10, { agentId: "a" }), ev("subagent_start", BASE + 11, { agentId: "b" }),
      ev("turn_stop", BASE + 20_000, { backgroundTasks: [] }),
    ]);
    expect(s.subagents.map((x) => [x.id, x.endReason])).toEqual([["a", "reconciled"], ["b", "reconciled"]]);
  });
  it("Stop chỉ liệt kê b: a đóng, b mở; Stop không có trường background_tasks thì KHÔNG đối chiếu gì", () => {
    const base = [ev("prompt", BASE), ev("subagent_start", BASE + 10, { agentId: "a" }), ev("subagent_start", BASE + 11, { agentId: "b" })];
    const s1 = run([...base, ev("turn_stop", BASE + 20_000, { backgroundTasks: [{ id: "b", type: "subagent", status: "running" }] })]);
    expect(s1.subagents.find((x) => x.id === "a")!.endedAt).toBeDefined();
    expect(s1.subagents.find((x) => x.id === "b")!.endedAt).toBeUndefined();
    const s2 = run([...base, ev("turn_stop", BASE + 20_000)]);
    expect(s2.subagents.every((x) => !x.endedAt)).toBe(true);
  });
  it("Stop báo subagent mà ta chưa thấy (mất SubagentStart): dựng lại, kèm mô tả", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 100, { backgroundTasks: [{ id: "z9", type: "subagent", status: "running", description: "Chạy test", agentType: "general-purpose" }] })]);
    expect(s.subagents).toEqual([expect.objectContaining({ id: "z9", type: "general-purpose", description: "Chạy test", inferred: true })]);
  });
  it("subagent vừa bắt đầu (<1,5 s) mà Stop đến trước không bị đóng oan", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 900, { agentId: "a" }), ev("turn_stop", BASE + 1000, { backgroundTasks: [] })]);
    expect(s.subagents[0]!.endedAt).toBeUndefined();
  });
  it("SubagentStop không kèm agent_id: đóng subagent mở cũ nhất, không bao giờ kẹt", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("subagent_start", BASE + 2, { agentId: "b" }), ev("subagent_stop", BASE + 3)]);
    expect(s.subagents.map((x) => !!x.endedAt)).toEqual([true, false]);
  });
  it("SubagentStart không kèm agent_id (bản cũ): vẫn đếm bằng id tạm; hai lần liên tiếp là hai subagent", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1), ev("subagent_start", BASE + 2, { agentType: "x" })]);
    expect(s.subagents).toHaveLength(2);
    expect(new Set(s.subagents.map((x) => x.id)).size).toBe(2);
  });
  it("SubagentStart trùng id (hook gửi hai lần ở hai mốc khác nhau): chỉ một subagent", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("subagent_start", BASE + 2, { agentId: "a" })]);
    expect(s.subagents).toHaveLength(1);
  });
  it("sự kiện muộn của subagent đã xong không mở lại nó", () => {
    let s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("subagent_stop", BASE + 5, { agentId: "a" })]);
    s = reduce(s, ev("tool_end", BASE + 6, { toolName: "Read", toolUseId: "q", agentId: "a", ok: true }));
    expect(s.subagents[0]!.endedAt).toBe(BASE + 5);
  });
});

describe("subagent mồ côi và quá hạn", () => {
  const open2 = [ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("subagent_start", BASE + 2, { agentId: "b" })];
  it("session_end: subagent còn mở thành 'orphan' (có endedAt)", () => {
    const s = run([...open2, ev("session_end", BASE + 1000)]);
    expect(s.subagents.every((x) => x.endedAt === BASE + 1000 && x.endReason === "orphan")).toBe(true);
  });
  it("tick: PID chết → phiên ended và subagent orphan", () => {
    const s = tick(run(open2), { now: BASE + 5000, staleMs: 120_000, pidAlive: false });
    expect(s.state).toBe("ended");
    expect(s.subagents.every((x) => x.endReason === "orphan")).toBe(true);
  });
  it("tick: subagent im lặng > 20 phút (không công cụ mở) bị đóng 'expired'; dưới ngưỡng thì giữ nguyên và tham chiếu không đổi", () => {
    const s = run([...open2, ev("tool_start", BASE + 3, { toolName: "Read", toolUseId: "r", agentId: "a" }), ev("tool_end", BASE + 4, { toolName: "Read", toolUseId: "r", agentId: "a", ok: true })]);
    const soon = tick(s, { now: BASE + 5 * 60_000, staleMs: 120_000 });
    expect(soon.subagents.every((x) => !x.endedAt)).toBe(true);
    const late = tick(s, { now: BASE + 21 * 60_000, staleMs: 120_000 });
    expect(late.subagents.every((x) => x.endReason === "expired")).toBe(true);
    // PID biết là còn sống: không hết hạn bằng ngưỡng ngắn (giữ quyết định "PID sống thì không stale")
    const alive = tick(s, { now: BASE + 21 * 60_000, staleMs: 120_000, pidAlive: true });
    expect(alive.subagents.every((x) => !x.endedAt)).toBe(true);
  });
  it("subagent đang chạy lệnh dài (công cụ còn mở) KHÔNG hết hạn sau 20 phút", () => {
    const s = run([...open2, ev("tool_start", BASE + 3, { toolName: "Bash", toolUseId: "r", agentId: "a" })]);
    const late = tick(s, { now: BASE + 60 * 60_000, staleMs: 120_000 });
    expect(late.subagents.find((x) => x.id === "a")!.endedAt).toBeUndefined();
    expect(late.subagents.find((x) => x.id === "b")!.endReason).toBe("expired");
  });
});

describe("bộ nhớ có giới hạn", () => {
  it(`1000 subagent chạy xong: giữ tối đa ${MAX_SUBAGENTS_DONE} đã xong; subagent đang mở không bao giờ bị bỏ`, () => {
    let s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "keep-open" })]);
    for (let i = 0; i < 1000; i++) {
      s = reduce(s, ev("subagent_start", BASE + 10 + i * 2, { agentId: `n${i}` }));
      s = reduce(s, ev("subagent_stop", BASE + 11 + i * 2, { agentId: `n${i}` }));
    }
    expect(s.subagents.filter((x) => x.endedAt).length).toBe(MAX_SUBAGENTS_DONE);
    expect(s.subagents.some((x) => x.id === "keep-open" && !x.endedAt)).toBe(true);
    expect(s.subagents.some((x) => x.id === "n999")).toBe(true);
    expect(s.subagents.some((x) => x.id === "n0")).toBe(false);
  });
});

describe("chờ người dùng: lý do và gắn đúng agent", () => {
  it("waitReasonOf: quyền, câu hỏi, kế hoạch, bổ sung thông tin", () => {
    expect(waitReasonOf("permission_prompt", "Claude needs your permission to use Bash")).toBe("permission");
    expect(waitReasonOf("permission_prompt", "Xin quyền: AskUserQuestion")).toBe("question");
    expect(waitReasonOf("permission_prompt", "Xin quyền: ExitPlanMode")).toBe("plan");
    expect(waitReasonOf("elicitation_dialog", "Server asks")).toBe("question");
    expect(waitReasonOf("elicitation_url_dialog")).toBe("question");
    expect(waitReasonOf("agent_needs_input", "cần thêm")).toBe("input");
    expect(waitReasonOf(undefined, "?")).toBe("input");
  });
  it("thông báo của subagent: ghi vào đúng subagent + phiên; tool của agent KHÁC bắt đầu không xóa 'chờ'", () => {
    let s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("subagent_start", BASE + 1, { agentId: "b" }),
      ev("notification", BASE + 5, { notificationType: "permission_prompt", message: "Xin quyền: Write", agentId: "a" })]);
    expect(s.state).toBe("waiting");
    expect(s.waitingReason).toBe("permission");
    expect(s.waitingAgentId).toBe("a");
    expect(s.subagents.find((x) => x.id === "a")!.waiting).toMatchObject({ reason: "permission", since: BASE + 5 });
    s = reduce(s, ev("tool_start", BASE + 6, { toolName: "Read", toolUseId: "rb", agentId: "b" }));
    expect(s.state).toBe("waiting");
    expect(s.subagents.find((x) => x.id === "a")!.waiting).toBeDefined();
    // chính subagent a chạy tiếp (đã được duyệt): hết chờ
    s = reduce(s, ev("tool_start", BASE + 7, { toolName: "Write", toolUseId: "wa", agentId: "a" }));
    expect(s.state).toBe("running");
    expect(s.waitingReason).toBeUndefined();
    expect(s.subagents.find((x) => x.id === "a")!.waiting).toBeUndefined();
  });
  it("thông báo không rõ agent: tool_start tiếp theo vẫn xóa 'chờ' như trước (tương thích)", () => {
    const s = run([ev("prompt", BASE), ev("notification", BASE + 1, { notificationType: "permission_prompt" }), ev("tool_start", BASE + 2, { toolName: "Bash", toolUseId: "x" })]);
    expect(s.state).toBe("running");
  });
  it("subagent đang chờ mà dừng: yêu cầu của nó không còn; phiên không kẹt waiting", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("notification", BASE + 2, { notificationType: "elicitation_dialog", message: "?", agentId: "a" }), ev("subagent_stop", BASE + 3, { agentId: "a" })]);
    expect(s.state).toBe("running");
    expect(s.waitingReason).toBeUndefined();
  });
  it("StopFailure: gắn failure (ok=false); prompt mới xóa", () => {
    const e = normalizeHook({ v: 1, ts: BASE, payload: { hook_event_name: "StopFailure", session_id: "s1", reason: "rate_limit" } })!;
    expect(e.type).toBe("turn_stop");
    expect(e.ok).toBe(false);
    let s = run([ev("prompt", BASE - 1), e]);
    expect(s.state).toBe("done");
    expect(s.failure?.message).toMatch(/rate_limit/);
    s = reduce(s, ev("prompt", BASE + 10));
    expect(s.failure).toBeUndefined();
    const ok = normalizeHook({ v: 1, ts: BASE, payload: { hook_event_name: "Stop", session_id: "s1" } })!;
    expect(run([ev("prompt", BASE - 1), ok]).failure).toBeUndefined();
  });
  it("tick: waiting quá lâu không PID → stale và xóa lý do chờ", () => {
    const s = run([ev("prompt", BASE), ev("notification", BASE + 1, { notificationType: "agent_needs_input" })]);
    expect(tick(s, { now: BASE + 120_000 * 10 + 5000, staleMs: 120_000 }).state).toBe("waiting"); // chưa tới 6 giờ (audit A8)
    const n = tick(s, { now: BASE + 7 * 3_600_000, staleMs: 120_000 });
    expect(n.state).toBe("stale");
    expect(n.waitingReason).toBeUndefined();
  });
});

describe("hooks.ts: background_tasks", () => {
  it("đọc đúng, bỏ phần tử hỏng, giới hạn số lượng, không phải mảng → undefined", () => {
    expect(parseBackgroundTasks(undefined)).toBeUndefined();
    expect(parseBackgroundTasks("x")).toBeUndefined();
    expect(parseBackgroundTasks([])).toEqual([]);
    const r = parseBackgroundTasks([{ id: "a", type: "subagent", status: "running", description: "d", agent_type: "Explore" }, { id: 5 }, null, "x", { id: "" }]);
    expect(r).toEqual([{ id: "a", type: "subagent", status: "running", description: "d", agentType: "Explore" }]);
    expect(parseBackgroundTasks(Array.from({ length: 1000 }, (_, i) => ({ id: `t${i}` })))!.length).toBe(200);
  });
});

describe("thuộc tính ngẫu nhiên (hạt giống cố định)", () => {
  function rng(seed: number) { let x = seed >>> 0; return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
  it("chuỗi sự kiện ngẫu nhiên: không ném lỗi, subagent đã xong ≤ trần, id không trùng, endedAt >= startedAt khi biết", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = rng(seed);
      let s: Session | undefined;
      let t = BASE;
      for (let i = 0; i < 300; i++) {
        t += Math.floor(r() * 3000);
        const a = `a${Math.floor(r() * 12)}`;
        const k = Math.floor(r() * 12);
        const withId = r() < 0.9 ? { agentId: a, agentType: "general-purpose" } : {};
        const e = k === 0 ? ev("prompt", t) : k === 1 ? ev("subagent_start", t, withId) : k === 2 ? ev("subagent_stop", t, withId) : k === 3 ? ev("tool_start", t, { toolName: "Read", toolUseId: `u${i}`, ...withId })
          : k === 4 ? ev("tool_end", t, { toolName: "Read", toolUseId: `u${i - 1}`, ok: r() < 0.8, ...withId }) : k === 5 ? ev("notification", t, { notificationType: "permission_prompt", message: "Xin quyền: Bash", ...withId })
          : k === 6 ? ev("turn_stop", t, r() < 0.5 ? { backgroundTasks: [] } : {}) : k === 7 ? ev("interrupt", t) : k === 8 && r() < 0.1 ? ev("session_end", t) : ev("tool_start", t, { toolName: "Bash", toolUseId: `b${i}` });
        s = reduce(s, e);
        if (r() < 0.05) s = tick(s, { now: t + Math.floor(r() * 40 * 60_000), staleMs: 120_000, pidAlive: r() < 0.5 ? true : undefined });
        expect(new Set(s.subagents.map((x) => x.id)).size).toBe(s.subagents.length);
        expect(s.subagents.filter((x) => x.endedAt !== undefined).length).toBeLessThanOrEqual(MAX_SUBAGENTS_DONE);
        for (const x of s.subagents) if (x.endedAt !== undefined && !x.inferred) expect(x.endedAt).toBeGreaterThanOrEqual(x.startedAt);
        if (s.state === "ended") expect(s.subagents.every((x) => x.endedAt !== undefined)).toBe(true);
      }
    }
  }, 60_000);
});

describe("mục timeline của subagent khi nó kết thúc không qua SubagentStop", () => {
  it("hết hạn / đối chiếu đóng luôn mục timeline mở của subagent đó (không làm phiên kẹt 'còn mục mở')", () => {
    const base = [ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("tool_start", BASE + 2, { toolName: "Read", toolUseId: "x", agentId: "a" })];
    const exp = tick(run(base), { now: BASE + 5 * 60 * 60_000, staleMs: 120_000 });
    expect(exp.subagents[0]!.endReason).toBe("expired");
    expect(exp.timeline.some((t) => t.open)).toBe(false);
    const rec = run([...base, ev("turn_stop", BASE + 20_000, { backgroundTasks: [] })]);
    expect(rec.subagents[0]!.endReason).toBe("reconciled");
    expect(rec.timeline.some((t) => t.open && t.agentId === "a")).toBe(false);
  });
});
