import { describe, expect, it } from "vitest";
import { HIGH, isShellLikeApp, isUsefulAppName, matchApp, nameVariants, phoneKey, phoneSim, type AppCandidate } from "../../src/core/app-match";

const label = (builtin: string[], index: string[]): AppCandidate[] => [...builtin.map((l) => ({ label: l, source: "builtin" as const })), ...index.map((l) => ({ label: l, source: "index" as const }))];
/** Danh sách kiểu máy thật: Notepad/Paint/Calculator không có lối tắt Start Menu nên đến từ bảng dựng sẵn. */
export const APPS = label(
  ["Notepad", "Paint", "Calculator", "File Explorer", "Snipping Tool"],
  ["Google Chrome", "Microsoft Edge", "Visual Studio Code", "Word", "Excel", "PowerPoint", "OneNote", "Outlook (classic)", "Task Manager", "Command Prompt", "Windows PowerShell", "Zalo", "Cốc Cốc", "OBS Studio", "Docker Desktop", "Spotify", "Discord", "Slack", "Telegram", "Steam", "Firefox", "Microsoft Teams", "Zoom", "Notion", "Figma", "Postman", "WinRAR", "Python 3.12", "Control Panel", "Node.js", "Agent Island"],
);

describe("app-match: khoá âm", () => {
  it("các cách viết/đọc gần nhau cho khoá gần nhau", () => {
    expect(phoneSim("notepad", "nốt pát")).toBeGreaterThan(0.9);
    expect(phoneSim("notepad", "note pad")).toBeGreaterThan(0.9);
    expect(phoneSim("notepad", "not bad")).toBeGreaterThan(0.85);
    expect(phoneSim("chrome", "crôm")).toBeGreaterThan(0.85);
    expect(phoneSim("notepad", "chrome")).toBeLessThan(0.5);
  });
  it("khoá ổn định, bỏ dấu và hoa thường", () => { expect(phoneKey("Nốt Pát")).toBe(phoneKey("not pat")); expect(phoneKey("")).toBe(""); });
});

describe("app-match: tên gọi khác", () => {
  it("bỏ ngoặc, phiên bản, thương hiệu; thêm bí danh", () => {
    expect(nameVariants("Outlook (classic)")).toContain("outlook");
    expect(nameVariants("Google Chrome")).toContain("chrome");
    expect(nameVariants("Python 3.12 (64-bit)")).toContain("python");
    expect(nameVariants("Visual Studio Code")).toEqual(expect.arrayContaining(["vs code", "vscode"]));
    expect(nameVariants("Calculator")).toContain("may tinh");
  });
});

/** Bảng ca: nói gì → ứng dụng nào (hoặc null = KHÔNG được khớp). */
const CASES: Array<[string, string | null]> = [
  // đúng tên / bí danh
  ["notepad", "Notepad"], ["Notepad", "Notepad"], ["note pad", "Notepad"], ["not pad", "Notepad"], ["sổ tay", "Notepad"],
  ["chrome", "Google Chrome"], ["google chrome", "Google Chrome"], ["trình duyệt chrome", "Google Chrome"],
  ["vs code", "Visual Studio Code"], ["vscode", "Visual Studio Code"], ["visual studio code", "Visual Studio Code"],
  ["máy tính", "Calculator"], ["calc", "Calculator"], ["file explorer", "File Explorer"], ["explorer", "File Explorer"],
  ["edge", "Microsoft Edge"], ["powerpoint", "PowerPoint"], ["power point", "PowerPoint"], ["one note", "OneNote"], ["obs", "OBS Studio"],
  ["cốc cốc", "Cốc Cốc"], ["outlook", "Outlook (classic)"], ["task manager", "Task Manager"],
  // nghe sai kiểu whisper / giọng Việt
  ["nốt pát", "Notepad"], ["not bad", "Notepad"], ["Notebook", "Notepad"], ["nốt tắt", "Notepad"], ["nốt tác", "Notepad"],
  ["crôm", "Google Chrome"], ["da lô", "Zalo"], ["Zello", "Zalo"], ["za lô", "Zalo"], ["éc xeo", "Excel"], ["Exel", "Excel"],
  ["xờ pót ti phai", "Spotify"], ["đít cót", "Discord"], ["Spotifi", "Spotify"], ["Discort", "Discord"],
  ["phai ích xờ plo rờ", "File Explorer"],
  // KHÔNG được khớp: câu thường, từ lạ, quá ngắn
  ["thời tiết", null], ["door", null], ["nhạc", null], ["hello world", null], ["cửa sổ", null], ["weather forecast", null], ["meeting notes", null],
  ["bộ", null], ["a", null], ["", null], ["đèn", null], ["lịch họp hôm nay", null], ["pull request", null],
];

describe("app-match: matchApp (bảng ca)", () => {
  for (const [spoken, want] of CASES) {
    it(`${JSON.stringify(spoken)} → ${want ?? "không khớp"}`, () => {
      const m = matchApp(spoken, APPS);
      expect(m?.app.label ?? null).toBe(want);
    });
  }
  it("tập đóng: không bao giờ trả tên ngoài danh sách", () => {
    for (const [s] of CASES) { const m = matchApp(s, APPS); if (m) expect(APPS.map((a) => a.label)).toContain(m.app.label); }
  });
  it("độ chắc: khớp đúng = high; nghe sai nhiều = medium hoặc thấp hơn high", () => {
    expect(matchApp("notepad", APPS)).toMatchObject({ confidence: "high", exact: true, score: 1 });
    const m = matchApp("nút tác", APPS);
    expect(m && m.score < 1).toBe(true);
    expect(HIGH).toBeGreaterThan(0.8);
  });
  it("hai ứng dụng cùng bí danh → không đoán; tên gốc thắng bí danh", () => {
    expect(matchApp("chrome", label([], ["Google Chrome", "Chrome (x64)"]))).toBeNull(); // cùng bí danh "chrome": không đoán
    expect(matchApp("chrome", label([], ["Chrome", "Google Chrome"]))?.app.label).toBe("Chrome");
    expect(matchApp("zoom", label([], ["Zoom"]))?.app.label).toBe("Zoom");
  });
  it("danh sách rỗng", () => { expect(matchApp("notepad", [])).toBeNull(); });
});

describe("app-match: lọc tên", () => {
  it("bỏ tài liệu/công cụ phụ/bản trùng", () => {
    for (const s of ["Python 3.12 Manuals (64-bit)", "Git FAQs (Frequently Asked Questions)", "Uninstall Node.js", "Visual Studio Code (2)", "x64 Native Tools Command Prompt for VS 2022", "Inno Setup Documentation", "Node.js documentation", "Sample UWP Apps"]) expect(isUsefulAppName(s), s).toBe(false);
    for (const s of ["Notepad", "Cốc Cốc", "OBS Studio", "Zalo", "Google Chrome"]) expect(isUsefulAppName(s), s).toBe(true);
  });
  it("ứng dụng dòng lệnh/hệ thống không mở bằng giọng nói", () => {
    for (const s of ["Command Prompt", "Windows PowerShell", "Git Bash", "Registry Editor", "Python 3.12", "Node.js command prompt", "Windows Terminal"]) expect(isShellLikeApp(s), s).toBe(true);
    for (const s of ["Notepad", "Google Chrome", "Zalo", "Task Manager", "Word"]) expect(isShellLikeApp(s), s).toBe(false);
  });
});

describe("tên gọi chung tiếng Việt → ứng dụng thật (chỉ khớp đúng, không bao giờ ra shell)", () => {
  const apps = label(["Notepad", "Calculator", "File Explorer", "Settings", "Downloads", "Documents"], ["Microsoft Edge", "Google Chrome", "Excel", "Word", "PowerPoint", "Camera", "Calendar", "Windows PowerShell", "Command Prompt"]);
  it.each([
    ["trình duyệt", "Google Chrome"], ["trình duyệt web", "Google Chrome"], ["cài đặt", "Settings"], ["thiết lập", "Settings"], ["máy tính", "Calculator"], ["bảng tính", "Excel"],
    ["soạn thảo", "Word"], ["soạn thảo văn bản", "Word"], ["trình chiếu", "PowerPoint"], ["máy ảnh", "Camera"], ["lịch", "Calendar"], ["thư mục tải xuống", "Downloads"], ["thư mục tài liệu", "Documents"],
  ])("%s → %s", (said, app) => { expect(matchApp(said, apps, { generic: true })).toMatchObject({ app: { label: app }, confidence: "high" }); });
  it("không có ứng dụng đó thì thôi; câu dài hơn hay đang nói tiếng Anh không bị kéo theo", () => {
    const g = { generic: true } as const;
    expect(matchApp("trình duyệt", label(["Notepad"], []), g)).toBeNull();
    expect(matchApp("trình duyệt", label([], ["Microsoft Edge"]), g)?.app.label).toBe("Microsoft Edge");
    expect(matchApp("cài đặt zalo", apps, g)).toBeNull();
    expect(matchApp("lịch họp hôm nay", apps, g)).toBeNull();
    expect(matchApp("máy ảnh", apps, { ...g, lang: "en" })).toBeNull();
  });
  it("đường tắt nghe-là-mở (không xin tên chung) để mô hình hiểu \"lịch\", \"cài đặt\", \"trình duyệt\"", () => {
    for (const said of ["lịch", "cài đặt", "trình duyệt"]) expect(matchApp(said, apps), said).toBeNull();
  });
});
