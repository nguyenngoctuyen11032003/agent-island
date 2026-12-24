import { describe, expect, it } from "vitest";
import { MAX_ITEMS, NotificationCenter, parseWinLine, validAumid } from "../../src/main/modules/notifications";
import { parseProbeLine, peekSummary } from "../../src/main/modules/peeks";

describe("validAumid", () => {
  it("nhận AUMID thật, từ chối thứ có thể thành đường dẫn/URI khác", () => {
    expect(validAumid("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe")).toBe(true);
    expect(validAumid("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")).toBe(true);
    expect(validAumid("..\\..\\Windows\\System32\\cmd.exe")).toBe(false);
    expect(validAumid("https://evil")).toBe(false);
    expect(validAumid("a\" & calc")).toBe(false);
    expect(validAumid("")).toBe(false);
    expect(validAumid(42)).toBe(false);
  });
});

describe("parseWinLine", () => {
  it("thông báo mới: cắt độ dài, bỏ ký tự điều khiển, AUMID sai bị bỏ", () => {
    const m = parseWinLine(JSON.stringify({ add: { id: 3485, app: "Discord", aumid: "bad/aumid", title: "An\u0007", body: "x".repeat(2000), at: 5 } }), 10);
    expect(m).toEqual({ add: { winId: 3485, app: "Discord", title: "An", body: "x".repeat(600), at: 5 } });
  });
  it("thời điểm tương lai bị kẹp; id sai / rỗng chữ bị bỏ", () => {
    expect(parseWinLine(JSON.stringify({ add: { id: 1, title: "t", at: 9e15 } }), 10)).toMatchObject({ add: { at: 10 } });
    expect(parseWinLine(JSON.stringify({ add: { id: -1, title: "t" } }))).toBeUndefined();
    expect(parseWinLine(JSON.stringify({ add: { id: 1, title: "", body: "" } }))).toBeUndefined();
  });
  it("gone (một hay nhiều, chuỗi số), access, rác", () => {
    expect(parseWinLine('{"gone":["3490","x",7]}')).toEqual({ gone: [3490, 7] });
    expect(parseWinLine('{"gone":"12"}')).toEqual({ gone: [12] });
    expect(parseWinLine('{"access":"Allowed"}')).toEqual({ access: "Allowed" });
    expect(parseWinLine("không phải json")).toBeUndefined();
    expect(parseWinLine("[1,2]")).toBeUndefined();
    expect(parseWinLine('{"icon":{"aumid":"A.B","name":"Tên\\u0007","png":"abc"}}')).toEqual({ icon: { aumid: "A.B", name: "Tên", png: "abc" } });
    expect(parseWinLine('{"icon":{"aumid":"bad/aumid","png":"abc"}}')).toBeUndefined();
  });
});

describe("NotificationCenter", () => {
  it("mới nhất trước, tối đa 50, không lộ AUMID/id Windows ra renderer, ẩn nội dung khi cần", () => {
    const c = new NotificationCenter();
    for (let i = 0; i < 60; i++) c.add({ source: "windows", app: "A", title: `t${i}`, body: "b", at: i, winId: i, aumid: "X!App" });
    const l = c.list();
    expect(l).toHaveLength(MAX_ITEMS);
    expect(l[0]!.title).toBe("t59");
    expect(Object.keys(l[0]!)).not.toContain("aumid");
    expect(Object.keys(l[0]!)).not.toContain("winId");
    expect(c.list(false)[0]!.body).toBe("");
  });
  it("xóa theo id island, theo id Windows (đã đóng trong Win+N), theo nguồn, xóa hết", () => {
    const c = new NotificationCenter();
    const a = c.add({ source: "windows", app: "A", title: "a", body: "", at: 1, winId: 10 });
    c.add({ source: "windows", app: "A", title: "b", body: "", at: 2, winId: 11 });
    c.add({ source: "island", app: "Agent Island", title: "c", body: "", at: 3 });
    expect(c.remove(a.id)?.winId).toBe(10);
    expect(c.removeWin([11])).toBe(1);
    expect(c.size()).toBe(1);
    c.add({ source: "windows", app: "A", title: "d", body: "", at: 4, winId: 12 });
    expect(c.removeSource("windows")).toBe(1);
    expect(c.clear()).toHaveLength(1);
  });
});

describe("peeks: parseProbeLine / peekSummary", () => {
  it("chỉ nhận trường đúng kiểu và trong khoảng", () => {
    expect(parseProbeLine('{"ac":true,"batt":101,"vol":18,"mute":"no","caps":false,"devName":"Loa"}')).toEqual({ ac: true, vol: 18, caps: false, devName: "Loa" });
    expect(parseProbeLine("{rác")).toBeUndefined();
  });
  it("chữ vi/en", () => {
    expect(peekSummary({ kind: "power", plugged: false, pct: 79 }, "vi")).toEqual({ icon: "battery", text: "Đã rút sạc", sub: "79%" });
    expect(peekSummary({ kind: "lock", lock: "caps", on: true }, "en").text).toBe("Caps Lock on");
    expect(peekSummary({ kind: "volume", level: 45, muted: false }, "vi").text).toBe("Âm lượng 45%");
    expect(peekSummary({ kind: "audio", name: "" }, "en").text).toBe("New device");
  });
});
