// Phiên đã ẩn không được mất hẳn: bảng đếm + nút hiện lại, "Ẩn" chỉ tới khi có việc mới.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planLive } from "../../src/adapters/claude-live";
import { buildBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { reduce } from "../../src/core/reducer";
import type { Session, Snapshot } from "../../src/core/types";
import { SessionStore } from "../../src/main/store";
import { BoardView, type BoardActions, type BoardViewProps } from "../../src/renderer/agents/board/BoardView";
import { makeBt } from "../../src/renderer/agents/board/i18n";
import { makeTe } from "../../src/renderer/agents/i18n";
import { dockCtx } from "../../src/renderer/dock-visibility";
import { board, T0 } from "../agent-tl-g2/helpers";
import { BASE, ev, run } from "../roster/replay";

const done = (id = "s1", over: Partial<Session> = {}): Session => ({ ...run([ev("prompt", BASE + 1, { sessionId: id }), ev("turn_stop", BASE + 2, { sessionId: id })]), ...over });
const view = (s: Session): BoardSessionInput => { const { seen: _seen, ...x } = s; return { ...x, displayName: x.projectName }; };

describe("bảng: đếm phiên đã ẩn mà chưa kết thúc", () => {
  it("không thành dòng, nhưng được đếm; phiên đã kết thúc thì không", () => {
    const list = [done("a"), done("b", { hidden: true }), done("c", { hidden: true, state: "running" }), done("d", { hidden: true, state: "ended" })].map(view);
    const b = buildBoard(list, buildRoster(list as never, [], BASE + 10), BASE + 10);
    expect(b.items.map((i) => i.sessionId)).toEqual(["a"]);
    expect(b.hidden).toBe(2);
  });
});

const actions: BoardActions = { open() {}, focus() {}, hide() {}, pin() {}, rename: async () => true, unhide() {} };
const html = (hidden: number, lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(BoardView, {
  board: { ...board([]), hidden }, now: T0, bt: makeBt(lang), te: makeTe(lang), lang, filter: "all", onFilter() {}, pinned: new Set(), renamed: new Set(), showBackground: false, onToggleBackground() {}, actions,
} as BoardViewProps));

describe("giao diện: nút hiện lại", () => {
  it("hiện cả khi không còn hàng nào", () => {
    expect(html(2)).toMatch(/<button[^>]*>Đã ẩn \(2\) - hiện lại<\/button>/);
    expect(html(3, "en")).toMatch(/<button[^>]*>Hidden \(3\) - show<\/button>/);
  });
  it("không ẩn phiên nào thì không có nút", () => {
    expect(html(0)).not.toContain("Đã ẩn");
  });
  it("kênh session:unhide được preload cho qua", () => {
    const raw = /RAW_INVOKE[^=]*=\s*new Set\(\[([^\]]*)\]/.exec(readFileSync("src/main/preload.ts", "utf8"))![1]!;
    expect(raw).toContain('"session:unhide"');
  });
  it("mọi phiên đang mở đều bị ẩn thì tab Agent vẫn còn trên dock (không thì không tới được nút)", () => {
    const snap = { sessions: [{ id: "a", state: "done", hidden: true }, { id: "b", state: "ended", hidden: true }], permissions: [], data: {}, settings: { modules: {} }, shelf: [] } as unknown as Snapshot;
    expect(dockCtx(snap)).toMatchObject({ sessionsVisible: 1, sessionsLive: 0 });
  });
});

describe("reducer: Ẩn chỉ tới khi có việc mới", () => {
  const hidden = () => done("s1", { hidden: true });
  it("lượt mới thật → hiện lại", () => {
    const s = reduce(hidden(), ev("prompt", BASE + 5, { message: "việc mới" }));
    expect(s.state).toBe("running");
    expect(s.hidden).toBeFalsy();
  });
  it("prompt do hệ thống chèn (tác vụ nền báo kết quả) → vẫn ẩn", () => {
    expect(reduce(hidden(), ev("prompt", BASE + 5, { synthetic: true })).hidden).toBe(true);
  });
  it("prompt đến sai thứ tự (của lượt cũ) → vẫn ẩn", () => {
    expect(reduce(hidden(), ev("prompt", BASE, { message: "cũ" })).hidden).toBe(true);
  });
  it("lượt kết thúc bằng câu hỏi hoặc lỗi (phiên cần bạn) → hiện lại", () => {
    expect(reduce(hidden(), ev("turn_stop", BASE + 5, { followUp: { kind: "question", excerpt: "Deploy?" } })).hidden).toBeFalsy();
    expect(reduce(hidden(), ev("turn_stop", BASE + 5, { ok: false, message: "Lỗi: api" })).hidden).toBeFalsy();
  });
  it("Stop của lượt cũ đến sai thứ tự → vẫn ẩn", () => {
    expect(reduce(hidden(), ev("turn_stop", BASE, { followUp: { kind: "question", excerpt: "?" } })).hidden).toBe(true);
  });
  it("Stop, công cụ → vẫn ẩn", () => {
    for (const type of ["turn_stop", "tool_start", "tool_end"] as const) expect(reduce(hidden(), ev(type, BASE + 5, { toolName: "Bash" })).hidden, type).toBe(true);
  });
});

describe("kho phiên: hiện lại tất cả", () => {
  let dir = "";
  afterEach(() => { vi.useRealTimers(); if (dir) rmSync(dir, { recursive: true, force: true }); });

  it("bỏ ẩn mọi phiên chưa kết thúc, báo thay đổi một lần; lịch sử giữ nguyên", () => {
    vi.useFakeTimers();
    dir = mkdtempSync(join(tmpdir(), "ai-hidden-"));
    const s = new SessionStore(join(dir, "sessions.json"));
    const now = Date.now();
    for (const id of ["a", "b", "old"]) s.apply({ sessionId: id, type: "prompt", ts: now - 10, source: "cli" });
    s.apply({ sessionId: "old", type: "session_end", ts: now - 5, source: "cli" });
    for (const id of ["a", "b", "old"]) s.hide(id);
    const changed = vi.fn();
    s.onChange = changed;
    s.unhideAll();
    expect(s.all().map((x) => [x.id, !!x.hidden])).toEqual([["a", false], ["b", false], ["old", true]]);
    expect(changed).toHaveBeenCalledTimes(1);
    s.unhideAll();
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe("sổ phiên: phiên đã ẩn bị coi là kết thúc mà tiến trình còn sống", () => {
  it("sống lại và VẪN ẩn: có trong số 'Đã ẩn' để bạn lấy lại", () => {
    const stored = done("A", { state: "ended", endedBy: "probe", endedAt: BASE + 3, hidden: true, pid: 100 });
    const plan = planLive([{ sessionId: "A", pid: 333, cwd: "d:\\Code\\p", source: "vscode", busy: false }], [stored], new Set(), () => true, BASE + 10);
    const s = plan.events.reduce<Session>((x, e) => reduce(x, e), stored);
    expect([s.state, s.hidden]).toEqual(["idle", true]);
  });
});
