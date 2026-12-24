import { EventEmitter } from "node:events";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Thanh tiến độ: SMTC chỉ báo Position là ẢNH CHỤP tại LastUpdatedTime (Chrome chỉ ghi lại khi phát/dừng/tua/đổi bài),
// nên vị trí thật = Position + (bây giờ − LastUpdatedTime) × tốc độ. Test đi từ dòng JSON của script tới số hiện trên thẻ.
const h_ = vi.hoisted(() => ({ lines: [] as ((l: string) => void)[] }));
vi.mock("../../src/main/modules/ps", () => {
  const mk = (onLine: (l: string) => void) => {
    h_.lines.push(onLine);
    return Object.assign(new EventEmitter(), { stdin: { destroyed: false, write() {} }, exitCode: null as number | null, pid: 1, kill() {} });
  };
  return { writeScript: (n: string) => n, runPs: async () => "{}", spawnPs: (_s: string, f: (l: string) => void) => mk(f), spawnLines: (_f: string, _a: string[], f: (l: string) => void) => mk(f) };
});
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {} }));
vi.mock("../../src/main/profiles/native-probe", () => ({ nativeProbeExe: () => undefined }));

import { positionAt } from "../../src/core/lyrics-lrc";
import { ModuleHost } from "../../src/main/modules/host";
import { createMedia, MEDIA_SCRIPT, type MediaState } from "../../src/main/modules/media";
import { MEDIA_CS } from "../../src/main/modules/media-native";
import { LangContext } from "../../src/renderer/i18n";
import { MediaCard } from "../../src/renderer/MediaTab";
import { currentLines } from "../../src/renderer/media-extras/lyrics-view";

const T0 = Date.UTC(2026, 11, 24, 10, 0, 0);
const at = (sec: number) => T0 + sec * 1000;
const ID = "0000000a";
type Sess = { title?: string; status?: string; pos?: number; dur?: number; upd?: number; rate?: number; mask?: number };
const line = (s: Sess = {}) => JSON.stringify({ primary: ID, sessions: [{ id: ID, app: "chrome.exe", title: "Only Love", artist: "Fall In Luv", status: "Playing", pos: 0, dur: 240, upd: T0, rate: 1, mask: 255, ...s }] });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); h_.lines.length = 0; });
afterEach(() => { vi.useRealTimers(); });

describe.runIf(process.platform === "win32")("media: vị trí phát theo ảnh chụp của Windows", () => {
  const boot = async () => {
    const host = new ModuleHost(() => ({ language: "vi", features: {} }) as never);
    host.register(createMedia(host));
    await host.startModule("media");
    const state = () => host.dataOf("media") as MediaState;
    return {
      state,
      /** Script gửi một dòng tại giây `sec`. */
      send(sec: number, s?: Sess) { vi.setSystemTime(at(sec)); h_.lines[0]!(line(s)); },
      /** Số giây thẻ nhạc tính ra tại giây `sec`. */
      pos: (sec: number) => positionAt(state(), at(sec)),
    };
  };

  it("app thấy bài khi đã phát được 2 phút: hiện 2:00, không phải 0:00", async () => {
    const m = await boot();
    m.send(120);
    expect(m.pos(120)).toBeCloseTo(120, 1);
    expect(m.pos(125)).toBeCloseTo(125, 1);
  });

  it("cùng một ảnh chụp được gửi lại (đổi nút, phiên khác, ảnh bìa) không làm đồng hồ chạy lại từ đầu", async () => {
    const m = await boot();
    m.send(0);
    for (const s of [4.5, 9, 13.5, 100]) m.send(s);
    expect(m.pos(100)).toBeCloseTo(100, 1);
    m.send(101, { mask: 4 });
    expect(m.pos(101)).toBeCloseTo(101, 1);
  });

  it("tạm dừng mà trình phát không ghi lại mốc: đứng yên đúng chỗ; phát tiếp thì chạy từ đó", async () => {
    const m = await boot();
    m.send(0);
    m.send(50, { status: "Paused" });
    expect(m.pos(50)).toBeCloseTo(50, 1);
    expect(m.pos(500)).toBeCloseTo(50, 1);
    m.send(300, { status: "Paused", mask: 4 }); // gửi lại lúc đang dừng: không nhích
    expect(m.pos(300)).toBeCloseTo(50, 1);
    m.send(500);
    expect(m.pos(510)).toBeCloseTo(60, 1);
  });

  it("tạm dừng có mốc mới: theo đúng vị trí trình phát báo", async () => {
    const m = await boot();
    m.send(0);
    m.send(50, { status: "Paused", pos: 49.2, upd: at(49.2) });
    expect(m.pos(80)).toBeCloseTo(49.2, 2);
  });

  it("tua khi đang phát và khi đang dừng", async () => {
    const m = await boot();
    m.send(0);
    m.send(11, { pos: 180, upd: at(10) });
    expect(m.pos(11)).toBeCloseTo(181, 1);
    m.send(20, { status: "Paused", pos: 190, upd: at(20) });
    m.send(30, { status: "Paused", pos: 15, upd: at(29) });
    expect(m.pos(60)).toBeCloseTo(15, 2);
    m.send(70, { pos: 15, upd: at(29) }); // phát tiếp, mốc vẫn là mốc ghi lúc đang dừng
    expect(m.pos(75)).toBeCloseTo(20, 1);
  });

  it("theo tốc độ phát, đổi tốc độ không làm nhảy vị trí", async () => {
    const m = await boot();
    m.send(0, { rate: 2 });
    expect(m.pos(30)).toBeCloseTo(60, 1);
    m.send(30, { rate: 0.5 });
    expect(m.pos(30)).toBeCloseTo(60, 1);
    expect(m.pos(40)).toBeCloseTo(65, 1);
  });

  it("tốc độ lạ (0, âm, quá lớn) coi là 1×", async () => {
    for (const rate of [0, -1, 1000]) {
      h_.lines.length = 0;
      const m = await boot();
      m.send(0, { rate });
      expect(m.pos(10), String(rate)).toBeCloseTo(10, 1);
    }
  });

  it("không vượt thời lượng, không âm, mốc ở tương lai không kéo lùi", async () => {
    const m = await boot();
    m.send(0);
    expect(m.pos(999)).toBe(240);
    m.send(1, { pos: -3, upd: at(1) });
    expect(m.pos(1)).toBe(0);
    m.send(2, { pos: 10, upd: at(3600) });
    expect(m.pos(4)).toBeCloseTo(12, 1);
  });

  it("đổi bài: theo mốc mới", async () => {
    const m = await boot();
    m.send(0);
    m.send(200, { title: "Bài kế", dur: 180, pos: 0, upd: at(199) });
    expect(m.pos(200)).toBeCloseTo(1, 1);
    expect(m.state().posKnown).not.toBe(false);
  });

  it("đổi tên bài mà mốc còn của bài trước (hoặc quảng cáo): báo chưa rõ vị trí, có mốc mới thì hiện lại", async () => {
    const m = await boot();
    m.send(0);
    m.send(200, { title: "Bài kế" });
    expect(m.state().posKnown).toBe(false);
    m.send(201, { title: "Bài kế", mask: 4 });
    expect(m.state().posKnown).toBe(false);
    m.send(202, { title: "Bài kế", pos: 0, upd: at(201) });
    expect(m.state().posKnown).not.toBe(false);
    expect(m.pos(202)).toBeCloseTo(1, 1);
  });

  it("mốc tới trước tên bài (cách vài giây): vẫn nhận", async () => {
    const m = await boot();
    m.send(0);
    m.send(100, { pos: 0, upd: at(100) });
    m.send(102, { title: "Bài kế", pos: 0, upd: at(100) });
    expect(m.state().posKnown).not.toBe(false);
    expect(m.pos(102)).toBeCloseTo(2, 1);
  });

  it("Windows không cho mốc dùng được (chưa từng ghi timeline): không giả làm 0:00", async () => {
    const m = await boot();
    m.send(0, { pos: 0, upd: 0 });
    expect(m.state().posKnown).toBe(false);
    m.send(5, { pos: 0, upd: 0, mask: 4 });
    expect(m.state().posKnown).toBe(false);
  });

  it("có vị trí nhưng không có giờ ghi: tính từ lúc nhận, gửi lại không chạy lại", async () => {
    const m = await boot();
    m.send(0, { pos: 30, upd: 0 });
    m.send(20, { pos: 30, upd: 0, mask: 4 });
    expect(m.state().posKnown).not.toBe(false);
    expect(m.pos(20)).toBeCloseTo(50, 1);
  });
});

describe.runIf(process.platform === "win32")("media: máy ngủ rồi thức dậy", () => {
  const boot = async () => {
    const power: { wake?: (sleptAt: number) => void; off: number } = { off: 0 };
    const host = new ModuleHost(() => ({ language: "vi", features: {} }) as never);
    host.register(createMedia(host, (cb) => { power.wake = cb; return () => { power.off++; power.wake = undefined; }; }));
    await host.startModule("media");
    const state = () => host.dataOf("media") as MediaState;
    return {
      host, power, state,
      send(sec: number, s?: Sess) { vi.setSystemTime(at(sec)); h_.lines[0]!(line(s)); },
      pos: (sec: number) => positionAt(state(), at(sec)),
      /** Ngủ từ giây `from`, thức ở giây `to`. */
      sleep(from: number, to: number) { vi.setSystemTime(at(to)); power.wake?.(at(from)); },
    };
  };

  it("đang phát thì ngủ 1 giờ, trình phát không ghi lại mốc: không cộng giờ ngủ vào vị trí", async () => {
    const m = await boot();
    m.send(0);
    m.sleep(60, 3660);
    expect(m.pos(3660)).toBeCloseTo(60, 1);
    expect(m.pos(3670)).toBeCloseTo(70, 1);
    m.send(3671, { mask: 4 }); // gửi lại cùng ảnh chụp sau khi thức
    expect(m.pos(3671)).toBeCloseTo(71, 1);
    m.send(3680, { status: "Paused" });
    expect(m.pos(9999)).toBeCloseTo(80, 1);
  });

  it("mốc trình phát ghi sau lúc ngủ (hoặc đang dừng) thì để nguyên", async () => {
    const m = await boot();
    m.send(0);
    m.send(3661, { pos: 62, upd: at(3661) }); // dòng tới trước tín hiệu thức dậy
    m.sleep(60, 3662);
    expect(m.pos(3662)).toBeCloseTo(63, 1);
    m.send(3670, { status: "Paused", pos: 70, upd: at(3669) });
    m.sleep(3700, 7300);
    expect(m.pos(7300)).toBeCloseTo(70, 2);
  });

  it("tắt module thì gỡ nghe", async () => {
    const m = await boot();
    await m.host.stopModule("media");
    expect(m.power.off).toBe(1);
  });
});

describe("thẻ nhạc và lời bài hát dùng đúng vị trí", () => {
  const m = (p: Partial<MediaState> = {}): MediaState => ({ app: "Chrome", title: "Only Love", artist: "Fall In Luv", status: "Playing", pos: 0, dur: 240, at: T0, ...p });
  const html = (state: MediaState, nowSec: number) => {
    vi.setSystemTime(at(nowSec));
    return renderToStaticMarkup(h(LangContext.Provider, { value: "vi" }, h(MediaCard, { m: state, now: at(nowSec), ent: { tint: false, offsets: {}, sources: [] } })));
  };
  const clocks = (out: string) => [...out.matchAll(/<span class="mono">([^<]*)<\/span>/g)].map((x) => x[1]);

  it("đã trôi và còn lại cộng đúng bằng thời lượng", () => {
    expect(clocks(html(m(), 125.4))).toEqual(["2:05", "-1:55"]);
  });
  it("theo tốc độ phát", () => {
    expect(clocks(html(m({ rate: 2 }), 30))).toEqual(["1:00", "-3:00"]);
  });
  it("chưa rõ vị trí: gạch ngang và tổng thời lượng, không có 0:00, không núm, không nút ±10 giây", () => {
    const out = html(m({ posKnown: false, caps: ["toggle", "seek"] }), 30);
    expect(clocks(out)).toEqual(["--:--", "4:00"]);
    expect(out).not.toContain("0:00");
    expect(out).not.toContain("aria-valuenow");
    expect(out).toContain("Chưa rõ vị trí phát");
    expect(out).not.toMatch(/<b style="left/);
    expect(out).not.toContain("Lùi 10 giây");
    expect(out).toContain('role="slider"'); // bấm vào thanh vẫn tua được tới chỗ tuyệt đối
  });
  it("lời đồng bộ theo tốc độ; chưa rõ vị trí thì không tô dòng nào", () => {
    const lines = [{ t: 0, text: "a" }, { t: 10, text: "b" }, { t: 20, text: "c" }];
    expect(currentLines(lines, m({ rate: 2 }), at(6)).index).toBe(1);
    expect(currentLines(lines, m({ posKnown: false }), at(15)).index).toBe(-1);
  });
});

describe("hai script gửi đủ dữ liệu để tính vị trí", () => {
  it.each([["PowerShell", MEDIA_SCRIPT], ["exe", MEDIA_CS]])("%s: đọc LastUpdatedTime, StartTime, PlaybackRate; không tự coi ảnh chụp cũ là tua", (_n, src) => {
    for (const w of ["LastUpdatedTime", "StartTime", "PlaybackRate", "upd", "rate"]) expect(src, w).toContain(w);
    expect(src).not.toMatch(/\bjump\b/);
  });
});
