import { describe, expect, it } from "vitest";
import { buildRoster, DONE_WINDOW_MS, ERROR_ATTENTION_MS, EMPTY_ROSTER, MAX_LISTED_DONE, PREPARING_MS, rosterActivities, sessionsAwaitingChildren, SILENT_MS, STATE_PRIORITY, UNIT_STATES, type RosterPermission } from "../../src/core/agent-roster";
import { arbitrate } from "../../src/core/arbiter";
import { reduce } from "../../src/core/reducer";
import type { Session } from "../../src/core/types";
import { BASE, ev, oracleOpen, perm, replay, run } from "./replay";

const sessionsOf = (...s: Session[]) => s.map(({ seen: _s, ...x }) => ({ ...x, displayName: x.projectName }));
const T = (s: Session | undefined, p: RosterPermission[] = [], now = BASE + 10_000) => buildRoster(s ? sessionsOf(s) : [], p, now);

describe("buildRoster: đơn vị cơ bản", () => {
  it("không có gì → mọi số bằng 0, attention=false", () => {
    const r = buildRoster([], [], BASE);
    expect(r.active).toBe(0);
    expect(r.attention).toBe(false);
    for (const k of UNIT_STATES) expect(r.totals[k]).toBe(0);
    expect(EMPTY_ROSTER.sessions).toEqual([]);
  });
  it("một phiên đang chạy (có công cụ) = 1 agent đang chạy; vừa gõ prompt chưa có công cụ = đang chuẩn bị", () => {
    const prep = T(run([ev("prompt", BASE)]), [], BASE + 1000);
    expect(prep.totals.preparing).toBe(1);
    expect(prep.working).toBe(1);
    const s = run([ev("prompt", BASE), ev("tool_start", BASE + 2000, { toolName: "Bash", toolUseId: "a", toolSummary: "npm test" })]);
    const r = T(s, [], BASE + 3000);
    expect(r.totals).toMatchObject({ running: 1, preparing: 0 });
    expect(r.sessions[0]!.units[0]).toMatchObject({ kind: "main", state: "running", action: "Bash: npm test" });
  });
  it("đang chuẩn bị quá ngưỡng mà vẫn chưa có công cụ → đang chạy (suy nghĩ)", () => {
    expect(T(run([ev("prompt", BASE)]), [], BASE + PREPARING_MS + 1).totals).toMatchObject({ running: 1, preparing: 0 });
  });
  it("phiên ended và phiên ẩn không có đơn vị nào", () => {
    const s = run([ev("prompt", BASE), ev("session_end", BASE + 5)]);
    expect(T(s).sessions).toEqual([]);
    const h = { ...sessionsOf(run([ev("prompt", BASE)]))[0]!, hidden: true };
    expect(buildRoster([h], [], BASE + 10).sessions).toEqual([]);
  });
  it("xong gần đây = done; quá cửa sổ → rơi khỏi tổng (idle), không tăng vô hạn", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 100)]);
    expect(T(s, [], BASE + 200).totals.done).toBe(1);
    const old = T(s, [], BASE + 100 + DONE_WINDOW_MS + 1);
    expect(old.totals.done).toBe(0);
    expect(old.totals.idle).toBe(1);
    expect(old.active).toBe(0);
  });
  it("phiên stale = im lặng, không tính là đang hoạt động", () => {
    const s = { ...run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Bash", toolUseId: "q" })]), state: "stale" as const };
    const r = T(s);
    expect(r.totals.silent).toBe(1);
    expect(r.active).toBe(0);
  });
  it("idle_prompt sau khi xong KHÔNG phải 'cần bạn'", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 1), ev("notification", BASE + 2, { notificationType: "idle_prompt", message: "waiting for input" })]);
    expect(T(s).attention).toBe(false);
  });
});

describe("buildRoster: subagent", () => {
  const withSubs = (n: number, extra: Parameters<typeof ev>[0][] = []) => {
    let s = run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Agent", toolUseId: "ag" })]);
    for (let i = 0; i < n; i++) s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}`, agentType: "general-purpose" }));
    for (const x of extra) void x;
    return s;
  };
  it("1 phiên + 4 subagent = 5 agent đang hoạt động (không còn '1')", () => {
    const r = T(withSubs(4));
    expect(r.active).toBe(5);
    expect(r.subagentsActive).toBe(4);
    expect(r.sessionsActive).toBe(1);
    expect(r.sessions[0]!.units.map((u) => u.name)).toEqual(["demo", "general-purpose #1", "general-purpose #2", "general-purpose #3", "general-purpose #4"]);
  });
  it("10 subagent: 11 đơn vị; sau Stop của agent chính (done) tác vụ vẫn đang chạy → agent chính 'đợi con', KHÔNG báo 'xong'", () => {
    const s = reduce(withSubs(10), ev("turn_stop", BASE + 5000, { backgroundTasks: Array.from({ length: 10 }, (_, i) => ({ id: `g${i}`, type: "subagent", status: "running" })) }));
    expect(s.state).toBe("done");
    const r = T(s);
    expect(r.active).toBe(11);
    expect(r.totals.done).toBe(0);
    expect(r.sessions[0]!.units[0]).toMatchObject({ kind: "main", state: "running", awaitingChildren: true });
  });
  it("subagent xong → done, xong lỗi (tool cuối thất bại) → failed; cũ hơn cửa sổ → biến mất", () => {
    let s = withSubs(3);
    s = reduce(s, ev("tool_start", BASE + 100, { toolName: "Bash", toolUseId: "b", agentId: "g1" }));
    s = reduce(s, ev("tool_end", BASE + 200, { toolName: "Bash", toolUseId: "b", agentId: "g1", ok: false }));
    s = reduce(s, ev("subagent_stop", BASE + 300, { agentId: "g1" }));
    s = reduce(s, ev("subagent_stop", BASE + 400, { agentId: "g2" }));
    const r = T(s, [], BASE + 1000);
    expect(r.totals).toMatchObject({ failed: 1, done: 1 });
    expect(r.subagentsActive).toBe(1);
    const later = T(s, [], BASE + 400 + DONE_WINDOW_MS + 1);
    expect(later.totals.failed + later.totals.done).toBe(0);
  });
  it("im lặng quá SILENT_MS → silent (không tính hoạt động); quá hạn dài → biến mất; công cụ còn mở → vẫn chạy", () => {
    let s = withSubs(2);
    s = reduce(s, ev("tool_start", BASE + 100, { toolName: "Bash", toolUseId: "long", agentId: "g0" }));
    s = reduce(s, ev("tool_start", BASE + 100, { toolName: "Read", toolUseId: "r", agentId: "g1" }));
    s = reduce(s, ev("tool_end", BASE + 110, { toolName: "Read", toolUseId: "r", agentId: "g1", ok: true }));
    const quiet = T(s, [], BASE + SILENT_MS + 1000);
    const byAgent = (rr: typeof quiet, id: string) => rr.sessions[0]!.units.find((u) => u.agentId === id)!;
    expect(byAgent(quiet, "g0").state).toBe("running"); // lệnh dài vẫn chạy
    expect(byAgent(quiet, "g1").state).toBe("silent");
    const later = T(s, [], BASE + 25 * 60_000);
    expect(later.sessions[0]!.units.find((u) => u.agentId === "g1")!.state).toBe("silent"); // vẫn im lặng (reducer.tick mới đóng khi PID không rõ)
    const gone = T(s, [], BASE + 5 * 60 * 60_000);
    expect(gone.sessions[0]!.units.find((u) => u.agentId === "g1")).toBeUndefined();
    expect(gone.sessions[0]!.units.find((u) => u.agentId === "g0")).toBeUndefined(); // công cụ mở > 4 giờ cũng thôi
    expect(byAgent(later, "g0").state).toBe("running"); // lệnh dài 25 phút vẫn chạy
  });
  it("subagent mồ côi (phiên ended) không bao giờ là 'đang chạy'", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 1, { agentId: "a" }), ev("session_end", BASE + 9)]);
    const r = T(s);
    expect(r.sessions).toEqual([]);
    expect(r.active).toBe(0);
  });
  it("danh sách đã xong có trần MAX_LISTED_DONE nhưng tổng vẫn đếm đủ", () => {
    let s = run([ev("prompt", BASE)]);
    for (let i = 0; i < 40; i++) { s = reduce(s, ev("subagent_start", BASE + 10 + i * 2, { agentId: `d${i}` })); s = reduce(s, ev("subagent_stop", BASE + 11 + i * 2, { agentId: `d${i}` })); }
    const r = T(s, [], BASE + 5000);
    expect(r.totals.done).toBe(40);
    expect(r.sessions[0]!.units.length).toBe(1 + MAX_LISTED_DONE);
    expect(r.sessions[0]!.moreDone).toBe(40 - MAX_LISTED_DONE);
  });
});

describe("buildRoster: cần bạn", () => {
  const live = (n: number) => {
    let s = run([ev("prompt", BASE)]);
    for (let i = 0; i < n; i++) s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}`, agentType: "general-purpose" }));
    return s;
  };
  it("yêu cầu quyền của agent chính → 1 đơn vị needsYou(permission) kèm permId và thời gian chờ", () => {
    const s = live(0);
    const p = perm("s1", "Bash", BASE + 500);
    const r = T(s, [p], BASE + 5500);
    expect(r.totals.needsYou).toBe(1);
    expect(r.attention).toBe(true);
    expect(r.needs[0]).toMatchObject({ sessionId: "s1", reason: "permission", permId: p.id, waitedMs: 5000 });
  });
  it("lý do theo công cụ: AskUserQuestion = question, ExitPlanMode = plan; nhiều yêu cầu cùng một agent = MỘT đơn vị (ưu tiên plan > question > permission)", () => {
    const s = live(0);
    const q = T(s, [perm("s1", "AskUserQuestion", BASE + 1)]);
    expect(q.needs[0]!.reason).toBe("question");
    const pl = T(s, [perm("s1", "ExitPlanMode", BASE + 1)]);
    expect(pl.needs[0]!.reason).toBe("plan");
    const many = T(s, [perm("s1", "Bash", BASE + 1), perm("s1", "AskUserQuestion", BASE + 2), perm("s1", "ExitPlanMode", BASE + 3)]);
    expect(many.totals.needsYou).toBe(1);
    expect(many.needs[0]!.reason).toBe("plan");
    expect(many.needs[0]!.permIds).toHaveLength(3);
    expect(many.pendingPermissions).toBe(3);
  });
  it("yêu cầu quyền của subagent gắn ĐÚNG subagent (agent chính không bị tính thêm); 10 subagent, 5 người xin quyền", () => {
    const s = live(10);
    const perms = [0, 1, 2].map((i) => perm("s1", "Write", BASE + 100 + i, `g${i}`)).concat([3, 4].map((i) => perm("s1", "AskUserQuestion", BASE + 200 + i, `g${i}`)));
    // phiên cũng bị đánh dấu waiting bởi thông báo tổng hợp "Xin quyền" (không có agent_id): không được tạo thêm đơn vị cần bạn
    const w = reduce(s, ev("notification", BASE + 300, { notificationType: "permission_prompt", message: "Xin quyền: Write" }));
    const r = T(w, perms, BASE + 1000);
    expect(r.totals.needsYou).toBe(5);
    expect(r.needsByReason).toMatchObject({ permission: 3, question: 2, plan: 0 });
    expect(r.sessions[0]!.units[0]).toMatchObject({ kind: "main", state: "running", awaitingChildren: true });
    expect(r.totals.running + r.totals.preparing).toBe(1 + 5); // agent chính + 5 subagent còn lại
    expect(r.active).toBe(11);
  });
  it("yêu cầu quyền của subagent chưa biết (mất SubagentStart): vẫn hiện một đơn vị cần bạn", () => {
    const r = T(live(0), [perm("s1", "Write", BASE + 1, "ghost", "Explore")]);
    expect(r.totals.needsYou).toBe(1);
    expect(r.sessions[0]!.units.find((u) => u.agentId === "ghost")).toMatchObject({ state: "needsYou", type: "Explore", inferred: true });
  });
  it("yêu cầu quyền của phiên không có trong danh sách: vẫn đòi chú ý", () => {
    const r = buildRoster([], [perm("lạ", "Bash", BASE)], BASE + 1);
    expect(r.attention).toBe(true);
    expect(r.needs[0]!.sessionId).toBe("lạ");
  });
  it("thông báo cần người dùng mà không có yêu cầu quyền (terminal đang hỏi) → needsYou theo lý do thông báo", () => {
    for (const [type, msg, reason] of [["permission_prompt", "Claude needs your permission to use Bash", "permission"], ["elicitation_dialog", "Server needs input", "question"], ["agent_needs_input", "Claude needs your input", "input"]] as const) {
      const s = run([ev("prompt", BASE), ev("notification", BASE + 5, { notificationType: type, message: msg })]);
      const r = T(s);
      expect(r.needs[0], type).toMatchObject({ reason, since: BASE + 5 });
    }
  });
  it("thông báo của subagent (có agent_id) → đúng subagent cần bạn, agent chính không", () => {
    let s = live(2);
    s = reduce(s, ev("notification", BASE + 50, { notificationType: "elicitation_dialog", message: "?", agentId: "g1" }));
    const r = T(s);
    expect(r.totals.needsYou).toBe(1);
    expect(r.needs[0]).toMatchObject({ agentId: "g1", reason: "question" });
  });
  it("StopFailure → agent chính cần bạn (error) trong ERROR_ATTENTION_MS, sau đó thôi", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 10, { ok: false, message: "Lỗi: rate_limit" })]);
    expect(T(s, [], BASE + 20).needs[0]).toMatchObject({ reason: "error" });
    expect(T(s, [], BASE + 10 + ERROR_ATTENTION_MS + 1).attention).toBe(false);
  });
  it("needs sắp theo ai chờ lâu nhất trước", () => {
    const s = live(3);
    const r = T(s, [perm("s1", "Bash", BASE + 900, "g2"), perm("s1", "Bash", BASE + 100, "g0"), perm("s1", "Bash", BASE + 500, "g1")]);
    expect(r.needs.map((n) => n.agentId)).toEqual(["g0", "g1", "g2"]);
  });
  it("hai phiên: cần bạn ở phiên nào cũng hiện, phiên cần bạn xếp đầu", () => {
    const a = run([ev("prompt", BASE)]);
    const b = run([{ ...ev("prompt", BASE), sessionId: "s2", cwd: "C:\\work\\other" }]);
    const r = buildRoster(sessionsOf(a, b), [perm("s2", "Bash", BASE + 5)], BASE + 100);
    expect(r.sessions.map((x) => x.sessionId)).toEqual(["s2", "s1"]);
    expect(r.sessions[0]!.state).toBe("needsYou");
  });
});

describe("buildRoster: ưu tiên và bất biến", () => {
  it("thứ tự ưu tiên: needsYou > running > preparing > failed > done", () => {
    const o = (["needsYou", "running", "preparing", "failed", "done"] as const).map((k) => STATE_PRIORITY[k]);
    expect([...o].sort((a, b) => b - a)).toEqual(o);
    expect(STATE_PRIORITY.done).toBeGreaterThan(STATE_PRIORITY.silent);
  });
  function rng(seed: number) { let x = seed >>> 0; return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
  it("ngẫu nhiên: tổng các trạng thái = số đơn vị, mỗi yêu cầu quyền thuộc đúng một need, không đột biến đầu vào, kết quả JSON thuần và xác định", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = rng(seed);
      const sessions: Session[] = [];
      let now = BASE;
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
        let s: Session | undefined;
        const sid = `sess${k}`;
        for (let i = 0; i < 60; i++) {
          now += Math.floor(r() * 4000);
          const a = `a${Math.floor(r() * 8)}`;
          const t = Math.floor(r() * 11);
          const base = { sessionId: sid };
          const e = t === 0 ? ev("prompt", now, base) : t === 1 || t === 2 ? ev("subagent_start", now, { ...base, agentId: a, agentType: "g" }) : t === 3 ? ev("subagent_stop", now, { ...base, agentId: a }) : t === 4 ? ev("tool_start", now, { ...base, toolName: "Read", toolUseId: `u${i}`, agentId: a })
            : t === 5 ? ev("tool_end", now, { ...base, toolName: "Read", toolUseId: `u${i - 1}`, ok: r() < 0.7, agentId: a }) : t === 6 ? ev("notification", now, { ...base, notificationType: "permission_prompt", message: "Xin quyền: Bash", ...(r() < 0.5 ? { agentId: a } : {}) })
            : t === 7 ? ev("turn_stop", now, { ...base, backgroundTasks: r() < 0.5 ? [] : undefined }) : t === 8 && r() < 0.15 ? ev("session_end", now, base) : ev("tool_start", now, { ...base, toolName: "Bash", toolUseId: `b${i}` });
          s = reduce(s, e);
        }
        sessions.push(s!);
      }
      const perms: RosterPermission[] = [];
      for (const s of sessions) for (let i = 0; i < Math.floor(r() * 4); i++) perms.push(perm(s.id, ["Bash", "AskUserQuestion", "ExitPlanMode"][Math.floor(r() * 3)]!, now - Math.floor(r() * 5000), r() < 0.6 ? `a${Math.floor(r() * 8)}` : undefined));
      const input = sessionsOf(...sessions);
      const frozen = JSON.stringify([input, perms]);
      const at = now + Math.floor(r() * 30 * 60_000);
      const out = buildRoster(input, perms, at);
      expect(JSON.stringify([input, perms])).toBe(frozen);
      expect(JSON.stringify(buildRoster(input, perms, at))).toBe(JSON.stringify(out));
      expect(JSON.parse(JSON.stringify(out))).toEqual(out);
      const units = out.sessions.reduce((n, x) => n + UNIT_STATES.reduce((m, k) => m + x.counts[k], 0), 0);
      expect(UNIT_STATES.reduce((n, k) => n + out.totals[k], 0)).toBe(units);
      expect(out.active).toBe(out.totals.preparing + out.totals.running + out.totals.needsYou);
      expect(out.needs.length).toBe(out.totals.needsYou);
      expect(out.attention).toBe(out.totals.needsYou > 0);
      const visible = new Set(out.sessions.map((x) => x.sessionId));
      const wanted = perms.filter((p) => visible.has(p.sessionId)).map((p) => p.id).sort((a, b) => a - b);
      expect(out.needs.flatMap((n) => n.permIds).sort((a, b) => a - b)).toEqual(wanted);
      for (const s of out.sessions) { expect(s.units.filter((u) => u.kind === "main")).toHaveLength(1); expect(new Set(s.units.map((u) => u.key)).size).toBe(s.units.length); }
      for (const k of UNIT_STATES) expect(out.totals[k]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("chuỗi hook thật → roster", () => {
  it("8 subagent nền: ở MỌI bước, số subagent đang hoạt động == đáp án độc lập; tối đa 7; kết thúc = 0 và agent chính 'xong'", () => {
    const steps = replay("claude-8-subagents-background.json");
    let max = 0;
    steps.forEach((x, i) => {
      const r = buildRoster(sessionsOf(x.session!), [], x.now);
      const want = oracleOpen(steps, i).length;
      expect(r.subagentsActive, `bước ${i} ${String(x.rec.payload.hook_event_name)}`).toBe(want);
      max = Math.max(max, r.subagentsActive);
      if (want > 0) expect(r.active, `bước ${i}`).toBe(want + 1); // agent chính + subagent
    });
    expect(max).toBe(7);
    const last = steps.findLast((x) => x.session!.state !== "ended")!;
    expect(steps.at(-1)!.session!.state).toBe("ended"); // SessionEnd cuối cùng: phiên rời roster
    expect(buildRoster(sessionsOf(steps.at(-1)!.session!), [], steps.at(-1)!.now).active).toBe(0);
    const end = buildRoster(sessionsOf(last.session!), [], last.now);
    expect(end.subagentsActive).toBe(0);
    expect(end.totals.done).toBe(1 + 8);
  });
  it("lỗi gốc: sau hook Stop (còn 4 subagent), công thức CŨ (đếm phiên 'running') cho 0 trong khi roster cho 5", () => {
    const steps = replay("claude-8-subagents-background.json");
    const i = steps.findIndex((x) => x.rec.payload.hook_event_name === "Stop");
    const s = steps[i]!.session!;
    const legacyCount = sessionsOf(s).filter((x) => x.state === "running").length; // snapshot.ts cũ: running.length
    expect(legacyCount).toBe(0);
    const r = buildRoster(sessionsOf(s), [], steps[i]!.now);
    expect(r.working).toBe(5);
  });
  it("lỗi gốc: giữa lúc 7 subagent chạy song song công thức cũ luôn cho 1 (đếm phiên)", () => {
    const steps = replay("claude-8-subagents-background.json");
    const k = steps.findIndex((_, i) => oracleOpen(steps, i).length === 7);
    const s = steps[k]!.session!;
    expect(sessionsOf(s).filter((x) => x.state === "running").length).toBe(1);
    expect(buildRoster(sessionsOf(s), [], steps[k]!.now).working).toBe(8);
  });
});

describe("sessionsAwaitingChildren", () => {
  it("phiên đã Stop mà subagent nền còn chạy được đánh dấu; xong hết thì không", () => {
    let s = run([ev("prompt", BASE), ev("subagent_start", BASE + 10, { agentId: "a" }), ev("turn_stop", BASE + 20_000, { backgroundTasks: [{ id: "a", type: "subagent", status: "running" }] })]);
    expect([...sessionsAwaitingChildren(T(s, [], BASE + 21_000))]).toEqual(["s1"]);
    s = reduce(s, ev("subagent_stop", BASE + 22_000, { agentId: "a" }));
    s = reduce(s, ev("turn_stop", BASE + 23_000, { backgroundTasks: [] }));
    expect(sessionsAwaitingChildren(T(s, [], BASE + 24_000)).size).toBe(0);
  });
});

describe("rosterActivities và trọng tài", () => {
  const live = (n: number) => { let s = run([ev("prompt", BASE), ev("tool_start", BASE + 1, { toolName: "Bash", toolUseId: "x", toolSummary: "npm test" })]); for (let i = 0; i < n; i++) s = reduce(s, ev("subagent_start", BASE + 10 + i, { agentId: `g${i}` })); return s; };
  it("running.count = số AGENT (gồm subagent); 1 phiên giữ nguyên chữ cũ (tên + việc đang làm)", () => {
    const one = rosterActivities(T(live(0), [], BASE + 1000));
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ key: "running", priority: 1, persistent: true });
    expect((one[0]!.data as { count: number }).count).toBe(1);
    expect(one[0]!.summary).toMatchObject({ text: "demo", sub: "Bash: npm test" });
    const ten = rosterActivities(T(live(10), [], BASE + 1000));
    expect((ten[0]!.data as { count: number; subagents: number }).count).toBe(11);
    expect((ten[0]!.data as { subagents: number }).subagents).toBe(10);
    expect(ten[0]!.summary.text).toBe("11 đang chạy");
  });
  it("data.roster là JSON thuần và đủ để dựng lại huy hiệu", () => {
    const [a] = rosterActivities(T(live(4), [], BASE + 1000));
    const data = a!.data as { roster: unknown };
    expect(JSON.parse(JSON.stringify(data.roster))).toEqual(data.roster);
  });
  it("needs-you mức 3 (cao hơn running, thấp hơn 'chờ' mức 4); không có đơn vị cần bạn thì không có hoạt động này", () => {
    expect(rosterActivities(T(live(2), [], BASE + 1000)).some((a) => a.key === "needs-you")).toBe(false);
    const acts = rosterActivities(T(live(2), [perm("s1", "Write", BASE + 50, "g0"), perm("s1", "AskUserQuestion", BASE + 60, "g1")], BASE + 1000));
    const n = acts.find((a) => a.key === "needs-you")!;
    expect(n.priority).toBe(3);
    expect(n.summary.text).toBe("2 cần bạn");
    expect(n.summary.sub).toBe("1 xin quyền · 1 câu hỏi");
    expect((n.data as { count: number }).count).toBe(2);
    expect(acts.find((a) => a.key === "running")!.priority).toBe(1);
  });
  it("cần bạn thắng đang chạy ở viên thuốc, nhưng KHÔNG đổi hành vi khẩn: 'chờ' mức 4 vẫn là chính và tự bung; needs-you không tự bung", () => {
    const rosterActs = rosterActivities(T(live(2), [perm("s1", "Write", BASE + 50, "g0")], BASE + 1000));
    const wait = { moduleId: "agents", key: "wait:s1", priority: 4 as const, persistent: true, createdAt: BASE + 40, summary: { icon: "agent", text: "demo", tone: "wait" as const } };
    const withWait = arbitrate({ activities: [wait, ...rosterActs], now: BASE + 1000, dnd: false });
    const withoutRoster = arbitrate({ activities: [wait], now: BASE + 1000, dnd: false });
    expect(withWait.primary?.key).toBe("wait:s1");
    expect(withWait.mode).toBe(withoutRoster.mode);
    expect(withWait.mode).toBe("notice");
    const only = arbitrate({ activities: rosterActs, now: BASE + 1000, dnd: false });
    expect(only.primary?.key).toBe("needs-you");
    expect(only.mode).toBe("compact");
    const runningOnly = arbitrate({ activities: rosterActs.filter((a) => a.key === "running"), now: BASE + 1000, dnd: false });
    expect(runningOnly.primary?.key).toBe("running");
  });
});
