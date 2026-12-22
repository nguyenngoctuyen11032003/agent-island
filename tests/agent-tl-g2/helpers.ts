// Dựng bảng agent giả cho test G2 (không cần reducer/roster): chỉ cần các trường mà giao diện dùng.
import { EMPTY_BOARD, type AgentBoard, type BoardItem, type BoardNeed, type BoardStatus } from "../../src/core/agent-board";
import { identify } from "../../src/core/agent-identity";

export const T0 = 1_800_000_000_000;
let n = 0;

export function item(o: Partial<BoardItem> & { status?: BoardStatus; need?: BoardNeed } = {}): BoardItem {
  const id = o.sessionId ?? `s${++n}`;
  const status = o.status ?? "running";
  return {
    sessionId: id, name: o.name ?? `Phiên ${id}`, identity: identify({ source: "cli", agent: "claude" }), status, since: T0, helpers: 0, permIds: [], startedAt: T0,
    ...(status === "needs" ? { need: o.need ?? "permission" } : {}), ...(status === "done" ? { unseen: false } : {}), ...o, sessionId: id,
  } as BoardItem;
}

export function board(items: BoardItem[]): AgentBoard {
  const counts = { needs: 0, running: 0, done: 0, idle: 0, unseen: 0 };
  for (const it of items) { counts[it.status]++; if (it.status === "done" && it.unseen) counts.unseen++; }
  return { ...EMPTY_BOARD, items, counts, needsByReason: { ...EMPTY_BOARD.needsByReason } };
}
