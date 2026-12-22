import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatWorkPrompt } from "../../src/core/agent-mode-args";
import { agentUnsafeReasons } from "../../src/main/providers/safety";
import { CWD, L, noCu, rig } from "./helpers";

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
    const a = r.spawned[0]!.args.join(" ");
    expect(a).toContain("-s workspace-write");
    expect(a).not.toContain("danger-full-access");
    expect(agentUnsafeReasons("codex", r.spawned[0]!.args)).toEqual([]);
    expect(r.procs[0]!.text).toContain("ĐƯỢC GIAO TỪ CUỘC TRÒ CHUYỆN");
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

  it("đang làm dở mà có việc mới ⇒ bận (không chồng hai agent lên máy)", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    expect(await r.svc.start({ ...go, convId: "c2" })).toMatchObject({ ok: false, code: "busy" });
  });

  it("người dùng dừng giữa chừng ⇒ vẫn báo về chat (không im lặng)", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.svc.stop("user");
    expect(r.results).toEqual([expect.objectContaining({ convId: "c1", ok: false, text: "Đã dừng theo yêu cầu của bạn." })]);
  });

  it("lỗi của CLI ⇒ báo lỗi về chat", async () => {
    const r = withResults({ settings: { enabled: false } });
    await r.svc.start({ ...go, provider: "claude" });
    r.procs[0]!.out(L.end("Not logged in · Please run /login", { is_error: true, subtype: "error_during_execution" }));
    expect(r.results).toHaveLength(1);
    expect(r.results[0]!.ok).toBe(false);
  });

  it("phiên điều khiển máy người dùng ĐÃ đồng ý thì dùng luôn; chưa có thì không tự mở phiên", async () => {
    const mcp = { claudeArgs: ["--mcp-config", '{"mcpServers":{"agent-island-cu":{}}}', "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: [], env: {} };
    let proposed = 0;
    const on = withResults({ settings: { enabled: false }, cu: noCu({ available: () => true, active: () => true, mcp: () => mcp }) });
    await on.svc.start({ ...go, provider: "claude" });
    expect(on.spawned[0]!.args).toContain("--mcp-config");
    const off = withResults({ settings: { enabled: false }, cu: noCu({ available: () => true, active: () => false, propose: async () => { proposed++; return true; } }) });
    await off.svc.start({ ...go, provider: "claude" });
    expect(off.spawned[0]!.args).not.toContain("--mcp-config");
    expect(proposed).toBe(0);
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
