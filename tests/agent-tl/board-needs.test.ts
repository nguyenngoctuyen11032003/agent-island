import { describe, expect, it } from "vitest";
import { buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce } from "../../src/core/reducer";
import type { Session } from "../../src/core/types";
import { BASE, ev, run } from "../roster/replay";

const view = (s: Session): BoardSessionInput => { const { seen: _seen, ...x } = s; return { ...x, displayName: x.projectName }; };
const board = (list: BoardSessionInput[], now = BASE + 10_000) => buildBoard(list, buildRoster(list as never, [], now), now, {});

describe("board: câu hỏi/lỗi cuối lượt không bị giấu khi còn agent phụ (audit A #4)", () => {
  const withHelper = (stop: Parameters<typeof ev>[2]) => run([
    ev("prompt", BASE + 1),
    ev("subagent_start", BASE + 2, { agentId: "A", agentType: "general-purpose" }),
    ev("turn_stop", BASE + 3, stop),
  ]);

  it("AI hỏi lại ở cuối lượt trong lúc agent phụ còn chạy → Cần bạn (reply), chưa xem", () => {
    const s = withHelper({ followUp: { kind: "question", excerpt: "Bạn muốn dùng Postgres hay SQLite?" } });
    const b = board([view(s)]);
    expect(b.items[0]).toMatchObject({ status: "needs", need: "reply", unseen: true });
    expect(b.counts.needs).toBe(1);
  });

  it("lượt lỗi trong lúc agent phụ còn chạy → Cần bạn (error)", () => {
    const s = withHelper({ ok: false, message: "API lỗi 529" });
    expect(board([view(s)]).items[0]).toMatchObject({ status: "needs", need: "error" });
  });

  it("không có câu hỏi/lỗi → vẫn là Đang chạy (đợi agent phụ)", () => {
    const s = withHelper({});
    expect(board([view(s)]).items[0]).toMatchObject({ status: "running", awaitingChildren: true });
  });

  it("đã xem câu hỏi thì quay về Đang chạy, không đòi lại sự chú ý", () => {
    const s = withHelper({ followUp: { kind: "question", excerpt: "Hỏi gì đó?" } });
    const b = board([{ ...view(s), seenAt: BASE + 5_000 }]);
    expect(b.items[0]!.status).toBe("running");
  });
});

describe("reducer: phiên đã ẩn tự hiện lại khi cần bạn (audit A #3)", () => {
  it("ẩn rồi agent xin quyền → hết ẩn", () => {
    const hidden: Session = { ...run([ev("prompt", 1), ev("turn_stop", 2)]), hidden: true };
    const s = reduce(hidden, ev("notification", 3, { notificationType: "permission_prompt", message: "cần quyền" }));
    expect(s.state).toBe("waiting");
    expect(s.hidden).toBeFalsy();
  });
  it("thông báo không cần người dùng thì vẫn ẩn", () => {
    const hidden: Session = { ...run([ev("prompt", 1), ev("turn_stop", 2)]), hidden: true };
    const s = reduce(hidden, ev("notification", 3, { notificationType: "auth_success", message: "ok" }));
    expect(s.hidden).toBe(true);
  });
});
