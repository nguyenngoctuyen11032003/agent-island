// app/notices.ts + app/snapshot.ts: "xong" thường được giữ tới khi việc nền hết; câu hỏi/lỗi báo ngay; hết hạn thì không báo muộn.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce, tick } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

const h = vi.hoisted(() => ({ sessions: new Map<string, unknown>(), sent: [] as Array<[string, unknown]> }));
const views = () => [...(h.sessions.values() as Iterable<Session>)].map((s) => ({ ...s, displayName: "demo" }));
vi.mock("../../src/main/app/context", () => ({
  broker: { list: () => [], release: () => {}, onDecided: () => {}, onClosed: () => {} },
  ctx: { island: {}, settings: { language: "vi", sound: true, collapseSec: 8, hiddenProjects: [], projectNames: {}, approveFromIsland: false, features: { agents: { notify: { onDone: true } } } } },
  contextBySession: new Map(), dnd: () => false, modOn: (m: string) => m === "agents", mods: {}, shelf: {}, usageTracker: {},
  store: { all: () => [...h.sessions.values()], get: (id: string) => h.sessions.get(id) },
}));
vi.mock("../../src/main/app/session-focus", () => ({ focusSession: async () => ({ ok: true }) }));
vi.mock("../../src/main/app/agents-hub", () => ({ hub: {} }));
vi.mock("../../src/main/app/snooze-state", () => ({ dueHandlers: [], snoozer: { cancel: () => {} }, snoozedUntil: () => undefined }));
vi.mock("../../src/main/app/notice-state", () => ({ isAcked: () => false, sessionSeenAt: () => undefined }));
vi.mock("../../src/main/app/tray", () => ({ refreshTray: () => {} }));
vi.mock("../../src/main/integrate", () => ({ safeSend: (_w: unknown, ch: string, data: unknown) => h.sent.push([ch, data]), alive: () => false, memoOriginator: (f: unknown) => f }));
vi.mock("../../src/main/window", () => ({ layoutFor: () => ({}), pickDisplay: () => ({}) }));
vi.mock("../../src/main/modules/notes", () => ({ defaultNotesDir: () => "" }));
vi.mock("../../src/main/modules/profile", () => ({ noteHidden: () => {}, profileSnapshot: () => undefined, profileView: () => undefined }));
vi.mock("../../src/main/modules/inbox", () => ({ inboxTap: {} }));

import { createAgentNotices } from "../../src/main/app/notices";
import { agentActivities } from "../../src/main/app/snapshot";
import { inboxTap } from "../../src/main/modules/inbox";
import type { AgentEvent as InboxAgentEvent } from "../../src/main/inbox/sources/agent";

const MIN = 60_000;
const inbox: InboxAgentEvent[] = [];
const cues = () => h.sent.filter(([c]) => c === "news").map(([, d]) => (d as { cue?: string }).cue);
// Bỏ thẻ đã hết hạn như trọng tài (core/arbiter.ts).
const popups = () => agentActivities().filter((a) => a.persistent || a.expiresAt === undefined || a.expiresAt > Date.now()).map((a) => a.key.split(":")[0]).filter((k) => k === "done" || k === "ask");
let notices: ReturnType<typeof createAgentNotices>;

const set = (s: Session) => { const before = new Map(h.sessions) as Map<string, Session>; h.sessions.set(s.id, s); notices.onStoreChange(before); };
const apply = (type: AgentEvent["type"], x: Partial<AgentEvent> = {}) => set(reduce(h.sessions.get("a") as Session | undefined, { sessionId: "a", type, ts: Date.now(), source: "cli", cwd: "C:\\w\\demo", ...x }));
const sweep = () => { const s = h.sessions.get("a") as Session; const n = tick(s, { now: Date.now(), staleMs: 120_000, pidAlive: true }); if (n !== s) set(n); };
const wait = (ms: number) => vi.advanceTimersByTime(ms);
const shell = { id: "b1", type: "shell", status: "running", description: "Lay out Word report" };
/** Một lượt dài 1 phút, dừng khi shell nền còn chạy. */
const longTurn = (x: Partial<AgentEvent> = {}) => { apply("prompt", { message: "việc" }); wait(MIN); apply("turn_stop", { backgroundTasks: [shell], ...x }); };

beforeEach(() => { vi.useFakeTimers(); h.sessions.clear(); h.sent.length = 0; inbox.length = 0; inboxTap.agent = (e) => inbox.push(e); notices = createAgentNotices(); });
afterEach(() => vi.useRealTimers());

describe("việc nền còn chạy: giữ 'xong'", () => {
  it("Stop: chưa tiếng, chưa hộp thư, chưa popup; việc nền xong thì báo đúng một lần", () => {
    longTurn();
    expect(cues()).toEqual([]);
    expect(inbox).toEqual([]);
    expect(popups()).toEqual([]);
    wait(5 * MIN);
    apply("tool_end", { toolName: "TaskStop", toolUseId: "t", finishedTasks: ["b1"] });
    expect(cues()).toEqual(["done"]);
    expect(inbox).toMatchObject([{ type: "done" }]);
  });
  it("lượt tổng kết sau thông báo rất ngắn vẫn có tiếng xong (cả việc là việc dài)", () => {
    longTurn();
    wait(5 * MIN);
    apply("prompt", { synthetic: true, finishedTasks: ["b1"], message: "Tác vụ nền báo kết quả" });
    wait(3000);
    apply("tool_start", { toolName: "Read", toolUseId: "r" });
    apply("tool_end", { toolName: "Read", toolUseId: "r" });
    apply("turn_stop", { backgroundTasks: [] });
    expect(cues()).toEqual(["done"]);
    expect(inbox).toMatchObject([{ type: "done" }]);
    expect(popups()).toEqual(["done"]);
  });
  it("câu hỏi cuối lượt báo ngay", () => {
    longTurn({ followUp: { kind: "question", excerpt: "Commit không?" } });
    expect(cues()).toEqual(["need"]);
    expect(inbox).toMatchObject([{ type: "ask" }]);
    expect(popups()).toEqual(["ask"]);
  });
  it("câu hỏi đã báo sau một 'xong' đang hoãn: việc nền hết thì không báo lại", () => {
    longTurn();
    apply("prompt", { message: "tiếp" });
    wait(MIN);
    apply("turn_stop", { backgroundTasks: [shell], followUp: { kind: "question", excerpt: "Commit không?" } });
    wait(MIN);
    apply("tool_end", { toolName: "TaskStop", toolUseId: "t", finishedTasks: ["b1"] });
    expect(cues()).toEqual(["need"]);
    expect(inbox).toMatchObject([{ type: "ask" }]);
    expect(inbox).toHaveLength(1);
  });
  it("lượt lỗi báo ngay", () => {
    longTurn();
    apply("prompt", { message: "tiếp" });
    wait(MIN);
    apply("turn_stop", { ok: false, message: "Lỗi: api" });
    expect(cues()).toEqual(["error"]);
    expect(inbox).toMatchObject([{ type: "ask", failure: true }]);
    expect(popups()).toEqual(["ask"]);
  });
  it("câu hỏi khi agent phụ còn chạy cũng báo ngay", () => {
    apply("prompt", { message: "việc" });
    apply("subagent_start", { agentId: "g" });
    wait(MIN);
    apply("turn_stop", { followUp: { kind: "question", excerpt: "?" }, backgroundTasks: [{ id: "g", type: "subagent", status: "running" }] });
    expect(cues()).toEqual(["need"]);
    expect(popups()).toEqual(["ask"]);
  });
  it("hết hạn: không reo 'xong' muộn, không mục hộp thư", () => {
    longTurn();
    wait(61 * MIN);
    sweep();
    apply("notification", { notificationType: "idle_prompt" });
    expect(cues()).toEqual([]);
    expect(inbox).toEqual([]);
    expect(popups()).toEqual([]);
  });
  it("sau khi hết hạn, lượt mới xong thì báo như thường", () => {
    longTurn();
    wait(61 * MIN);
    sweep();
    longTurn();
    expect(cues()).toEqual(["done"]);
    expect(buildRoster(views(), [], Date.now()).sessions[0]!.units[0]!.state).toBe("done");
  });
});

describe("agent phụ xin quyền sau lượt đã báo", () => {
  const helper = { id: "g", type: "subagent", status: "running" };
  const askPerm = () => apply("notification", { notificationType: "permission_prompt", agentId: "g", message: "Claude needs your permission to use Bash" });
  it.each([
    ["câu hỏi", { followUp: { kind: "question" as const, excerpt: "Commit không?" } }, "need"],
    ["lỗi", { ok: false, message: "Lỗi: api" }, "error"],
  ])("trả lời xong thì không báo lại %s của lượt đó", (_name, ending, cue) => {
    apply("prompt", { message: "việc" });
    wait(5 * MIN);
    apply("turn_stop", { ...ending, backgroundTasks: [shell, helper] });
    wait(MIN);
    askPerm();
    wait(MIN);
    expect(cues().slice(0, 2)).toEqual([cue, "need"]);
    h.sent.length = 0; // phần trên gồm cả tiếng nhắc lại của yêu cầu quyền còn chờ
    apply("subagent_stop", { agentId: "g" });
    expect(inbox.map((e) => e.type)).toEqual(["ask", "waiting"]);
    expect(cues()).toEqual([]);
  });
  it("câu hỏi tới lúc agent phụ đang chờ quyền: trả lời xong vẫn báo đúng một lần", () => {
    apply("prompt", { message: "việc" });
    apply("subagent_start", { agentId: "g" });
    wait(MIN);
    askPerm();
    wait(MIN);
    apply("turn_stop", { followUp: { kind: "question", excerpt: "?" }, backgroundTasks: [helper] });
    wait(MIN);
    apply("subagent_stop", { agentId: "g" });
    expect(inbox.map((e) => e.type)).toEqual(["waiting", "ask"]);
  });
});

describe("tiến trình biến mất", () => {
  const die = () => { const s = h.sessions.get("a") as Session; set(tick(s, { now: Date.now(), staleMs: 120_000, pidAlive: false })); };
  it("lúc đang đợi việc nền: kêu 'dừng giữa chừng'", () => {
    longTurn();
    wait(MIN);
    die();
    expect(cues()).toEqual(["stopped"]);
  });
  it("sau khi đã xong hẳn hoặc việc nền đã hết hạn: im", () => {
    apply("prompt", { message: "việc" });
    wait(MIN);
    apply("turn_stop", { backgroundTasks: [] });
    die();
    expect(cues()).toEqual(["done"]);
    h.sessions.clear(); h.sent.length = 0;
    longTurn();
    wait(61 * MIN);
    sweep();
    die();
    expect(cues()).toEqual([]);
  });
});

describe("island khởi động lại giữa lúc đợi việc nền", () => {
  /** Như tắt rồi mở app: phiên đọc lại từ đĩa, bộ thông báo mới tinh. */
  const restart = () => { h.sessions.set("a", JSON.parse(JSON.stringify(h.sessions.get("a")))); notices = createAgentNotices(); };
  const wrapUp = () => { apply("prompt", { synthetic: true, finishedTasks: ["b1"], message: "Tác vụ nền báo kết quả" }); wait(3000); apply("turn_stop", { backgroundTasks: [] }); };
  it("lượt tổng kết ngắn vẫn có tiếng xong", () => {
    longTurn();
    wait(5 * MIN);
    restart();
    wrapUp();
    expect(cues()).toEqual(["done"]);
  });
  it("việc đã tổng kết xong thì lượt ngắn kế tiếp không kêu (không tính từ đầu việc cũ)", () => {
    longTurn();
    wait(5 * MIN);
    wrapUp();
    h.sent.length = 0;
    wait(MIN);
    apply("prompt", { message: "hỏi nhanh" });
    wait(3000);
    apply("turn_stop", { backgroundTasks: [] });
    expect(cues()).toEqual([]);
  });
});
