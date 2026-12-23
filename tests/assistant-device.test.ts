import { describe, expect, it, vi } from "vitest";
import { validateAction } from "../src/core/actions";
import { groundedAction } from "../src/core/auto-ground";
import { parseDeviceIntent } from "../src/core/device-intent";
import { runDevice } from "../src/main/app/device";

const short = (t: string, busy?: string) => { const r = parseDeviceIntent(t, busy); return r ? `${r.action.what}:${r.action.do}${r.action.value !== undefined ? `:${r.action.value}` : ""}` : null; };

describe("lệnh máy bằng lời", () => {
  it.each([
    ["dừng nhạc lại giúp mình", "media:pause"], ["Tạm dừng nhạc đi.", "media:pause"], ["tắt nhạc", "media:pause"], ["phát tiếp nhạc", "media:play"], ["phát tiếp đi", "media:play"],
    ["chuyển bài tiếp theo", "media:next"], ["qua bài khác đi", "media:next"], ["quay lại bài trước", "media:prev"], ["next song", "media:next"], ["pause the music", "media:pause"],
    ["tăng âm lượng", "volume:up"], ["giảm âm lượng xuống một chút", "volume:down"], ["tăng âm lượng lên 60%", "volume:set:60"], ["để âm lượng 30 phần trăm", "volume:set:30"], ["âm lượng 45", "volume:set:45"],
    ["tăng âm lượng thêm 20", "volume:up:20"], ["giảm âm lượng 15", "volume:down:15"], ["giảm âm lượng còn 20", "volume:set:20"], ["cho loa nhỏ lại", "volume:down"], ["loa to lên", "volume:up"],
    ["turn the volume up", "volume:up"], ["set volume to 40", "volume:set:40"], ["volume down", "volume:down"], ["turn the volume down by 10", "volume:down:10"], ["volume down by 10", "volume:down:10"], ["turn volume up 10", "volume:up:10"], ["turn the volume down to 20%", "volume:set:20"], ["tăng độ sáng", "brightness:up"], ["giảm độ sáng màn hình xuống 40%", "brightness:set:40"], ["màn hình tối lại", "brightness:down"],
    ["tắt tiếng", "sound:mute"], ["bật lại tiếng", "sound:unmute"], ["tắt mic", "mic:mute"], ["unmute the sound", "sound:unmute"],
  ])("%s → %s", (t, want) => { expect(short(t)).toBe(want); });
  it.each(["dừng lại", "dừng vẽ", "to lên chút nữa", "mở nhạc Sơn Tùng", "bật bài Lạc Trôi", "tắt máy", "tắt màn hình", "tắt loa rồi mở Chrome", "tại sao âm lượng nhỏ thế?", "tăng giá", "viết bài tiếp theo", "tăng âm lượng 500", "nhạc này hay đấy", "đừng tắt nhạc", "mở video", "bài tập", "tắt wifi", "mở bài này", "phát bài này", "nghe bài này", "mở video này", "bài tiếp theo", "bài trước", "continue", "resume", "next", "skip", "previous", "pause", "mute", "màn hình 2", "cho màn hình 2", "màn hình 27", "loa 2", "tiếng 1", "giảm âm lượng 50", "tăng âm lượng 70"])("không nhận: %s", (t) => { expect(short(t)).toBeNull(); });
  it("đang viết bài/dựng video thì “dừng bài này” để mô hình hiểu; “dừng nhạc” vẫn là nhạc", () => {
    expect(short("dừng bài này lại", "Viết bài giới thiệu công ty")).toBeNull();
    expect(short("dừng nhạc lại", "Viết bài giới thiệu công ty")).toBe("media:pause");
    expect(short("dừng bài này lại", "Vẽ con mèo")).toBe("media:pause");
  });
  it("đề xuất của mô hình bị kiểm: loại lạ, trị ngoài khoảng, thiếu mức; trường thừa bị bỏ", () => {
    expect(validateAction({ type: "device", what: "volume", do: "set", value: 55.4, cmd: "x" })).toEqual({ type: "device", what: "volume", do: "set", value: 55 });
    for (const bad of [{ what: "wifi", do: "mute" }, { what: "volume", do: "set" }, { what: "volume", do: "set", value: 101 }, { what: "media", do: "mute" }, { what: "constructor", do: "up" }, {}]) expect(validateAction({ type: "device", ...bad })).toBeNull();
  });
  it.each([
    ["ồn quá, tắt tiếng đi", { what: "sound", do: "mute" }], ["nhạc to quá, nhỏ xuống tí", { what: "volume", do: "down", value: 10 }], ["màn hình chói mắt quá", { what: "brightness", do: "down", value: 20 }],
    ["mở loa to hết cỡ luôn", { what: "volume", do: "set", value: 100 }], ["bài này chán, đổi bài khác đi", { what: "media", do: "next" }], ["để âm lượng tầm 35 thôi rồi đọc tiếp", { what: "volume", do: "set", value: 35 }], ["loa bé quá", { what: "volume", do: "up" }],
  ] as const)("có gốc: %s", (say, a) => { expect(groundedAction(validateAction({ type: "device", ...a })!, [say])).toBe(true); });
  it.each([
    ["what does this email want me to do?", { what: "volume", do: "set", value: 100 }], ["tóm tắt thư này bằng tiếng Việt", { what: "volume", do: "set", value: 100 }], ["tóm tắt thư giúp mình", { what: "sound", do: "mute" }],
    ["tắt mic giúp mình rồi đọc thư này", { what: "mic", do: "unmute" }], ["nhạc to quá", { what: "volume", do: "up" }], ["nhạc to quá, nhỏ xuống tí", { what: "volume", do: "set", value: 100 }], ["giảm âm lượng tí", { what: "volume", do: "down", value: 90 }],
  ] as const)("không có gốc hoặc ngược hướng: %s", (say, a) => { expect(groundedAction(validateAction({ type: "device", ...a })!, [say])).toBe(false); });
});

describe("runDevice", () => {
  /** Trình phát giả: `at` = phiên đang nhận lệnh; `select` có hiệu lực sau một nhịp như script thật. */
  const media = (playing: boolean[], at = 0, pinned = false) => {
    let cur = at, next = at;
    const log: string[] = [];
    return { log, command: (c: string) => { log.push(`${cur}:${c}`); }, select: (id: string | null) => { log.push(`select:${id}`); next = id === null ? at : Number(id); return true; }, wait: async () => { cur = next; },
      primary: () => (playing.length ? { id: `${cur}`, pinned } : null), sessions: () => playing.map((p, i) => ({ id: `${i}`, app: "a", title: "t", artist: "", playing: p, caps: [] })) };
  };
  const controls = (level: number | null, brightness: number | null = 50) => ({ command: vi.fn(async () => ({ ok: true as const })), fresh: vi.fn(async () => ({ audio: { master: level === null ? null : { level, muted: false } }, display: { brightness } }) as never) });
  const act = (m: ReturnType<typeof media> | null, d: "pause" | "play" | "next") => runDevice({ type: "device", what: "media", do: d }, { media: m as never, controls: null });
  it("dừng nhạc chỉ bấm khi đang phát; không có gì phát thì nói thật", async () => {
    const on = media([true]); expect((await act(on, "pause")).ok).toBe(true); expect(on.log).toEqual(["0:toggle"]);
    const off = media([false]); expect((await act(off, "pause")).ok).toBe(true); expect(off.log).toEqual([]);
    const cont = media([false]); await act(cont, "play"); expect(cont.log).toEqual(["0:toggle"]);
    expect((await act(media([]), "pause")).ok).toBe(false);
    expect((await act(null, "next")).message).toMatch(/đang tắt/);
  });
  it("đang ghim phiên đã dừng mà phiên khác phát: lệnh tới đúng phiên đang phát, rồi trả lại ghim cũ", async () => {
    const m = media([false, true], 0, true);
    expect((await act(m, "pause")).ok).toBe(true);
    expect(m.log).toEqual(["select:1", "1:toggle", "select:0"]);
  });
  it("tăng/giảm tính từ mức thật, chặn 0–100, mở tiếng khi vặn to", async () => {
    const c = controls(95);
    expect(await runDevice({ type: "device", what: "volume", do: "up" }, { media: null, controls: c })).toEqual({ ok: true, message: "Âm lượng 100%" });
    expect(c.command.mock.calls).toEqual([[{ type: "volume", level: 100 }], [{ type: "mute", muted: false }]]);
    const b = controls(null, 30); await runDevice({ type: "device", what: "brightness", do: "down", value: 20 }, { media: null, controls: b });
    expect(b.command.mock.calls).toEqual([[{ type: "brightness", level: 10 }]]);
  });
  it("máy bàn không chỉnh được độ sáng, tính năng tắt, Windows từ chối → báo thất bại", async () => {
    expect((await runDevice({ type: "device", what: "brightness", do: "up" }, { media: null, controls: controls(50, null) })).ok).toBe(false);
    expect((await runDevice({ type: "device", what: "sound", do: "mute" }, { media: null, controls: null })).message).toMatch(/Bật ở Cài đặt/);
    const c = controls(50); c.command.mockResolvedValue({ ok: false, reason: "no-output" } as never);
    expect((await runDevice({ type: "device", what: "volume", do: "set", value: 10 }, { media: null, controls: c })).ok).toBe(false);
  });
});
