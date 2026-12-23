import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatProvider, RunRequest, StreamEvent, WarmRequest } from "../src/core/provider-types";
import { clipMiddle, composeOutgoing, holdsText } from "../src/core/prompt-guard";
import { behind } from "../src/main/providers/claude-live";
import { transcript } from "../src/main/providers/cli-base";
import { ProviderRegistry } from "../src/main/providers/registry";
import { initProviders } from "../src/main/providers/runtime";
import { ChatController, toPast } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";
import { apiMessages, CALENDAR_HINT, chatSystemPrompt, createAssistant, liveClock, streamApi } from "../src/main/modules/assistant";
import { ASSISTANT_DEFAULTS } from "../src/main/settings-fragments/assistant";

const LONG = `MỞ ĐẦU ${"nội dung ở giữa. ".repeat(900)}KẾT LUẬN: chọn phương án B`;

describe("tin cũ quá dài: giữ cả đầu lẫn cuối", () => {
  it("kết luận nằm ở cuối câu trả lời dài vẫn tới được mô hình", () => {
    const past = composeOutgoing({ question: "vì sao lại chọn phương án đó?", past: [{ role: "user", content: "so sánh giúp mình" }, { role: "assistant", content: LONG }] }).messages[1]!.content;
    expect(past.length).toBeLessThanOrEqual(6000);
    expect(past).toContain("MỞ ĐẦU");
    expect(past).toContain("KẾT LUẬN: chọn phương án B");
    expect(past).toMatch(/lược \d+ ký tự/);
  });
  it("cắt hai lần không mất thêm; tin ngắn giữ nguyên; không cắt đôi một ký tự ghép", () => {
    const once = clipMiddle(LONG, 6000);
    expect(clipMiddle(once, 6000)).toBe(once);
    expect(clipMiddle("ngắn", 6000)).toBe("ngắn");
    expect(transcript([{ role: "assistant", content: LONG }, { role: "user", content: "tiếp" }])).toContain("KẾT LUẬN: chọn phương án B");
    for (let n = 200; n < 216; n++) expect(clipMiddle("😀".repeat(400), n).isWellFormed()).toBe(true);
  });
  it("phiên đang giữ bản đầy đủ thì bản rút gọn vẫn khớp: không phải gửi lại cả lịch sử", () => {
    expect(holdsText(LONG, clipMiddle(LONG, 6000))).toBe(true);
    expect(holdsText("câu trả lời khác", clipMiddle(LONG, 6000))).toBe(false);
    const p = { convId: "a", n: 2, win: ["(giờ)\nso sánh giúp mình"], reply: LONG };
    expect(behind(p, [{ role: "user", content: "so sánh giúp mình" }, { role: "assistant", content: clipMiddle(LONG, 6000) }, { role: "user", content: "vì sao?" }])).toEqual([]);
  });
});

describe("giờ và lời nhắc hệ thống", () => {
  it("dòng giờ có thứ trong tuần và độ lệch UTC (để tính “thứ sáu tuần này”, viết ISO 8601)", () => {
    const d = new Date(2026, 11, 18, 10, 5), off = -d.getTimezoneOffset();
    const utc = `UTC${off >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(off) / 60)).padStart(2, "0")}:${String(Math.abs(off) % 60).padStart(2, "0")}`;
    expect(liveClock(d)).toContain("2026-12-18 10:05");
    expect(liveClock(d)).toContain("thứ Sáu");
    expect(liveClock(d)).toContain(utc);
    expect(liveClock(new Date(2026, 11, 20, 8, 0))).toContain("Chủ nhật");
  });
  it("bật tra web: không vừa nói tra được vừa nói không có công cụ, không vào được internet", () => {
    const only = chatSystemPrompt({ mode: "text", projects: [], web: true });
    expect(only).toMatch(/tra web/);
    expect(only).not.toMatch(/không có công cụ và không truy cập được internet/);
    expect(only).toMatch(/không truy cập được máy tính của người dùng/);
    expect(chatSystemPrompt({ mode: "text", projects: [], web: true, work: true })).not.toMatch(/bạn không gọi công cụ/);
    expect(chatSystemPrompt({ mode: "text", projects: [], work: true })).toMatch(/bạn không gọi công cụ/);
  });
  it("“giờ hiện tại” chỉ đúng chỗ: ở đầu tin người dùng, không phải “ở trên”", () => {
    const p = chatSystemPrompt({ mode: "text", projects: [] });
    expect(p).toMatch(/giờ hiện tại ghi ở đầu tin của người dùng/);
    expect(p).not.toMatch(/giờ hiện tại ở trên/);
  });
  it("người dùng tắt “Tự làm khi được giao”: mô hình biết khối chỉ thành thẻ chờ bấm", () => {
    expect(chatSystemPrompt({ mode: "voice", projects: [], work: true, askFirst: true })).toMatch(/chỉ chạy sau khi họ bấm/);
    expect(chatSystemPrompt({ mode: "voice", projects: [], work: true })).not.toMatch(/chỉ chạy sau khi họ bấm/);
  });
});

describe("lịch theo câu hỏi", () => {
  it("câu gõ không dấu cũng kèm lịch; chữ “ban” (bạn) thì không", () => {
    for (const s of ["hom nay co lich hop khong", "chieu nay minh co ranh khong", "ngay mai co su kien gi", "cuoc hop may gio"]) expect(CALENDAR_HINT.test(s), s).toBe(true);
    for (const s of ["ban ten gi", "ban giup minh voi", "lich su viet nam", "hop qua dep qua", "lịch sử Việt Nam"]) expect(CALENDAR_HINT.test(s), s).toBe(false);
  });
});

/* ---------- lời nhắc hệ thống đứng yên trong một cuộc trò chuyện ---------- */
function rig(over: Record<string, unknown> = {}) {
  const log: RunRequest[] = [], warm: WarmRequest[] = [];
  const prov = (id: "claude" | "codex", bad = false): ChatProvider => ({
    id, detect: async () => ({ id, installed: !bad, loggedIn: !bad }), listModels: async () => [], warm: async (w) => { warm.push(w); },
    async *run(req): AsyncIterable<StreamEvent> { log.push(req); yield { t: "start" }; if (bad) { yield { t: "error", code: "not_logged_in", message: "chưa" }; return; } yield { t: "done", text: "ok" }; },
  });
  const st = { assistantWeb: false, assistantModel: "", assistantProvider: "cli", assistantDailyTokens: 0, assistantWithAgents: false, modules: {}, features: { assistant: { ...ASSISTANT_DEFAULTS, ...over } } };
  const a = createAssistant(() => undefined, () => [], () => st as never);
  const use = (claudeBad = false) => initProviders(() => st as never, { registry: new ProviderRegistry({ claude: prov("claude", claudeBad), codex: prov("codex") }) });
  use();
  const ask = (convId: string, projects: string[], past: Array<{ role: "user" | "assistant"; content: string }> = [], mode: "text" | "voice" = "text") => a.converse({ question: "x", past, mode, projects, convId, onDelta: () => undefined, signal: new AbortController().signal, provider: "claude", model: "" });
  return { a, log, warm, ask, use };
}
const PAST = [{ role: "user" as const, content: "x" }, { role: "assistant" as const, content: "ok" }];

describe("dự án mới xuất hiện giữa cuộc trò chuyện", () => {
  it("lời nhắc hệ thống không đổi (đổi là phải khởi động lại CLI); dự án mới đi kèm tin", async () => {
    const r = rig();
    await r.ask("a", ["shop"]);
    await r.ask("a", ["shop", "blog"], PAST);
    expect(r.log[1]!.system).toBe(r.log[0]!.system);
    expect(r.log[1]!.messages.at(-1)!.content).toContain('"blog"');
    expect(r.log[0]!.messages.at(-1)!.content).not.toContain("shop");
  });
  it("khởi động trước rồi mới có dự án mới: câu đầu vẫn dùng đúng lời nhắc đã dựng", async () => {
    const r = rig();
    await r.a.warmLive({ mode: "text", projects: ["shop"] });
    await r.ask("a", ["shop", "blog"]);
    expect(r.log[0]!.system).toBe(r.warm[0]!.system);
    expect(r.log[0]!.messages.at(-1)!.content).toContain('"blog"');
  });
  it("cuộc khác thì lấy danh sách mới; dự án người dùng vừa ẩn không còn trong lời nhắc", async () => {
    const r = rig();
    await r.ask("a", ["shop", "bi-mat"]);
    await r.ask("b", ["shop", "blog"], PAST);
    expect(r.log[1]!.system).toContain('"blog"');
    await r.ask("a", ["shop", "bi-mat"]);
    await r.ask("a", ["shop"], PAST);
    expect(r.log[3]!.system).not.toContain("bi-mat");
  });
  it("chuyển sang nhà cung cấp dự phòng: lời nhắc viết cho đúng nhà cung cấp trả lời", async () => {
    const r = rig({ autoAct: false });
    expect((await r.ask("a", [])).provider).toBe("claude");
    r.use(true);
    const x = await r.ask("b", []);
    expect(x.provider).toBe("codex");
    expect(r.log.at(-1)!.system).toBe(chatSystemPrompt({ mode: "text", projects: [], web: false, provider: "codex", askFirst: true }));
  });
});

describe("lịch sử gửi đi", () => {
  it("câu trả lời chỉ có thẻ hành động không biến mất khỏi lịch sử (mô hình khỏi làm lại việc cũ)", () => {
    const past = toPast([
      { id: "1", role: "user", content: "hẹn giờ 5 phút", ts: 1 },
      { id: "2", role: "assistant", content: "", ts: 2, actions: [{ action: { type: "timer", minutes: 5, label: "5′" }, state: "done" }] },
      { id: "3", role: "assistant", content: "", ts: 3 },
    ] as never);
    expect(past).toHaveLength(2);
    expect(past[1]!.content).toMatch(/5/);
    expect(past[1]!.content).toMatch(/đã làm/i);
  });
  it("gọi API: tin đầu luôn là của người dùng, kể cả khi cửa sổ 24 tin rơi vào giữa các báo cáo", () => {
    const a = (content: string) => ({ role: "assistant" as const, content }), u = (content: string) => ({ role: "user" as const, content });
    expect(apiMessages([a("báo cáo 1"), a("báo cáo 2"), u("một"), a("ok"), u("hai")])).toEqual([u("một"), a("ok"), u("hai")]);
    expect(apiMessages([u("một")])).toEqual([u("một")]);
  });
});

describe("gọi API trực tiếp", () => {
  afterEach(() => vi.unstubAllGlobals());
  const sse = (...evs: unknown[]) => new Response(evs.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(""), { status: 200 });
  const delta = (text: string) => ({ type: "content_block_delta", delta: { type: "text_delta", text } });
  it("máy chủ báo lỗi giữa chừng → báo lỗi, không coi phần dở là câu trả lời trọn vẹn", async () => {
    vi.stubGlobal("fetch", async () => sse(delta("Đang "), { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }));
    await expect(streamApi("k", {}, () => undefined, new AbortController().signal)).rejects.toThrow(/Overloaded/);
  });
  it("câu trả lời bình thường vẫn gom đủ chữ và token", async () => {
    vi.stubGlobal("fetch", async () => sse({ type: "message_start", message: { usage: { input_tokens: 3 } } }, delta("Xin "), delta("chào"), { type: "message_delta", usage: { output_tokens: 2 } }));
    expect(await streamApi("k", {}, () => undefined, new AbortController().signal)).toEqual({ text: "Xin chào", tokens: 5 });
  });
});

describe("ChatController nối đúng các phần trên", () => {
  it("câu hỏi sau nhận lịch sử có phần cuối của câu trả lời dài", async () => {
    const seen: string[] = [];
    const store = new ChatStore();
    const c = new ChatController({ store, projects: () => [], emit: () => undefined, preview: () => undefined, runAction: async () => ({ ok: true }), converse: async (o) => { seen.push(composeOutgoing({ question: o.question, past: o.past }).messages.map((m) => m.content).join("\n")); return { text: LONG, actions: [], tokens: 0 }; } });
    const idle = async () => { while (c.busy) await new Promise((r) => setTimeout(r, 2)); };
    const id = (c.send(null, "so sánh", "text") as { convId: string }).convId; await idle();
    c.send(id, "vì sao?", "text"); await idle();
    expect(seen[1]).toContain("KẾT LUẬN: chọn phương án B");
  });
});
