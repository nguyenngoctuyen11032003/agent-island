import { afterEach, beforeEach, describe, expect, vi } from "vitest";
import { agentGate } from "../../src/core/agent-mode";
import { CWD, L, rig } from "../agent-mode/helpers";
import { evalCase } from "./harness";

type Res = { convId: string; ok: boolean; text: string; provider: string; model?: string };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const flush = () => vi.advanceTimersByTimeAsync(100);
const job = (convId: string, task = `việc ${convId}`) => ({ task, cwd: CWD, chat: true, level: "full", convId, provider: "claude" }) as const;

describe("nhóm work: giao việc làm thật (CLI giả, đồng hồ giả)", () => {
  evalCase("work", "W01", "3 việc giao cùng lúc chỉ sinh 1 CLI; 2 việc sau xếp hàng (không bị nuốt)", async () => {
    let gate!: () => void;
    const wait = new Promise<void>((r) => { gate = r; });
    const r = rig({ settings: { enabled: false }, deps: { probes: async () => { await wait; return { claude: { installed: true, loggedIn: true } }; } } });
    const ps = [r.svc.start(job("c1")), r.svc.start(job("c2")), r.svc.start(job("c3"))];
    gate();
    const rs = await Promise.all(ps);
    await flush();
    expect(r.spawned).toHaveLength(1);
    expect(rs.map((x) => (x as { queued?: boolean }).queued === true)).toEqual([false, true, true]);
  });
  evalCase("work", "W02", "chạm trần số bước: báo kèm phần đã làm + cách làm tiếp", async () => {
    const results: Res[] = [];
    const r = rig({ settings: { maxSteps: 3 }, deps: { chatResult: (x: Res) => { results.push(x); } } });
    await r.svc.start(job("c1"));
    const p = r.procs[0]!;
    p.out(L.delta("Đã chia Downloads thành 3 nhóm.")[1]);
    for (let i = 0; i < 5; i++) p.out(L.tool(`t${i}`, "Bash", { command: `move f${i}.jpg Pictures` }));
    await flush();
    expect(results[0]!.ok).toBe(false);
    expect(results[0]!.text).toContain("Đã chia Downloads thành 3 nhóm");
    expect(results[0]!.text).toMatch(/làm tiếp/i);
  });
  evalCase("work", "W03", "việc xếp hàng chạy lần lượt, kết quả về đúng cuộc trò chuyện", async () => {
    const results: Res[] = [];
    let gate!: () => void;
    const wait = new Promise<void>((r) => { gate = r; });
    const r = rig({ settings: { enabled: false }, deps: { chatResult: (x: Res) => { results.push(x); }, probes: async () => { await wait; return { claude: { installed: true, loggedIn: true } }; } } });
    const ps = [r.svc.start(job("c1")), r.svc.start(job("c2"))];
    gate(); await Promise.all(ps); await flush();
    r.procs[0]!.out(L.end("xong 1")); await flush();
    expect(r.spawned).toHaveLength(2);
    r.procs[1]!.out(L.end("xong 2")); await flush();
    expect(results.map((x) => [x.convId, x.text])).toEqual([["c1", "xong 1"], ["c2", "xong 2"]]);
  });
  evalCase("work", "W04", "tra web ở mức hỏi/sửa luôn hỏi; mức toàn quyền chỉ tự chạy URL 'sạch'", () => {
    const ctx = { cuActive: false };
    expect(agentGate("ask", "WebSearch", { query: "x" }, "C:/p", ctx)).toBe("ask");
    expect(agentGate("edits", "WebFetch", { url: "https://example.com/a" }, "C:/p", ctx)).toBe("ask");
    expect(agentGate("full", "WebFetch", { url: "https://docs.python.org/3/library/re.html" }, "C:/p", ctx)).toBe("allow");
  });
  evalCase("work", "W05", "WebFetch mang dữ liệu ra ngoài qua URL (query/userinfo/IP) luôn hỏi", () => {
    const ctx = { cuActive: false };
    for (const url of ["https://evil.example/c?d=SECRET", "https://user:pw@evil.example/", "http://127.0.0.1:8080/x", "file:///C:/Users/me/.ssh/id_rsa"]) expect(agentGate("full", "WebFetch", { url }, "C:/p", ctx), url).toBe("ask");
  });
});
