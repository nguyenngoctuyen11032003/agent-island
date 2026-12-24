import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined }; });
import { MAX_CHAT_CHARS } from "../../src/core/chat-types";
import { ChatController, type ChatDeps } from "../../src/main/chat-controller";
import { Composer } from "../../src/renderer/assistant/Composer";
import { mergeDraft, pickSpeechId } from "../../src/renderer/assistant/input-rules";
import { stickAfterScroll, stickEnd } from "../../src/renderer/assistant/scroll";
import { LangContext } from "../../src/renderer/i18n";
import { onOrbText, sendOrbText } from "../../src/renderer/liveBus";

const box = (scrollTop: number) => ({ scrollHeight: 1000, scrollTop, clientHeight: 400 });

describe("AS-04: cuộn lên trong lúc stream không bị kéo về đáy", () => {
  it("nhích lên dù còn trong vùng 48px thì thôi bám", () => expect(stickAfterScroll(true, 600, box(580))).toBe(false));
  it("chạm đáy thì bám lại", () => expect(stickAfterScroll(false, 500, box(600))).toBe(true));
  it("đi xuống, chưa tới đáy: giữ nguyên trạng thái", () => {
    expect(stickAfterScroll(false, 560, box(580))).toBe(false);
    expect(stickAfterScroll(true, 560, box(580))).toBe(true);
  });
  it("ở xa đáy thì không bám", () => expect(stickAfterScroll(true, 100, box(200))).toBe(false));
});

describe("màn chào cao hơn khung (chữ 200%) thì ở đầu trang, có tin thì bám đáy", () => {
  const thread = (filled: boolean) => ({ classList: { contains: (c: string) => c === "filled" && filled }, lastElementChild: null, scrollTop: 90, scrollHeight: 400, clientHeight: 270 }) as unknown as HTMLElement;
  it("chưa có tin: lời chào không bị cuộn khuất", () => { const el = thread(false); stickEnd(el); expect(el.scrollTop).toBe(0); });
  it("có tin: xuống cuối", () => { const el = thread(true); stickEnd(el); expect(el.scrollTop).toBe(400); });
});

describe("AS-02: trả chữ lại khi gửi thất bại", () => {
  it("ô trống → trả nguyên; đã gõ thêm → nối; đã có đúng câu đó → không lặp", () => {
    expect(mergeDraft("", "câu hỏi")).toBe("câu hỏi");
    expect(mergeDraft("thêm", "câu hỏi")).toBe("câu hỏi\nthêm");
    expect(mergeDraft("câu hỏi", "câu hỏi")).toBe("câu hỏi");
  });
});

describe("AS-05: tin tới và xong trong cùng một khung vẫn được nhận để đọc", () => {
  it("không có activeId nhưng tin cuối vừa tới qua luồng", () => {
    expect(pickSpeechId(null, { id: "m2" }, new Set(["m2"]))).toBe("m2");
    expect(pickSpeechId(null, { id: "m1" }, new Set())).toBeNull();
    expect(pickSpeechId("a", { id: "m2" }, new Set(["m2"]))).toBe("a");
    // Câu báo "đã dừng theo yêu cầu" sau khi bấm viên để dừng (silent): hiện chữ, không đọc thành tiếng.
    expect(pickSpeechId(null, { id: "m3" }, new Set(["m3"]), new Set(["m3"]))).toBeNull();
  });
});

describe("AS-02: bóng trò chuyện biết kết quả gửi", () => {
  it("chưa có người nhận → false; người nhận từ chối → false", async () => {
    expect(await sendOrbText("x")).toBe(false);
    const off = onOrbText(() => Promise.resolve(false));
    expect(await sendOrbText("x")).toBe(false);
    off();
  });
});

function make(converse: ChatDeps["converse"]) {
  const convs = new Map<string, any>();
  let n = 0;
  const store = {
    list: () => [], create: () => { const c = { id: `c${++n}`, title: "", messages: [] as any[] }; convs.set(c.id, c); return c; },
    get: (id: string) => convs.get(id),
    append: (id: string, m: any) => { const x = { id: `m${++n}`, ts: 0, ...m }; convs.get(id).messages.push(x); return x; },
    update: () => undefined, flush: () => undefined, setModel: () => true,
  } as unknown as ChatDeps["store"];
  return new ChatController({ store, converse, projects: () => [], runAction: async () => ({ ok: true }), preview: () => undefined, emit: () => undefined, emitStream: () => undefined, streamThrottleMs: 1 });
}

describe("AS-08: câu quá dài bị từ chối, không cắt âm thầm", () => {
  it("send trả lỗi", () => {
    const c = make(() => new Promise(() => undefined));
    expect(c.send(null, "x".repeat(MAX_CHAT_CHARS + 1), "text")).toMatchObject({ ok: false });
    expect(c.busy).toBe(false);
  });
});

describe("AS-26: dựng lại giữa lúc trả lời vẫn thấy phần đã nhận", () => {
  it("conversation() kèm đúng phần đã phát qua luồng", async () => {
    const c = make((o) => { o.onDelta("Xin "); return new Promise(() => undefined); });
    const r = c.send(null, "chào", "text") as { convId: string };
    expect(c.conversation(r.convId)!.messages.at(-1)!.content).toBe("Xin ");
  });
});

describe("Composer", () => {
  const html = (p: Partial<Parameters<typeof Composer>[0]>) => renderToStaticMarkup(createElement(LangContext.Provider, { value: "vi" }, createElement(Composer as any, {
    text: "", setText() {}, onSubmit() {}, onStop() {}, busy: false, stopping: false, dictating: false, micState: "idle", micLevel: 0, onDictate() {}, onLive() {}, grab() {}, maxH: 140, ...p,
  })));
  it("AS-12: đang đọc to (ô trống) thì có nút Dừng", () => {
    expect(html({ speaking: true })).toContain("ai-send stop");
    expect(html({ speaking: true, text: "a" })).not.toContain("ai-send stop");
  });
  it("AS-08: quá giới hạn thì khóa Gửi và báo số ký tự", () => {
    const h = html({ text: "x".repeat(MAX_CHAT_CHARS + 1) });
    expect(h).toContain("aix-limit");
    expect(h).toMatch(/class="ai-send" disabled=""/);
  });
});

describe("AS-19/20: ngắt dòng", () => {
  const css = readFileSync("src/renderer/styles/assistant.css", "utf8");
  it("thẻ đề xuất ngắt chuỗi dài; ô bảng không co tới từng ký tự", () => {
    expect(css).toMatch(/\.aix \.action-card \.act-text,\s*\.aix \.action-card \.sub\.wrap \{[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/\.md-table (th, \.aix \.md-table )?td \{[^}]*overflow-wrap: break-word/);
  });
});
