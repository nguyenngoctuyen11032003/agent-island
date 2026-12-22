import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_DEFAULTS, AGENT_LIMIT_BOUNDS } from "../../src/core/agent-mode";
import { CWD, L, rig } from "./helpers";

/** G3 C-B1/B2: chạm trần không chỉ báo lý do dừng mà kèm phần đã làm + cách làm tiếp; trần tính theo LƯỢT, không cộng dồn qua các lượt nối tiếp. */
type Res = { convId: string; ok: boolean; text: string; provider: string; model?: string };
const withResults = (over: Parameters<typeof rig>[0] = {}) => {
  const results: Res[] = [];
  const r = rig({ ...over, deps: { ...(over.deps ?? {}), chatResult: (x) => { results.push(x); } } });
  return { ...r, results };
};
const go = { task: "dọn thư mục Downloads theo loại tệp", cwd: CWD, chat: true, level: "full", convId: "c1" } as const;
const flush = () => vi.advanceTimersByTimeAsync(100);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("chạm trần: báo cáo kèm tiến độ dở dang", () => {
  it("quá số bước: báo về chat có lý do + phần model đã nói + các bước gần nhất + cách làm tiếp", async () => {
    const r = withResults({ settings: { maxSteps: 3 } });
    await r.svc.start({ ...go, provider: "claude" });
    const p = r.procs[0]!;
    p.out(L.delta("Đã chia Downloads thành 3 nhóm: ảnh, tài liệu, nén. Đang chuyển nhóm ảnh.")[1]);
    for (let i = 0; i < 5; i++) p.out(L.tool(`t${i}`, "Bash", { command: `move file${i}.jpg Pictures` }));
    await flush();
    expect(r.results).toHaveLength(1);
    const t = r.results[0]!;
    expect(t.ok).toBe(false);
    expect(t.text).toMatch(/giới hạn số bước/);
    expect(t.text).toContain("Đã chia Downloads thành 3 nhóm");
    expect(t.text).toContain("file1.jpg");
    expect(t.text).toMatch(/làm tiếp/i);
    expect(r.svc.view()?.summary).toContain("Đã chia Downloads");
  });
  it("hết thời gian: cũng kèm tiến độ; người dùng dừng tay thì không gợi ý làm tiếp", async () => {
    const r = withResults({ settings: { maxMinutes: 2 } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.delta("Đang quét 1200 tệp.")[1]);
    r.procs[0]!.out(L.tool("a", "Glob", { pattern: "**/*" }));
    await vi.advanceTimersByTimeAsync(2 * 60_000 + 500);
    expect(r.results[0]!.text).toMatch(/giới hạn thời gian/);
    expect(r.results[0]!.text).toContain("Đang quét 1200 tệp.");
    expect(r.results[0]!.text).toMatch(/làm tiếp/i);

    const u = withResults();
    await u.svc.start({ ...go, provider: "claude" });
    u.procs[0]!.out(L.delta("Đang làm.")[1]);
    u.svc.stop("user");
    expect(u.results[0]!.text).toContain("Đã dừng theo yêu cầu");
    expect(u.results[0]!.text).not.toMatch(/làm tiếp/i);
  });
  it("tiếng Anh", async () => {
    const r = withResults({ settings: { maxSteps: 1 }, deps: { lang: () => "en" } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.delta("Sorted the images.")[1]);
    r.procs[0]!.out(L.tool("a", "Bash", { command: "x" }));
    r.procs[0]!.out(L.tool("b", "Bash", { command: "y" }));
    await flush();
    expect(r.results[0]!.text).toMatch(/step limit/);
    expect(r.results[0]!.text).toContain("Sorted the images.");
    expect(r.results[0]!.text).toMatch(/continue/i);
  });
});

describe("trần tính theo LƯỢT (không cộng dồn qua các lượt nối tiếp)", () => {
  it("lượt 2 của cùng cuộc trò chuyện có đủ ngân sách bước mới", async () => {
    const r = withResults({ settings: { maxSteps: 3 } });
    await r.svc.start({ ...go, provider: "claude" });
    const p = r.procs[0]!;
    for (let i = 0; i < 3; i++) p.out(L.tool(`a${i}`, "Read", { file_path: `f${i}` }));
    p.out(L.end("xong lượt 1"));
    await flush();
    expect(r.svc.view()?.state).toBe("followup");
    expect((await r.svc.start({ ...go, task: "làm tiếp phần hai" })).ok).toBe(true);
    for (let i = 0; i < 3; i++) p.out(L.tool(`b${i}`, "Read", { file_path: `g${i}` }));
    await flush();
    expect(r.svc.view()?.state).toBe("running"); // 3 bước của lượt 2, chưa vượt trần 3
    expect(r.svc.view()?.usage.steps).toBe(3); // hiển thị theo lượt
    p.out(L.tool("b9", "Read", { file_path: "g9" }));
    await flush();
    expect(r.svc.view()).toMatchObject({ state: "stopped", stopReason: "steps" });
  });
  it("hạn thời gian được tính lại mỗi lượt", async () => {
    const r = withResults({ settings: { maxMinutes: 2 } });
    await r.svc.start({ ...go, provider: "claude" });
    await vi.advanceTimersByTimeAsync(90_000);
    r.procs[0]!.out(L.end("xong lượt 1"));
    await flush();
    await r.svc.start({ ...go, task: "tiếp" });
    await vi.advanceTimersByTimeAsync(90_000); // tổng 3 phút > 2 phút, nhưng lượt 2 mới chạy 1,5 phút
    expect(r.svc.view()?.state).toBe("running");
    await vi.advanceTimersByTimeAsync(40_000);
    expect(r.svc.view()).toMatchObject({ state: "stopped", stopReason: "minutes" });
  });
});

describe("trần mặc định cho việc làm thật", () => {
  it("mặc định 120 bước / 45 phút; trần cứng giữ nguyên", () => {
    expect(AGENT_DEFAULTS.maxSteps).toBe(120);
    expect(AGENT_DEFAULTS.maxMinutes).toBe(45);
    expect(AGENT_LIMIT_BOUNDS.maxSteps.max).toBe(500);
    expect(AGENT_LIMIT_BOUNDS.maxMinutes.max).toBe(240);
    expect(AGENT_LIMIT_BOUNDS.maxScreenshots.max).toBe(300);
  });
});
