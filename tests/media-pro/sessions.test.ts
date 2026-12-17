import { describe, expect, it } from "vitest";
import { capsFromMask, MEDIA_CAP_BITS, mediaSessionId, parseMediaLine, pickPrimary, type MediaSessionRaw } from "../../src/main/modules/media";

const S = (id: string, over: Partial<MediaSessionRaw> = {}): MediaSessionRaw => ({
  id, rawApp: `${id}.exe`, app: id, title: `bài ${id}`, artist: "NS", status: "Paused", pos: 0, dur: 100, caps: ["toggle"],
  sys: false, playingSince: 0, lastPlayedAt: 0, ...over,
});

describe("pickPrimary: chọn phiên chính", () => {
  it("không có phiên → undefined", () => expect(pickPrimary([], null)).toBeUndefined());
  it("một phiên → chính nó", () => expect(pickPrimary([S("a")], null)?.id).toBe("a"));
  it("phiên Playing thắng phiên hệ thống đang tạm dừng", () => {
    const r = pickPrimary([S("a", { sys: true }), S("b", { status: "Playing", playingSince: 5 })], null);
    expect(r?.id).toBe("b");
  });
  it("nhiều phiên Playing: phiên bắt đầu phát gần nhất thắng", () => {
    const r = pickPrimary([S("a", { status: "Playing", playingSince: 100 }), S("b", { status: "Playing", playingSince: 300 }), S("c", { status: "Playing", playingSince: 200 })], null);
    expect(r?.id).toBe("b");
  });
  it("hòa mốc Playing: ưu tiên phiên hệ thống, rồi phiên đứng trước", () => {
    expect(pickPrimary([S("a", { status: "Playing", playingSince: 9 }), S("b", { status: "Playing", playingSince: 9, sys: true })], null)?.id).toBe("b");
    expect(pickPrimary([S("a", { status: "Playing", playingSince: 9 }), S("b", { status: "Playing", playingSince: 9 })], null)?.id).toBe("a");
  });
  it("không ai phát: phiên hệ thống > phiên đã phát gần nhất > phiên cuối", () => {
    expect(pickPrimary([S("a", { lastPlayedAt: 50 }), S("b", { sys: true }), S("c", { lastPlayedAt: 99 })], null)?.id).toBe("b");
    expect(pickPrimary([S("a", { lastPlayedAt: 50 }), S("b"), S("c", { lastPlayedAt: 99 })], null)?.id).toBe("c");
    expect(pickPrimary([S("a"), S("b"), S("c")], null)?.id).toBe("c");
  });
  it("ghim giữ phiên dù phiên khác đang phát", () => {
    const list = [S("a"), S("b", { status: "Playing", playingSince: 9, sys: true })];
    expect(pickPrimary(list, "a")?.id).toBe("a");
    expect(pickPrimary(list, "")?.id).toBe("b");
  });
  it("phiên ghim biến mất → tự chọn lại như chưa ghim", () => {
    const list = [S("a"), S("b", { status: "Playing", playingSince: 9 })];
    expect(pickPrimary(list, "zz")?.id).toBe("b");
  });
  it("auto=false: bỏ qua phiên đang phát, chỉ theo phiên hệ thống", () => {
    const list = [S("a", { sys: true }), S("b", { status: "Playing", playingSince: 9 })];
    expect(pickPrimary(list, null, false)?.id).toBe("a");
    expect(pickPrimary(list, null, true)?.id).toBe("b");
    expect(pickPrimary(list, "b", false)?.id).toBe("b");
  });
});

describe("caps thật từ bit điều khiển", () => {
  it("từng bit ↔ cap", () => {
    expect(capsFromMask(MEDIA_CAP_BITS.next)).toEqual(["next"]);
    expect(capsFromMask(MEDIA_CAP_BITS.prev | MEDIA_CAP_BITS.seek)).toEqual(["prev", "seek"]);
    expect(capsFromMask(MEDIA_CAP_BITS.shuffle | MEDIA_CAP_BITS.repeat)).toEqual(["shuffle", "repeat"]);
  });
  it("toggle bật khi có toggle, play hoặc pause (nút phát/dừng luôn có đường thực hiện)", () => {
    expect(capsFromMask(4)).toEqual(["toggle"]);
    expect(capsFromMask(1)).toEqual(["play", "toggle"]);
    expect(capsFromMask(2)).toEqual(["pause", "toggle"]);
    expect(capsFromMask(8)).toEqual(["next"]);
  });
  it("không có bit → không có cap; giá trị lạ không gây lỗi; không bao giờ có 'like'", () => {
    expect(capsFromMask(0)).toEqual([]);
    expect(capsFromMask(undefined)).toEqual([]);
    expect(capsFromMask("x")).toEqual([]);
    expect(capsFromMask(NaN)).toEqual([]);
    expect(capsFromMask(255)).not.toContain("like");
    expect(capsFromMask(255)).toHaveLength(8);
    // 166 = giá trị đo thật ở phiên MediaPlayer: repeat + seek + toggle + pause.
    expect(capsFromMask(166)).toEqual(["pause", "toggle", "seek", "repeat"]);
  });
});

describe("mediaSessionId", () => {
  it("FNV-1a 32 bit đúng vector chuẩn", () => {
    expect(mediaSessionId("")).toBe("811c9dc5");
    expect(mediaSessionId("a")).toBe("e40c292c");
    expect(mediaSessionId("foobar")).toBe("bf9cf968");
  });
  it("ổn định, 8 ký tự hex, khác nhau theo ứng dụng", () => {
    const a = mediaSessionId("Spotify.exe"), b = mediaSessionId("chrome.exe");
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(a).toBe(mediaSessionId("Spotify.exe"));
    expect(a).not.toBe(b);
    expect(mediaSessionId("powershell.exe")).toBe("16ac8166"); // đã đối chiếu với script PowerShell thật
  });
});

const line = (o: unknown) => JSON.stringify(o);
const sess = (id: string, over: Record<string, unknown> = {}) => ({ id, app: "Spotify.exe", title: "Hello", artist: "Adele", status: "Playing", pos: 12, dur: 295, mask: 4 | 8 | 16 | 32, sys: 1, ps: 10, lp: 10, ...over });

describe("parseMediaLine", () => {
  it("dòng hỏng / không phải đối tượng → ignore, không ném", () => {
    for (const l of ["", "{", "null", "[]", "42", '"x"']) expect(parseMediaLine(l).kind).toBe("ignore");
  });
  it("none", () => {
    expect(parseMediaLine(line({ none: true })).kind).toBe("none");
    expect(parseMediaLine(line({ primary: "x", sessions: [] })).kind).toBe("none");
  });
  it("ảnh bìa: chỉ nhận data URL ảnh", () => {
    expect(parseMediaLine(line({ art: "data:image/png;base64,AAAA", key: "k" }))).toEqual({ kind: "art", key: "k", url: "data:image/png;base64,AAAA" });
    expect(parseMediaLine(line({ art: "https://x/y.png", key: "k" })).kind).toBe("ignore");
    expect(parseMediaLine(line({ art: "data:text/html;base64,AAAA" })).kind).toBe("ignore");
  });
  it("một phiên: giữ mọi trường MediaState cũ + id/caps/sessions/pinned", () => {
    const r = parseMediaLine(line({ primary: "aaaaaaaa", pinned: false, sessions: [sess("aaaaaaaa")] }), 777);
    expect(r.kind).toBe("state");
    if (r.kind !== "state") return;
    expect(r.state).toMatchObject({ rawApp: "Spotify.exe", app: "Spotify", title: "Hello", artist: "Adele", status: "Playing", pos: 12, dur: 295, at: 777, id: "aaaaaaaa", pinned: false });
    expect(r.state.caps).toEqual(["toggle", "next", "prev", "seek"]);
    expect(r.sessions).toEqual([{ id: "aaaaaaaa", app: "Spotify", title: "Hello", artist: "Adele", playing: true, caps: ["toggle", "next", "prev", "seek"] }]);
  });
  it("nhiều phiên: theo `primary` của script, cờ ghim chuyển tiếp", () => {
    const l = line({ primary: "bbbbbbbb", pinned: true, sessions: [sess("aaaaaaaa", { status: "Paused" }), sess("bbbbbbbb", { app: "chrome.exe", title: "Clip", status: "Paused", mask: 0 })] });
    const r = parseMediaLine(l);
    expect(r.kind).toBe("state");
    if (r.kind !== "state") return;
    expect(r.state).toMatchObject({ id: "bbbbbbbb", app: "Chrome", title: "Clip", pinned: true, caps: [] });
    expect(r.sessions.map((s) => s.id)).toEqual(["aaaaaaaa", "bbbbbbbb"]);
    expect(r.sessions.map((s) => s.playing)).toEqual([false, false]);
  });
  it("thiếu/lạc `primary` → dự phòng pickPrimary (phiên đang phát), không coi là ghim", () => {
    const r = parseMediaLine(line({ primary: "00000000", pinned: true, sessions: [sess("aaaaaaaa", { status: "Paused", sys: 1 }), sess("bbbbbbbb", { title: "Đang phát", ps: 99 })] }));
    expect(r.kind === "state" && r.state.id).toBe("bbbbbbbb");
    expect(r.kind === "state" && r.state.pinned).toBe(false);
  });
  it("id sai dạng và phiên rác bị bỏ; quá 16 phiên bị cắt; phiên chính không tên bài → none", () => {
    const r = parseMediaLine(line({ primary: "aaaaaaaa", sessions: [sess("aaaaaaaa"), sess("../evil"), null, 5, sess("cccccccc-1")] }));
    expect(r.kind === "state" && r.sessions.map((s) => s.id)).toEqual(["aaaaaaaa", "cccccccc-1"]);
    const many = Array.from({ length: 40 }, (_, i) => sess(i.toString(16).padStart(8, "0")));
    const r2 = parseMediaLine(line({ primary: "00000000", sessions: many }));
    expect(r2.kind === "state" && r2.sessions).toHaveLength(16);
    expect(parseMediaLine(line({ primary: "aaaaaaaa", sessions: [sess("aaaaaaaa", { title: "" })] })).kind).toBe("none");
  });
  it("chuỗi quá dài bị cắt, số lạ về 0", () => {
    const r = parseMediaLine(line({ primary: "aaaaaaaa", sessions: [sess("aaaaaaaa", { title: "x".repeat(5000), pos: "abc", dur: -5 })] }));
    expect(r.kind).toBe("state");
    if (r.kind !== "state") return;
    expect(r.state.title).toHaveLength(500);
    expect(r.state.pos).toBe(0);
    expect(r.state.dur).toBe(0);
  });
});
