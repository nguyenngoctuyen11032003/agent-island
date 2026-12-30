import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ adapters: { claude: true, codex: true } as Record<string, boolean>, store: undefined as unknown, paused: false, running: true }));
vi.mock("../../src/main/app/context", () => ({ get store() { return env.store; }, ctx: { settings: {} }, log: () => {} }));
vi.mock("../../src/main/app/agents-hub", () => ({ agentsSettings: () => ({ adapters: env.adapters }) }));
vi.mock("../../src/main/features/release", () => ({ releaseLog: () => ({ write: () => {} }) }));
vi.mock("../../src/main/paths", () => ({ DATA_DIR: "C:\\data\\.agent-island", SESSIONS_FILE: "" }));
vi.mock("../../src/main/power", () => ({ isSystemPaused: () => env.paused }));
vi.mock("../../src/main/settings-fragments", () => ({ fragmentOf: () => ({ quietMin: 30 }) }));
vi.mock("../../src/main/settings-fragments/codex", () => ({ default: {} }));
vi.mock("../../src/adapters/claude-cloud", () => ({ readCloudSessions: () => null, planCloud: () => ({ events: [], touch: [], titles: [], turns: [] }) }));
vi.mock("../../src/adapters/codex-sessions", () => ({ codexHome: () => process.env.CODEX_HOME, codexRunning: async () => env.running }));

import { readCodexRollout } from "../../src/adapters/codex-discover";
import { discoverSessions } from "../../src/main/app/discover";
import { SessionStore } from "../../src/main/store";

const root = mkdtempSync(join(tmpdir(), "codex-discover-"));
const saved = { codex: process.env.CODEX_HOME, claude: process.env.CLAUDE_CONFIG_DIR };
process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
afterAll(() => {
  if (saved.codex === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = saved.codex;
  if (saved.claude === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved.claude;
  rmSync(root, { recursive: true, force: true });
});

let now = Date.parse("2026-12-25T06:00:00Z");
let n = 0;
let s: SessionStore;
beforeEach(() => {
  now += 3600_000 * 24;
  process.env.CODEX_HOME = join(root, `home-${++n}`);
  env.adapters = { claude: true, codex: true };
  env.paused = false;
  env.running = true;
  s = new SessionStore(join(root, `sessions-${n}.json`));
  s.clock = { now: () => now, mono: () => now };
  env.store = s;
});

const line = (type: string, payload: Record<string, unknown>, at = now - 2000) => JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload });
const ev = (type: string, at?: number) => line("event_msg", { type }, at);
function rollout(id: string, lines: string[], mtime = now - 1000, meta: Record<string, unknown> = {}, day = "2026/11/30") {
  const d = join(process.env.CODEX_HOME!, "sessions", ...day.split("/"));
  mkdirSync(d, { recursive: true });
  const f = join(d, `rollout-${id}.jsonl`);
  // Chỉ dẫn hệ thống dài làm session_meta vượt 8 KB.
  const head = line("session_meta", { id, cwd: `d:\\Code\\${id}`, originator: "codex_vscode", base_instructions: { text: "x".repeat(30_000) }, ...meta });
  writeFileSync(f, [head, ...lines].join("\n") + "\n");
  utimesSync(f, mtime / 1000, mtime / 1000);
  return f;
}
const rows = () => s.all().filter((x) => x.state !== "ended").map((x) => [x.id, x.state]).sort();

describe("tìm phiên Codex không cần hook", () => {
  it("ba rollout thành ba dòng đúng trạng thái; hook tới sau cùng mã phiên không nhân đôi; tắt Claude vẫn chạy", async () => {
    env.adapters.claude = false;
    rollout("a", [ev("task_started")]);
    rollout("b", [ev("task_started", now - 5000), ev("task_complete")], now - 1000, {}, "2026/12/25");
    rollout("c", [ev("task_started", now - 5000), ev("turn_aborted")]);
    rollout("phu", [ev("task_started")], now - 1000, { source: { subagent: "review" } });
    rollout("cu", [ev("task_started", now - 3600_000), ev("task_complete", now - 3600_000)], now - 3600_000);
    await discoverSessions(now);
    expect(rows()).toEqual([["a", "running"], ["b", "idle"], ["c", "idle"]]);
    expect([s.get("a")!.source, s.get("a")!.projectName, s.get("a")!.host?.entrypoint]).toEqual(["codex", "a", "codex-vscode"]);
    s.apply({ sessionId: "a", type: "prompt", ts: now, source: "codex" });
    await discoverSessions(now);
    expect(rows()).toHaveLength(3);
  });
  it("lượt xong trong rollout thì thôi đang chạy, lượt mới thì chạy lại", async () => {
    rollout("luot", [ev("task_started", now - 2000)]);
    await discoverSessions(now);
    now += 20_000;
    rollout("luot", [ev("task_started", now - 22_000), ev("task_complete")]);
    await discoverSessions(now);
    expect(rows()).toEqual([["luot", "done"]]);
    now += 20_000;
    rollout("luot", [ev("task_complete", now - 22_000), ev("task_started")]);
    await discoverSessions(now);
    expect(rows()).toEqual([["luot", "running"]]);
  });
  // App Codex trên Windows giữ rollout mở: nội dung vẫn được ghi nhưng mtime đứng ở lúc mở tệp.
  // Dùng giờ thật vì ctime (dấu hiệu "vừa ghi" duy nhất của hệ điều hành) không đặt giả được.
  it("mtime đứng yên: giao tiếp việc mới trong phiên đã xong vẫn chuyển sang đang chạy", async () => {
    now = Date.now();
    const opened = now - 20 * 60_000;
    const first = [ev("task_started", now - 19 * 60_000), ev("task_complete", now - 7 * 60_000)];
    s.apply({ sessionId: "tiep", type: "session_start", ts: opened, source: "codex" });
    s.apply({ sessionId: "tiep", type: "prompt", ts: opened + 1, source: "codex" });
    rollout("tiep", first, opened);
    await discoverSessions(now);
    expect(rows()).toEqual([["tiep", "done"]]);
    rollout("tiep", [...first, ev("task_started")], opened);
    await discoverSessions(now);
    expect(rows()).toEqual([["tiep", "running"]]);
  });
  it("mtime đứng yên quá 4 giờ, mốc bắt đầu lượt đã trôi khỏi phần đuôi: vẫn đang chạy, không bị coi là im lặng", async () => {
    now = Date.now();
    const big = line("response_item", { type: "function_call_output", call_id: "c0", output: "x".repeat(300_000) }, now - 3000);
    const after = line("response_item", { type: "message" }, now - 2000);
    const f = rollout("dai", [ev("task_started", now - 60_000), big, after], now - 5 * 3600_000);
    await discoverSessions(now);
    expect(rows()).toEqual([["dai", "running"]]);
    expect(readCodexRollout(f)!.mtime).toBe(now - 2000);
    s.sweep(now + 1000);
    expect(rows()).toEqual([["dai", "running"]]);
  });
  it("phiên bị kết thúc do im lặng sống lại khi rollout được ghi tiếp; phiên bạn đã xóa thì không", async () => {
    rollout("song", []);
    await discoverSessions(now);
    s.apply({ sessionId: "song", type: "session_end", ts: now, source: "codex", inferred: true });
    now += 20_000;
    rollout("song", [ev("task_started")]);
    await discoverSessions(now);
    expect(rows()).toEqual([["song", "running"]]);
    s.apply({ sessionId: "song", type: "session_end", ts: now, source: "codex" });
    s.clearHistory();
    await discoverSessions(now);
    expect(s.all()).toEqual([]);
  });
  it("tắt adapter Codex, khóa màn hình, hoặc không còn codex: không thêm gì", async () => {
    rollout("tat", [ev("task_started")]);
    env.adapters.codex = false;
    await discoverSessions(now);
    env.adapters.codex = true;
    env.paused = true;
    await discoverSessions(now);
    env.paused = false;
    env.running = false;
    await discoverSessions(now += 61_000);
    expect(s.all()).toEqual([]);
  });
});
