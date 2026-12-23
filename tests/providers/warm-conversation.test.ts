import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatProvider, StreamEvent } from "../../src/core/provider-types";
import { ChatController } from "../../src/main/chat-controller";
import { ChatStore } from "../../src/main/chat-store";
import { createClaudeProvider } from "../../src/main/providers/claude-cli";
import { createCodexProvider } from "../../src/main/providers/codex-cli";
import { createAssistant } from "../../src/main/modules/assistant";
import { ProviderRegistry } from "../../src/main/providers/registry";
import { initProviders } from "../../src/main/providers/runtime";
import { ASSISTANT_DEFAULTS } from "../../src/main/settings-fragments/assistant";

/** Bắt đầu gõ ở cuộc trò chuyện KHÁC: phần khởi động phải xong trong lúc gõ, không dồn vào lúc bấm gửi. */
const undo: Array<() => void> = [];
afterEach(() => { for (const f of undo.splice(0).reverse()) f(); });
const until = async (cond: () => boolean, ms = 10_000): Promise<boolean> => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await new Promise((r) => setTimeout(r, 15)); } return cond(); };

function rig(id: "claude" | "codex") {
  const dir = mkdtempSync(join(tmpdir(), "ai-warmc-"));
  const log = join(dir, "l.ndjson");
  const ctx = { settings: () => ({ timeoutSec: 20, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] } as never), cwd: () => dir };
  const find = async () => ({ exe: process.execPath, prefixArgs: [join(__dirname, id === "claude" ? "fake-live-cli.cjs" : "fake-codex-server.cjs")], env: { FAKE_LOG: log } }) as never;
  const p: ChatProvider = id === "claude"
    ? createClaudeProvider(ctx, { find, exec: async (_e, a) => (a.includes("--version") ? { code: 0, out: "2.1.354" } : { code: 0, out: '{"loggedIn":true}' }) })
    : createCodexProvider(ctx, { find, exec: async (_e, a) => ({ code: 0, out: a.includes("--version") ? "codex-cli 0.166.0" : "Logged in using ChatGPT" }), readCache: () => [], hasRules: () => false });
  undo.push(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows còn giữ */ } }, () => p.endLive?.(true));
  const rows = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>) : []);
  /** Số lần dựng ngữ cảnh mới: tiến trình (Claude) hoặc thread (Codex). */
  const opened = () => rows().filter((r) => (id === "claude" ? r.ev === "control_request" && r.sub === "initialize" : r.method === "thread/start")).length;
  const asked = () => rows().flatMap((r) => (id === "claude" ? (r.ev === "user" ? [r.content as string] : []) : r.method === "turn/start" ? [r.params.input[0].text as string] : []));
  const ask = async (convId: string, msgs: string[]) => {
    const evs: StreamEvent[] = [];
    for await (const e of p.run({ convId, model: "", system: "S", live: "text", signal: new AbortController().signal, messages: msgs.map((content, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content })) })) evs.push(e);
    return evs.flatMap((e) => (e.t === "delta" ? [e.text] : [])).join("").trim();
  };
  return { p, ask, opened, asked };
}

describe.each(["claude", "codex"] as const)("khởi động trước theo cuộc trò chuyện (%s)", (id) => {
  it("sang cuộc mới: dựng sẵn khi bắt đầu gõ, lúc gửi không dựng thêm", async () => {
    const r = rig(id);
    await r.ask("a", ["một"]);
    expect(r.opened()).toBe(1);
    await r.p.warm!({ live: "text", system: "S" });
    expect(await until(() => r.opened() === 2)).toBe(true);
    await r.ask("b", ["hai"]);
    expect(r.opened()).toBe(2);
    expect(r.asked().at(-1)).toBe("hai");
  });
  it("quay lại cuộc cũ: cũng dựng sẵn, gửi kèm lịch sử của đúng cuộc đó", async () => {
    const r = rig(id);
    const a1 = await r.ask("a", ["câu của cuộc A"]);
    await r.p.warm!({ live: "text", system: "S" });
    await r.ask("b", ["câu của cuộc B"]);
    await r.p.warm!({ live: "text", system: "S", convId: "a" });
    expect(await until(() => r.opened() === 3)).toBe(true);
    await r.ask("a", ["câu của cuộc A", a1, "câu nữa"]);
    expect(r.opened()).toBe(3);
    expect(r.asked().at(-1)).toContain("câu của cuộc A");
    expect(r.asked().at(-1)).not.toContain("câu của cuộc B");
  });
  it("câu trả lời chỉ có thẻ hành động: lượt sau vẫn dùng phiên đang sống, không gửi lại cả lịch sử", async () => {
    const r = rig(id);
    await r.ask("a", ["THẺ hẹn giờ 5 phút"]);
    // Lịch sử ghi thẻ bằng lời (chat-controller toPast), khác chữ mô hình đã viết.
    await r.ask("a", ["THẺ hẹn giờ 5 phút", "(Hẹn giờ 5 phút: đã làm)", "cảm ơn"]);
    expect(r.opened()).toBe(1);
    expect(r.asked().at(-1)).toBe("cảm ơn");
  });
  it("đổi sang nhà cung cấp khác một lượt rồi quay lại: biết cả lượt đã hỏi bên kia, không dựng lại", async () => {
    const r = rig(id);
    const a1 = await r.ask("a", ["một"]);
    await r.ask("a", ["một", a1, "hỏi bên kia", "bên kia trả lời", "ba"]);
    expect(r.opened()).toBe(1);
    expect(r.asked().at(-1)).toMatch(/hỏi bên kia[\s\S]*bên kia trả lời[\s\S]*ba$/);
  });
  it("vẫn ở cuộc đang nói: gõ tiếp không dựng lại, câu sau chỉ gửi phần mới", async () => {
    const r = rig(id);
    const a1 = await r.ask("a", ["một"]);
    await r.p.warm!({ live: "text", system: "S", convId: "a" });
    await r.ask("a", ["một", a1, "hai"]);
    expect(r.opened()).toBe(1);
    expect(r.asked().at(-1)).toBe("hai");
  });
});

describe("ChatController.warmLive", () => {
  it("báo cuộc trò chuyện đang mở; mã lạ thì coi như cuộc mới", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const store = new ChatStore();
    const c = new ChatController({ store, projects: () => [], emit: () => undefined, preview: () => undefined, runAction: async () => ({ ok: true }), converse: async () => ({ text: "", actions: [], tokens: 0 }), warmLive: async (o) => { calls.push({ ...o }); } });
    const id = store.create().id;
    await c.warmLive({ mode: "text", convId: id });
    await c.warmLive({ mode: "text", convId: "khong-co" });
    expect(calls.map((x) => x.convId)).toEqual([id, undefined]);
  });
});

describe.each(["claude", "codex"] as const)("im lặng quá một phút rồi dùng tiếp (%s)", (id) => {
  it("dựng sẵn và giao việc không phải chờ CLI báo lại trạng thái đăng nhập", async () => {
    let t = 0, slow = false;
    const hang = new Promise<never>(() => {});
    const ctx = { settings: () => ({ timeoutSec: 20, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] } as never), cwd: () => tmpdir() };
    const deps = {
      find: async () => ({ exe: process.execPath, prefixArgs: [join(__dirname, id === "claude" ? "fake-live-cli.cjs" : "fake-codex-server.cjs")] }) as never, now: () => t,
      exec: async (_e: string, a: string[]) => (slow ? hang : { code: 0, out: a.includes("--version") ? "1.2.3" : id === "claude" ? '{"loggedIn":true}' : "Logged in using ChatGPT" }),
    };
    const p = id === "claude" ? createClaudeProvider(ctx, deps as never) : createCodexProvider(ctx, { ...deps, readCache: () => [], hasRules: () => false } as never);
    undo.push(() => p.endLive?.(true));
    expect((await p.detect()).loggedIn).toBe(true);
    t = 5 * 60_000; slow = true;
    const late = new Promise<string>((r) => setTimeout(() => r("chờ"), 1500));
    expect(await Promise.race([p.detectFast!().then((s) => s.loggedIn), late])).toBe(true);
    expect(await Promise.race([p.warm!({ live: "text", system: "S" }).then(() => "xong"), late])).toBe("xong");
    // Cả đường thật của app (bắt đầu gõ → assistant.warmLive), không chỉ riêng provider.
    const st = { assistantWeb: false, assistantModel: "", assistantProvider: "cli", assistantDailyTokens: 0, assistantWithAgents: false, modules: {}, features: { assistant: { ...ASSISTANT_DEFAULTS } } };
    const a = createAssistant(() => undefined, () => [], () => st as never);
    initProviders(() => st as never, { registry: new ProviderRegistry({ claude: p, codex: p }) });
    expect(await Promise.race([a.warmLive({ mode: "text", provider: id, projects: [] }).then(() => "xong"), late])).toBe("xong");
  });
});
