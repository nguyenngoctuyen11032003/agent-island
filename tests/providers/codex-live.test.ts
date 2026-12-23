import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { RunRequest, StreamEvent } from "../../src/core/provider-types";
import { codexServerChatArgs, createCodexProvider } from "../../src/main/providers/codex-cli";
import { codexChatThread, openedUnsafe } from "../../src/main/providers/codex-live";
import { unsafeReasons } from "../../src/main/providers/safety";

const FAKE = join(__dirname, "fake-codex-server.cjs");
const undo: Array<() => void> = [];
afterEach(async () => { for (const f of undo.splice(0).reverse()) f(); });

const A = (n: number) => `trả lời ${n}\n\nhết`;
function rig(env: Record<string, string> = {}, live: Record<string, unknown> = {}, rules = false) {
  const dir = mkdtempSync(join(tmpdir(), "ai-cxlive-"));
  const log = join(dir, "l.ndjson");
  const p = createCodexProvider({ settings: () => ({ timeoutSec: 20, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] } as never), cwd: () => dir }, {
    find: async () => ({ exe: process.execPath, prefixArgs: [FAKE], env: { FAKE_LOG: log, ...env } }) as never,
    exec: async (_e, a) => ({ code: 0, out: a.includes("--version") ? "codex-cli 0.166.0" : "Logged in using ChatGPT" }), readCache: () => [], live, hasRules: () => rules,
  });
  undo.push(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Windows còn giữ */ } }, () => p.endLive?.(true));
  const sent = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>) : []);
  const ask = async (msgs: string[], o: Partial<RunRequest> = {}) => {
    const evs: StreamEvent[] = [];
    const messages = msgs.map((content, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content }));
    for await (const e of p.run({ convId: "c1", model: "", system: "S", live: "text", signal: new AbortController().signal, messages, ...o })) evs.push(e);
    return evs;
  };
  return { p, ask, sent, of: (method: string) => sent().filter((x) => x.method === method) };
}
const text = (e: StreamEvent[]) => e.map((x) => (x.t === "delta" ? x.text : "")).join("");

describe("quyền của phiên Codex giữ sống", () => {
  it("chỉ đọc, không hỏi duyệt, tắt MCP và plugin của người dùng; đối số không có cờ nới quyền", () => {
    const t = codexChatThread({ exe: "", args: [], cwd: "d", env: {}, system: "S", model: "", effort: "" }, { mcp_servers: { rieng: {} }, plugins: { "x@y": { enabled: true } } });
    expect(t).toEqual({ cwd: "d", sandbox: "read-only", approvalPolicy: "never", ephemeral: true, developerInstructions: "S", config: { "mcp_servers.rieng.enabled": false, plugins: { "x@y": { enabled: false } } } });
    expect(unsafeReasons(codexServerChatArgs(false))).toEqual([]);
    expect(unsafeReasons(["app-server", "-c", 'notify=["evil.exe"]'])).toHaveLength(1);
  });
  it("máy chủ báo lại quyền rộng hơn → không nhận", () => {
    expect(openedUnsafe({ sandbox: { type: "readOnly", networkAccess: false }, approvalPolicy: "never" })).toBe("");
    expect(openedUnsafe({ sandbox: { type: "readOnly", networkAccess: true }, approvalPolicy: "never" })).not.toBe("");
    expect(openedUnsafe({ sandbox: { type: "workspaceWrite" }, approvalPolicy: "never" })).not.toBe("");
    expect(openedUnsafe({ sandbox: { type: "readOnly" }, approvalPolicy: "on-request" })).not.toBe("");
  });
});

describe("trò chuyện Codex giữ phiên", () => {
  it("nhiều câu trong một tiến trình, một thread; câu sau chỉ gửi phần mới; chữ không lặp; token tính riêng từng câu", async () => {
    const r = rig();
    const a = await r.ask(["một"]);
    expect(a[0]).toEqual({ t: "start" });
    expect(text(a)).toBe("trả lời 1\n\nhết");
    expect(a.at(-1)).toEqual({ t: "done", text: "trả lời 1\n\nhết" });
    const b = await r.ask(["một", "trả lời 1\n\nhết", "hai"]);
    expect(b.filter((e) => e.t === "usage")).toEqual([{ t: "usage", input: 100, output: 10 }]);
    expect(new Set(r.sent().map((x) => x.pid)).size).toBe(1);
    expect(r.of("thread/start")).toHaveLength(1);
    expect(r.of("turn/start").map((x) => x.params.input[0].text)).toEqual(["một", "hai"]);
  });
  it("cuộc trò chuyện khác hoặc sửa câu cũ → thread mới kèm lịch sử, vẫn một tiến trình", async () => {
    const r = rig();
    await r.ask(["một"]);
    await r.ask(["x", "y", "z"], { convId: "c2" });
    expect(r.of("thread/start")).toHaveLength(2);
    expect(r.of("turn/start")[1]!.params.input[0].text).toMatch(/Cuộc trò chuyện trước đó:[\s\S]*Người dùng: z$/);
    await r.ask(["x sửa"], { convId: "c2" });
    expect(r.of("thread/start")).toHaveLength(3);
    expect(new Set(r.sent().map((x) => x.pid)).size).toBe(1);
  });
  it("đổi model/mức suy nghĩ ngay trong thread; bỏ chọn thì mở thread mới", async () => {
    const r = rig();
    await r.ask(["một"], { model: "gpt-a", effort: "low" });
    await r.ask(["một", A(1), "hai"], { model: "gpt-b", effort: "high" });
    expect(r.of("thread/start")).toHaveLength(1);
    expect(r.of("turn/start")[1]!.params).toMatchObject({ model: "gpt-b", effort: "high" });
    await r.ask(["một", A(1), "hai", A(2), "ba"]);
    expect(r.of("thread/start")).toHaveLength(2);
    expect(r.of("turn/start")[2]!.params).not.toHaveProperty("model");
  });
  it("khởi động trước mở sẵn thread, không gửi câu nào; câu đầu dùng luôn thread đó", async () => {
    const r = rig();
    await r.p.warm!({ live: "text", system: "S" });
    expect(r.of("turn/start")).toHaveLength(0);
    await r.ask(["một"]);
    expect(r.of("thread/start")).toHaveLength(1);
  });
  it("dừng giữa chừng: báo ngay, ngắt lượt trên máy chủ, câu sau vẫn dùng phiên đó", async () => {
    const r = rig();
    const ctl = new AbortController();
    const evs: StreamEvent[] = [];
    for await (const e of r.p.run({ convId: "c1", model: "", system: "S", live: "text", signal: ctl.signal, messages: [{ role: "user", content: "DÀI" }] })) { evs.push(e); if (e.t === "delta") ctl.abort(); }
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    const b = await r.ask(["DÀI", "w0", "hai"]);
    expect(b.at(-1)).toMatchObject({ t: "done" });
    expect(text(b)).not.toMatch(/w\d/);
    expect(r.of("turn/interrupt")).toHaveLength(1);
    expect(new Set(r.sent().map((x) => x.pid)).size).toBe(1);
  });
  it("yêu cầu duyệt lạc vào luôn bị từ chối", async () => {
    const r = rig();
    await r.ask(["XIN"]);
    await expect.poll(() => r.sent().find((x) => x.id === "ask1" && x.result)?.result, { timeout: 5000 }).toEqual({ decision: "decline" });
  });
  it("hết hạn mức → lỗi đúng loại, không chạy lại bằng exec", async () => {
    const r = rig();
    expect((await r.ask(["HẾT HẠN MỨC"])).at(-1)).toMatchObject({ t: "error", code: "rate_limited" });
    expect(r.sent().some((x) => x.exec)).toBe(false);
  });
  it.each([["không khởi động được", { FAKE_EXIT: "1" }, "một"], ["quyền rộng hơn đã xin", { FAKE_WIDE: "1" }, "một"], ["chết trước khi có chữ", {}, "CHẾT"]])("%s → trả lời bằng codex exec, đúng một start và một done", async (_n, env, q) => {
    const r = rig(env as Record<string, string>);
    const e = await r.ask([q]);
    expect(text(e)).toBe("từ exec");
    expect(e.filter((x) => x.t === "start")).toHaveLength(1);
    expect(e.filter((x) => x.t === "done" || x.t === "error")).toHaveLength(1);
    expect(r.of("turn/start").length).toBe(q === "CHẾT" ? 1 : 0);
  });
  it("hết nói chuyện chỉ tắt phiên giọng nói; việc một lần (không live) vẫn dùng exec", async () => {
    const r = rig();
    await r.ask(["một"]);
    await r.ask(["một"], { live: "voice" });
    r.p.endLive?.();
    await r.ask(["một", A(1), "hai"]);
    expect(new Set(r.of("turn/start").map((x) => x.pid)).size).toBe(2);
    expect(text(await r.ask(["một"], { live: undefined }))).toBe("từ exec");
  });
  it("rảnh quá hạn thì tự tắt, câu sau dựng lại và vẫn có lịch sử", async () => {
    const r = rig({}, { idleMs: 150 });
    await r.ask(["một"]);
    await new Promise((x) => setTimeout(x, 400));
    await r.ask(["một", "r", "hai"]);
    const t = r.of("turn/start");
    expect(t[0]!.pid).not.toBe(t[1]!.pid);
    expect(t[1]!.params.input[0].text).toMatch(/Người dùng: một/);
  });
  it("tạo lại câu trả lời bằng nơi khác (cùng số tin, khác nội dung) → gửi lại cả lịch sử đang hiện", async () => {
    const r = rig();
    await r.ask(["một"]);
    await r.ask(["một", "câu trả lời của Claude", "ba"]);
    expect(r.of("thread/start")).toHaveLength(2);
    expect(r.of("turn/start")[1]!.params.input[0].text).toMatch(/câu trả lời của Claude/);
  });
  it("tin tới giữa hai câu (báo cáo việc) được gửi bù, không mở lại", async () => {
    const r = rig();
    await r.ask(["một"]);
    const evs: StreamEvent[] = [];
    for await (const e of r.p.run({ convId: "c1", model: "", system: "S", live: "text", signal: new AbortController().signal, messages: [{ role: "user", content: "một" }, { role: "assistant", content: A(1) }, { role: "assistant", content: "Vẽ xong rồi" }, { role: "user", content: "đẹp" }] })) evs.push(e);
    expect(r.of("thread/start")).toHaveLength(1);
    expect(r.of("turn/start")[1]!.params.input[0].text).toMatch(/Trợ lý: Vẽ xong rồi[\s\S]*đẹp$/);
  });
  it("có luật chạy lệnh riêng (~/.codex/rules) → dùng exec (có --ignore-rules), không khởi động trước", async () => {
    const r = rig({}, {}, true);
    await r.p.warm!({ live: "text", system: "S" });
    expect(text(await r.ask(["một"]))).toBe("từ exec");
    expect(r.of("initialize")).toHaveLength(0);
  });
  it("bấm Dừng lúc còn mở thread → báo dừng ngay, câu sau dùng tiếp phiên đó", async () => {
    const r = rig({ FAKE_SLOW: "1500" });
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 300);
    const t0 = Date.now();
    expect((await r.ask(["một"], { signal: ctl.signal })).at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    expect(Date.now() - t0).toBeLessThan(1300);
    expect(text(await r.ask(["hai"]))).toMatch(/^trả lời/);
    expect(new Set(r.sent().map((x) => x.pid)).size).toBe(1);
  });
  it("hết nói chuyện lúc còn mở thread: không coi là hỏng, câu sau vẫn đi đường nhanh", async () => {
    const r = rig({ FAKE_SLOW: "400" });
    const w = r.p.warm!({ live: "voice", system: "S" });
    await expect.poll(() => r.of("initialize").length, { timeout: 5000 }).toBe(1);
    r.p.endLive?.();
    await w;
    expect(text(await r.ask(["một"], { live: "voice" }))).toMatch(/^trả lời/);
    expect(r.sent().some((x) => x.exec)).toBe(false);
  });
});
