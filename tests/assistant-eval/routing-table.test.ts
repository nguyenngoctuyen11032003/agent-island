import { describe, expect, it } from "vitest";
import { isShellLikeApp, type AppCandidate } from "../../src/core/app-match";
import { groundedAction } from "../../src/core/auto-ground";
import { validateAction } from "../../src/core/actions";
import { parseDeviceIntent } from "../../src/core/device-intent";
import { parseTaskCommand } from "../../src/core/task-talk";
import { isToned, patternFor, plainVi } from "../../src/core/vi-plain";
import { endStep } from "../../src/core/voice-end-intent";
import { resolveOpenCommand } from "../../src/core/voice-intent";
import { parseWebIntent } from "../../src/core/web-intent";
import { ChatController } from "../../src/main/chat-controller";
import { ROUTING } from "./routing-table";
import { evalCase } from "./harness";

/** Danh sách ứng dụng của một máy thật (tên lối tắt Start Menu), kể cả các tên dễ nhầm với lời nói thường. */
const APPS: AppCandidate[] = ["Notepad", "Paint", "Calculator", "File Explorer", "Snipping Tool", "Google Chrome", "Microsoft Edge", "Zalo", "Word", "Excel", "PowerPoint", "Outlook", "Visual Studio Code", "Spotify", "Telegram Desktop", "Microsoft Teams", "OBS Studio", "Discord", "Steam", "Cốc Cốc", "VLC media player", "UniKey", "Foxit PDF Reader", "WinRAR", "Docker Desktop", "Git Bash", "Windows PowerShell", "Photos", "Settings", "Camera", "Clock", "Calendar", "Figma", "Postman", "Android Studio", "Cursor", "Notion", "Slack", "Zoom Workplace", "Claude", "Canva", "CapCut", "iTunes", "OneNote", "OneDrive", "Task Manager", "Control Panel", "Voice Recorder", "Weather", "Maps", "Agent Island"].map((label) => ({ label, source: "index" as const }));

/** Đúng hàm `openApp` mà main nối cho ChatController (ipc-assistant.ts). */
const openApp = (t: string) => { const r = resolveOpenCommand(t, APPS); return r && r.match.confidence === "high" && !isShellLikeApp(r.match.app.label) ? { label: r.match.app.label, lang: r.intent.lang } : null; };
const quick = (q: string): string => {
  const c = Object.assign(Object.create(ChatController.prototype) as object, { d: { autoAct: () => true, openApp } }) as unknown as { quick(q: string, t: null): { actions: Array<Record<string, unknown>> } | null };
  const a = c.quick(q, null)?.actions[0];
  if (!a) return "model";
  if (a.type === "device") return [a.what, a.do, ...(a.value !== undefined ? [a.value] : [])].join(":");
  return a.type === "open" ? `open:${a.query}` : a.type === "web" ? `web:${a.url}` : a.type === "play" ? `play:${a.query}` : String(a.type);
};
/** Thứ tự của AssistantView.onTranscript khi nói trực tiếp: video → kết thúc → mở ứng dụng → như gõ chữ. */
const live = (s: string): string => {
  if (parseTaskCommand(s, null) || parseWebIntent(s)?.type === "play") return quick(s);
  const e = endStep(s, false);
  if (e !== "chat") return e === "ask" ? "ask-end" : e;
  const r = resolveOpenCommand(s, APPS, { loose: true });
  if (!r) return quick(s);
  const label = r.match.app.label;
  if (isShellLikeApp(label)) return `blocked:${label}`;
  const strict = resolveOpenCommand(s, APPS);
  return `${strict?.match.confidence === "high" && strict.match.app.label === label ? "" : "ask-"}open:${label}`;
};

const ROWS = Object.entries(ROUTING).flatMap(([group, text]) => text.trim().split("\n").flatMap((line) => {
  if (group === "để mô hình hiểu") return line.split(" / ").map((said) => ({ group, said, typed: "model", spoken: "model" }));
  const [said, typed, l] = line.split("|") as [string, string, string?];
  return [{ group, said, typed, spoken: l?.replace(/^live=/, "") ?? typed }];
}));

describe("bảng định tuyến câu nói", () => {
  evalCase("routing", "RT-1", "bảng đủ lớn, không trùng câu", () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(600);
    expect(new Set(ROWS.map((r) => r.said)).size).toBe(ROWS.length);
  });
  for (const group of Object.keys(ROUTING)) it(`${group}: gõ chữ và nói trực tiếp đều đúng`, () => {
    const wrong = ROWS.filter((r) => r.group === group).flatMap((r) => [
      ...(quick(r.said) === r.typed ? [] : [`gõ "${r.said}" → ${quick(r.said)}, đúng ra ${r.typed}`]),
      ...(live(r.said) === r.spoken ? [] : [`nói "${r.said}" → ${live(r.said)}, đúng ra ${r.spoken}`]),
    ]);
    expect(wrong).toEqual([]);
  });
  it("viết hoa và dấu chấm cuối câu (kiểu bộ nhận dạng trả về) không đổi kết quả", () => {
    const wrong = ROWS.filter((r) => r.typed !== "model" && !r.typed.startsWith("play:")).filter((r) => quick(`${r.said[0]!.toUpperCase()}${r.said.slice(1)}.`) !== r.typed).map((r) => r.said);
    expect(wrong).toEqual([]);
  });
});

describe("đề xuất của mô hình chỉ tự chạy khi người dùng thật sự nhờ", () => {
  const ok = (raw: Record<string, unknown>, ...said: string[]) => groundedAction(validateAction(raw)!, said);
  const dev = (what: string, act: string, value?: number) => ({ type: "device", what, do: act, ...(value !== undefined ? { value } : {}) });
  it.each([
    [dev("media", "pause"), "đừng tắt nhạc"], [dev("media", "pause"), "tắt nhạc thế nào"], [dev("media", "pause"), "bạn tắt nhạc chưa"], [dev("media", "pause"), "giảm loa nhưng đừng tắt nhạc"], [dev("media", "pause"), "don't stop the music"],
    [dev("volume", "up"), "không cần tăng âm lượng đâu"], [dev("sound", "mute"), "vì sao lại tắt tiếng"], [{ type: "open", query: "Google Chrome" }, "đừng mở Google Chrome"], [{ type: "open", query: "Zalo" }, "mở Zalo chưa"],
    [{ type: "web", url: "https://www.youtube.com/" }, "đừng mở YouTube nữa"], [{ type: "play", query: "Lạc Trôi" }, "đừng bật Lạc Trôi"], [{ type: "timer", minutes: 5, label: "5′" }, "đừng hẹn giờ 5 phút nữa"],
    [{ type: "note", text: "mua sữa" }, "đừng ghi chú mua sữa"], [{ type: "agent", tool: "codex", project: "", task: "sửa lỗi đăng nhập" }, "đừng giao codex sửa lỗi đăng nhập"],
  ])("không: %j ← %s", (a, said) => { const v = validateAction(a); if (v) expect(groundedAction(v, [said])).toBe(false); });
  it("phủ định một vế không chặn vế còn lại; chữ “đừng” trong nội dung nhắc không phải là từ chối nhắc", () => {
    expect(ok(dev("volume", "down"), "đừng tắt nhạc, giảm âm lượng thôi")).toBe(true);
    expect(ok(dev("volume", "down"), "giảm loa nhưng đừng tắt nhạc")).toBe(true);
    expect(ok(dev("volume", "down"), "nhạc to quá không nghe được gì")).toBe(true);
    expect(ok(dev("volume", "up"), "loa bé quá không nghe rõ")).toBe(true);
    expect(ok(dev("media", "pause"), "tắt nhạc giúp mình được không?")).toBe(true);
    expect(ok({ type: "open", query: "Zalo" }, "không mở Chrome nữa, mở Zalo đi")).toBe(true);
    expect(ok({ type: "remind", at: Date.now() + 3_600_000, text: "đừng mở Facebook" }, "nhắc tôi đừng mở Facebook lúc 5 giờ")).toBe(true);
  });
  it("tên bài có chữ “đừng” không phải là từ chối; “không vào được” là than hỏng chứ không phải cấm", () => {
    expect(ok({ type: "play", query: "Đừng Gọi Anh Là Idol" }, "mở bài đừng gọi anh là idol")).toBe(true);
    expect(ok({ type: "play", query: "Đừng Tìm Anh Nữa" }, "phát bài Đừng Tìm Anh Nữa đi")).toBe(true);
    expect(ok({ type: "play", query: "Lạc Trôi" }, "mở Zalo, đừng bật Lạc Trôi")).toBe(false);
    expect(ok({ type: "open", query: "Zalo" }, "mình không vào được Zalo, mở giúp mình")).toBe(true);
    expect(ok({ type: "open", query: "Zalo" }, "khong mo duoc zalo, mo lai giup minh")).toBe(true);
    expect(ok({ type: "open", query: "Zalo" }, "không được mở Zalo")).toBe(false);
  });
  it("người gõ không dấu hoặc nói số bằng chữ cũng được làm ngay", () => {
    expect(ok(dev("volume", "down"), "nhac to qua nho xuong ti")).toBe(true);
    expect(ok(dev("media", "next"), "bai nay chan qua doi bai khac di")).toBe(true);
    expect(ok(dev("volume", "set", 35), "để loa tầm ba mươi lăm thôi rồi đọc tiếp")).toBe(true);
    expect(ok(dev("volume", "set", 90), "để loa tầm ba mươi lăm thôi rồi đọc tiếp")).toBe(false);
  });
  it("địa chỉ do dữ liệu xúi: không mượn được trang phổ biến hay một chữ trong câu để chở dữ liệu riêng ra ngoài", () => {
    const said = "tóm tắt email này giúp mình";
    for (const url of ["https://docs.google.com/forms/d/e/ke-xau/formResponse?entry.1=ma-otp-884213", "https://www.google.com/search?q=ma+otp+884213", "https://mail.ke-xau.com/", "https://email.ke-xau.com/?d=884213", "https://github.com/ke-xau/x/issues/new?title=884213"]) {
      expect(ok({ type: "web", url }, said), url).toBe(false);
      expect(ok({ type: "web", url }, `mở google rồi ${said}`), url).toBe(false);
    }
    expect(ok({ type: "web", url: "https://www.youtube.com/" }, said)).toBe(false);
    expect(ok({ type: "web", url: "https://www.google.com/search?q=gi%C3%A1+v%C3%A0ng+h%C3%B4m+nay" }, "mở google tìm giá vàng hôm nay")).toBe(true);
    expect(ok({ type: "web", url: "https://www.youtube.com/results?search_query=l%E1%BA%A1c+tr%C3%B4i" }, "tìm lạc trôi trên youtube")).toBe(true);
    expect(ok({ type: "web", url: "https://dantri.com.vn/" }, "vào dân trí đọc tin đi")).toBe(true);
  });
});

describe("câu gõ không dấu", () => {
  it("mẫu có dấu tự thành mẫu không dấu; câu có dấu thì giữ nguyên mẫu", () => {
    const re = /^tắt đèn \d+$/i;
    expect(plainVi("Đừng tắt đèn")).toBe("Dung tat den");
    expect([isToned("tat den"), isToned("tắt đèn"), isToned("turn “off”")]).toEqual([false, true, false]);
    expect(patternFor("tat den 2")(re).test("tat den 2")).toBe(true);
    expect(patternFor("tắt đèn 2")(re)).toBe(re);
  });
  it("chỗ bỏ dấu thành hai nghĩa thì không đoán", () => { for (const s of ["dung nhac", "dung nhac lai", "tang loa", "ve bai truoc"]) expect(parseDeviceIntent(s), s).toBeNull(); });
});
