import { describe, expect, it } from "vitest";
import { TranscriptAcc, appendDictation, classifyVoiceError, formatDictation, pickEngine, type EngineInput } from "../../src/core/voice-engine";
import { nextVoiceMode, orbStateOf, repliesAreSpoken, dictateUi } from "../../src/core/voice-modes";
import { parseWinSttLine, winSttReason } from "../../src/core/win-stt-protocol";

const base: EngineInput = { pref: "auto", whisper: { ready: false, installing: false }, windows: null };
const win = (available: boolean, reason?: "lang" | "privacy") => ({ available, reason });

describe("pickEngine", () => {
  it("tự động: whisper đã tải thì dùng whisper (riêng tư, không đám mây)", () => {
    expect(pickEngine({ ...base, whisper: { ready: true, installing: false }, windows: win(true) })).toEqual({ engine: "whisper", interim: false, cloud: false });
  });
  it("tự động: chưa tải mà Windows dùng được thì dùng Windows tạm và ghi rõ đám mây", () => {
    const p = pickEngine({ ...base, whisper: { ready: false, installing: true }, windows: win(true) });
    expect(p).toMatchObject({ engine: "windows", interim: true, cloud: true, hint: "downloading" });
  });
  it("tự động: không có gì thì chờ tải, không chọn engine không dùng được", () => {
    expect(pickEngine({ ...base, whisper: { ready: false, installing: true }, windows: win(false, "lang") })).toEqual({ engine: "none", interim: false, cloud: false, hint: "downloading" });
    expect(pickEngine({ ...base, windows: null }).hint).toBe("download");
  });
  it("chọn Windows: không dùng được thì lùi về whisper nếu có, nếu không thì hướng dẫn đúng việc cần làm", () => {
    expect(pickEngine({ ...base, pref: "windows", whisper: { ready: true, installing: false }, windows: win(false, "privacy") })).toMatchObject({ engine: "whisper", hint: "fallback-whisper" });
    expect(pickEngine({ ...base, pref: "windows", windows: win(false, "privacy") })).toMatchObject({ engine: "none", hint: "enable-online-speech" });
    expect(pickEngine({ ...base, pref: "windows", windows: win(false, "lang") })).toMatchObject({ engine: "none", hint: "install-language" });
    expect(pickEngine({ ...base, pref: "windows", windows: win(true) })).toMatchObject({ engine: "windows", interim: false, cloud: true });
  });
  it("chọn Whisper: không bao giờ dùng Windows (không gửi âm thanh đi)", () => {
    expect(pickEngine({ ...base, pref: "whisper", windows: win(true) })).toMatchObject({ engine: "none", cloud: false });
    expect(pickEngine({ ...base, pref: "whisper", whisper: { ready: true, installing: false }, windows: win(true) }).engine).toBe("whisper");
  });
});

describe("TranscriptAcc", () => {
  it("ghép final + partial, final trùng bị bỏ, partial bị thay khi có final", () => {
    const a = new TranscriptAcc();
    a.pushPartial("nhắc tôi"); expect(a.text()).toBe("nhắc tôi");
    a.pushFinal("Nhắc tôi họp"); expect(a.text()).toBe("Nhắc tôi họp");
    a.pushPartial("lúc chín"); expect(a.text()).toBe("Nhắc tôi họp lúc chín");
    a.pushFinal("lúc chín giờ"); a.pushFinal("lúc chín giờ.");
    expect(a.text()).toBe("Nhắc tôi họp lúc chín giờ");
    expect(a.finalText()).toBe("Nhắc tôi họp lúc chín giờ");
  });
  it("dừng khi chỉ có partial dở dang thì không mất chữ", () => {
    const a = new TranscriptAcc(); a.pushPartial("  xin   chào "); expect(a.finalText()).toBe("xin chào");
    a.reset(); expect(a.text()).toBe("");
  });
});

describe("định dạng chữ đọc chính tả", () => {
  it("viết hoa đầu câu (kể cả chữ có dấu), bỏ khoảng trắng trước dấu câu", () => {
    expect(formatDictation("  xin chào , tôi là Tuyền .  đây là câu hai")).toBe("Xin chào, tôi là Tuyền. Đây là câu hai");
    expect(formatDictation("")).toBe("");
  });
  it("nối vào nội dung có sẵn: giữa câu viết thường, sau dấu chấm viết hoa, giữ tên riêng", () => {
    expect(appendDictation("", "nhắc tôi họp")).toBe("Nhắc tôi họp");
    expect(appendDictation("Nhắc tôi", "Họp lúc chín giờ")).toBe("Nhắc tôi họp lúc chín giờ");
    expect(appendDictation("Xong rồi.", "việc tiếp theo")).toBe("Xong rồi. Việc tiếp theo");
    expect(appendDictation("Mở", "GitHub giúp tôi")).toBe("Mở GitHub giúp tôi");
    expect(appendDictation("Gửi", "CPU cao")).toBe("Gửi CPU cao");
    expect(appendDictation("abc", "   ")).toBe("abc");
  });
});

describe("classifyVoiceError", () => {
  it("phân loại lỗi để hiện cách khắc phục", () => {
    expect(classifyVoiceError("The speech privacy policy was not accepted prior to attempting")).toBe("privacy-off");
    expect(classifyVoiceError("lang-unavailable:vi-VN")).toBe("lang-missing");
    expect(classifyVoiceError("NotFoundError: Requested device not found")).toBe("mic-missing");
    expect(classifyVoiceError("NotAllowedError: Permission denied")).toBe("mic-denied");
    expect(classifyVoiceError("Tải thất bại (503) huggingface.co")).toBe("download-failed");
    expect(classifyVoiceError("TypeError: fetch failed")).toBe("offline");
    expect(classifyVoiceError("???")).toBe("unknown");
  });
});

describe("hai chế độ giọng nói tách bạch", () => {
  it("mic bật/tắt đọc chính tả; không động tới trò chuyện", () => {
    expect(nextVoiceMode("idle", "dictate-toggle")).toEqual({ mode: "dictate", effects: ["start-dictation"] });
    expect(nextVoiceMode("dictate", "dictate-toggle")).toEqual({ mode: "dictate", effects: ["stop-dictation"] });
    expect(nextVoiceMode("dictate", "dictate-done")).toEqual({ mode: "idle", effects: [] });
  });
  it("vào trò chuyện trực tiếp khi đang đọc chính tả: hủy chính tả trước; trong lúc trò chuyện, phím chính tả bị bỏ qua", () => {
    expect(nextVoiceMode("dictate", "live-start")).toEqual({ mode: "live", effects: ["cancel-dictation", "start-live"] });
    expect(nextVoiceMode("idle", "live-start")).toEqual({ mode: "live", effects: ["start-live"] });
    expect(nextVoiceMode("live", "dictate-toggle")).toEqual({ mode: "live", effects: [] });
    expect(nextVoiceMode("live", "live-end")).toEqual({ mode: "idle", effects: ["end-live"] });
    expect(nextVoiceMode("idle", "live-end")).toEqual({ mode: "idle", effects: [] });
  });
  it("chỉ trò chuyện trực tiếp / nói một lần mới đọc to phản hồi", () => {
    expect(repliesAreSpoken("dictate")).toBe(false);
    expect(repliesAreSpoken(null)).toBe(false);
    expect(repliesAreSpoken("live")).toBe(true);
    expect(repliesAreSpoken("oneshot")).toBe(true);
  });
  it("trạng thái biểu tượng và nút chính tả", () => {
    expect(orbStateOf("waiting")).toBe("idle");
    expect(orbStateOf("listening")).toBe("listening");
    expect(orbStateOf("transcribing")).toBe("thinking");
    expect(orbStateOf("thinking")).toBe("thinking");
    expect(orbStateOf("speaking")).toBe("speaking");
    expect(dictateUi(false, "idle", false)).toBe("idle");
    expect(dictateUi(true, "idle", true)).toBe("preparing");
    expect(dictateUi(true, "listening", false)).toBe("listening");
    expect(dictateUi(true, "transcribing", false)).toBe("transcribing");
  });
});

describe("giao thức helper Windows", () => {
  it("đọc dòng JSON, bỏ dòng lạ", () => {
    expect(parseWinSttLine('{"t":"partial","x":"xin chào"}')).toEqual({ t: "partial", x: "xin chào" });
    expect(parseWinSttLine("rác")).toBeNull();
    expect(parseWinSttLine('{"t":"lạ","x":""}')).toBeNull();
    expect(parseWinSttLine("{hỏng")).toBeNull();
  });
  it("ánh xạ lỗi helper sang lý do", () => {
    expect(winSttReason("run:The speech privacy policy was not accepted prior to attempting a speech recognition.")).toBe("privacy");
    expect(winSttReason("lang-unavailable:vi-VN")).toBe("lang");
    expect(winSttReason("helper-timeout")).toBe("helper");
  });
});

import { LevelGate } from "../../src/core/voice-engine";
describe("LevelGate", () => {
  it("làm tròn theo bậc, bỏ qua thay đổi quá dày, luôn báo khi về 0", () => {
    const g = new LevelGate(10, 80);
    expect(g.push(0.51, 0)).toBe(0.5);
    expect(g.push(0.52, 10)).toBeNull();       // cùng bậc
    expect(g.push(0.8, 30)).toBeNull();        // quá dày
    expect(g.push(0.8, 100)).toBe(0.8);
    expect(g.push(0, 110)).toBe(0);            // về 0: báo ngay
    expect(g.push(2, 400)).toBe(1);            // kẹp 0..1
  });
});
