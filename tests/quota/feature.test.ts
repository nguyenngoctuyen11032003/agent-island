import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { UsageTracker } from "../../src/core/usage";
import { claudeLine, codexLine, CANARY } from "./fixtures";

// Cô lập hoàn toàn: mọi đường dẫn (HOME, ~/.claude, ~/.codex, thư mục dữ liệu) là thư mục TẠM, đặt TRƯỚC khi nạp module.
const root = mkdtempSync(join(tmpdir(), "agent-island-quota-"));
const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME, AGENT_ISLAND_HOME: process.env.AGENT_ISLAND_HOME };
const claudeDir = join(root, ".claude"), codexDir = join(root, ".codex"), dataDir = join(root, ".agent-island");
Object.assign(process.env, { USERPROFILE: root, HOME: root, CLAUDE_CONFIG_DIR: claudeDir, CODEX_HOME: codexDir, AGENT_ISLAND_HOME: dataDir });

const h = vi.hoisted(() => ({ tracker: null as unknown, hook: "" }));
vi.mock("../../src/main/app/context", async () => {
  const { UsageTracker: U } = await import("../../src/core/usage");
  h.tracker = new U();
  return { modOn: () => true, usageTracker: h.tracker };
});
vi.mock("../../src/main/app/windows", () => ({ hookJsSource: () => h.hook }));

type Handler = (e: unknown, ...a: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const events: string[] = [];
const ctx = {
  id: "quota", settings: () => DEFAULTS_REF.value, host: {}, handle: (c: string, fn: Handler) => handlers.set(c, fn), send: () => {}, broadcast: (c: string) => events.push(c), log: () => {}, onSettings: () => () => {},
};
const DEFAULTS_REF: { value: never } = { value: undefined as never };
const call = <T>(ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const settings = () => join(claudeDir, "settings.json");

type Mod = typeof import("../../src/main/features/quota");
let mod: Mod;
beforeAll(async () => {
  mkdirSync(join(claudeDir, "projects", "p"), { recursive: true });
  mkdirSync(join(codexDir, "sessions", "2026", "12", "18"), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  h.hook = join(root, "hook-src.js");
  writeFileSync(h.hook, "// hook giả\n");
  DEFAULTS_REF.value = (await import("../../src/main/settings")).DEFAULTS as never;
  mod = await import("../../src/main/features/quota");
  mod.register(ctx as never, 0);
}, 60_000);
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  rmSync(root, { recursive: true, force: true });
});

describe("quota:get", () => {
  it("chưa có gì: không ném, Claude/Codex trống, status line 'none'", async () => {
    const v = call<QuotaViewData>("quota:get");
    expect(v.claude.saved).toBeNull();
    expect(v.claude.statusline).toMatchObject({ state: "none", hook: false });
    expect(v.codex.windows).toEqual([]);
    expect(v.codex.disabled).toBeUndefined();
    for (let i = 0; i < 100 && !events.includes("quota:changed"); i++) await wait(20); // chờ lượt quét (rỗng) đầu tiên xong
  });

  it("quét nền xong thì báo quota:changed và trả token từ nhật ký giả (không lộ nội dung)", async () => {
    const now = Date.now();
    writeFileSync(join(claudeDir, "projects", "p", "s.jsonl"), claudeLine({ at: now - 60_000, id: "msg_feat01", input: 100, output: 20 }) + "\n");
    writeFileSync(join(codexDir, "sessions", "2026", "12", "18", "rollout-x.jsonl"), codexLine({ at: now - 30_000, total: 5000 }) + "\n");
    events.length = 0;
    call("quota:get"); // kích hoạt quét (nền)
    for (let i = 0; i < 100 && !events.includes("quota:changed"); i++) await wait(50);
    expect(events).toContain("quota:changed");
    const v = call<QuotaViewData>("quota:get");
    expect(v.claude.local).toMatchObject({ h5: 120, d7: 120 });
    expect(v.codex.local).toMatchObject({ h5: 5000, d7: 5000 });
    expect(JSON.stringify(v)).not.toContain(CANARY);
  });
});

describe("số % thật của Claude được lưu để còn sau khi mở lại app", () => {
  it("UsageTracker → usage-last.json (chỉ số) → đọc lại; cửa sổ đã qua reset bị bỏ", async () => {
    const t = h.tracker as UsageTracker;
    const future = Math.floor(Date.now() / 1000) + 3600;
    t.set("claude", [{ minutes: 300, used: 42, resetsAt: future }, { minutes: 10080, used: 11, resetsAt: future + 86400 }]);
    for (let i = 0; i < 200 && !existsSync(join(dataDir, "usage-last.json")); i++) await wait(50);
    const raw = readFileSync(join(dataDir, "usage-last.json"), "utf8");
    expect(JSON.parse(raw).claude.windows).toHaveLength(2);
    const back = mod.loadSaved(join(dataDir, "usage-last.json"))!;
    expect(back.windows.map((w) => w.used)).toEqual([42, 11]);
    expect(mod.liveSaved(back, Date.now())!.windows).toHaveLength(2);
    expect(mod.liveSaved(back, (future + 10) * 1000)!.windows).toHaveLength(1); // cửa sổ 5 giờ đã reset
    expect(mod.liveSaved(back, (future + 90000) * 1000)).toBeNull();
    expect(call<QuotaViewData>("quota:get").claude.saved!.windows).toHaveLength(2);
  }, 20_000);
  it("tệp hỏng → null (không ném)", () => {
    writeFileSync(join(dataDir, "bad.json"), "{ hỏng");
    expect(mod.loadSaved(join(dataDir, "bad.json"))).toBeNull();
    expect(mod.loadSaved(join(dataDir, "khong-co.json"))).toBeNull();
  });
});

describe("quota:statusline-enable / disable", () => {
  it("không xác nhận thì không ghi gì", () => {
    expect(call("quota:statusline-enable")).toMatchObject({ ok: false, error: "confirm" });
    expect(call("quota:statusline-enable", "true")).toMatchObject({ ok: false, error: "confirm" });
    expect(existsSync(settings())).toBe(false);
  });
  it("status line riêng: xác nhận → NỐI, hook.js được chép, có bản sao lưu; tắt → khôi phục nguyên", () => {
    const orig = { model: "opus", statusLine: { type: "command", command: "bash ~/sl.sh" } };
    writeFileSync(settings(), JSON.stringify(orig, null, 2));
    const r = call<QuotaActionResult>("quota:statusline-enable", true);
    expect(r).toMatchObject({ ok: true, changed: true, state: "chained" });
    expect(readFileSync(join(dataDir, "hook.js"), "utf8")).toContain("hook giả");
    expect(readdirSync(claudeDir).some((n) => n.endsWith(".agent-island.bak"))).toBe(true);
    expect(call<QuotaViewData>("quota:get").claude.statusline).toMatchObject({ state: "chained", hook: true });
    expect(call<QuotaActionResult>("quota:statusline-disable", true)).toMatchObject({ ok: true, state: "foreign" });
    expect(JSON.parse(readFileSync(settings(), "utf8"))).toEqual(orig);
    expect(call("quota:statusline-disable", false)).toMatchObject({ ok: false, error: "confirm" });
  });
  it("JSON hỏng: báo lỗi, tệp giữ nguyên", () => {
    writeFileSync(settings(), "{ hỏng");
    expect(call("quota:statusline-enable", true)).toMatchObject({ ok: false, error: "bad-json" });
    expect(readFileSync(settings(), "utf8")).toBe("{ hỏng");
    expect(call<QuotaViewData>("quota:get").claude.statusline.state).toBe("error");
  });
});
