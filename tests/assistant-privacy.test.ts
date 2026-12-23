import { afterEach, describe, expect, it } from "vitest";
import type { ChatProvider, RunRequest } from "../src/core/provider-types";
import { reduce } from "../src/core/reducer";
import type { Session } from "../src/core/types";
import { setInboxContextSource } from "../src/main/chat-context";
import { createAssistant } from "../src/main/modules/assistant";
import { ASSISTANT_DEFAULTS } from "../src/main/settings-fragments/assistant";
import { ProviderRegistry } from "../src/main/providers/registry";
import { initProviders } from "../src/main/providers/runtime";

/**
 * Ngữ cảnh gửi cho CLI (M6-assistant): mọi thứ đi vào lời nhắc đều qua bộ lọc, "Sẽ gửi" khớp lời nhắc thật,
 * hộp thư mặc định không vào. Dùng provider giả ghi lại đúng `messages` mà CLI sẽ nhận — không gọi mô hình thật.
 */
const sessions = (): Session[] => [
  reduce(undefined, { sessionId: "s1", type: "prompt", ts: 1, source: "cli", cwd: "C:\\p\\demo", message: "dùng API_KEY=abc123xyz789 và mã OTP 482913" }),
];

function rig(extra: Record<string, unknown> = {}) {
  const seen: RunRequest[] = [];
  const spy: ChatProvider = {
    id: "claude",
    detect: async () => ({ id: "claude", installed: true, loggedIn: true }),
    listModels: async () => [],
    async *run(req) { seen.push(req); yield { t: "start" }; yield { t: "delta", text: "ok" }; yield { t: "done", text: "ok" }; },
  };
  const other = { ...spy, id: "codex" as const };
  const settings = { assistantWeb: false, assistantModel: "", assistantProvider: "cli", assistantDailyTokens: 0, assistantWithAgents: true, modules: {}, ...extra, features: { assistant: { ...ASSISTANT_DEFAULTS, ...(extra.features as { assistant?: object } | undefined)?.assistant } } };
  const a = createAssistant(() => undefined, () => sessions(), () => settings as never);
  initProviders(() => settings as never, { registry: new ProviderRegistry({ claude: spy, codex: other }) });
  const converse = (o: Partial<Parameters<typeof a.converse>[0]> = {}) => a.converse({ question: "Agent của tôi đang làm gì?", past: [], mode: "text", projects: [], onDelta: () => undefined, signal: new AbortController().signal, provider: "claude", model: "", ...o });
  return { a, seen, converse };
}

afterEach(() => setInboxContextSource(null));

/** Phần sau dòng giờ app tự đặt trước câu hỏi. */
const body = (s: string) => s.replace(/^\(Bây giờ là [^\n]*\)\n/, "");

describe("converse: mọi nguồn qua bộ lọc trước khi tới CLI", () => {
  it("câu hỏi, tin cũ, trạng thái agent đều được che", async () => {
    const { seen, converse } = rig();
    await converse({
      question: "Mã OTP của tôi là 135790, mật khẩu: Hunter2!x. Agent nào đang chờ tôi?",
      past: [{ role: "user", content: "thẻ 4111 1111 1111 1111 và CCCD 012345678901" }, { role: "assistant", content: "Recovery codes:\nabcde-12345 fghij-67890" }],
    });
    const all = seen[0]!.messages.map((m) => m.content).join("\n");
    for (const secret of ["135790", "Hunter2", "4111 1111", "012345678901", "abcde-12345", "abc123xyz789", "482913"]) expect(all, secret).not.toContain(secret);
    expect(all).toContain("agent_status");
    expect(seen[0]!.messages).toHaveLength(3);
  });
  it("câu hỏi thường không bị đổi", async () => {
    const { seen, converse } = rig({ assistantWithAgents: false });
    await converse({ question: "Hôm nay là ngày 17/12, họp lúc 15:30, hóa đơn 1.250.000 đồng" });
    expect(body(seen[0]!.messages.at(-1)!.content)).toBe("Hôm nay là ngày 17/12, họp lúc 15:30, hóa đơn 1.250.000 đồng");
  });
  it("công tắc ngữ cảnh: tắt agent thì không có khối agent_status", async () => {
    const { seen, converse } = rig();
    await converse({ context: { agents: false } });
    expect(seen[0]!.messages.at(-1)!.content).not.toContain("agent_status");
  });
});

describe("preview khớp lời nhắc thật", () => {
  it("total và từng mục của preview = nội dung converse thực sự gửi", async () => {
    const { a, seen, converse } = rig();
    const o = { question: "OTP 135790, agent của tôi đang làm gì?", past: [{ role: "user" as const, content: "mật khẩu: Hunter2!x" }, { role: "assistant" as const, content: "ok" }] };
    const pv = a.preview({ question: o.question, past: o.past });
    await converse(o);
    const sent = seen[0]!.messages;
    expect(pv.total).toBe(sent.reduce((n, m) => n + m.content.length, 0));
    const last = body(sent.at(-1)!.content);
    const q = pv.items.find((i) => i.id === "question")!;
    const ag = pv.items.find((i) => i.id === "agents")!;
    expect(last.startsWith(q.sample!)).toBe(true);
    expect(last.length).toBe(q.chars + 2 + ag.chars);
    expect(pv.items.find((i) => i.id === "history")!.redactions).toEqual([{ kind: "password", count: 1 }]);
    expect(pv.sources.map((s) => s.id)).toEqual(["agents", "calendar", "inbox"]);
  });
  it("tắt nguồn trong preview = tắt trong lời nhắc thật (cùng choice)", async () => {
    const { a, seen, converse } = rig();
    const context = { agents: false };
    const pv = a.preview({ question: "hi", context });
    await converse({ question: "hi", context });
    expect(pv.total).toBe(seen[0]!.messages.at(-1)!.content.length);
    expect(pv.items.find((i) => i.id === "agents")).toMatchObject({ included: false, reason: "off" });
  });
});

describe("hộp thư riêng tư vào ngữ cảnh: mặc định tắt, cần bật + chọn từng mục", () => {
  const source = (reads: string[][]) => ({
    list: () => [{ id: "m1", label: "Thư A" }, { id: "m2", label: "Thư B" }],
    read: (ids: string[]) => { reads.push(ids); return ids.map((id) => ({ id, text: `nội dung riêng tư ${id}` })); },
  });
  it("chưa bật tùy chọn: chọn mục cũng không vào, không đọc", async () => {
    const reads: string[][] = [];
    setInboxContextSource(source(reads));
    const { seen, converse } = rig();
    await converse({ context: { inbox: ["m1"] } });
    expect(seen[0]!.messages.at(-1)!.content).not.toContain("riêng tư");
    expect(reads).toEqual([]);
  });
  it("bật tùy chọn nhưng không chọn: không vào", async () => {
    const reads: string[][] = [];
    setInboxContextSource(source(reads));
    const { seen, converse } = rig({ features: { assistant: { inboxContext: true } } });
    await converse({});
    expect(seen[0]!.messages.at(-1)!.content).not.toContain("riêng tư");
    expect(reads).toEqual([]);
  });
  it("bật + chọn m2: chỉ m2 vào, đóng khung dữ liệu không tin cậy, preview báo đúng", async () => {
    const reads: string[][] = [];
    setInboxContextSource(source(reads));
    const { a, seen, converse } = rig({ features: { assistant: { inboxContext: true } } });
    const pv = a.preview({ question: "tóm tắt thư", context: { inbox: ["m2"] } });
    await converse({ question: "tóm tắt thư", context: { inbox: ["m2"] } });
    const last = seen[0]!.messages.at(-1)!.content;
    expect(last).toContain('<untrusted_data kind="inbox" id="m2">');
    expect(last).toContain("nội dung riêng tư m2");
    expect(last).not.toContain("nội dung riêng tư m1");
    // Xem trước và gửi thật đều chỉ đọc đúng mục đã chọn (m1 không bao giờ bị đọc).
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((r) => r.length === 1 && r[0] === "m2")).toBe(true);
    expect(pv.items.find((i) => i.id === "inbox:m2")).toMatchObject({ included: true });
    expect(pv.items.find((i) => i.id === "inbox:m1")).toMatchObject({ included: false, reason: "not-selected" });
    expect(pv.total).toBe(seen[0]!.messages.reduce((n, m) => n + m.content.length, 0));
  });
});

describe("quyền hạn CLI hiển thị cho Cài đặt", () => {
  it("safety(): suy ra từ đối số thật, theo cài đặt tra web", () => {
    const off = rig().a.safety();
    expect(off.claude).toMatchObject({ sandbox: "read-only", tools: [], webSearch: false, violations: [] });
    expect(off.codex).toMatchObject({ sandbox: "read-only", webSearch: false, violations: [] });
    const on = rig({ assistantWeb: true }).a.safety();
    expect(on.claude).toMatchObject({ sandbox: "restricted", webSearch: true });
    expect(on.codex).toMatchObject({ sandbox: "restricted", webSearch: true });
  });
});
