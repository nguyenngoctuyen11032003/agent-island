import { describe, expect, it } from "vitest";
import { VOICE_STYLE } from "../src/main/modules/assistant";
import { confirmEnd, detectEndIntent, endReplies, endStep, END_MAX_WORDS } from "../src/core/voice-end-intent";

type K = "end" | "ask" | "none";
const kind = (s: string) => detectEndIntent(s).kind;

/** Bảng ca: [câu nói, kỳ vọng]. */
const CASES: Array<[string, K]> = [
  // ---- tiếng Việt có dấu: kết thúc ----
  ["ok nghỉ ngơi đi", "end"],
  ["Ok, nghỉ ngơi đi.", "end"],
  ["kết thúc đi", "end"],
  ["Kết thúc đi nhé!", "end"],
  ["kết thúc cuộc trò chuyện", "end"],
  ["kết thúc trò chuyện đi", "end"],
  ["kết thúc cuộc trò chuyện nhé bạn", "end"],
  ["kết thúc luôn đi", "end"],
  ["dừng lại đi", "end"],
  ["dừng đi", "end"],
  ["dừng lại đi nhé", "end"],
  ["dừng trò chuyện", "end"],
  ["dừng nghe nữa đi", "end"],
  ["thôi nghe", "end"],
  ["tạm biệt", "end"],
  ["tạm biệt nhé", "end"],
  ["ok tạm biệt", "end"],
  ["cảm ơn nhé, tạm biệt", "end"],
  ["cảm ơn bạn, hẹn gặp lại", "end"],
  ["thôi nhé", "end"],
  ["thôi nha", "end"],
  ["ừ thôi nhé", "end"],
  ["thế thôi", "end"],
  ["vậy thôi nhé", "end"],
  ["chỉ vậy thôi", "end"],
  ["hôm nay thế thôi", "end"],
  ["nghỉ đi", "end"],
  ["bạn nghỉ đi nhé", "end"],
  ["đi nghỉ đi", "end"],
  ["đi ngủ đi", "end"],
  ["ngủ đi", "end"],
  ["ngủ ngon nhé", "end"],
  ["tắt mic đi", "end"],
  ["tắt micro", "end"],
  ["tắt chế độ trò chuyện", "end"],
  ["thoát chế độ giọng nói", "end"],
  ["kết thúc ở đây thôi", "end"],
  ["mình đi ngủ đây", "end"],
  ["làm ơn kết thúc đi", "end"],
  // ---- tiếng Anh: kết thúc ----
  ["bye", "end"],
  ["Bye!", "end"],
  ["bye bye", "end"],
  ["ok bye", "end"],
  ["goodbye", "end"],
  ["that's all", "end"],
  ["That's all, thanks.", "end"],
  ["that is all for now", "end"],
  ["that'll be all", "end"],
  ["stop listening", "end"],
  ["please stop listening", "end"],
  ["can you stop listening to me", "end"],
  ["go to sleep", "end"],
  ["you can go to sleep now", "end"],
  ["end the conversation", "end"],
  ["end conversation", "end"],
  ["stop the conversation please", "end"],
  ["see you later", "end"],
  ["thanks, see you", "end"],
  ["take a break", "end"],
  ["good night", "end"],
  ["we're done for today", "end"],
  ["turn off the mic", "end"],
  // ---- không dấu ----
  ["ket thuc di", "end"],
  ["ok nghi ngoi di", "end"],
  ["tam biet", "end"],
  ["tam biet nhe", "end"],
  ["thoi nhe", "end"],
  ["tat mic di", "end"],
  ["ket thuc cuoc tro chuyen", "end"],
  ["the thoi", "end"],
  // không dấu mà dễ trùng nghĩa ("dung" = dừng/dùng/đúng; "nghi" = nghỉ/nghĩ) ⇒ chỉ hỏi lại
  ["dung lai di", "ask"],
  ["nghi di", "ask"],
  ["dung nhe", "ask"],
  // ---- mơ hồ: hỏi lại ----
  ["dừng", "ask"],
  ["dừng lại", "ask"],
  ["kết thúc", "ask"],
  ["nghỉ", "ask"],
  ["đủ rồi", "ask"],
  ["thôi đi", "ask"],
  ["chào nhé", "ask"],
  ["đừng nghe nữa", "ask"],
  ["stop", "ask"],
  ["Stop.", "ask"],
  ["enough", "ask"],
  ["that's it", "ask"],
  ["I'm done", "ask"],
  ["quit", "ask"],
  // ---- KHÔNG phải lệnh kết thúc trò chuyện ----
  ["đừng kết thúc", "none"],
  ["đừng dừng lại", "none"],
  ["không dừng", "none"],
  ["chưa kết thúc đâu", "none"],
  ["kết thúc file này giúp tôi", "none"],
  ["hãy dừng tiến trình npm", "none"],
  ["dừng tiến trình npm giúp tôi", "none"],
  ["dừng nhạc đi", "none"],
  ["kết thúc cuộc họp lúc 5 giờ", "none"],
  ["tắt đèn đi", "none"],
  ["tắt máy tính đi", "none"],
  ["nghĩ đi", "none"],
  ["nghỉ phép ngày mai giúp tôi", "none"],
  ["hôm nay thời tiết thế nào", "none"],
  ["cảm ơn", "none"],
  ["cảm ơn bạn nhiều", "none"],
  ["xong rồi", "none"],
  ["chào", "none"],
  ["thôi", "none"],
  ["đặt hẹn giờ 10 phút rồi tạm biệt nhé", "none"],
  ["viết cho tôi email rồi kết thúc đi", "none"],
  ["bạn có thể kết thúc câu chuyện này bằng một cái kết bất ngờ không", "none"],
  ["làm sao để kết thúc một tiến trình trên windows", "none"],
  ["tạm biệt là gì trong tiếng anh", "none"],
  ["stop the npm process", "none"],
  ["stop the music", "none"],
  ["stop recording", "none"],
  ["stop talking", "none"],
  ["don't stop", "none"],
  ["don't stop listening", "none"],
  ["do not end the conversation", "none"],
  ["end the file with a newline", "none"],
  ["bye the way what time is it", "none"],
  ["goodbye is a long word", "none"],
  ["that's all wrong", "none"],
  ["I said that's all the data we have in the file", "none"],
  ["what does exit mean in bash", "none"],
  ["", "none"],
  ["   ", "none"],
  ["...", "none"],
];

describe("voice-end-intent: bảng câu nói", () => {
  it("có ít nhất 80 ca", () => { expect(CASES.length).toBeGreaterThanOrEqual(80); });
  for (const [text, want] of CASES) it(`${JSON.stringify(text)} ⇒ ${want}`, () => { expect(kind(text)).toBe(want); });
});

describe("voice-end-intent: biên", () => {
  it("câu dài hơn ngưỡng từ không bao giờ là lệnh", () => {
    const long = Array(END_MAX_WORDS + 2).fill("tạm biệt").join(" ");
    expect(kind(long)).toBe("none");
  });
  it("đầu vào lạ không ném lỗi", () => {
    for (const x of [null, undefined, 42, {}, [] as unknown]) expect(detectEndIntent(x as string).kind).toBe("none");
    expect(kind("😀😀😀")).toBe("none");
  });
  it("viết hoa, dấu câu, dấu nháy cong", () => {
    expect(kind("THAT’S ALL!")).toBe("end");
    expect(kind("Tạm biệt!!!")).toBe("end");
  });
});

describe("voice-end-intent: hỏi lại rồi trả lời", () => {
  it("đồng ý", () => {
    for (const s of ["có", "ừ", "đúng rồi", "ok", "dừng đi", "kết thúc đi", "dừng lại", "yes", "yeah please do", "stop", "vâng, dừng đi"]) expect(confirmEnd(s), s).toBe("yes");
  });
  it("từ chối", () => {
    for (const s of ["không", "không, tiếp tục đi", "đừng", "chưa", "khoan đã", "no", "not yet", "keep going", "tiếp tục"]) expect(confirmEnd(s), s).toBe("no");
  });
  it("câu không liên quan ⇒ null (coi như hội thoại thường)", () => {
    for (const s of ["hôm nay trời đẹp không nhỉ", "mở lịch giúp tôi", "what time is it", ""]) expect(confirmEnd(s), s).toBeNull();
  });
  it("endStep: đang chờ trả lời", () => {
    expect(endStep("có", true)).toBe("end");
    expect(endStep("không", true)).toBe("stay");
    expect(endStep("hôm nay trời đẹp không", true)).toBe("chat");
    expect(endStep("kết thúc đi", true)).toBe("end");
  });
  it("endStep: không chờ thì 'có/không' chỉ là hội thoại thường", () => {
    expect(endStep("có", false)).toBe("chat");
    expect(endStep("không", false)).toBe("chat");
    expect(endStep("dừng", false)).toBe("ask");
    expect(endStep("tạm biệt", false)).toBe("end");
    expect(endStep("mấy giờ rồi", false)).toBe("chat");
  });
  it("lời trợ lý theo ngôn ngữ giọng", () => {
    expect(endReplies("vi").farewell).toMatch(/nghỉ/);
    expect(endReplies("vi").ask).toMatch(/dừng trò chuyện/);
    expect(endReplies("en").farewell).toMatch(/rest/i);
  });
});

describe("prompt hệ thống Live hiểu lệnh nghỉ", () => {
  it("nói tự nhiên không cần kết thúc; biết lệnh nghỉ; câu hỏi lại ngắn; dừng việc khác ≠ kết thúc", () => {
    expect(VOICE_STYLE).toMatch(/KHÔNG cần nói/);
    expect(VOICE_STYLE).toMatch(/nghỉ ngơi đi/);
    expect(VOICE_STYLE).toMatch(/Ok, mình nghỉ nhé/);
    expect(VOICE_STYLE).toMatch(/Bạn muốn mình dừng trò chuyện chứ\?/);
    expect(VOICE_STYLE).toMatch(/dừng nhạc, dừng tiến trình/);
  });
});
