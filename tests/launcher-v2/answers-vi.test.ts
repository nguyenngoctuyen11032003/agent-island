// Launcher: tính toán, hẹn giờ, đổi đơn vị, giờ thế giới, lệnh và ứng dụng với cách gõ thường gặp. Mỗi ca dưới đây từng cho kết quả sai hoặc mất kết quả.
import { describe, expect, it, vi } from "vitest";
import { calculate, looksLikeMath, parseTimer } from "../../src/core/launcher";
import { CORE_VIEW_IDS, commandAvailable, FEATURE_TAB_IDS, matchCommands } from "../../src/core/lnc-commands";
import { fuzzyScore } from "../../src/core/lnc-fuzzy";
import { convertUnits } from "../../src/core/lnc-units";
import { parseZoneQuery } from "../../src/core/lnc-zones";
import { DEFAULT_LAUNCHER_SETTINGS, type LauncherResponse } from "../../src/core/m8-types";
import { makeEntry } from "../../src/main/launcher-index";
import { createLauncherEngine } from "../../src/main/launcher/engine";
import type { LauncherDeps } from "../../src/main/launcher/types";

const mk = (over: Partial<LauncherDeps> = {}) => {
  const calls: Array<[string, ...unknown[]]> = [];
  const deps: LauncherDeps = {
    now: () => Date.UTC(2026, 11, 23, 3, 0), vi: () => true, settings: () => ({ ...DEFAULT_LAUNCHER_SETTINGS }), focusMinutes: () => 25, localZone: () => "Asia/Ho_Chi_Minh",
    apps: () => ["Visual Studio Code", "Photos", "YouTube Music", "7-Zip File Manager", "Task Manager", "Xcode Helper Tool"].map((n) => makeEntry(`C:\\Start\\${n}.lnk`, 0)),
    files: () => [makeEntry("C:\\u\\main.ts", 1), makeEntry("C:\\u\\code-review.py", 1), makeEntry("C:\\u\\anh.png", 1)],
    indexReady: () => true, indexing: () => false, openPath: async () => "", showInFolder: () => {}, openExternal: () => {},
    copyText: (t) => { calls.push(["copy", t]); }, runCommand: (id) => { calls.push(["cmd", id]); }, ...over,
  };
  return { deps, calls, e: createLauncherEngine(deps) };
};
const rows = (r: LauncherResponse) => r.groups.flatMap((g) => g.rows);

describe("máy tính: số viết theo kiểu Việt và kiểu Anh", () => {
  it.each([
    ["1,23456*2", 2.46912], // từng ra 246912
    ["0,125*8", 1], // từng ra 1000
    ["1.000.000+1", 1000001], ["1.234.567,5+1", 1234568.5], ["1.000,5*2", 2001], ["1,234,567+1", 1234568], ["1,234.5*2", 2469],
    ["1,000+1", 1001], ["2,5*2", 5], ["1 000 000 / 4", 250000],
    ["1+1=", 2], ["2 + 2 =", 4],
    ["200+10%", 220], ["200-10%", 180], ["50%+50%", 1], ["200*15%", 30], ["100+5%*2", 100.1],
    ["15% của 200", 30], ["15% of 200", 30], ["15% cua 200", 30],
    ["0.3-0.1-0.2", 0], ["9999999999999999-9999999999999998", 9999999999999999 - 9999999999999998],
  ])("%s = %s", (q, v) => expect(calculate(q)).toBeCloseTo(v, 9));
  it("hiệu bằng 0 hiện đúng 0, không phải -2.77e-17", () => expect(calculate("0.3-0.1-0.2")).toBe(0));
  it.each(["1,23,456+1", "1.23.456+1", "10 5*2", "1.234.56,7+1"])("số viết sai kiểu không được đoán bừa: %s", (q) => expect(calculate(q)).toBeNull());
  it("ngày tháng không phải phép trừ/chia", () => {
    for (const q of ["2026-12-23", "23/12/2026", "23-12-2026"]) expect(looksLikeMath(q), q).toBe(false);
    for (const q of ["10-12", "23/12", "15% của 200", "2026-12"]) expect(looksLikeMath(q), q).toBe(true);
  });
  it("12.500 nhập nhằng: hiện cả hai cách đọc, cách của ngôn ngữ đang dùng đứng trước", async () => {
    const vn = rows(await mk().e.query("12.500*3")).filter((r) => r.group === "calc");
    expect(vn.map((r) => r.title)).toEqual(["= 37500", "= 37.5"]);
    expect(vn[0]!.sub).toContain("12.500 là 12500"); expect(vn[1]!.sub).toContain("12.500 là 12.5");
    const en = rows(await mk({ vi: () => false }).e.query("12.500*3")).filter((r) => r.group === "calc");
    expect(en.map((r) => r.title)).toEqual(["= 37.5", "= 37500"]);
    expect(rows(await mk().e.query("19.99*3")).filter((r) => r.group === "calc").map((r) => r.title)).toEqual(["= 59.97"]);
  });
});

describe("hẹn giờ", () => {
  it.each([["1 tiếng", 60], ["hẹn giờ 1 tiếng", 60], ["2 tiếng 30 phút", 150], ["2 tieng", 120], ["1 tiếng rưỡi", 90], ["1h rưỡi", 90], ["nửa tiếng", 30], ["hẹn giờ nửa tiếng", 30], ["đếm ngược 10 phút", 10], ["dem nguoc 10 phut", 10]])("%s", (q, m) => expect(parseTimer(q)?.minutes).toBe(m));
  it("không bắt nhầm", () => { for (const q of ["tiếng anh", "rưỡi", "3 rưỡi", "đếm ngược", "2 tiếng anh"]) expect(parseTimer(q), q).toBeNull(); });
});

describe("đổi đơn vị", () => {
  it.each([["1 yến ra kg", 10], ["2 tạ ra kg", 200], ["1 tấn ra tạ", 10], ["1 ha ra m2", 10000], ["1 hecta sang m²", 10000], ["1 km2 to ha", 100], ["1 acre to m2", 4046.8564224], ["100 m2 to sqft", 1076.391042], ["10 km bằng bao nhiêu m", 10000]])("%s", (q, v) => expect(convertUnits(q)?.result).toBeCloseTo(v, 4));
  it("dưới độ không tuyệt đối thì không trả lời", () => { expect(convertUnits("-300 c to f")).toBeNull(); expect(convertUnits("-273.15 c to k")?.result).toBeCloseTo(0, 6); });
});

describe("giờ các nơi", () => {
  const z = (q: string) => parseZoneQuery(q, { now: Date.UTC(2026, 11, 23, 12, 0), vi: true, localZone: "Asia/Ho_Chi_Minh", zones: [], allowBareCity: true })?.lines.map((l) => `${l.time} ${l.zone.label}`);
  it.each([["giờ nhật", ["21:00 Tokyo"]], ["giờ mỹ", ["07:00 New York"]], ["mấy giờ ở hàn", ["21:00 Seoul"]], ["giờ ý", ["13:00 Rome"]], ["3 giờ chiều hà nội sang tokyo", ["17:00 Tokyo"]], ["9h30 tối hà nội sang london", ["14:30 London"]], ["9am hanoi in tokyo", ["11:00 Tokyo"]]])("%s", (q, want) => expect(z(q)).toEqual(want));
});

describe("lệnh island", () => {
  it("gõ 'lich' phải ra Lịch, không phải lệnh xóa lịch sử", async () => {
    const r = rows(await mk().e.query("lich"));
    expect(r.map((x) => x.title)).toContain("Mở Lịch");
    expect(r.some((x) => /Xóa lịch sử/.test(x.title))).toBe(false);
    expect(matchCommands("xoa lich su", 70)[0]!.def.id).toBe("lnc:clearUsage");
  });
  it("trang của module đang tắt không hiện lệnh mở", async () => {
    const r = rows(await mk({ commandAvailable: (id) => id !== "tab:today" }).e.query("lich"));
    expect(r.some((x) => x.title === "Mở Lịch")).toBe(false);
  });
  it.each([["hop thu", "tab:inbox"], ["thong bao", "tab:inbox"], ["wifi", "tab:controls"], ["bluetooth", "tab:controls"], ["cong cu nhanh", "tab:quick"], ["calendar", "tab:today"]])("%s → %s", (q, id) => expect(matchCommands(q, 70)[0]?.def.id).toBe(id));
  it("lệnh mở trang theo module: tắt module nào thì mất đúng lệnh đó", () => {
    const off = (m: Record<string, boolean>, quick = 1) => [...CORE_VIEW_IDS, ...FEATURE_TAB_IDS].filter((id) => !commandAvailable(`tab:${id}`, m, quick));
    expect(off({ calendar: true, controls: true })).toEqual([]);
    expect(off({}, 0)).toEqual(["today", "controls", "quick"]); // ba nhóm này mặc định chưa bật
    expect(off({ calendar: true, controls: true, pomodoro: false, clipboard: false })).toEqual(["timer", "clip"]);
    expect(off({ calendar: true, controls: true, inbox: false })).toEqual(["inbox"]);
    expect(off({ calendar: true, controls: true, inbox: false, notifications: true })).toEqual([]);
    expect(commandAvailable("settings:open", {}, 0)).toBe(true);
  });
  it("xóa lịch sử mở phải bấm hai lần (như nút trong Cài đặt)", async () => {
    vi.useFakeTimers();
    try {
      const { e, calls } = mk();
      const r = await e.query("> xóa lịch sử");
      const id = rows(r)[0]!.id;
      const first = await e.run(id);
      expect(first).toMatchObject({ ok: false, close: false }); expect(first.message).toContain("lần nữa");
      expect(calls).toEqual([]);
      expect(await e.run(id)).toMatchObject({ ok: true });
      expect(calls).toEqual([["cmd", "lnc:clearUsage"]]);
    } finally { vi.useRealTimers(); }
  });
});

describe("ứng dụng trùng tên với từ khóa loại tệp", () => {
  it.each([["code", "Visual Studio Code"], ["photos", "Photos"], ["music", "YouTube Music"]])("%s vẫn tìm thấy %s", async (q, name) => {
    const r = await mk().e.query(q);
    expect(r.groups.find((g) => g.id === "apps")?.rows.map((x) => x.title)).toContain(name);
  });
  it("tệp cùng loại vẫn hiện", async () => { expect(rows(await mk().e.query("code")).map((x) => x.title)).toContain("main.ts"); });
  it("tên viết liền: 7zip, taskmanager, vscode", () => {
    for (const [n, q] of [["7-Zip File Manager", "7zip"], ["Task Manager", "taskmanager"], ["Task Manager", "taskman"], ["Visual Studio Code", "vscode"]] as const) expect(fuzzyScore(n, q), q).toBeGreaterThanOrEqual(55);
    expect(fuzzyScore("Visual Studio Code", "vxcode")).toBeLessThan(55);
  });
});
