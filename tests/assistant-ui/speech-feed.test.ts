import { describe, expect, it } from "vitest";
import { visibleText } from "../../src/core/actions";
import type { ChatMessage } from "../../src/core/chat-types";
import type { ChatStreamPayload } from "../../src/core/provider-types";
import { chatReducer, initialChat, type ChatAct, type ChatState, type UiMessage } from "../../src/renderer/assistant/chat-state";
import { SpeechFeed } from "../../src/renderer/assistant/speech-feed";

const u: ChatMessage = { id: "u1", role: "user", content: "mở máy tính rồi bấm số", ts: 1 };
const a: ChatMessage = { id: "a1", role: "assistant", content: "", ts: 2 };
const ACK = "Ok, mình làm ngay nhé.";
const BLOCK = '```island-action\n{"type":"computer","task":"mở máy tính"}\n```';
const FULL = `${ACK}\n\n${BLOCK}`;

const legacy = (ev: Record<string, unknown>): ChatAct => ({ type: "legacy", ev: ev as never });
const stream = (p: Record<string, unknown>): ChatAct => ({ type: "stream", p: { convId: "c1", msgId: "a1", ...p } as ChatStreamPayload });
const start = legacy({ type: "start", convId: "c1", userMsg: u, assistantMsg: a });
const sStart = stream({ t: "start" });
const sDelta = (text: string) => stream({ t: "delta", text });
const done = legacy({ type: "done", convId: "c1", msgId: "a1", text: FULL, actions: [{ action: { type: "computer", task: "x" }, state: "pending" }] });
const sDone = stream({ t: "done", text: FULL });
const acted = legacy({ type: "action", convId: "c1", msgId: "a1", index: 0, state: "done" });

/**
 * Giao diện thật thu gọn: `fresh` được thêm NGAY khi sự kiện stream "start" tới, còn trạng thái chỉ đổi theo khung hình.
 * Mỗi phần tử của `frames` là các sự kiện IPC rơi vào cùng một khung; sau mỗi khung, hiệu ứng đọc to chạy một lần.
 */
function speak(frames: ChatAct[][]): string {
  let s: ChatState = { ...initialChat, convId: "c1" };
  const feed = new SpeechFeed(), fresh = new Set<string>(), spoken: string[] = [];
  for (const frame of frames) {
    for (const act of frame) if (act.type === "stream" && act.p.t === "start") fresh.add(act.p.msgId);
    s = frame.reduce(chatReducer, s);
    feed.open(s.activeId, s.msgs.at(-1), fresh, new Set(), null, "vi");
    const m = feed.id ? (s.msgs.find((x) => x.id === feed.id) as UiMessage | undefined) : undefined;
    if (m) spoken.push(...feed.push(visibleText(m.content), !!m.streaming));
  }
  return spoken.join(" ");
}
const times = (text: string, part: string) => text.split(part).length - 1;

describe("đọc to câu trả lời: mỗi câu đúng một lần", () => {
  it("mọi sự kiện tới đúng nhịp", () => {
    expect(speak([[start, sStart], [sDelta(ACK)], [sDelta(`\n\n${BLOCK}`)], [done, sDone], [acted]])).toBe(ACK);
  });
  it("khung hình chen giữa chat:event start và chat:stream start → thẻ chuyển sang 'đã làm' không làm đọc lại", () => {
    const out = speak([[start], [sStart], [sDelta(ACK)], [done, sDone], [acted]]);
    expect(times(out, "làm ngay")).toBe(1);
  });
  it("chữ stream còn chờ tới SAU done (khung hình chen giữa) → không đọc thêm đuôi khối hành động", () => {
    const out = speak([[start, sStart], [sDelta(`${ACK}\n\n${BLOCK.slice(0, 40)}`)], [done], [sDelta(BLOCK.slice(40))], [sDone], [acted]]);
    expect(out).toBe(ACK);
  });
  it("khối hành động mới ra được nửa dấu ``` không bị đọc thành '(đoạn mã)'", () => {
    const out = speak([[start, sStart], [sDelta(`${ACK}\n\n\`\`\`isl`)], [sDelta(BLOCK.slice(6))], [done, sDone]]);
    expect(out).toBe(ACK);
  });
  it("mô hình nói lại câu xác nhận (lời dẫn trước khi tra web, rồi lại sau kết quả)", () => {
    const out = speak([[start, sStart], [sDelta(ACK)], [sDelta("\n\n")], [sDelta(ACK)], [stream({ t: "done", text: ACK })]]);
    expect(times(out, "làm ngay")).toBe(1);
  });
  it("mô hình viết lại câu xác nhận sau khối hành động", () => {
    const text = `${FULL}\n${ACK}`;
    const out = speak([[start, sStart], [sDelta(`${ACK}\n\n`)], [sDelta(`${BLOCK}\n${ACK}`)], [stream({ t: "done", text })]]);
    expect(times(out, "làm ngay")).toBe(1);
  });
  it("câu ngắn lặp lại có chủ ý vẫn đọc đủ", () => {
    const text = "Không. Không. Đừng xóa tệp đó.";
    const out = speak([[start, sStart], [sDelta(text)], [stream({ t: "done", text })]]);
    expect(times(out, "Không.")).toBe(2);
  });
});

// Sau khi tra web, `result` của CLI chỉ có câu trả lời cuối: chữ chốt KHÔNG phải phần nối thêm của chữ đã stream (lời dẫn bị bỏ).
describe("chữ chốt thay chữ đã stream: không đọc lại, không dính chữ", () => {
  const LEAD = "Được, mình tra thời tiết ngay.";
  const SEP = "\n\n";
  const run = (deltas: string[], final: string) =>
    speak([[start, sStart], ...deltas.map((d) => [sDelta(d)]), [stream({ t: "done", text: final })]]);

  it.each([
    ["câu cuối có dấu câu", "Trời Hà Nội hôm nay nắng. Nhiệt độ khoảng 30 độ."],
    ["câu cuối không có dấu câu", "Hôm nay bạn rảnh cả ngày"],
    ["các câu ngắn", "Có. Trời mưa. Nhớ mang ô."],
  ])("lời dẫn bị bỏ, %s", (_name, answer) => {
    expect(run([LEAD, SEP, answer], answer)).toBe(`${LEAD} ${answer}`);
  });
  it("câu trả lời mới stream được một nửa thì chữ chốt tới", () => {
    const answer = "Trời Hà Nội hôm nay nắng. Nhiệt độ khoảng 30 độ.";
    expect(run([LEAD, SEP, answer.slice(0, 40)], answer)).toBe(`${LEAD} ${answer}`);
  });
  it("chưa stream chữ nào của câu trả lời: lời dẫn chưa đọc (đã bị bỏ khỏi tin) không đọc nữa, không dính chữ", () => {
    expect(run(["Để mình xem", SEP], "Trời nắng đẹp cả ngày.")).toBe("Trời nắng đẹp cả ngày.");
  });
  it("chữ chốt chỉ khác khoảng trắng", () => {
    const text = "Có. Trời mưa. Nhớ mang ô.";
    expect(run([`Có.\n\n\n\nTrời mưa. Nhớ mang ô.`], text).replace(/\s+/g, " ")).toBe(text);
  });
  it("chữ chốt sửa phần đuôi: câu ngắn đã đọc không đọc lại", () => {
    expect(run(["Có. Trời mưa. Nhớ mang áo"], "Có. Trời mưa. Nhớ mang ô.")).toBe("Có. Trời mưa. Nhớ mang ô.");
  });
  it("chữ chốt khác hẳn: đuôi chưa đọc của chữ cũ bị bỏ, không dính vào chữ mới", () => {
    expect(run(["Đang xem lịch của bạn"], "Mai bạn không có hẹn nào.")).toBe("Mai bạn không có hẹn nào.");
  });
  it("câu trả lời ngắn trùng chữ trong lời dẫn (chưa đọc nguyên câu đó) vẫn được đọc", () => {
    expect(run(["Mình xem có mưa không.", SEP, "Có. Trời mưa."], "Có. Trời mưa.")).toBe("Mình xem có mưa không. Có. Trời mưa.");
  });
});

describe("câu trùng một khúc của câu dài hơn", () => {
  it("vẫn được đọc", () => {
    const feed = new SpeechFeed();
    feed.open("a1", { id: "a1" }, new Set(["a1"]), new Set(), null, "vi");
    const text = "Nếu mất mạng thì mình không làm được. Mình không làm được.";
    expect(times(feed.push(text, false).join(" ").toLowerCase(), "mình không làm được")).toBe(2);
  });
});
