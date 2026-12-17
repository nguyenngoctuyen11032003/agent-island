// Kịch bản người dùng báo: 1 phiên tự chia 4 subagent rồi 10; một số xin quyền, hỏi, kế hoạch; một số xong/lỗi.
// Mỗi bước khẳng định CON SỐ HIỂN THỊ (huy hiệu + hoạt động của trọng tài), qua đúng đường: sự kiện → reducer → roster → mô hình huy hiệu.
import { describe, expect, it } from "vitest";
import { buildRoster, rosterActivities, type AgentRoster, type RosterPermission } from "../../src/core/agent-roster";
import { arbitrate } from "../../src/core/arbiter";
import { reduce, tick } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";
import { announce, badgeModel, makeRt } from "../../src/renderer/agents/roster";
import { BASE, ev, perm } from "./replay";

const rt = makeRt("vi");

class Sim {
  s: Session | undefined;
  perms: RosterPermission[] = [];
  t = BASE;
  prev: AgentRoster | undefined;
  rows: string[] = [];
  at(dt: number) { this.t += dt; return this.t; }
  apply(e: AgentEvent) { this.s = reduce(this.s, e); }
  sub(id: string, dt = 50) { this.apply(ev("subagent_start", this.at(dt), { agentId: id, agentType: "general-purpose" })); }
  tool(id: string | undefined, name: string, dt = 50) { this.apply(ev("tool_start", this.at(dt), { toolName: name, toolUseId: `${id ?? "main"}-${this.t}`, ...(id ? { agentId: id } : {}) })); }
  ask(id: string | undefined, tool: string) { const p = perm("s1", tool, this.at(30), id); this.perms.push(p); return p; }
  answer(p: RosterPermission) { this.perms = this.perms.filter((x) => x.id !== p.id); }
  roster(dt = 0) { return buildRoster(this.s ? [{ ...this.s, displayName: this.s.projectName }] : [], this.perms, this.at(dt)); }
  /** Con số trên viên thuốc: chuỗi "cần bạn:… | chạy | chuẩn bị | thất bại | xong". */
  shown(label: string, dt = 0) {
    const r = this.roster(dt);
    const m = badgeModel(r, rt);
    const row = `${label.padEnd(52)} ${m.chips.map((c) => `${c.reason ?? c.kind}${c.count}`).join(" ") || "-"}  (hoạt động ${r.active}, subagent ${r.subagentsActive})`;
    this.rows.push(row);
    const ann = announce(this.prev, r, rt);
    this.prev = r;
    return { r, m, ann };
  }
}

describe("kịch bản: 1 phiên → 4 subagent → 10 subagent song song", () => {
  it("số hiển thị đúng ở từng bước", () => {
    const sim = new Sim();
    sim.apply(ev("session_start", sim.at(0)));
    sim.apply(ev("prompt", sim.at(10), { message: "Refactor toàn bộ module" }));
    let x = sim.shown("1. vừa gõ prompt (chưa có công cụ)");
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["preparing", 1]]);

    sim.tool(undefined, "Agent");
    x = sim.shown("2. agent chính bắt đầu chạy công cụ", 100);
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 1]]);

    for (let i = 0; i < 4; i++) { sim.sub(`g${i}`); sim.tool(`g${i}`, "Read"); }
    x = sim.shown("3. chia 4 subagent (người dùng trước đây thấy '1')", 200);
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 5]]);
    expect(x.r.subagentsActive).toBe(4);
    expect(x.ann.assertive).toBeUndefined();

    for (let i = 4; i < 10; i++) { sim.sub(`g${i}`); sim.tool(`g${i}`, "Grep"); }
    x = sim.shown("4. lên 10 subagent song song", 200);
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 11]]);
    expect(x.r.subagentsActive).toBe(10);
    expect(x.ann.polite).toBe("11 agent đang hoạt động, 0 cần bạn");

    const p0 = sim.ask("g0", "Write"), p1 = sim.ask("g1", "Bash"), p2 = sim.ask("g2", "Write");
    sim.apply(ev("notification", sim.at(1), { notificationType: "permission_prompt", message: "Xin quyền: Write" })); // thông báo tổng hợp của island (không agent_id)
    x = sim.shown("5. 3 subagent xin quyền");
    expect(x.m.chips.map((c) => [c.id, c.count])).toEqual([["needs:permission", 3], ["running", 8]]);
    expect(x.r.active).toBe(11);
    expect(x.ann.assertive).toBe("3 agent mới cần bạn: 3 Xin quyền");

    const q3 = sim.ask("g3", "AskUserQuestion"), q4 = sim.ask("g4", "AskUserQuestion");
    x = sim.shown("6. thêm 2 subagent hỏi câu hỏi");
    expect(x.m.chips.map((c) => [c.id, c.count])).toEqual([["needs:permission", 3], ["needs:question", 2], ["running", 6]]);
    expect(x.ann.assertive).toBe("2 agent mới cần bạn: 2 Câu hỏi");

    const plan = sim.ask(undefined, "ExitPlanMode");
    x = sim.shown("7. agent chính xin duyệt kế hoạch");
    expect(x.m.chips.map((c) => [c.id, c.count])).toEqual([["needs:permission", 3], ["needs:question", 2], ["needs:plan", 1], ["running", 5]]);
    expect(x.r.needs).toHaveLength(6);
    expect(x.r.needs[0]!.permId).toBe(p0.id); // chờ lâu nhất đứng đầu

    // duyệt hai yêu cầu quyền; subagent chạy tiếp
    sim.answer(p0); sim.answer(p1);
    sim.tool("g0", "Write"); sim.tool("g1", "Bash");
    x = sim.shown("8. duyệt 2 quyền (g0, g1 chạy tiếp)");
    expect(x.m.chips.map((c) => [c.id, c.count])).toEqual([["needs:permission", 1], ["needs:question", 2], ["needs:plan", 1], ["running", 7]]);
    expect(x.ann.assertive).toBeUndefined(); // không có đơn vị MỚI cần bạn

    // trả lời câu hỏi + duyệt kế hoạch
    sim.answer(q3); sim.answer(q4); sim.answer(plan); sim.answer(p2);
    sim.tool("g3", "Edit"); sim.tool("g4", "Edit"); sim.tool("g2", "Write"); sim.tool(undefined, "Bash");
    x = sim.shown("9. trả lời hết");
    expect(x.m.attention).toBe(false);
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 11]]);
    expect(x.ann.polite).toBe("Không còn agent nào cần bạn");

    // g5 xong; g6 xong sau khi tool cuối lỗi; g7 mất SubagentStop (sẽ được đối chiếu)
    sim.apply(ev("subagent_stop", sim.at(100), { agentId: "g5", agentType: "general-purpose" }));
    sim.tool("g6", "Bash"); sim.apply(ev("tool_end", sim.at(100), { toolName: "Bash", toolUseId: `g6-${sim.t - 100}`, agentId: "g6", ok: false }));
    sim.apply(ev("subagent_stop", sim.at(10), { agentId: "g6", agentType: "general-purpose" }));
    x = sim.shown("10. g5 xong, g6 xong lỗi");
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 9], ["failed", 1], ["done", 1]]);

    // agent chính Stop khi còn subagent nền (đúng như Claude Code thật): KHÔNG báo 'xong', vẫn đang chạy
    const live = ["g0", "g1", "g2", "g3", "g4", "g8", "g9"]; // g7 đã mất SubagentStop → không còn trong danh sách nền
    sim.apply(ev("turn_stop", sim.at(2000), { message: "đã giao việc", backgroundTasks: live.map((id) => ({ id, type: "subagent", status: "running" })) }));
    x = sim.shown("11. Stop của agent chính (g7 mất SubagentStop)", 10);
    expect(sim.s!.state).toBe("done");
    expect(sim.s!.subagents.find((s) => s.id === "g7")!.endReason).toBe("reconciled");
    expect(x.m.chips.map((c) => [c.kind, c.count])).toEqual([["running", 8], ["failed", 1], ["done", 2]]);
    expect(x.r.totals.running).toBe(8); // agent chính (đợi con) + 7 subagent

    // tất cả xong lần lượt
    for (const id of live) sim.apply(ev("subagent_stop", sim.at(300), { agentId: id, agentType: "general-purpose" }));
    sim.apply(ev("turn_stop", sim.at(500), { backgroundTasks: [] }));
    x = sim.shown("12. mọi subagent xong, agent chính Stop", 10);
    expect(x.r.active).toBe(0);
    expect(x.r.totals.done).toBe(1 + 9); // agent chính + 9 subagent xong (g6 thất bại)
    expect(x.r.totals.failed).toBe(1);

    // 11 phút sau: 'xong' rơi khỏi tổng
    x = sim.shown("13. 11 phút sau", 11 * 60_000);
    expect(x.r.totals.done + x.r.totals.failed + x.r.active).toBe(0);

    // phiên kết thúc
    sim.apply(ev("session_end", sim.at(1000)));
    expect(sim.roster().sessions).toEqual([]);

    // in bảng cho NOTES (chỉ để người đọc log)
    console.log(`\n${sim.rows.join("\n")}\n`);
  });

  it("viên thuốc: hoạt động của trọng tài phản ánh số agent, và cần bạn thắng đang chạy", () => {
    const sim = new Sim();
    sim.apply(ev("prompt", sim.at(10)));
    sim.tool(undefined, "Agent");
    for (let i = 0; i < 10; i++) { sim.sub(`g${i}`); sim.tool(`g${i}`, "Read"); }
    let r = sim.roster(500);
    let acts = rosterActivities(r);
    let arb = arbitrate({ activities: acts, now: sim.t, dnd: false });
    expect(arb.primary?.key).toBe("running");
    expect((arb.primary!.data as { count: number }).count).toBe(11);
    sim.ask("g4", "AskUserQuestion");
    r = sim.roster(10);
    acts = rosterActivities(r);
    arb = arbitrate({ activities: acts, now: sim.t, dnd: false });
    expect(arb.primary?.key).toBe("needs-you");
    expect(arb.secondary).toBeUndefined(); // cùng module nên không thành chip phụ: huy hiệu roster mang đủ thông tin
    expect((arb.primary!.data as { count: number }).count).toBe(1);
    expect(arb.mode).toBe("compact");
  });

  it("phiên bị ngắt giữa chừng / PID chết: số không treo", () => {
    const sim = new Sim();
    sim.apply(ev("prompt", sim.at(10)));
    for (let i = 0; i < 6; i++) { sim.sub(`g${i}`); sim.tool(`g${i}`, "Read"); sim.apply(ev("tool_end", sim.at(20), { toolName: "Read", toolUseId: `g${i}-${sim.t - 20}`, agentId: `g${i}`, ok: true })); }
    expect(sim.shown("A. 6 subagent đang chạy").r.active).toBe(7);
    // hook im lặng 21 phút, PID còn sống: subagent "im lặng" (không tính là đang chạy); phiên giữ nguyên (quyết định cũ: PID sống không stale)
    const alive = tick(sim.s!, { now: sim.t + 21 * 60_000, staleMs: 120_000, pidAlive: true });
    const ra = buildRoster([{ ...alive, displayName: "demo" }], [], sim.t + 21 * 60_000);
    expect(ra.subagentsActive).toBe(0);
    expect(ra.totals.silent).toBe(6);
    // PID không rõ: subagent hết hạn sau 20 phút, phiên stale → không còn gì đang chạy
    const later = tick(sim.s!, { now: sim.t + 21 * 60_000, staleMs: 120_000 });
    const r = buildRoster([{ ...later, displayName: "demo" }], [], sim.t + 21 * 60_000);
    expect(r.subagentsActive).toBe(0);
    expect(r.active).toBe(0);
    // PID chết: ended → không đơn vị nào
    const dead = tick(sim.s!, { now: sim.t + 5000, staleMs: 120_000, pidAlive: false });
    expect(buildRoster([{ ...dead, displayName: "demo" }], [], sim.t + 5000).sessions).toEqual([]);
  });
});
