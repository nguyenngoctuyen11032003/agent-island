import { describe, expect, it } from "vitest";
import type { AppCandidate } from "../../src/core/app-match";
import { polishTranscript } from "../../src/core/stt-post";
import { BASE_PROMPT, MAX_APP_CHARS, MAX_PROMPT_CHARS_APPS, buildPrompt, isPromptEcho, pickApps } from "../../src/core/stt-vocab";
import { cleanTranscript } from "../../src/main/modules/voice";

const APPS: AppCandidate[] = [
  ...["Notepad", "Paint", "Calculator", "File Explorer"].map((label) => ({ label, source: "builtin" as const })),
  ...["Google Chrome", "Visual Studio Code", "Zalo", "Excel", "Spotify", "Cốc Cốc"].map((label) => ({ label, source: "index" as const })),
];

describe("hậu xử lý: sửa tên ứng dụng nghe sai theo danh sách thật", () => {
  const T: Array<[string, string]> = [
    ["Mở nốt pát.", "Mở Notepad."], ["open note pad", "Open Notepad"], ["Launch not bad", "Launch Notepad"], ["Hãy mở crôm giúp tôi", "Hãy mở Google Chrome giúp tôi"],
    ["Start Zello", "Start Zalo"], ["mở máy tính nhé", "Mở Calculator nhé"], ["Open notepad", "Open Notepad"], ["Launch Chrome.", "Launch Chrome."], ["Switch to VS Code", "Switch to VS Code"], ["Open Notepad", "Open Notepad"], ["Open Outlook", "Open Outlook"],
  ];
  for (const [raw, want] of T) it(`${JSON.stringify(raw)} → ${JSON.stringify(want)}`, () => expect(polishTranscript(raw, { vi: true, apps: APPS })).toBe(want));

  it("câu không phải lệnh mở app giữ nguyên (kể cả có chữ giống tên app)", () => {
    for (const s of ["Nhắc tôi họp lúc ba giờ chiều", "Chạy bộ buổi sáng", "Open a new pull request on GitHub", "Start a timer for five minutes", "Mở dự án Agent Island", "Ghi chú: mua sữa"]) {
      expect(polishTranscript(s, { vi: true, apps: APPS }), s).toBe(polishTranscript(s, { vi: true }));
    }
  });
  it("khớp chưa chắc (medium) thì KHÔNG tự sửa chữ — chỉ hỏi lại ở giao diện", () => {
    const s = polishTranscript("Mở ứng dụng Notebook", { vi: true, apps: APPS });
    expect(s).toBe("Mở ứng dụng Notebook");
  });
  it("không có danh sách ứng dụng → chạy y như cũ", () => { expect(polishTranscript("Mở nốt pát", { vi: true })).toBe("Mở nốt pát"); });
});

describe("gợi ý (prompt) có tên ứng dụng", () => {
  const withApps = (lang: "vi" | "en", dyn: string[] = []) => buildPrompt(lang, dyn, undefined, APPS.map((a) => ({ label: a.label, weight: a.source === "builtin" ? 3 : 1 })));
  it("dạng liệt kê tên, không có câu lệnh mẫu (câu mẫu bị whisper bịa lại)", () => {
    const p = withApps("vi");
    expect(p).toMatch(/Ứng dụng: Notepad, Paint, Calculator, File Explorer/);
    expect(p).not.toMatch(/Mở Notepad|Open Notepad|Launch/i);
    expect(withApps("en")).toMatch(/Apps: Notepad/);
  });
  it("trong giới hạn; không lẫn rác (tài liệu/bản gỡ/đường dẫn)", () => {
    const junk = ["Python 3.12 Manuals (64-bit)", "Uninstall Node.js", "Visual Studio Code (2)", "C:\\Users\\a\\x", "x64 Native Tools Command Prompt for VS 2022", "Git FAQs (Frequently Asked Questions)"];
    const apps = [...APPS.map((a) => ({ label: a.label })), ...junk.map((label) => ({ label })), ...Array.from({ length: 80 }, (_, i) => ({ label: `Ứng dụng số ${i}` }))];
    const p = buildPrompt("vi", ["Thuỷ Tiên"], undefined, apps);
    expect(p.length).toBeLessThanOrEqual(MAX_PROMPT_CHARS_APPS);
    expect(p).not.toMatch(/Manuals|Uninstall|Native Tools|FAQs|C:\\/);
    expect(pickApps(apps, "").join(", ").length).toBeLessThanOrEqual(MAX_APP_CHARS);
    expect(p).toContain("Thuỷ Tiên");
  });
  it("không có ứng dụng → đúng như trước (tương thích)", () => { expect(buildPrompt("vi", [], undefined, [])).toBe(BASE_PROMPT.vi); });
  it("isPromptEcho: chép lại gợi ý thì bị phát hiện; lời nói thật thì không", () => {
    const p = withApps("vi");
    expect(isPromptEcho("Ứng dụng: Notepad, Paint, Calculator", p)).toBe(true);
    expect(isPromptEcho("Notepad, Paint", p)).toBe(true);
    expect(isPromptEcho("Notepad", p)).toBe(false);          // một từ: lời nói thật ("mở ... Notepad")
    expect(isPromptEcho("Mở Notepad", p)).toBe(false);
    expect(isPromptEcho("Okay", p)).toBe(false);
    expect(isPromptEcho("", p)).toBe(false);
    expect(isPromptEcho("Notepad, Paint", "")).toBe(false);
  });
});

describe("ảo giác tiếng Anh trên câu ngắn", () => {
  it("lời kết video bị bỏ", () => {
    for (const j of ["See you in the next video.", "I'll see you next time", "Please subscribe to my channel", "Don't forget to like and subscribe", "That's all for today", "Thanks for watching!", "Thank you so much for watching"]) expect(cleanTranscript(j), j).toBe("");
  });
  it("lời kết tiếng Việt ghép 'cảm ơn… và hẹn gặp lại' bị bỏ", () => {
    for (const j of ["Cảm ơn các bạn đã theo dõi và hẹn gặp lại.", "Cảm ơn các bạn đã xem video, và hẹn gặp lại các bạn trong những video sau"]) expect(cleanTranscript(j), j).toBe("");
    expect(cleanTranscript("Cảm ơn bạn nhiều nhé và hẹn gặp lại")).not.toBe("");
  });
  it("lời nói thật tương tự thì giữ", () => {
    for (const j of ["See you at the meeting", "Please open Notepad", "Thanks, that's all"]) expect(cleanTranscript(j), j).toBe(j);
  });
});
