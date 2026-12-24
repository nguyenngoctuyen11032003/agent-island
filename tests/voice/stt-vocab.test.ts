import { describe, expect, it } from "vitest";
import { BASE_PROMPT, MAX_PROMPT_CHARS, buildPrompt, isPromptEcho, isSpeakableName, pickVocab, tidyName } from "../../src/core/stt-vocab";

describe("stt-vocab: lọc tên đọc được", () => {
  it("nhận tên dự án/ứng dụng/người", () => {
    for (const s of ["Agent Island", "Thuỷ Tiên", "Nguyễn Văn Hùng", "Visual Studio Code", "Zalo", "my-project", "C++ Builder"]) expect(isSpeakableName(s), s).toBe(true);
  });
  it("loại bí mật, đường dẫn, email, URL, mã, tên chung chung", () => {
    for (const s of ["sk-ant-api03-abcdefghijklmnop", "ghp_abcdefghijklmnopqrstuvwxyz0123", "C:\\Users\\a\\proj", "/home/u/p", "a@b.com", "https://x.y", "www.site", "token-abc", "my password", "0912345678", "a3f9c0d1e2b4a5c6d7e8", "AKIA1234567890ABCDEF", "setup", "Uninstall", "x", "a".repeat(40), "tệp.json"]) expect(isSpeakableName(s), s).toBe(false);
  });
});

describe("stt-vocab: làm sạch + chọn", () => {
  it("tidyName bỏ phiên bản, kiến trúc, đổi gạch dưới", () => {
    expect(tidyName("Git 2.45.1")).toBe("Git");
    expect(tidyName("Notepad++ (x64)")).toBe("Notepad++");
    expect(tidyName("agent_island")).toBe("agent island");
    expect(tidyName("my-cool-app")).toBe("my cool app");
  });
  it("loại trùng (hoa/thường/dấu), trùng phần cố định, ưu tiên theo trọng số, cắt theo độ dài", () => {
    const base = "Claude, Codex";
    const r = pickVocab([{ text: "Zalo", weight: 1 }, "ZALO", "claude", { text: "Ánh Dương", weight: 5 }, "Anh Duong"], base, 100);
    expect(r).toEqual(["Ánh Dương", "Zalo"]);
    const many = Array.from({ length: 50 }, (_, i) => `Project${String.fromCharCode(97 + (i % 26))}${"x".repeat(i % 7)}name${i}`);
    expect(pickVocab(many, "", 60).join(", ").length).toBeLessThanOrEqual(60);
  });
});

describe("stt-vocab: từ lập trình người dùng hay nói", () => {
  it("phần cố định có đủ từ git/triển khai, vẫn là danh sách từ và trong giới hạn", () => {
    for (const w of ["merge", "push", "main", "nhánh", "worktree", "deploy", "build"]) expect(BASE_PROMPT.vi, w).toContain(`, ${w}, `);
    for (const w of ["merge", "push", "main", "worktree", "deploy", "build"]) expect(BASE_PROMPT.en, w).toContain(`, ${w}, `);
    expect(buildPrompt("vi", ["Thuỷ Tiên"]).length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
  });
  it("lệnh ngắn thật không bị coi là chép lại gợi ý (thứ tự từ trong danh sách không ghép thành lệnh)", () => {
    for (const s of ["push main", "merge main", "merge nhánh", "build main", "deploy main", "push nhánh"]) {
      expect(isPromptEcho(s, BASE_PROMPT.vi), s).toBe(false);
      expect(isPromptEcho(s, BASE_PROMPT.en), s).toBe(false);
    }
  });
});

describe("stt-vocab: prompt cuối", () => {
  it("không có tên động → đúng phần cố định", () => { expect(buildPrompt("vi")).toBe(BASE_PROMPT.vi); expect(buildPrompt("en", [])).toBe(BASE_PROMPT.en); });
  it("có tên động: đứng cuối, tiếng Việt có dấu, không vượt giới hạn", () => {
    const p = buildPrompt("vi", ["Thuỷ Tiên", "Agent Island Pro", "Kho báo cáo", "sk-ant-" + "api03-secretsecretsecret", "C:\\x\\y"]);
    expect(p.startsWith(BASE_PROMPT.vi)).toBe(true);
    expect(p).toMatch(/Tên riêng hay gặp: .*Thuỷ Tiên/);
    expect(p).not.toMatch(/sk-ant|C:\\/);
    expect(p.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
  });
  it("danh sách rất dài vẫn trong giới hạn", () => {
    const p = buildPrompt("vi", Array.from({ length: 200 }, (_, i) => `Tên dự án số ${i} rất là dài`));
    expect(p.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS);
  });
});
