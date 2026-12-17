import { describe, expect, it } from "vitest";
import { appLabel, exeGroup, isRunning, normExe, resolveApp, runningSet } from "../../src/core/rmd-apps";
import { addDays, dayDiff, daysInMonth, fixedZone, formatDuration, formatWhen, nextRepeat, repeatLabel, startOfDay } from "../../src/core/rmd-time";

const Z = fixedZone(420);
const at = (y: number, mo: number, d: number, h: number, mi = 0) => Z.make(y, mo, d, h, mi);

describe("số học lịch theo múi giờ cố định", () => {
  it("parts/make khứ hồi, chuẩn hóa tràn ngày", () => {
    const t = at(2026, 12, 31, 23, 30);
    expect(Z.parts(t)).toMatchObject({ y: 2026, mo: 12, d: 31, h: 23, mi: 30, dow: 4 });
    expect(Z.parts(Z.make(2026, 12, 32, 0, 0))).toMatchObject({ y: 2027, mo: 1, d: 1 });
    expect(Z.parts(Date.UTC(2026, 11, 17, 18, 0))).toMatchObject({ d: 18, h: 1 });
  });
  it("addDays, startOfDay, dayDiff, daysInMonth", () => {
    const t = at(2026, 2, 27, 9, 15);
    expect(Z.parts(addDays(Z, t, 2))).toMatchObject({ mo: 3, d: 1, h: 9, mi: 15 });
    expect(startOfDay(Z, t)).toBe(at(2026, 2, 27, 0, 0));
    expect(dayDiff(Z, t, at(2026, 3, 1, 0, 1))).toBe(2);
    expect(dayDiff(Z, at(2026, 3, 1, 0, 1), t)).toBe(-2);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
  });
});

describe("nextRepeat", () => {
  it("daily: lần kế tiếp sau `after`, cùng giờ:phút", () => {
    const base = at(2026, 12, 17, 7, 0);
    expect(nextRepeat(Z, base, base, "daily")).toBe(at(2026, 12, 18, 7, 0));
    expect(nextRepeat(Z, base, at(2026, 12, 20, 12, 0), "daily")).toBe(at(2026, 12, 21, 7, 0));
    expect(nextRepeat(Z, base, at(2026, 12, 20, 6, 59), "daily")).toBe(at(2026, 12, 20, 7, 0));
  });
  it("weekdays: bỏ thứ bảy, chủ nhật", () => {
    const fri = at(2026, 12, 18, 8, 30);
    expect(nextRepeat(Z, fri, fri, "weekdays")).toBe(at(2026, 12, 21, 8, 30));
    expect(nextRepeat(Z, fri, at(2026, 12, 19, 12, 0), "weekdays")).toBe(at(2026, 12, 21, 8, 30));
  });
  it("mốc gốc ở tương lai xa hơn `after`: không lùi về trước mốc gốc", () => {
    const base = at(2026, 12, 25, 7, 0);
    expect(nextRepeat(Z, base, at(2026, 12, 17, 0, 0), "daily")).toBe(base);
  });
});

describe("hiển thị", () => {
  const now = at(2026, 12, 17, 10, 0);
  it("formatWhen vi/en", () => {
    expect(formatWhen(at(2026, 12, 17, 15, 0), now, Z, "vi")).toBe("hôm nay 15:00");
    expect(formatWhen(at(2026, 12, 18, 9, 5), now, Z, "vi")).toBe("ngày mai 09:05");
    expect(formatWhen(at(2026, 12, 21, 10, 0), now, Z, "vi")).toBe("Thứ hai 21/12 10:00");
    expect(formatWhen(at(2027, 1, 4, 10, 0), now, Z, "vi")).toBe("Thứ hai 04/01/2027 10:00");
    expect(formatWhen(at(2026, 12, 17, 15, 0), now, Z, "en")).toBe("today 3:00 PM");
    expect(formatWhen(at(2026, 12, 18, 0, 0), now, Z, "en")).toBe("tomorrow 12:00 AM");
    expect(formatWhen(at(2026, 12, 21, 10, 0), now, Z, "en")).toBe("Monday 12/21 10:00 AM");
    expect(formatWhen(NaN, now, Z, "vi")).toBe("");
  });
  it("formatDuration, repeatLabel", () => {
    expect(formatDuration(20 * 60_000, "vi")).toBe("20 phút");
    expect(formatDuration(125 * 60_000, "vi")).toBe("2 giờ 5 phút");
    expect(formatDuration(125 * 60_000, "en")).toBe("2 h 5 min");
    expect(formatDuration(10_000, "vi")).toBe("dưới 1 phút");
    expect(repeatLabel("daily", "vi")).toBe("mỗi ngày");
    expect(repeatLabel("weekdays", "en")).toBe("every weekday");
    expect(repeatLabel("once", "vi")).toBe("");
  });
});

describe("bảng ứng dụng", () => {
  it("normExe", () => {
    expect(normExe("Code")).toBe("code.exe");
    expect(normExe("C:\\Program Files\\App\\Slack.EXE")).toBe("slack.exe");
    expect(normExe("")).toBe("");
    expect(normExe("a/b/")).toBe("");
    expect(normExe("bad<name>")).toBe("");
  });
  it("resolveApp: bí danh, .exe, đoán, lạ", () => {
    expect(resolveApp("VS Code")).toMatchObject({ kind: "alias" });
    expect(resolveApp("ứng dụng Chrome")).toMatchObject({ kind: "alias", app: { exe: "chrome.exe" } });
    expect(resolveApp("Notepad.exe")).toEqual({ kind: "exe", exe: "notepad.exe" });
    expect(resolveApp("zzz")).toEqual({ kind: "guess", exe: "zzz.exe" });
    expect(resolveApp("hai ba bon nam sau")).toEqual({ kind: "unknown" });
    expect(resolveApp("")).toEqual({ kind: "unknown" });
  });
  it("exeGroup + isRunning: một ứng dụng có thể có nhiều tiến trình", () => {
    expect(exeGroup("ms-teams.exe")).toEqual(["ms-teams.exe", "teams.exe", "msteams.exe"]);
    expect(exeGroup("TEAMS.EXE")).toEqual(["ms-teams.exe", "teams.exe", "msteams.exe"]);
    expect(exeGroup("foo")).toEqual(["foo.exe"]);
    const run = runningSet(["Teams.exe", "explorer.exe", 5, null, "", "C:\\x\\Code.exe"]);
    expect(isRunning("ms-teams.exe", run)).toBe(true);
    expect(isRunning("code.exe", run)).toBe(true);
    expect(isRunning("slack.exe", run)).toBe(false);
  });
  it("appLabel", () => {
    expect(appLabel("code.exe")).toBe("VS Code");
    expect(appLabel("foo.exe")).toBe("foo.exe");
  });
});
