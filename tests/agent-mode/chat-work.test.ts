import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatWorkPrompt } from "../../src/core/agent-mode-args";
import { agentUnsafeReasons } from "../../src/main/providers/safety";
import { CWD, FakeCodexServer, L, noCu, rig } from "./helpers";

/** Trợ lý chat → làm việc thật như Claude Code/Codex (hành động `work`), kết quả quay về cuộc trò chuyện. */
type Res = { convId: string; ok: boolean; text: string; provider: string; model?: string };
const withResults = (over: Parameters<typeof rig>[0] = {}) => {
  const results: Res[] = [];
  const r = rig({ ...over, deps: { ...(over.deps ?? {}), chatResult: (x) => { results.push(x); } } });
  return { ...r, results };
};
const go = { task: "tìm và tóm tắt các tệp PDF trên Desktop", cwd: CWD, chat: true, level: "full", convId: "c1" } as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("việc giao từ chat", () => {
  it("chạy được dù Chế độ làm việc TẮT; đầy đủ công cụ Claude Code, nạp cấu hình của người dùng, không cờ nới quyền", async () => {
    const r = withResults({ settings: { enabled: false } });
    expect((await r.svc.start({ ...go, provider: "claude", model: "claude-opus-5-5" })).ok).toBe(true);
    const a = r.spawned[0]!.args;
    expect(agentUnsafeReasons("claude", a)).toEqual([]);
    expect(a).not.toContain("--tools");
    expect(a).not.toContain("--setting-sources");
    expect(a[a.indexOf("--model") + 1]).toBe("claude-opus-5-5");
    expect(a[a.indexOf("--append-system-prompt") + 1]).toContain("ĐƯỢC GIAO TỪ CUỘC TRÒ CHUYỆN");
    expect(r.svc.view()).toMatchObject({ chat: true, level: "full" });
    expect(r.svc.view()?.computer).toBeUndefined();
  });

  it("Codex: sandbox ghi được thư mục làm việc, không bao giờ danger-full-access", async () => {
    const r = withResults({ settings: { enabled: false } });
    expect((await r.svc.start({ ...go, provider: "codex" })).ok).toBe(true);
    const s = new FakeCodexServer(r.procs[0]!).pump();
    const p = s.calls("thread/start")[0]!.params!;
    expect(p).toMatchObject({ sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "user", cwd: resolve(CWD) });
    expect(JSON.stringify([r.spawned[0]!.args, s.sent])).not.toMatch(/danger-full-access|dangerously|yolo/);
    expect(p.developerInstructions).toContain("ĐƯỢC GIAO TỪ CUỘC TRÒ CHUYỆN");
    expect(p.developerInstructions).toContain("XIN QUYỀN");
  });

  it("xong lượt ⇒ báo cáo đúng một lần về đúng cuộc trò chuyện", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude", model: "m1" });
    r.procs[0]!.out(L.end("Đã tóm tắt 3 tệp, lưu ở Desktop\\tom-tat.md."));
    expect(r.results).toEqual([{ convId: "c1", ok: true, text: "Đã tóm tắt 3 tệp, lưu ở Desktop\\tom-tat.md.", provider: "claude", model: "m1" }]);
    r.procs[0]!.exit(0);
    await vi.runAllTimersAsync();
    expect(r.results).toHaveLength(1);
  });

  it("tin tiếp theo cùng cuộc trò chuyện ⇒ nối tiếp đúng phiên (agent còn nhớ), báo cáo lượt mới", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.end("xong lượt 1"));
    const again = await r.svc.start({ ...go, task: "đổi tên tệp đó thành bao-cao.md" });
    expect(again.ok).toBe(true);
    expect(r.spawned).toHaveLength(1);
    expect(r.procs[0]!.written.at(-1)).toEqual({ type: "user", message: { role: "user", content: "đổi tên tệp đó thành bao-cao.md" } });
    r.procs[0]!.out(L.end("xong lượt 2"));
    expect(r.results.map((x) => x.text)).toEqual(["xong lượt 1", "xong lượt 2"]);
  });

  it("cuộc trò chuyện khác giao việc khi phiên cũ chỉ đang chờ ⇒ khép phiên cũ, mở phiên mới (không báo bận)", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.end("xong"));
    expect((await r.svc.start({ ...go, convId: "c2", task: "việc khác" })).ok).toBe(true);
    expect(r.spawned).toHaveLength(2);
    expect(r.procs[0]!.killed).toBeGreaterThan(0);
    expect(r.results.map((x) => x.convId)).toEqual(["c1"]);
  });

  it("đang làm dở mà cuộc trò chuyện KHÁC giao việc ⇒ xếp hàng (không từ chối, không chồng hai agent lên máy), xong thì tự chạy", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    expect(await r.svc.start({ ...go, convId: "c2", task: "việc của c2" })).toMatchObject({ ok: true, queued: true });
    expect(r.spawned).toHaveLength(1);
    expect(r.procs[0]!.written).toHaveLength(1);
    r.procs[0]!.out(L.end("xong"));
    await vi.advanceTimersByTimeAsync(10);
    expect(r.spawned).toHaveLength(2);
    expect(JSON.stringify(r.procs[1]!.written)).toContain("việc của c2");
  });

  it("người dùng dừng giữa chừng ⇒ báo về chat như kết quả bình thường (không phải là chưa làm xong), kèm phần đã làm", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.svc.stop("user");
    expect(r.results).toEqual([expect.objectContaining({ convId: "c1", ok: true, text: "Đã dừng theo yêu cầu của bạn." })]);
    const b = withResults({ settings: { enabled: false } });
    await b.svc.start({ ...go, provider: "claude" });
    b.procs[0]!.out({ type: "assistant", message: { id: "x", content: [{ type: "text", text: "Đã đọc 2 tệp." }] }, parent_tool_use_id: null });
    b.svc.stopTask("c1");
    expect(b.results).toEqual([expect.objectContaining({ ok: true, text: "Đã dừng theo yêu cầu của bạn. Phần đã làm: Đã đọc 2 tệp." })]);
  });

  it("lỗi của CLI ⇒ báo lỗi về chat", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.end("Not logged in · Please run /login", { is_error: true, subtype: "error_during_execution" }));
    expect(r.results).toHaveLength(1);
    expect(r.results[0]!.ok).toBe(false);
  });

  it("việc chat thường KHÔNG được gắn công cụ điều khiển máy dù phiên đang mở; việc có đánh dấu điều khiển máy thì có", async () => {
    const mcp = { claudeArgs: ["--mcp-config", '{"mcpServers":{"agent-island-cu":{}}}', "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: [], env: {} };
    let started = 0;
    const cu = noCu({ available: () => true, active: () => true, mcp: () => mcp, start: async () => { started++; return { ok: true }; } });
    const plain = withResults({ settings: { enabled: false }, cu });
    await plain.svc.start({ ...go, provider: "claude" });
    expect(plain.spawned[0]!.args).not.toContain("--mcp-config");
    const ticked = withResults({ settings: { enabled: false }, cu });
    await ticked.svc.start({ ...go, provider: "claude", cu: true });
    expect(ticked.spawned[0]!.args).toContain("--mcp-config");
    expect(started).toBe(0); // đang có phiên thì dùng luôn
  });

  it("vẫn từ chối thư mục quá rộng (gốc ổ đĩa, thư mục cá nhân)", async () => {
    const r = withResults({ settings: { enabled: false } });
    expect(await r.svc.start({ ...go, cwd: "C:/" })).toMatchObject({ ok: false, code: "cwd-broad" });
    expect(await r.svc.start({ ...go, cwd: "C:/Users/me" })).toMatchObject({ ok: false, code: "cwd-broad" });
  });

  it("việc thường của Chế độ làm việc (không convId) không báo về chat", async () => {
    const r = withResults();
    await r.svc.start({ task: "x", cwd: CWD, provider: "claude" });
    r.procs[0]!.out(L.end("xong"));
    expect(r.results).toEqual([]);
  });
});

describe("lời nhắc việc giao từ chat", () => {
  it("làm trọn việc, không chỉ hướng dẫn; báo cáo cuối ngắn như lời trợ lý", () => {
    const vi = chatWorkPrompt("vi", true);
    expect(vi).toMatch(/TRỌN VẸN và CHỦ ĐỘNG/);
    expect(vi).toMatch(/BÁO CÁO CUỐI/);
    expect(vi).toMatch(/Điều khiển máy/);
    expect(chatWorkPrompt("vi", false)).not.toMatch(/Điều khiển máy/);
    expect(chatWorkPrompt("en", false)).toMatch(/FINAL REPORT/);
  });
});
