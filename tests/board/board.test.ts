import { describe, expect, it } from "vitest";
import { normalizeHook, type HookEnvelope } from "../../src/adapters/hooks";
import { boardActivities, boardTooltip, buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { identify, identityLabel, isBackgroundSession, placeOf } from "../../src/core/agent-identity";
import { buildRoster, type RosterPermission } from "../../src/core/agent-roster";
import type { AgentEvent, HostInfo, Session } from "../../src/core/types";
import { BASE, ev, perm, run } from "../roster/replay";

const view = (s: Session, extra: Partial<BoardSessionInput> = {}): BoardSessionInput => {
  const { seen: _seen, ...x } = s;
  return { ...x, displayName: x.projectName, ...extra };
};
const board = (list: BoardSessionInput[], perms: RosterPermission[] = [], now = BASE + 10_000, opts = {}) =>
  buildBoard(list, buildRoster(list as never, perms, now), now, opts);
const host = (h: HostInfo): Partial<AgentEvent> => ({ host: h });
const sid = (id: string, h?: HostInfo) => ({ sessionId: id, ...(h ? host(h) : {}) });

describe("agent-identity: tên chuẩn + nơi chạy", () => {
  it("Claude Code trong panel VS Code, terminal, Windows Terminal, terminal VS Code, app", () => {
    expect(identityLabel(identify({ source: "vscode", host: { entrypoint: "claude-vscode", attended: true } }))).toBe("Claude Code · VS Code");
    expect(identityLabel(identify({ source: "cli", host: { entrypoint: "cli", attended: true } }))).toBe("Claude Code · Terminal");
    expect(identityLabel(identify({ source: "cli", host: { entrypoint: "cli", wtSession: true } }))).toBe("Claude Code · Windows Terminal");
    expect(identityLabel(identify({ source: "cli", host: { entrypoint: "cli", termProgram: "vscode", vscode: true } }))).toBe("Claude Code · Terminal VS Code");
    expect(identityLabel(identify({ source: "desktop", host: { entrypoint: "claude-desktop" } }))).toBe("Claude app");
  });
  it("Codex theo originator: CLI / VS Code / app; codex exec là chạy nền", () => {
    expect(identityLabel(identify({ source: "codex", agent: "codex", host: { entrypoint: "codex-cli", wtSession: true } }))).toBe("Codex · Windows Terminal");
    expect(identityLabel(identify({ source: "codex", agent: "codex", host: { entrypoint: "codex-vscode", vscode: true } }))).toBe("Codex · VS Code");
    expect(identityLabel(identify({ source: "codex", agent: "codex", host: { entrypoint: "codex-app" } }))).toBe("Codex app");
    expect(isBackgroundSession({ source: "codex", agent: "codex", host: { entrypoint: "codex-exec" } })).toBe(true);
  });
  it("phiên con `claude -p` KẾ THỪA entrypoint của cha nhưng ATTENDED=0 → chạy nền (đã quan sát thật)", () => {
    const child = { source: "vscode" as const, host: { entrypoint: "claude-vscode", vscode: true, attended: false } };
    expect(isBackgroundSession(child)).toBe(true);
    expect(placeOf(child)).toBe("background");
    // Bản cũ chưa có ATTENDED: `claude -p` chạy thẳng có entrypoint sdk-cli.
    expect(isBackgroundSession({ source: "cli", host: { entrypoint: "sdk-cli" } })).toBe(true);
    // Không đủ thông tin → coi là phiên thật (không giấu nhầm).
    expect(isBackgroundSession({ source: "cli" })).toBe(false);
    expect(isBackgroundSession({ source: "cli", host: { entrypoint: "cli" } })).toBe(false);
  });
  it("hook truyền `attended` vào host của sự kiện", () => {
    const env: HookEnvelope = { v: 1, ts: BASE, env: { entrypoint: "claude-vscode", attended: false }, payload: { hook_event_name: "SessionStart", session_id: "x", cwd: "C:\\w\\a" } };
    expect(normalizeHook(env)?.host?.attended).toBe(false);
    const env2: HookEnvelope = { ...env, env: { entrypoint: "cli" } };
    expect(normalizeHook(env2)?.host && "attended" in normalizeHook(env2)!.host!).toBe(false);
  });
});

describe("buildBoard: mỗi phiên chính = một dòng, đúng một trạng thái", () => {
  it("phiên có 3 subagent đang chạy chỉ là 1 dòng 'đang chạy' với 3 agent phụ", () => {
    const s = run([
      ev("prompt", BASE, { message: "Sửa lỗi đăng nhập" }),
      ev("tool_start", BASE + 100, { toolName: "Agent", toolUseId: "t1" }),
      ...["a1", "a2", "a3"].map((id, i) => ev("subagent_start", BASE + 200 + i, { agentId: id, agentType: "Explore" })),
      ev("tool_start", BASE + 300, { toolName: "Grep", toolUseId: "g1", agentId: "a1" }),
    ]);
    const b = board([view(s)]);
    expect(b.items).toHaveLength(1);
    expect(b.items[0]).toMatchObject({ status: "running", helpers: 3, task: "Sửa lỗi đăng nhập" });
    expect(b.counts).toMatchObject({ running: 1, needs: 0 });
  });
  it("subagent xin quyền → CHÍNH phiên cha 'cần bạn', ghi rõ agent phụ nào", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 10, { agentId: "a1", agentType: "general-purpose" })]);
    const b = board([view(s)], [perm("s1", "Bash", BASE + 50, "a1", "general-purpose")]);
    expect(b.items).toHaveLength(1);
    expect(b.items[0]).toMatchObject({ status: "needs", need: "permission", needFrom: "general-purpose" });
    expect(b.items[0]!.permIds).toHaveLength(1);
  });
  it("agent chính Stop mà agent phụ nền còn chạy → vẫn 'đang chạy' (đợi agent phụ), không phải 'xong'", () => {
    const s = run([ev("prompt", BASE), ev("subagent_start", BASE + 10, { agentId: "a1" }), ev("tool_start", BASE + 20, { toolName: "Read", toolUseId: "r", agentId: "a1" }), ev("turn_stop", BASE + 30)]);
    const it = board([view(s)], [], BASE + 1000).items[0]!;
    expect(it).toMatchObject({ status: "running", awaitingChildren: true });
  });
  it("xong + AI hỏi lại, chưa xem → 'cần bạn' (hỏi bạn); đã xem → 'xong' kèm dấu đã hỏi", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 100, { followUp: { kind: "question", excerpt: "Bạn có muốn tôi commit không?" } })]);
    const a = board([view(s)]).items[0]!;
    expect(a).toMatchObject({ status: "needs", need: "reply", detail: "Bạn có muốn tôi commit không?" });
    const b = board([view(s, { seenAt: BASE + 200 })]).items[0]!;
    expect(b).toMatchObject({ status: "done", asked: true, unseen: false });
  });
  it("lượt lỗi chưa xem → cần bạn (lỗi)", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 100, { ok: false, message: "Lỗi: rate limit" })]);
    expect(board([view(s)]).items[0]).toMatchObject({ status: "needs", need: "error" });
    expect(board([view(s, { seenAt: BASE + 101 })]).items[0]).toMatchObject({ status: "done", failed: true });
  });
  it("xong thường: 'xong' + chưa xem, cho tới khi mở phiên/nhảy cửa sổ", () => {
    const s = run([ev("prompt", BASE), ev("turn_stop", BASE + 4000)]);
    expect(board([view(s)]).items[0]).toMatchObject({ status: "done", unseen: true, turnMs: 4000 });
    expect(board([view(s)]).counts.unseen).toBe(1);
    expect(board([view(s, { seenAt: BASE + 5000 })]).items[0]).toMatchObject({ status: "done", unseen: false });
    // Xem TRƯỚC khi lượt mới xong không tính là đã xem kết quả mới.
    expect(board([view(s, { seenAt: BASE + 1 })]).items[0]!.unseen).toBe(true);
  });
  it("chờ duyệt ở terminal (không có thẻ trong broker) → cần bạn với lời nhắn", () => {
    const s = run([ev("prompt", BASE), ev("notification", BASE + 10, { notificationType: "permission_prompt", message: "Claude needs your permission to use Bash" })]);
    expect(board([view(s)]).items[0]).toMatchObject({ status: "needs", need: "permission", detail: "Claude needs your permission to use Bash" });
  });
  it("phiên vừa mở chưa giao việc → rảnh (không phải đang chạy)", () => {
    const s = run([ev("session_start", BASE)]);
    expect(board([view(s)], [], BASE + 1000).items[0]!.status).toBe("idle");
  });
  it("phiên chạy nền bị ẩn (đếm riêng); hiện khi bật; vẫn hiện nếu đang giữ yêu cầu quyền", () => {
    const main = run([ev("prompt", BASE, sid("m", { entrypoint: "claude-vscode", attended: true }))]);
    const child = run([ev("prompt", BASE + 5, sid("c", { entrypoint: "claude-vscode", attended: false }))]);
    const b = board([view(main), view(child)]);
    expect(b.items.map((i) => i.sessionId)).toEqual(["m"]);
    expect(b.background).toBe(1);
    expect(board([view(main), view(child)], [], BASE + 10_000, { showBackground: true }).items).toHaveLength(2);
    const withPerm = board([view(main), view(child)], [perm("c", "Bash", BASE + 20)]);
    expect(withPerm.items.map((i) => i.sessionId).sort()).toEqual(["c", "m"]);
    expect(withPerm.background).toBe(0);
  });
  it("thứ tự: cần bạn (chặn trước, chờ lâu trước) > đang chạy (theo lúc mở) > xong (chưa xem, mới nhất trước) > rảnh", () => {
    const run1 = run([ev("prompt", BASE, sid("r1"))]);
    const run2 = run([ev("prompt", BASE - 5000, sid("r2"))]);
    const done = run([ev("prompt", BASE, sid("d1")), ev("turn_stop", BASE + 50, sid("d1"))]);
    const reply = run([ev("prompt", BASE, sid("q1")), ev("turn_stop", BASE + 10, { ...sid("q1"), followUp: { kind: "offer", excerpt: "Chạy test luôn nhé?" } })]);
    const wait = run([ev("prompt", BASE, sid("w1")), ev("notification", BASE + 500, { ...sid("w1"), notificationType: "permission_prompt", message: "x" })]);
    const idle = run([ev("session_start", BASE - 99_000, sid("i1"))]);
    const b = board([run1, run2, done, reply, wait, idle].map((s) => view(s)));
    expect(b.items.map((i) => i.sessionId)).toEqual(["w1", "q1", "r2", "r1", "d1", "i1"]);
    expect(b.counts).toMatchObject({ needs: 2, running: 2, done: 1, idle: 1 });
    expect(b.needsByReason).toMatchObject({ permission: 1, reply: 1 });
  });
  it("hoạt động island đếm theo PHIÊN: 1 phiên + 10 subagent = '1 đang chạy'; chỉ cần bạn CHẶN mới giữ island", () => {
    const s = run([ev("prompt", BASE), ...Array.from({ length: 10 }, (_, i) => ev("subagent_start", BASE + 10 + i, { agentId: `a${i}` }))]);
    const acts = boardActivities(board([view(s)]));
    expect(acts.find((a) => a.key === "running")!.data).toMatchObject({ count: 1, subagents: 10 });
    const reply = run([ev("prompt", BASE, sid("q")), ev("turn_stop", BASE + 10, { ...sid("q"), followUp: { kind: "offer", excerpt: "?" } })]);
    expect(boardActivities(board([view(reply)])).some((a) => a.key === "needs-you")).toBe(false);
    expect(boardTooltip(board([view(s), view(reply)]))).toBe("Agent Island — 2 phiên: 1 cần bạn, 1 đang chạy");
  });
  it("3 phiên chính độc lập (khác dự án) + 10 subagent của phiên đầu = count 3, KHÔNG gộp nhầm; subagent vẫn 10", () => {
    const s1 = run([ev("prompt", BASE, sid("r1")), ...Array.from({ length: 10 }, (_, i) => ev("subagent_start", BASE + 10 + i, { ...sid("r1"), agentId: `a${i}` }))]);
    const s2 = run([ev("prompt", BASE + 1, sid("r2"))]);
    const s3 = run([ev("prompt", BASE + 2, sid("r3"))]);
    const b = board([view(s1), view(s2), view(s3)]);
    expect(b.items.map((i) => i.sessionId)).toEqual(["r1", "r2", "r3"]);
    expect(boardActivities(b).find((a) => a.key === "running")!.data).toMatchObject({ count: 3, subagents: 10 });
  });
  it("tên trùng (khi tên đặt tay trùng nhau) được đánh số theo lúc mở", () => {
    const a = run([ev("prompt", BASE, sid("a"))]);
    const b2 = run([ev("prompt", BASE + 10, sid("b"))]);
    const b = buildBoard([view(a), view(b2)], buildRoster([view(a), view(b2)] as never, [], BASE + 100), BASE + 100, { nameOf: () => "Web" });
    expect(b.items.map((i) => i.dup)).toEqual([undefined, 2]);
  });
});
