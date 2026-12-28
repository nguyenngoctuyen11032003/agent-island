// app/discover.ts đọc sổ phiên + transcript thật trên đĩa (thư mục tạm) không có hook nào: rảnh → đang chạy → xong. Và tự bật tab Agent.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionStore } from "../src/main/store";

const h = vi.hoisted(() => ({ store: undefined as unknown, settings: { storePrompt: true, onboarded: true, language: "vi", modules: {} as Record<string, boolean>, agentsPref: "unset" }, applied: [] as unknown[], toasts: [] as string[] }));
vi.mock("electron", () => ({ Notification: { isSupported: () => false } }));
vi.mock("../src/main/app/context", () => ({ get store() { return h.store; }, ctx: { get settings() { return h.settings; }, set settings(v) { h.settings = v; } }, log: () => {} }));
vi.mock("../src/main/app/agents-hub", () => ({ agentsSettings: () => ({ adapters: { codex: false } }) }));
vi.mock("../src/main/features/release", () => ({ releaseLog: () => ({ write: () => {} }) }));
vi.mock("../src/adapters/claude-cloud", async (original) => ({ ...(await original<object>()), readCloudSessions: () => null }));
vi.mock("../src/main/integrate", () => ({ safeSend: (_w: unknown, _c: string, text: string) => h.toasts.push(text) }));
vi.mock("../src/main/settings", () => ({ saveSettings: () => {} }));
vi.mock("../src/main/app/settings-apply", () => ({ applySettings: async (next: typeof h.settings) => { h.applied.push(next); h.settings = next; } }));
vi.mock("../src/main/app/snapshot", () => ({ agentsGate: {}, pushState: () => {} }));

const CWD = "d:\\Code\\vidu";
let dir: string;
let store: SessionStore;
let now: number;
let old: string | undefined;

beforeEach(async () => {
  vi.resetModules();
  dir = mkdtempSync(join(tmpdir(), "ai-live-app-"));
  old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(dir, "cfg");
  mkdirSync(join(dir, "cfg", "sessions"), { recursive: true });
  const { SessionStore } = await import("../src/main/store");
  now = Date.now();
  store = new SessionStore(join(dir, "sessions.json"));
  store.clock = { now: () => now, mono: () => now };
  store.pidAlive = () => true;
  h.store = store;
  h.settings = { storePrompt: true, onboarded: true, language: "vi", modules: {}, agentsPref: "unset" };
  h.applied.length = 0;
  h.toasts.length = 0;
});
afterEach(() => {
  store.flush();
  if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = old;
  rmSync(dir, { recursive: true, force: true });
});

const registry = (over: Record<string, unknown>) => writeFileSync(join(dir, "cfg", "sessions", "42.json"), JSON.stringify({ pid: 42, sessionId: "s-42", cwd: CWD, kind: "interactive", entrypoint: "claude-desktop", name: "vidu-a1", nameSource: "derived", ...over }));
const transcript = () => join(dir, "cfg", "projects", "d--Code-vidu", "s-42.jsonl");
const write = (o: object) => { mkdirSync(join(dir, "cfg", "projects", "d--Code-vidu"), { recursive: true }); appendFileSync(transcript(), `${JSON.stringify(o)}\n`); };
const iso = (t: number) => new Date(t).toISOString();
const get = () => store.get("s-42")!;

describe("không hook: sổ phiên + transcript", () => {
  it("mở phiên → hỏi → trả lời xong → hỏi tiếp", async () => {
    const { discoverSessions } = await import("../src/main/app/discover");
    const step = async (ms: number) => { now += ms; await discoverSessions(now); store.sweep(now); };

    registry({ status: "idle", statusUpdatedAt: now });
    await step(300);
    expect([get().state, get().title, get().transcriptPath]).toEqual(["idle", "vidu-a1", undefined]);

    now += 25_000;
    const asked = now;
    registry({ status: "busy", statusUpdatedAt: asked, promptedAt: asked, name: "chào bạn", nameSource: "user" });
    write({ type: "user", timestamp: iso(asked), origin: { kind: "human" }, message: { role: "user", content: "chào bạn" } });
    await step(1400);
    expect([get().state, get().taskTitle, get().title, get().transcriptPath]).toEqual(["running", "chào bạn", "chào bạn", transcript()]);
    expect(store.busy.has("s-42")).toBe(true);

    // Suy nghĩ lâu, transcript không ghi gì: không thành "im lặng".
    await step(300_000);
    expect(get().state).toBe("running");

    write({ type: "assistant", timestamp: iso(now), message: { id: "m1", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "Chào bạn, mình giúp được gì?" }], usage: { input_tokens: 1, output_tokens: 9 } } });
    registry({ status: "idle", statusUpdatedAt: now + 50, promptedAt: asked, name: "chào bạn", nameSource: "user" });
    await step(1400);
    expect([get().state, get().doneAt !== undefined, store.busy.size]).toEqual(["done", true, 0]);

    now += 60_000;
    const again = now;
    registry({ status: "busy", statusUpdatedAt: again, promptedAt: again, name: "chào bạn", nameSource: "user" });
    write({ type: "user", timestamp: iso(again), origin: { kind: "human" }, message: { role: "user", content: "việc thứ hai" } });
    await step(1400);
    expect([get().state, get().taskTitle]).toEqual(["running", "việc thứ hai"]);
  });
});

describe("không hook: tên việc phải đọc muộn", () => {
  const load = async () => {
    const { discoverSessions } = await import("../src/main/app/discover");
    return async (ms: number) => { now += ms; await discoverSessions(now); store.sweep(now); };
  };
  const user = (at: number, text: string) => write({ type: "user", timestamp: iso(at), origin: { kind: "human" }, message: { role: "user", content: text } });
  const answer = (at: number) => write({ type: "assistant", timestamp: iso(at), message: { id: "m1", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "xong" }], usage: { input_tokens: 1, output_tokens: 1 } } });

  it("mở island sau khi phiên đã trả lời: có tên việc, không báo xong", async () => {
    const step = await load();
    user(now - 60_000, "việc đã làm");
    answer(now - 30_000);
    registry({ status: "idle", statusUpdatedAt: now - 30_000, promptedAt: now - 60_000 });
    await step(300);
    expect([get().state, get().taskTitle, get().doneAt]).toEqual(["idle", "việc đã làm", undefined]);
  });

  it("transcript chỉ xuất hiện lúc đã trả lời xong: tên việc có sẵn ngay khi phiên thành 'xong'", async () => {
    const step = await load();
    const asked = now;
    registry({ status: "busy", statusUpdatedAt: asked, promptedAt: asked });
    await step(300);
    expect([get().state, get().taskTitle]).toEqual(["running", undefined]);
    const seen: (string | undefined)[] = [];
    store.onChange = () => { if (get().state === "done") seen.push(get().taskTitle); };
    user(asked, "việc đầu tiên");
    answer(now + 1000);
    registry({ status: "idle", statusUpdatedAt: now + 1100, promptedAt: asked });
    await step(2500);
    expect([get().state, seen[0]]).toEqual(["done", "việc đầu tiên"]);
  });
});

describe("tự bật tab Agent khi thấy phiên thật trên máy", () => {
  const boot = async () => {
    const { hasRealAgentSession } = await import("../src/main/app/discover");
    const { autoEnableAgentsFromSessions } = await import("../src/main/app/agents-auto");
    return () => autoEnableAgentsFromSessions(() => hasRealAgentSession(now));
  };

  it("chưa ai quyết định + có phiên tương tác: bật một lần, ghi 'auto'", async () => {
    registry({ status: "idle" });
    const run = await boot();
    expect(run()).toBe(true);
    expect([h.settings.modules.agents, h.settings.agentsPref, h.toasts.length]).toEqual([true, "auto", 1]);
    expect(run()).toBe(false);
  });

  it("không có phiên, chỉ có phiên chạy nền, đã tắt tay, hoặc chưa xong hướng dẫn: không bật", async () => {
    const run = await boot();
    expect(run()).toBe(false);
    registry({ kind: "bg" });
    expect(run()).toBe(false);
    registry({ status: "idle" });
    h.settings.agentsPref = "off";
    expect(run()).toBe(false);
    h.settings.agentsPref = "unset";
    h.settings.onboarded = false;
    expect(run()).toBe(false);
  });
});
