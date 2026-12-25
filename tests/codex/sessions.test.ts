import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codexDeadSessions, newestRollout, parseTasklist, readCodexUsage, readOriginator } from "../../src/adapters/codex-sessions";

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "codex-home-")); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

const rl = (used: number) => JSON.stringify({ timestamp: "2026-12-16T07:00:00.000Z", type: "event_msg", payload: { type: "token_count", info: null, rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: 1_900_000_000 }, secondary: null } } });
function rollout(day: string, name: string, lines: string[], mtime: number) {
  const d = join(home, "sessions", ...day.split("/"));
  mkdirSync(d, { recursive: true });
  const f = join(d, name);
  writeFileSync(f, lines.join("\n") + "\n");
  utimesSync(f, mtime, mtime);
  return f;
}

describe("đọc ~/.codex/sessions (chỉ số)", () => {
  it("chọn rollout mới nhất theo ngày rồi theo giờ sửa; đọc % của bản ghi cuối", () => {
    rollout("2026/11/30", "rollout-old.jsonl", [rl(90)], 1000);
    rollout("2026/12/16", "rollout-a.jsonl", [rl(10)], 2000);
    const b = rollout("2026/12/16", "rollout-b.jsonl", [rl(20), rl(30)], 3000);
    expect(newestRollout(join(home, "sessions"))).toBe(b);
    expect(readCodexUsage(home)!.windows).toEqual([{ minutes: 300, used: 30, resetsAt: 1_900_000_000 }]);
  });

  it("ngày mới nhất chưa có file → lùi về ngày trước", () => {
    rollout("2026/12/15", "rollout-a.jsonl", [rl(12)], 2000);
    mkdirSync(join(home, "sessions", "2026", "12", "16"), { recursive: true });
    expect(readCodexUsage(home)!.windows[0]!.used).toBe(12);
  });

  it("chưa có Codex / chưa có phiên / chưa có số → null", () => {
    expect(readCodexUsage(join(home, "không-có"))).toBeNull();
    rollout("2026/12/16", "rollout-a.jsonl", [JSON.stringify({ type: "session_meta", payload: {} })], 2000);
    expect(readCodexUsage(home)).toBeNull();
  });

  it("originator: chỉ đọc file .jsonl nằm trong sessions của Codex", () => {
    const f = rollout("2026/12/16", "rollout-a.jsonl", [JSON.stringify({ type: "session_meta", payload: { id: "x", originator: "codex_vscode", base_instructions: { text: "dài…" } } })], 2000);
    expect(readOriginator(f, home)).toBe("codex_vscode");
    const outside = join(home, "evil.jsonl");
    writeFileSync(outside, '{"originator":"codex_vscode"}');
    expect(readOriginator(outside, home)).toBeUndefined();
    expect(readOriginator(join(home, "sessions", "..", "evil.jsonl"), home)).toBeUndefined();
    expect(readOriginator(undefined, home)).toBeUndefined();
  });
});

describe("phiên Codex đã chết", () => {
  const now = 10_000_000;
  const s = (id: string, state: string, ago: number, source = "codex") => ({ id, state, source, lastEventAt: now - ago }) as never;

  it("không còn tiến trình codex nào → kết thúc phiên Codex chưa ended (sau 60 s ân hạn)", () => {
    const list = [s("a", "running", 120_000), s("b", "waiting", 120_000), s("c", "running", 10_000), s("d", "ended", 999_999), s("e", "running", 999_999, "cli")];
    expect(codexDeadSessions(list, { now, codexRunning: false, quietMs: 30 * 60_000 })).toEqual(["a", "b"]);
  });

  it("codex còn chạy: chỉ kết thúc khi im lặng quá ngưỡng, trừ phiên đang chờ duyệt", () => {
    const list = [s("a", "running", 31 * 60_000), s("b", "waiting", 31 * 60_000), s("c", "idle", 5 * 60_000)];
    expect(codexDeadSessions(list, { now, codexRunning: true, quietMs: 30 * 60_000 })).toEqual(["a"]);
  });

  it("không biết tiến trình (lỗi đọc) → chỉ dùng ngưỡng im lặng", () => {
    const list = [s("a", "running", 120_000), s("b", "done", 31 * 60_000)];
    expect(codexDeadSessions(list, { now, codexRunning: undefined, quietMs: 30 * 60_000 })).toEqual(["b"]);
  });

  it("lệnh dài còn mở mà codex sống thì giữ (tối đa 4 giờ); rollout vừa ghi cũng là dấu sống; hết codex thì vẫn kết thúc", () => {
    const x = (id: string, ago: number, over: Record<string, unknown>) => ({ ...(s(id, "running", ago) as object), ...over }) as never;
    const list = [x("tool", 31 * 60_000, { openTool: true }), x("ghi", 31 * 60_000, { transcriptMtime: now - 1000 }), x("qua4h", 5 * 60 * 60_000, { openTool: true })];
    expect(codexDeadSessions(list, { now, codexRunning: true, quietMs: 30 * 60_000 })).toEqual(["qua4h"]);
    expect(codexDeadSessions(list, { now, codexRunning: false, quietMs: 30 * 60_000 })).toEqual(["tool", "qua4h"]);
  });

  it("parseTasklist: CSV của tasklist → có/không có codex.exe", () => {
    expect(parseTasklist('"codex.exe","1234","Console","1","120,000 K"\r\n')).toBe(true);
    expect(parseTasklist("INFO: No tasks are running which match the specified criteria.\r\n")).toBe(false);
  });
});
