import { describe, expect, it } from "vitest";
import { appNameFromKey, classifyCapture, isMeetingApp, parseCaptureConsent, readCapture } from "../../src/main/profiles/capture";

const BASE = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore";
const NOW = Date.UTC(2026, 11, 17, 7, 0, 0);
/** epoch ms → FILETIME dạng hex như reg.exe in. */
const ft = (ms: number) => "0x" + ((BigInt(ms) + 11644473600000n) * 10000n).toString(16);

// Cấu trúc đọc thật trên máy phát triển (Windows 11): khóa cha chỉ có Value/LastSetTime, khóa con có Start/Stop khi từng dùng.
const REAL_WITHOUT_BORDER = `
${BASE}\\graphicsCaptureWithoutBorder
    Value    REG_SZ    Allow
    LastSetTime    REG_QWORD    0x1dd51e31ceebbf4

${BASE}\\graphicsCaptureWithoutBorder\\Microsoft.ScreenSketch_8wekyb3d8bbwe
    Value    REG_SZ    Allow
    LastSetTime    REG_QWORD    0x1dd51ea39360f1b
    LastUsedTimeStart    REG_QWORD    0x1dd5b859732e29a
    LastUserAnnotatedLabel    REG_DWORD    0x2
    LastUsedTimeStop    REG_QWORD    0x1dd5b859736d9e9
    PersistedInDatabase    REG_DWORD    0x1

${BASE}\\graphicsCaptureWithoutBorder\\MicrosoftTeams_8wekyb3d8bbwe
    Value    REG_SZ    Prompt
    LastSetTime    REG_QWORD    0x1dd51e3b2873680

${BASE}\\graphicsCaptureWithoutBorder\\NonPackaged
    Value    REG_SZ    Allow
    LastSetTime    REG_QWORD    0x1dd62bde78591a6
`;

const active = (key: string, startMs: number, stop = "0x0") =>
  `\n${BASE}\\graphicsCaptureProgrammatic\\${key}\n    Value    REG_SZ    Allow\n    LastUsedTimeStart    REG_QWORD    ${ft(startMs)}\n    LastUsedTimeStop    REG_QWORD    ${stop}\n`;

describe("parseCaptureConsent", () => {
  it("cấu trúc thật: app đã dùng xong (Start < Stop) và khóa không có Start không tính", () => {
    expect(parseCaptureConsent(REAL_WITHOUT_BORDER, { now: NOW })).toEqual([]);
  });
  it("Stop = 0 là đang chụp; FILETIME đổi đúng ra epoch ms", () => {
    const r = parseCaptureConsent(active("MicrosoftTeams_8wekyb3d8bbwe", NOW - 60_000), { now: NOW });
    expect(r).toEqual([{ app: "ms-teams", since: NOW - 60_000, raw: "MicrosoftTeams_8wekyb3d8bbwe" }]);
  });
  it("Start > Stop (khác 0) cũng là đang chụp", () => {
    const r = parseCaptureConsent(active("Microsoft.ScreenSketch_8wekyb3d8bbwe", NOW - 5_000, ft(NOW - 10_000)), { now: NOW });
    expect(r.map((x) => x.app)).toEqual(["snippingtool"]);
  });
  it("thiếu Stop: coi như đang chụp", () => {
    const out = `${BASE}\\graphicsCaptureProgrammatic\\Foo_abc\n    LastUsedTimeStart    REG_QWORD    ${ft(NOW - 1000)}\n`;
    expect(parseCaptureConsent(out, { now: NOW }).map((x) => x.app)).toEqual(["foo"]);
  });
  it("NonPackaged: tên exe từ đường dẫn mã hóa bằng #", () => {
    const r = parseCaptureConsent(active("NonPackaged\\C:#Program Files#obs-studio#bin#64bit#OBS64.exe", NOW - 1000), { now: NOW });
    expect(r.map((x) => x.app)).toEqual(["obs64"]);
  });
  it("khóa kẹt quá cũ (mặc định 12 giờ) bị bỏ; maxActiveAgeMs=0 thì giữ", () => {
    const out = active("Foo_abc", NOW - 13 * 3600_000);
    expect(parseCaptureConsent(out, { now: NOW })).toEqual([]);
    expect(parseCaptureConsent(out, { now: NOW, maxActiveAgeMs: 0 })).toHaveLength(1);
  });
  it("đầu vào rỗng/rác không ném lỗi", () => {
    expect(parseCaptureConsent("")).toEqual([]);
    expect(parseCaptureConsent("ERROR: The system was unable to find the specified registry key")).toEqual([]);
  });
});

describe("appNameFromKey / isMeetingApp", () => {
  it("tên", () => {
    expect(appNameFromKey("MicrosoftTeams_8wekyb3d8bbwe")).toBe("ms-teams");
    expect(appNameFromKey("Zoom.Zoom_abc123")).toBe("zoom.zoom");
    expect(appNameFromKey("C:#Users#a#AppData#Zoom.exe")).toBe("zoom");
  });
  it("khớp app họp theo chuỗi con (token ≥ 4 ký tự), token ngắn thì bằng nhau", () => {
    const meeting = ["teams", "ms-teams", "zoom", "webex", "x"];
    expect(isMeetingApp("zoom.zoom", meeting)).toBe(true);
    expect(isMeetingApp("ms-teams", meeting)).toBe(true);
    expect(isMeetingApp("obs64", meeting)).toBe(false);
    expect(isMeetingApp("xbox", meeting)).toBe(false); // "x" ngắn: không khớp chuỗi con
    expect(isMeetingApp("x", meeting)).toBe(true);
    expect(isMeetingApp("", meeting)).toBe(false);
  });
});

describe("classifyCapture / readCapture", () => {
  const meeting = ["teams", "ms-teams", "zoom"];
  const mk = (...apps: string[]) => apps.map((app) => ({ app, since: NOW, raw: app }));
  it("không ai chụp → no", () => expect(classifyCapture([], meeting)).toEqual({ screenShare: "no", apps: [] }));
  it("app họp chụp → yes", () => expect(classifyCapture(mk("ms-teams"), meeting)).toEqual({ screenShare: "yes", apps: ["ms-teams"] }));
  it("app lạ chụp → maybe", () => expect(classifyCapture(mk("obs64"), meeting)).toEqual({ screenShare: "maybe", apps: ["obs64"] }));
  it("có cả hai → yes, gộp trùng", () => expect(classifyCapture(mk("obs64", "zoom", "obs64"), meeting)).toEqual({ screenShare: "yes", apps: ["obs64", "zoom"] }));
  it("bỏ qua chính Agent Island", () => expect(classifyCapture(mk("agent island"), meeting)).toEqual({ screenShare: "no", apps: [] }));

  it("readCapture đọc cả hai khóa, dùng danh sách app họp tiêm vào", async () => {
    const asked: string[] = [];
    const query = async (k: string) => { asked.push(k.split("\\").pop()!); return k.endsWith("Programmatic") ? active("Webex_x", NOW - 1000) : ""; };
    const r = await readCapture({ query, now: () => NOW, meetingApps: ["webex"] });
    expect(asked.sort()).toEqual(["graphicsCaptureProgrammatic", "graphicsCaptureWithoutBorder"]);
    expect(r).toEqual({ screenShare: "yes", apps: ["webex"] });
  });
  it("lỗi đọc registry → no (không ném)", async () => {
    expect(await readCapture({ query: async () => { throw new Error("denied"); } })).toEqual({ screenShare: "no", apps: [] });
  });
});
