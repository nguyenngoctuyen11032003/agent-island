// app/notices.ts: tin từ phiên mới thấy, tên hiển thị trong hộp thư, "Mở" mục agent đưa phiên lên trước.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reduce } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

const h = vi.hoisted(() => ({
  sessions: new Map<string, unknown>(), perms: [] as unknown[], sent: [] as Array<[string, unknown]>,
  focus: vi.fn(async (_: string) => ({ ok: true }) as { ok: boolean; message?: string }),
}));
vi.mock("../../src/main/app/context", () => ({
  broker: { list: () => h.perms, release: () => {}, onDecided: () => {}, onClosed: () => {} },
  ctx: { island: {}, settings: { language: "vi", sound: true, hiddenProjects: [], features: {} } },
  dnd: () => false, modOn: () => false,
  store: { all: () => [...h.sessions.values()], get: (id: string) => h.sessions.get(id) },
}));
vi.mock("../../src/main/app/snapshot", () => ({
  agentRoster: () => ({}), pushState: () => {},
  views: () => [...(h.sessions.values() as Iterable<Session>)].map((s, i) => ({ id: s.id, displayName: i ? `demo #${i + 1}` : "demo" })),
}));
vi.mock("../../src/main/app/session-focus", () => ({ focusSession: h.focus }));
vi.mock("../../src/main/app/agents-hub", () => ({ hub: {} }));
vi.mock("../../src/main/app/snooze-state", () => ({ dueHandlers: [], snoozer: { cancel: () => {} }, snoozedUntil: () => undefined }));
vi.mock("../../src/main/integrate", () => ({ safeSend: (_w: unknown, ch: string, data: unknown) => h.sent.push([ch, data]) }));
vi.mock("../../src/main/modules/inbox", () => ({ inboxTap: {} }));

import { createAgentNotices } from "../../src/main/app/notices";
import { inboxTap } from "../../src/main/modules/inbox";
import type { AgentEvent as InboxAgentEvent } from "../../src/main/inbox/sources/agent";

const apply = (id: string, type: AgentEvent["type"], x: Partial<AgentEvent> = {}) => {
  const before = new Map(h.sessions) as Map<string, Session>;
  h.sessions.set(id, reduce(before.get(id), { sessionId: id, type, ts: Date.now(), source: "cli", cwd: "C:\\w\\demo", ...x }));
  return before;
};
const inbox: InboxAgentEvent[] = [];
const news = () => h.sent.filter(([c]) => c === "news");

beforeEach(() => { h.sessions.clear(); h.perms = []; h.sent.length = 0; inbox.length = 0; h.focus.mockClear(); inboxTap.agent = (e) => inbox.push(e); });

describe("phiên mà sự kiện ĐẦU TIÊN đã cần bạn (AG-13)", () => {
  it("chờ bạn: có mục hộp thư (kèm câu hỏi) và chuông", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "notification", { notificationType: "agent_needs_input", message: "Chọn nhánh nào?" }));
    expect(inbox).toMatchObject([{ type: "waiting", sessionId: "a", project: "demo", detail: "Chọn nhánh nào?" }]);
    expect(news()).toHaveLength(1);
  });
  it("yêu cầu quyền là sự kiện đầu: có chuông, mục hộp thư chỉ một (đi qua onPermission)", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "notification", { notificationType: "permission_prompt", message: "Xin quyền: Bash" }));
    expect(news()).toHaveLength(1);
    expect(inbox).toHaveLength(0);
  });
  it("phiên mới đang chạy hoặc xong thường: im lặng", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "prompt", { message: "việc" }));
    n.onStoreChange(apply("b", "turn_stop"));
    expect(inbox).toHaveLength(0);
    expect(news()).toHaveLength(0);
  });
});

describe("tên và chi tiết trong hộp thư (AG-07)", () => {
  it("hai tab cùng dự án khác tên; quyền kèm lệnh xin chạy", () => {
    const n = createAgentNotices();
    apply("a", "prompt", { message: "a" }); apply("b", "prompt", { message: "b" });
    n.onPermission({ id: 1, sessionId: "a", tool: "Bash", target: "npm test", createdAt: 1 } as never, "demo", "claude", "cli");
    n.onPermission({ id: 2, sessionId: "b", tool: "AskUserQuestion", target: "", questions: [{ question: "Dùng SQLite?" }], createdAt: 2 } as never, "demo", "claude", "cli");
    expect(inbox).toMatchObject([{ project: "demo", detail: "npm test" }, { project: "demo #2", detail: "Dùng SQLite?" }]);
  });
});

describe("Mở mục agent", () => {
  it("phiên còn thì focus đúng phiên; không còn thì false; focus hỏng thì toast", async () => {
    createAgentNotices().attach();
    apply("a", "prompt");
    expect(inboxTap.openAgent!("khong-co")).toBe(false);
    expect(inboxTap.openAgent!("a")).toBe(true);
    expect(h.focus).toHaveBeenCalledWith("a");
    h.focus.mockResolvedValueOnce({ ok: false, message: "Không thấy cửa sổ" });
    inboxTap.openAgent!("a");
    await new Promise((r) => setTimeout(r, 0));
    expect(h.sent).toContainEqual(["toast", "Không thấy cửa sổ"]);
  });
});

describe("âm báo của phiên", () => {
  const cues = () => news().map(([, d]) => (d as { cue?: string; cancel?: string }));
  const ago = (ms: number) => ({ ts: Date.now() - ms });
  it("xong một việc dài: có âm “xong” dù không tạo mục hộp thư", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "prompt", { message: "việc", ...ago(60_000) }));
    n.onStoreChange(apply("a", "turn_stop"));
    expect(cues()).toMatchObject([{ cue: "done" }]);
    expect(inbox).toHaveLength(0);
  });
  it("trả lời xong yêu cầu thì giao diện được bảo dừng tiếng “cần bạn”", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "prompt", { message: "việc", ...ago(1_000) }));
    n.onStoreChange(apply("a", "notification", { notificationType: "agent_needs_input", message: "?" }));
    n.onStoreChange(apply("a", "prompt", { message: "trả lời" }));
    expect(cues()).toMatchObject([{ cue: "need" }, { cancel: "need" }]);
  });
  it("phiên bị ẩn thì im", () => {
    const n = createAgentNotices();
    n.onStoreChange(apply("a", "prompt", { message: "việc", ...ago(60_000) }));
    const before = apply("a", "turn_stop");
    (h.sessions.get("a") as Session).hidden = true;
    n.onStoreChange(before);
    expect(news()).toHaveLength(0);
  });
});

describe("yêu cầu MỚI ngay sau khi vừa trả lời", () => {
  it("vẫn có tiếng ngay, kể cả khi đã tắt nhắc lại (không bị cửa sổ chống trùng 8 giây nuốt)", () => {
    vi.useFakeTimers();
    try {
      const n = createAgentNotices();
      const ask = () => n.onStoreChange(apply("a", "notification", { notificationType: "agent_needs_input", message: "?" }));
      n.onStoreChange(apply("a", "prompt", { message: "việc" }));
      ask();
      vi.advanceTimersByTime(2_500);
      n.onStoreChange(apply("a", "prompt", { message: "trả lời" }));
      vi.advanceTimersByTime(500);
      ask();
      expect(news().filter(([, d]) => (d as { cue?: string }).cue === "need")).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });
});
