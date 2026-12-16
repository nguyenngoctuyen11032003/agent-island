import { describe, expect, it } from "vitest";
import { currentLines, trackKey, viewOf } from "../../src/renderer/media-extras/lyrics-view";
import { accessNote, relTime } from "../../src/renderer/media-extras/notif-view";
import { peekVisual } from "../../src/renderer/PeekView";
import { parseList } from "../../src/renderer/settings-tabs/peeks";

const lines = [{ t: 0, text: "a" }, { t: 10, text: "b" }, { t: 20, text: "c" }];
const track = (o: Partial<{ status: string; pos: number; at: number; dur: number }> = {}) => ({ title: "T", artist: "A", status: "Playing", pos: 0, dur: 180, at: 1_000_000, ...o });

describe("lyrics-view", () => {
  it("trackKey: rỗng khi không có bài, đổi khi đổi bài, bỏ qua lệch thời lượng nhỏ", () => {
    expect(trackKey(undefined)).toBe("");
    expect(trackKey({ ...track(), title: "" })).toBe("");
    expect(trackKey(track({ dur: 180 }))).toBe(trackKey(track({ dur: 181 })));
    expect(trackKey(track())).not.toBe(trackKey({ ...track(), title: "U" }));
  });
  it("currentLines nội suy vị trí khi đang phát", () => {
    const r = currentLines(lines, track({ pos: 5 }), 1_000_000 + 7000);
    expect(r.index).toBe(1);
    expect(r.current?.text).toBe("b");
    expect(r.next?.text).toBe("c");
    expect(r.progress).toBeCloseTo(0.2, 5);
  });
  it("currentLines đứng yên khi tạm dừng (không cộng thời gian)", () => {
    const r = currentLines(lines, track({ status: "Paused", pos: 5 }), 1_000_000 + 60_000);
    expect(r.index).toBe(0);
  });
  it("currentLines sau khi tua lùi dùng pos mới", () => {
    expect(currentLines(lines, track({ pos: 25 }), 1_000_000).index).toBe(2);
    expect(currentLines(lines, track({ pos: 1, at: 2_000_000 }), 2_000_000).index).toBe(0);
  });
  it("viewOf ánh xạ đủ trạng thái", () => {
    expect(viewOf(false, null)).toEqual({ kind: "nothing" });
    expect(viewOf(true, null)).toEqual({ kind: "loading" });
    expect(viewOf(true, { status: "ok", lines })).toEqual({ kind: "synced", lines });
    expect(viewOf(true, { status: "ok", lines: [], plain: "x" })).toEqual({ kind: "plain", text: "x" });
    expect(viewOf(true, { status: "ok" })).toMatchObject({ kind: "message", key: "notFound" });
    expect(viewOf(true, { status: "consent" })).toEqual({ kind: "consent" });
    expect(viewOf(true, { status: "busy" })).toMatchObject({ key: "busy", retry: true });
    expect(viewOf(true, { status: "error" })).toMatchObject({ key: "error", retry: true });
    expect(viewOf(true, { status: "instrumental" })).toMatchObject({ key: "instrumental", retry: false });
  });
});

describe("notif-view", () => {
  it("relTime", () => {
    expect(relTime(1000, 30_000)).toEqual({});
    expect(relTime(0, 5 * 60_000 + 1)).toEqual({ n: 5, unit: "min" });
    expect(relTime(0, 59 * 60_000)).toEqual({ n: 59, unit: "min" });
    expect(relTime(0, 60 * 60_000)).toEqual({ n: 1, unit: "hour" });
    expect(relTime(0, 500 * 60_000)).toEqual({ n: 8, unit: "hour" });
    expect(relTime(0, 50 * 3600_000)).toEqual({ n: 2, unit: "day" });
    expect(relTime(10_000, 0)).toEqual({});
  });
  it("accessNote", () => {
    expect(accessNote(false, "off")).toEqual({ key: "mirrorOff", tone: "info" });
    expect(accessNote(true, "Denied")).toEqual({ key: "denied", tone: "warn" });
    expect(accessNote(true, "starting")?.key).toBe("starting");
    expect(accessNote(true, "error")?.tone).toBe("warn");
    expect(accessNote(true, "Allowed")).toBeNull();
    expect(accessNote(true, "unsupported")?.key).toBe("unsupported");
  });
});

describe("peekVisual", () => {
  it("âm lượng và tắt tiếng", () => {
    expect(peekVisual({ kind: "volume", level: 42.6, muted: false })).toEqual({ icon: "speaker", textKey: "peeks.volumeLevel", level: 43 });
    expect(peekVisual({ kind: "volume", level: 80, muted: true }).level).toBe(0);
  });
  it("sạc: có/không % pin, kẹp 0–100", () => {
    expect(peekVisual({ kind: "power", plugged: true, pct: 120 })).toMatchObject({ textKey: "peeks.pluggedIn", level: 100 });
    expect(peekVisual({ kind: "power", plugged: false })).toEqual({ icon: "battery", textKey: "peeks.unplugged" });
  });
  it("phím khóa và thiết bị âm thanh", () => {
    expect(peekVisual({ kind: "lock", lock: "caps", on: true }).textKey).toBe("peeks.capsOn");
    expect(peekVisual({ kind: "lock", lock: "num", on: false }).textKey).toBe("peeks.numOff");
    expect(peekVisual({ kind: "audio", name: "Tai nghe" })).toEqual({ icon: "speaker", text: "Tai nghe" });
  });
});

describe("parseList", () => {
  it("tách dấu phẩy, bỏ rỗng, chữ thường tùy chọn", () => {
    expect(parseList(" VLC.exe, obs64 ,, ")).toEqual(["vlc.exe", "obs64"]);
    expect(parseList("Discord, Zalo", false)).toEqual(["Discord", "Zalo"]);
  });
});
