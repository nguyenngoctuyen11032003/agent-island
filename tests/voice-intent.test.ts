import { describe, expect, it } from "vitest";
import { voiceDecision, voiceConfirmable, voiceTargets } from "../src/core/voice-intent";

describe("voiceDecision", () => {
  it("xác nhận", () => { for (const s of ["Đồng ý.", "ok nhé", "Làm đi!", "Xác nhận", "được rồi ạ", "Yes please"]) expect(voiceDecision(s), s).toBe("confirm"); });
  it("bỏ qua", () => { for (const s of ["Thôi.", "không cần", "Hủy đi", "bỏ qua nhé", "No"]) expect(voiceDecision(s), s).toBe("dismiss"); });
  it("câu hỏi lại không phải là duyệt", () => {
    for (const s of ["đồng ý à?", "đồng ý à", "chạy luôn à?", "làm đi à?", "confirm?", "ok?", "làm luôn hả", "đồng ý chưa", "đồng ý không", "xác nhận hở bạn"]) expect(voiceDecision(s), s).toBe(null);
    for (const s of ["à đồng ý", "đồng ý ạ", "đồng ý nhé"]) expect(voiceDecision(s), s).toBe("confirm");
    for (const s of ["không", "thôi", "hủy", "thôi không"]) expect(voiceDecision(s), s).toBe("dismiss");
  });
  it("nhiều thẻ nhạy cảm đang chờ thì một câu không duyệt hết; từ chối vẫn bỏ hết", () => {
    const yes = { decision: "confirm", explicit: true } as const, no = { decision: "dismiss", explicit: true } as const;
    expect(voiceTargets(["work"], yes)).toEqual({ targets: [0], tapEach: false });
    expect(voiceTargets(["work", "computer"], yes)).toEqual({ targets: [], tapEach: true });
    expect(voiceTargets(["note", "work", "open"], yes)).toEqual({ targets: [0], tapEach: true });
    expect(voiceTargets(["note", "work"], { decision: "confirm", explicit: false })).toEqual({ targets: [0], tapEach: false });
    expect(voiceTargets(["work", "computer"], no)).toEqual({ targets: [0, 1], tapEach: false });
  });
  it("câu dài hay câu khác thì không đoán", () => {
    for (const s of ["không, ý tôi là nhắc lúc 5 giờ", "ok vậy mấy giờ rồi", "được không", "thời tiết hôm nay", ""]) expect(voiceDecision(s), s).toBe(null);
  });
  it("giọng nói không xác nhận được thẻ mở/tìm kiếm/agent", () => {
    expect(voiceConfirmable("open")).toBe(false);
    expect(voiceConfirmable("search")).toBe(false);
    expect(voiceConfirmable("agent")).toBe(false);
    expect(voiceConfirmable("reminder")).toBe(true);
    expect(voiceConfirmable("work")).toBe(false);
    expect(voiceConfirmable("work", true)).toBe(true);
  });
});

import { parseOpenIntent, resolveOpenCommand } from "../src/core/voice-intent";
import type { AppCandidate } from "../src/core/app-match";

const APPS: AppCandidate[] = [
  ...["Notepad", "Paint", "Calculator", "File Explorer"].map((label) => ({ label, source: "builtin" as const })),
  ...["Google Chrome", "Microsoft Edge", "Visual Studio Code", "Word", "Excel", "Zalo", "Cốc Cốc", "OBS Studio", "Spotify", "Discord", "Task Manager"].map((label) => ({ label, source: "index" as const })),
];

describe("parseOpenIntent: tách động từ / tên / đuôi", () => {
  const T: Array<[string, Record<string, string> | null]> = [
    ["Mở notepad", { verb: "mở", lang: "vi", spoken: "notepad" }],
    ["open notepad", { verb: "open", lang: "en", spoken: "notepad" }],
    ["Launch Chrome please", { verb: "launch", spoken: "Chrome", suffix: "please" }],
    ["Hãy mở ứng dụng nốt pát giúp tôi", { verb: "mở", prefix: "Hãy", spoken: "nốt pát", suffix: "giúp tôi" }],
    ["can you open file explorer", { verb: "open", prefix: "can you", spoken: "file explorer" }],
    ["Chạy Zalo nhé", { verb: "chạy", spoken: "Zalo", suffix: "nhé" }],
    ["Khởi động OBS Studio", { verb: "khởi động", spoken: "OBS Studio" }],
    ["switch to VS Code", { verb: "switch", spoken: "VS Code" }],
    ["Long note nhé", { verb: "launch", spoken: "note", suffix: "nhé" }],  // whisper nghe "Launch" thành "Long"
    ["mở trình duyệt", { verb: "mở", spoken: "trình duyệt" }],
    ["Open.", null], ["Mở", null], ["", null], ["Nhắc tôi họp lúc ba giờ chiều", null], ["Thời tiết hôm nay thế nào", null],
    ["one two three four five six seven eight nine ten eleven twelve thirteen", null],
  ];
  for (const [text, want] of T) it(JSON.stringify(text), () => {
    const r = parseOpenIntent(text);
    if (!want) expect(r).toBeNull(); else expect(r).toMatchObject(want);
  });
});

describe("resolveOpenCommand: khớp với danh sách ứng dụng thật", () => {
  const T: Array<[string, string | null]> = [
    ["Mở nốt pát", "Mở Notepad"],
    ["mở ứng dụng Notepad", "Mở Notepad"],
    ["open note pad please", "Open Notepad please"],
    ["Launch not bad", "Launch Notepad"],
    ["Hãy mở crôm giúp tôi", "Hãy mở Google Chrome giúp tôi"],
    ["Start Zello", "Start Zalo"],
    ["chạy da lô", "Chạy Zalo"],
    ["mở máy tính", "Mở Calculator"],
    ["Open the calculator please", "Open Calculator please"],
    ["Mở ứng dụng Notebook", "Mở Notepad"],
    ["mở vscode", "Mở Visual Studio Code"],
    ["switch to VS Code", "Switch to Visual Studio Code"],
    ["Mở Cốc Cốc", "Mở Cốc Cốc"],
    ["Bật xờ pót ti phai", "Bật Spotify"],
    // không phải lệnh mở ứng dụng / không có ứng dụng như vậy → null (tập đóng)
    ["Start a timer for five minutes", null], ["mở cửa sổ", null], ["Open the door", null], ["chạy bộ buổi sáng", null], ["mở nhạc lên", null],
    ["bật đèn", null], ["Open a new pull request on GitHub", null], ["Mở dự án Agent Island", null], ["Mở trình duyệt", null], ["start the meeting", null],
    ["Mở Photoshop", null],  // ứng dụng hợp lệ nhưng không cài trên máy này → không bịa
  ];
  for (const [text, want] of T) it(`${JSON.stringify(text)} → ${want ?? "không phải lệnh mở app"}`, () => {
    expect(resolveOpenCommand(text, APPS)?.text ?? null).toBe(want);
  });
  it("danh sách rỗng → null", () => expect(resolveOpenCommand("mở notepad", [])).toBeNull());
  it("kết quả luôn là một nhãn trong danh sách", () => {
    for (const [text] of T) { const r = resolveOpenCommand(text, APPS); if (r) expect(APPS.map((a) => a.label)).toContain(r.match.app.label); }
  });
});

describe("lệnh mở ứng dụng KHÔNG phải xác nhận/bỏ qua", () => {
  it("voiceDecision vẫn null với câu lệnh mở app", () => { for (const s of ["mở notepad", "open notepad"]) expect(voiceDecision(s)).toBeNull(); });
});

describe("resolveOpenCommand: chế độ loose (động từ bị nghe sai nặng, chỉ để hỏi lại)", () => {
  const loose = (t: string) => resolveOpenCommand(t, APPS, { loose: true })?.match.app.label ?? null;
  it("động từ nghe sai + tên ứng dụng chắc → nhận", () => {
    expect(loose("Cô cần Zalo giúp tôi")).toBe("Zalo");
    expect(loose("Mọc Notepad")).toBe("Notepad");
    expect(loose("Lân chờ Discord")).toBe("Discord");
  });
  it("không loose thì không nhận, và loose KHÔNG BAO GIỜ cho phép tự sửa chữ", () => {
    expect(resolveOpenCommand("Cô cần Zalo giúp tôi", APPS)).toBeNull();
    expect(resolveOpenCommand("Mọc Notepad", APPS, { loose: true })?.rewrite).toBe(false);
  });
  it("câu thường nhắc tên ứng dụng không bị coi là lệnh mở", () => {
    for (const s of ["Nhắn Zalo cho Nam", "Zalo bị lỗi rồi", "Tôi dùng Chrome", "Gửi file qua Zalo", "Hôm nay Discord đông quá"]) expect(loose(s), s).toBeNull();
  });
  it("tên ứng dụng chỉ khớp yếu (medium) thì loose không nhận", () => { expect(loose("Cô cần ứng dụng Notebook")).toBeNull(); });
});

import { voiceVerdict } from "../src/core/voice-intent";
describe("xác nhận bằng giọng nói: 'ok xác nhận'", () => {
  it("lời đệm + động từ duyệt = xác nhận RÕ (duyệt được cả việc giao cho agent)", () => {
    for (const s of ["ok xác nhận", "Ok, xác nhận.", "xác nhận", "Xác nhận đi", "ô kê xác nhận", "ừ đồng ý", "vâng làm đi", "ok làm luôn nhé", "xác nhận giúp tôi", "okay confirm", "go ahead"]) {
      expect(voiceVerdict(s), s).toEqual({ decision: "confirm", explicit: true });
    }
    expect(voiceConfirmable("agent", true)).toBe(true);
    expect(voiceConfirmable("open", true)).toBe(true);
  });
  it("chỉ 'ok'/'được' là yếu: duyệt thẻ an toàn nhưng KHÔNG duyệt giao việc agent", () => {
    for (const s of ["ok", "ok nhé", "được rồi", "ừ", "có"]) expect(voiceVerdict(s), s).toEqual({ decision: "confirm", explicit: false });
    expect(voiceConfirmable("agent", false)).toBe(false);
    expect(voiceConfirmable("reminder", false)).toBe(true);
  });
  it("bỏ qua nói rõ, kể cả có lời đệm", () => {
    for (const s of ["bỏ qua", "ok bỏ qua", "thôi không", "hủy đi", "cancel", "ừ thôi"]) expect(voiceVerdict(s), s).toEqual({ decision: "dismiss", explicit: true });
  });
  it("câu dài/lẫn ý khác không bị hiểu nhầm", () => {
    for (const s of ["ok xác nhận nhưng đổi sang 5 giờ", "xác nhận mấy giờ rồi", "không, ý tôi là nhắc lúc 5 giờ", "ok vậy mấy giờ rồi", "tôi chưa xác nhận đâu nhé nhưng mà"]) expect(voiceVerdict(s), s).toBeNull();
  });
});
