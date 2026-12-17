// Gói sửa lỗi kiểm toán A4-01..03, A7-03: lời bài hát theo offset, nút Xáo trộn/Lặp, nhãn Phát/Tạm dừng, màu `ended`.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../src/renderer/ent/contrast";
import { controlsFor } from "../../src/renderer/ent/media-model";
import { STATE_COLOR } from "../../src/renderer/format";
import { LangContext } from "../../src/renderer/i18n";
import { MediaCard } from "../../src/renderer/MediaTab";
import { LYRICS_OFFSET_EVENT, emitLyricsOffset, listenLyricsOffset } from "../../src/renderer/media-extras/lyrics-view";
import { capsFromMask, MEDIA_CAP_BITS, parseMediaLine } from "../../src/main/modules/media";
import { media, NOW } from "../ent-ui/fixtures";

const html = (m = media(), lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(MediaCard, { m, now: NOW, ent: { tint: false, visualizer: false, offsets: {}, sources: [] } })));
const btn = (s: string, label: string) => new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(s)?.[0];

describe("A4-01: đổi offset báo cho khung lời tải lại", () => {
  it("emit → listener nhận đúng khóa/ms; hủy đăng ký thì không nhận nữa", () => {
    const target = new EventTarget();
    const got: Array<[string, number]> = [];
    const off = listenLyricsOffset((k, ms) => got.push([k, ms]), target);
    emitLyricsOffset("bai|ns|200", 500, target);
    off();
    emitLyricsOffset("bai|ns|200", 1000, target);
    expect(got).toEqual([["bai|ns|200", 500]]);
    expect(LYRICS_OFFSET_EVENT).toMatch(/lyrics/);
  });
});

describe("A4-02: nút Xáo trộn / Lặp theo caps", () => {
  it("controlsFor: chỉ bật khi caps có shuffle/repeat; thiếu caps = không hiện", () => {
    expect(controlsFor(undefined, true, true)).toMatchObject({ shuffle: false, repeat: false });
    expect(controlsFor(["toggle"], true, true)).toMatchObject({ shuffle: false, repeat: false });
    expect(controlsFor(["toggle", "shuffle", "repeat"], true, true)).toMatchObject({ shuffle: true, repeat: true });
  });
  it("giao diện: có nút với aria-pressed theo trạng thái, không có nút Thích", () => {
    const s = html(media({ caps: ["toggle", "prev", "next", "shuffle", "repeat", "like"], shuffle: true, repeat: "all" }));
    expect(btn(s, "Xáo trộn")).toMatch(/aria-pressed="true"/);
    expect(btn(s, "Lặp tất cả")).toMatch(/aria-pressed="true"/);
    expect(s).not.toMatch(/Thích|Like/);
    const off = html(media({ caps: ["toggle", "shuffle", "repeat"], shuffle: false, repeat: "off" }));
    expect(btn(off, "Xáo trộn")).toMatch(/aria-pressed="false"/);
    expect(btn(off, "Lặp: tắt")).toMatch(/aria-pressed="false"/);
    expect(btn(html(media({ caps: ["toggle", "repeat"], repeat: "one" })), "Lặp một bài")).toMatch(/aria-pressed="true"/);
  });
  it("giao diện: caps không có shuffle/repeat thì không dựng nút", () => {
    const s = html(media({ caps: ["toggle", "prev", "next"] }));
    expect(s).not.toMatch(/Xáo trộn|Lặp/);
  });
  it("tiếng Anh có nhãn riêng", () => {
    expect(btn(html(media({ caps: ["toggle", "shuffle", "repeat"], repeat: "off" }), "en"), "Shuffle")).toBeTruthy();
  });
  it("main: bit shuffle/repeat → caps; dòng JSON mang shuffle/repeat", () => {
    expect(capsFromMask(MEDIA_CAP_BITS.shuffle | MEDIA_CAP_BITS.repeat)).toEqual(expect.arrayContaining(["shuffle", "repeat"]));
    const line = JSON.stringify({ primary: "0000000a", sessions: [{ id: "0000000a", app: "Spotify.exe", title: "T", artist: "A", status: "Playing", pos: 1, dur: 100, mask: 255, sys: 1, ps: 1, lp: 1, shuf: true, rep: "Track" }] });
    const r = parseMediaLine(line);
    expect(r.kind === "state" && r.state.shuffle).toBe(true);
    expect(r.kind === "state" && r.state.repeat).toBe("one");
  });
});

describe("A4-03: nhãn Phát/Tạm dừng đổi theo trạng thái", () => {
  it("đang phát → 'Tạm dừng'; đang dừng → 'Phát'", () => {
    expect(btn(html(media({ status: "Playing" })), "Tạm dừng")).toBeTruthy();
    expect(btn(html(media({ status: "Paused" })), "Phát")).toBeTruthy();
    expect(btn(html(media({ status: "Playing" }), "en"), "Pause")).toBeTruthy();
    expect(btn(html(media({ status: "Paused" }), "en"), "Play")).toBeTruthy();
  });
});

describe("A7-03: màu trạng thái ended", () => {
  const ratio = (fg: string, bg: string) => contrastRatio(fg, bg);
  it("≥ 3:1 trên nền đen và còn ≥ 3:1 trên nền trắng", () => {
    expect(ratio(STATE_COLOR.ended, "#000000")).toBeGreaterThanOrEqual(3);
    expect(ratio(STATE_COLOR.ended, "#ffffff")).toBeGreaterThanOrEqual(3);
  });
});
