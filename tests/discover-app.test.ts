// app/discover.ts: phiên đám mây báo lượt mới (để phiên đã ẩn hiện lại); lỗi dò ghi vào log của app, hỏng nguồn này không tắt nguồn kia.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudRows, type CloudSession } from "../src/adapters/claude-cloud";
import type { LiveClaudeSession } from "../src/adapters/claude-live";
import type { SessionStore } from "../src/main/store";

const h = vi.hoisted(() => ({
  store: undefined as unknown,
  logs: [] as string[],
  live: (() => []) as () => unknown[],
  cloud: (() => null) as () => unknown,
}));
vi.mock("../src/main/app/context", () => ({ get store() { return h.store; }, log: () => {} }));
vi.mock("../src/main/app/agents-hub", () => ({ agentsSettings: () => ({ adapters: { codex: false } }) }));
vi.mock("../src/main/features/release", () => ({ releaseLog: () => ({ write: (level: string, text: string) => h.logs.push(`${level} ${text}`) }) }));
vi.mock("../src/adapters/claude-live", async (original) => ({ ...(await original<object>()), readLiveClaudeSessions: () => h.live() }));
vi.mock("../src/adapters/claude-cloud", async (original) => ({ ...(await original<object>()), readCloudSessions: () => h.cloud() }));

const ID = "cloud-00000000-aaaa-4bbb-8ccc-000000000001";
let dir: string;
let store: SessionStore;
let now: number;
let discover: (now: number) => void;

beforeEach(async () => {
  vi.resetModules(); // discover.ts nhớ lỗi đã ghi và phiên đã thêm giữa các lượt
  dir = mkdtempSync(join(tmpdir(), "ai-discover-app-"));
  const { SessionStore } = await import("../src/main/store");
  now = Date.now() - 3600_000;
  store = new SessionStore(join(dir, "sessions.json"));
  store.clock = { now: () => now, mono: () => now };
  store.pidAlive = () => true;
  h.store = store;
  h.logs.length = 0;
  h.live = () => [];
  h.cloud = () => null;
  discover = (await import("../src/main/app/discover")).discoverSessions;
});
afterEach(() => { store.flush(); rmSync(dir, { recursive: true, force: true }); });

const row = (over: Partial<CloudSession> = {}): CloudSession => ({ id: ID, name: "Phiên đám mây mẫu", status: "running", startedAt: now - 30_000, updatedAt: now - 30_000, seenAt: now, fetchedAt: now, unread: false, ref: "cse_0001", ...over });
const sweep = (r: CloudSession | null, after = 20_000) => { now += after; h.cloud = () => (r ? [r] : null); discover(now); store.sweep(now); };
const get = () => store.get(ID)!;
const prompts = () => get().timeline.filter((t) => t.kind === "prompt").length;

describe("phiên đám mây: lượt mới khi kho vẫn ghi 'đang chạy'", () => {
  it("phiên đang kẹt ẩn (chưa nhớ mốc lượt): lượt quét đầu chỉ ghi mốc, không báo lượt mới", () => {
    store.apply({ sessionId: ID, type: "prompt", ts: now, source: "desktop" });
    store.hide(ID);
    const turn = row();
    sweep(turn);
    expect([get().cloudTurnAt, get().hidden, prompts()]).toEqual([turn.startedAt, true, 1]);
    sweep(turn);
    expect([get().hidden, prompts()]).toEqual([true, 1]);
  });

  it("lượt sau bắt đầu giữa hai lượt quét → hiện lại; cùng lượt thì không", () => {
    const first = row();
    sweep(first);
    store.hide(ID);
    for (let i = 0; i < 3; i++) sweep(first);
    expect([get().state, get().hidden, prompts()]).toEqual(["running", true, 1]);
    const second = row({ startedAt: now + 1000, updatedAt: now + 1000 });
    sweep(second);
    expect([get().state, get().hidden, prompts(), get().cloudTurnAt]).toEqual(["running", undefined, 2, second.startedAt]);
    sweep(second);
    expect(prompts()).toBe(2);
  });

  it("app Claude đóng rồi mở lại giữa cùng một lượt → vẫn ẩn; lượt sau mới hiện lại", () => {
    const first = row();
    sweep(first);
    store.hide(ID);
    sweep(null);
    sweep(null);
    expect(get().state).toBe("ended");
    sweep(first);
    expect([get().state, get().hidden]).toEqual(["running", true]);
    sweep(row({ startedAt: now + 1000, updatedAt: now + 1000 }));
    expect(get().hidden).toBeFalsy();
  });

  const guessed = () => row({ startedAt: now, updatedAt: now, startGuessed: true });

  it("dòng không cho biết lúc lượt bắt đầu (chỉ có giờ cập nhật) thì không coi mỗi lần cập nhật là lượt mới", () => {
    sweep(guessed());
    store.hide(ID);
    sweep(guessed());
    const last = guessed();
    sweep(last);
    expect([get().hidden, prompts(), get().cloudTurnAt]).toEqual([true, 1, last.updatedAt]);
  });

  it("dòng như vậy, app Claude đóng rồi mở lại mà không có gì đổi → vẫn ẩn", () => {
    const same = guessed();
    sweep(same);
    store.hide(ID);
    sweep(null);
    sweep(null);
    expect(get().state).toBe("ended");
    sweep(same);
    expect([get().state, get().hidden]).toEqual(["running", true]);
  });

  it("dòng như vậy, island khởi động lại sau hơn 30 phút mà không có gì đổi → vẫn ẩn", async () => {
    const same = guessed();
    sweep(same);
    store.hide(ID);
    store.flush();
    now += 3600_000;
    const { SessionStore } = await import("../src/main/store");
    store = new SessionStore(join(dir, "sessions.json"));
    store.clock = { now: () => now, mono: () => now };
    store.load();
    h.store = store;
    expect(get().state).toBe("ended");
    sweep(same);
    expect([get().state, get().hidden]).toEqual(["running", true]);
  });

  it("dòng như vậy đã xong lượt rồi chạy lại → hiện lại", () => {
    sweep(guessed());
    store.hide(ID);
    sweep({ ...guessed(), status: "idle" });
    expect([get().state, get().hidden]).toEqual(["done", true]);
    sweep(guessed());
    expect([get().state, get().hidden]).toEqual(["running", undefined]);
  });

  it("đọc đệm: đánh dấu mốc bắt đầu chỉ là suy đoán khi app không ghi nó (và mọi dòng Cowork)", () => {
    const chat = (over: object) => ({ uuid: "u", name: "n", platform: "CLAUDE_AI", workspace_session_id: "cse_1", live_status: "running", updated_at: "2026-12-24T07:00:00Z", ...over });
    expect(cloudRows([chat({})])![0]!.startGuessed).toBe(true);
    expect(cloudRows([chat({ live_status_started_at: "2026-12-24T06:00:00Z" })])![0]!.startGuessed).toBeUndefined();
    expect(cloudRows([{ sessionId: "cse_2", title: "t", isRunning: true, lastActivityAt: 5 }])![0]!.startGuessed).toBe(true);
  });
});

describe("lỗi dò phiên", () => {
  const live = (): LiveClaudeSession => ({ sessionId: "A", pid: 1, cwd: "d:\\Code\\p", source: "vscode", busy: false });

  it("dò trên máy hỏng: phiên đám mây vẫn được dò; log có nguồn + loại lỗi, không có lời báo lỗi, không lặp", () => {
    h.live = () => { throw Object.assign(new Error("nội dung bí mật trong transcript"), { code: "EPERM" }); };
    const turn = row();
    sweep(turn);
    sweep(turn);
    expect(get().state).toBe("running");
    expect(h.logs).toEqual(["warn [discover] local failed: Error EPERM"]);
  });

  it("dò đám mây hỏng: phiên trên máy vẫn được dò", () => {
    h.live = () => [live()];
    h.cloud = () => { throw new TypeError("tên cuộc trò chuyện"); };
    discover(now);
    expect(store.get("A")!.state).toBe("idle");
    expect(h.logs).toEqual(["warn [discover] cloud failed: TypeError"]);
  });

  it("hỏng lúc áp một phiên: log kèm mã phiên và trạng thái của nó", () => {
    const turn = row();
    sweep(turn);
    store.apply = () => { throw new RangeError("x"); };
    sweep(row({ status: "waiting", updatedAt: now }));
    expect(h.logs).toEqual([`warn [discover] cloud failed: RangeError id=${ID} state=running`]);
  });
});
