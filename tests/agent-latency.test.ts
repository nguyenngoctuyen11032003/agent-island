// Đường nhanh cho nguồn không có hook: theo dõi thư mục, tab đóng, phiên Codex đã xóa.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GONE_MS, planLive, type StoredSession } from "../src/adapters/claude-live";
import { planCodex, turnMarked, type CodexRollout } from "../src/adapters/codex-discover";
import { watchDirs } from "../src/adapters/dir-watch";

const NOW = 1_800_000_000_000;

describe("tab đã đóng", () => {
  const stored: StoredSession = { id: "A", state: "idle", pid: 100, source: "vscode" };
  const run = (registered: Map<string, number>, now: number, alive: boolean) => planLive([], [stored], new Set(), () => alive, now, registered).events.map((e) => e.type);

  it("rời sổ và tiến trình đã thoát: kết thúc ngay", () => {
    expect(run(new Map([["A", 0]]), NOW, false)).toEqual(["session_end"]);
  });
  it("tiến trình còn sống: chỉ kết thúc khi vắng đủ GONE_MS, dò dồn dập không tính", () => {
    const registered = new Map([["A", 0]]);
    expect([run(registered, NOW, true), run(registered, NOW + 10, true), run(registered, NOW + GONE_MS - 1, true)]).toEqual([[], [], []]);
    expect(run(registered, NOW + GONE_MS, true)).toEqual(["session_end"]);
  });
});

describe("Codex: xóa lịch sử", () => {
  it("phiên do hook thêm rồi bị xóa không được lượt quét sau thêm lại", () => {
    const rollout: CodexRollout = { sessionId: "h", cwd: "d:\\p", path: "r.jsonl", mtime: NOW, turn: "done", turnAt: NOW, openTool: false };
    const added = new Set<string>();
    const o = { now: NOW, codexRunning: true, quietMs: 600_000 };
    planCodex([rollout], [{ id: "h", state: "ended", startedAt: NOW - 1, lastEventAt: NOW }], added, o);
    expect(planCodex([rollout], [], added, o)).toEqual([]);
  });
});

describe("theo dõi thư mục", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-watch-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("báo tệp khớp trong thư mục con, gộp các lần ghi; thư mục chưa có thì gắn ở lần refresh sau", async () => {
    const root = join(dir, "sessions");
    const seen = vi.fn();
    const w = watchDirs(() => [root], seen, { gapMs: 50, recursive: true, match: (f) => f.endsWith(".jsonl") });
    w.refresh();
    mkdirSync(join(root, "2026"), { recursive: true });
    w.refresh();
    writeFileSync(join(root, "2026", "a.jsonl"), "1");
    writeFileSync(join(root, "2026", "a.jsonl"), "12");
    writeFileSync(join(root, "2026", "b.tmp"), "x");
    await vi.waitFor(() => expect(seen).toHaveBeenCalled(), { timeout: 3000 });
    expect(seen.mock.calls[0]![0].map((f: string) => f.replaceAll("\\", "/"))).toEqual([`${root}/2026/a.jsonl`.replaceAll("\\", "/")]);
    w.close();
  });
});

describe("rollout ghi liên tục", () => {
  it("chỉ báo khi phần mới có bản ghi đổi lượt; dòng ghi dở được đọc lại", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-mark-"));
    const file = join(dir, "r.jsonl");
    const seen = new Map<string, number>();
    const add = (text: string) => { appendFileSync(file, text); return turnMarked(file, seen); };
    expect(add("{}\n")).toBe(true);
    expect(add('{"text":"đang làm"}\n')).toBe(false);
    expect(add('{"payload":{"type":"task_com')).toBe(false);
    expect(add('plete"}}\n')).toBe(true);
    expect(add('{"text":"sau"}\n')).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});
