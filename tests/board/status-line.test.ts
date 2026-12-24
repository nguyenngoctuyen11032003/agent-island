import { describe, expect, it } from "vitest";
import type { BoardItem } from "../../src/core/agent-board";
import { statusLine } from "../../src/renderer/agents/board/model";
import { makeBt } from "../../src/renderer/agents/board/i18n";

const item = (need: BoardItem["need"], detail: string): BoardItem => ({ sessionId: "s", name: "s", identity: { agent: "claude", place: "terminal", background: false } as BoardItem["identity"], status: "needs", need, detail, since: 0, helpers: 0, permIds: [], startedAt: 0 });

describe("AG-08: dòng trạng thái không lặp 'Xin quyền'", () => {
  const bt = makeBt("vi");
  it("quyền: chỉ còn tên công cụ; câu hỏi/kế hoạch bỏ tên công cụ kỹ thuật; lời nhắn thường giữ nguyên", () => {
    expect(statusLine(item("permission", "Xin quyền: Bash"), bt)).toEqual({ head: "Xin quyền", text: "Bash" });
    expect(statusLine(item("question", "Xin quyền: AskUserQuestion"), bt).text).toBeUndefined();
    expect(statusLine(item("plan", "Xin quyền: ExitPlanMode"), bt).text).toBeUndefined();
    expect(statusLine(item("input", "Chọn nhánh nào?"), bt).text).toBe("Chọn nhánh nào?");
  });
});
