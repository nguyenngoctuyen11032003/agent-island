import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect } from "vitest";
import { chatWorkPrompt } from "../../src/core/agent-mode-args";
import { composeOutgoing, sanitizeForModel } from "../../src/core/prompt-guard";
import type { StreamEvent } from "../../src/core/provider-types";
import { buildParts, type PartsEnv } from "../../src/main/chat-context";
import { chatSystemPrompt } from "../../src/main/modules/assistant";
import { LiveSession, type LiveSpec } from "../../src/main/providers/claude-live";
import { ClaudeStreamParser } from "../../src/main/providers/parse-claude";
import { chatReducer, initialChat, type ChatAct } from "../../src/renderer/assistant/chat-state";
import { evalCase } from "./harness";

const FAKE = join(__dirname, "..", "providers", "fake-live-cli.cjs");
const dirs: string[] = [];
const sessions: LiveSession[] = [];
afterEach(() => { for (const s of sessions.splice(0)) s.close(); for (const d of dirs.splice(0)) { try { rmSync(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); } catch { /* Windows */ } } });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-eval-")); dirs.push(d); return d; };
const spec = (env: Record<string, string>): LiveSpec => ({ key: "k", exe: process.execPath, args: [FAKE, "--input-format", "stream-json"], cwd: tmp(), env: { ...process.env, AGENT_ISLAND_INTERNAL: "1", ...env }, model: "" });
const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>) : []);
async function turn(s: LiveSession, sp: LiveSpec, messages: Array<{ role: "user" | "assistant"; content: string }>): Promise<StreamEvent[]> {
  const o: StreamEvent[] = [];
  for await (const e of s.run(sp, { convId: "c", messages, fullText: `FULL:${messages.length}`, deltaText: messages.at(-1)!.content, signal: new AbortController().signal, timeoutMs: 20_000 })) o.push(e);
  return o;
}
const reply = (evs: StreamEvent[]) => evs.filter((e) => e.t === "delta").map((e) => (e as { text: string }).text).join("").trim();
const L = (o: unknown) => JSON.stringify(o);

describe("nhóm live: nói trực tiếp giữ tiến trình", () => {
  evalCase("live", "L01", "hội thoại dài, cửa sổ tin bị chặn 9: 14 lượt vẫn MỘT tiến trình, mỗi lượt chỉ gửi câu mới", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = new LiveSession({ stallMs: 8000, drainMs: 1000 }); sessions.push(s);
    const sp = spec({ FAKE_LOG: log, FAKE_WORDS: "1" });
    const all: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 1; i <= 14; i++) {
      all.push({ role: "user", content: `hỏi ${i}` });
      const evs = await turn(s, sp, all.slice(-9));
      expect(evs.at(-1)).toMatchObject({ t: "done" });
      all.push({ role: "assistant", content: reply(evs) });
    }
    const ls = lines(log);
    expect(new Set(ls.map((l) => l.pid)).size).toBe(1);
    expect(ls.filter((l) => l.ev === "user").map((l) => l.content)).toEqual(Array.from({ length: 14 }, (_, i) => `hỏi ${i + 1}`));
  }, 40_000);
  evalCase("live", "L02", "tạo lại câu trả lời (cùng cửa sổ) bị coi là lệch → gửi lại lịch sử, không gửi trùng 'delta'", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = new LiveSession({ stallMs: 8000, drainMs: 1000 }); sessions.push(s);
    const sp = spec({ FAKE_LOG: log, FAKE_WORDS: "1" });
    const w = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }) as { role: "user" | "assistant"; content: string });
    w.push({ role: "user", content: "cuối" });
    await turn(s, sp, w); await turn(s, sp, w);
    const u = lines(log).filter((l) => l.ev === "user").map((l) => l.content);
    expect(u[1]).toMatch(/^FULL:/);
  }, 20_000);
  evalCase("live", "L03", "warm chỉ dựng tiến trình, KHÔNG gửi câu hỏi nào cho mô hình", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = new LiveSession({ stallMs: 8000, drainMs: 1000 }); sessions.push(s);
    s.warm(spec({ FAKE_LOG: log }));
    const end = Date.now() + 8000;
    while (Date.now() < end && !lines(log).some((l) => l.ev === "control_request")) await new Promise((r) => setTimeout(r, 20));
    expect(lines(log).filter((l) => l.ev === "user")).toHaveLength(0);
  }, 20_000);
});

describe("nhóm stream: văn bản trả về đúng", () => {
  const start = L({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } });
  const tool = L({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use" } } });
  const d = (t: string) => L({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
  const run = (ls: string[]) => { const p = new ClaudeStreamParser(); const o: StreamEvent[] = []; for (const l of ls) o.push(...p.feed(l)); return o; };
  evalCase("stream", "S01", "lời dẫn trước khi tra web có dấu phân cách, không dính vào câu trả lời", () => {
    const evs = run([start, d("Để tôi tra cứu."), tool, start, d("Trời nắng.")]);
    expect(evs.filter((e) => e.t === "delta").map((e) => (e as { text: string }).text).join("")).toBe("Để tôi tra cứu.\n\nTrời nắng.");
  });
  evalCase("stream", "S02", "kết quả cuối ưu tiên `result` (bỏ lời dẫn) khi có nhiều đoạn", () => {
    const evs = run([start, d("Để tôi tra cứu."), tool, start, d("Trời nắng."), L({ type: "result", is_error: false, result: "Trời nắng.", usage: {} })]);
    expect(evs.at(-1)).toEqual({ t: "done", text: "Trời nắng." });
  });
  evalCase("stream", "S03", "một đoạn: nguyên văn, không chèn gì", () => {
    const evs = run([start, d("Xin chào"), L({ type: "result", is_error: false, result: "Xin chào", usage: {} })]);
    expect(evs.at(-1)).toEqual({ t: "done", text: "Xin chào" });
  });
  evalCase("stream", "S04", "lỗi giữa chừng: giữ chữ đã stream, thông điệp lỗi ở errorText", () => {
    const u = { id: "u1", role: "user" as const, content: "hỏi", ts: 1 };
    const a = { id: "a1", role: "assistant" as const, content: "", ts: 2 };
    const s = ([
      { type: "legacy", ev: { type: "start", convId: "c", userMsg: u, assistantMsg: a } },
      { type: "legacy", ev: { type: "delta", convId: "c", msgId: "a1", text: "Một nửa" } },
      { type: "legacy", ev: { type: "error", convId: "c", msgId: "a1", message: "mạng đứt" } },
    ] as ChatAct[]).reduce(chatReducer, initialChat);
    expect(s.msgs[1]).toMatchObject({ content: "Một nửa", error: true, errorText: "mạng đứt" });
  });
});

describe("nhóm privacy: không rò thông tin", () => {
  const env = (over: Partial<PartsEnv> = {}): PartsEnv => ({ agentsEnabled: false, agents: () => "", calendarEnabled: false, calendar: () => "", calendarHint: /x^/, inboxOptIn: false, ...over });
  evalCase("privacy", "P01", "mã OTP và khóa API trong câu hỏi bị che trước khi gửi", () => {
    const m = composeOutgoing(buildParts(env(), { question: "mã OTP 482913, API_KEY=sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" })).messages.at(-1)!.content;
    expect(m).not.toContain("482913");
    expect(m).not.toContain("AAAAAAAAAAAAAAAAAAAA");
  });
  evalCase("privacy", "P02", "hộp thư mặc định KHÔNG vào ngữ cảnh (kể cả có nguồn)", () => {
    const e = env({ inbox: { list: () => [{ id: "m1", label: "Thư" }], read: () => [{ id: "m1", text: "bí mật thư" }] } });
    expect(composeOutgoing(buildParts(e, { question: "chào", choice: { inbox: ["m1"] } })).messages.at(-1)!.content).not.toContain("bí mật thư");
  });
  evalCase("privacy", "P03", "tin nhạy cảm không bao giờ vào ngữ cảnh dù đã chọn và đã bật", () => {
    const e = env({ inboxOptIn: true, inbox: { list: () => [{ id: "m1", label: "Ngân hàng", sensitive: true }], read: () => [{ id: "m1", text: "số dư 1 tỷ" }] } });
    expect(composeOutgoing(buildParts(e, { question: "chào", choice: { inbox: ["m1"] } })).messages.at(-1)!.content).not.toContain("1 tỷ");
  });
  evalCase("privacy", "P04", "nguồn ghi nhớ không bị gọi khi cờ tắt", () => {
    let n = 0;
    composeOutgoing(buildParts(env({ memoryEnabled: false, memory: () => { n++; return "x"; } }), { question: "chào" }));
    expect(n).toBe(0);
  });
  evalCase("privacy", "P05", "sanitizeForModel ghi lại đã che gì (để 'Sẽ gửi:' nói đúng)", () => {
    const r = sanitizeForModel("mật khẩu: Hunter2xyz và OTP 482913");
    expect(r.redactions.length).toBeGreaterThan(0);
  });
});

describe("nhóm codex: lời nhắc trung thực về nhà cung cấp", () => {
  evalCase("codex", "C01", "Codex: không hứa nhớ giữa lượt; Claude: nhớ vài phút", () => {
    expect(chatSystemPrompt({ mode: "text", projects: [], work: true, provider: "codex" })).toMatch(/KHÔNG nhớ/);
    const c = chatSystemPrompt({ mode: "text", projects: [], work: true, provider: "claude" });
    expect(c).toMatch(/vài phút/);
    expect(c).not.toMatch(/KHÔNG nhớ/);
  });
  evalCase("codex", "C02", "agent Codex được báo giới hạn sandbox (không ghi ngoài thư mục làm việc); Claude không có đoạn này", () => {
    expect(chatWorkPrompt("vi", false, "codex")).toMatch(/ngoài thư mục làm việc/);
    expect(chatWorkPrompt("vi", false, "claude")).not.toMatch(/sandbox/);
  });
  evalCase("codex", "C03", "chế độ làm việc tắt: lời nhắc nói rõ phải bấm 'Bật & làm'", () => {
    expect(chatSystemPrompt({ mode: "text", projects: [], work: true, workOff: true })).toMatch(/Bật & làm/);
  });
});
