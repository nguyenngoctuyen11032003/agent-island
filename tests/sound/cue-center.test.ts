// Bộ điều phối âm báo (core/cue-center.ts). Gồm cả các bất biến của cổng chuông cũ (chime-gate): dồn dập chỉ một tiếng,
// tin Cần bạn luôn có ít nhất một tiếng, dù tiếng "xong" vừa phát.
import { describe, expect, it } from "vitest";
import { createCueCenter, DEFAULT_CUE_PREFS, CUE_GAP_MS, type CuePrefs, type Quiet } from "../../src/core/cue-center";

function rig(over: Partial<CuePrefs> = {}) {
  const st = {
    now: 1_000_000, quiet: "no" as Quiet, idle: 0, prefs: { ...DEFAULT_CUE_PREFS, enabled: true, ...over } as CuePrefs,
    timers: [] as Array<{ at: number; fn: () => void; dead: boolean }>,
    played: [] as Array<{ at: number; cue: string; volume: number }>, cancelled: [] as string[],
  };
  const center = createCueCenter({
    now: () => st.now,
    setTimer: (fn, ms) => { const t = { at: st.now + ms, fn, dead: false }; st.timers.push(t); return t; },
    clearTimer: (h) => { (h as { dead: boolean }).dead = true; },
    prefs: () => st.prefs, quiet: () => st.quiet, idleMs: () => st.idle,
    emit: (cue, volume) => st.played.push({ at: st.now, cue, volume }),
    cancel: (cue) => st.cancelled.push(cue),
  });
  const advance = (ms: number) => {
    const end = st.now + ms;
    for (;;) {
      const t = st.timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!t) break;
      t.dead = true; st.now = Math.max(st.now, t.at); t.fn();
    }
    st.now = end;
  };
  const cues = () => st.played.map((p) => p.cue);
  return { st, center, advance, cues };
}
const still = () => true;

describe("dồn dập và ưu tiên", () => {
  it("20 phiên xong cùng lúc chỉ một tiếng; hết khoảng cách thì tiếng kế được phát", () => {
    const { center, advance, cues } = rig();
    for (let i = 0; i < 20; i++) center.raise({ cue: "done", key: `done:${i}` });
    expect(cues()).toEqual(["done"]);
    advance(CUE_GAP_MS);
    center.raise({ cue: "done", key: "done:sau" });
    expect(cues()).toEqual(["done", "done"]);
  });
  it("tin Cần bạn tới ngay sau tiếng “xong” vẫn được phát (không chờ quá 1 giây)", () => {
    const { st, center, advance, cues } = rig();
    center.raise({ cue: "done", key: "d" });
    advance(100);
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    advance(900);
    expect(cues()).toEqual(["done", "need"]);
    expect(st.played[1]!.at - st.played[0]!.at).toBeLessThanOrEqual(1000);
    expect(st.played[1]!.at - st.played[0]!.at).toBeGreaterThanOrEqual(500);
  });
  it("tiếng “xong” không chen sau “cần bạn”; nhiều tin cần bạn cùng lúc là một tiếng", () => {
    const { center, advance, cues } = rig();
    for (let i = 0; i < 20; i++) center.raise({ cue: "need", key: `n${i}`, pending: still });
    center.raise({ cue: "done", key: "d" });
    advance(10_000);
    expect(cues()).toEqual(["need"]);
  });
  it("cùng một sự kiện không bao giờ kêu lại", () => {
    const { center, advance, cues } = rig();
    center.raise({ cue: "error", key: "e1" });
    advance(60_000);
    center.raise({ cue: "error", key: "e1" });
    expect(cues()).toEqual(["error"]);
  });
  it("dispose hủy tiếng đang chờ và mọi lời nhắc", () => {
    const { center, advance, cues } = rig();
    center.raise({ cue: "done", key: "d" });
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    center.dispose();
    advance(100_000);
    expect(cues()).toEqual(["done"]);
  });
});

describe("nhắc lại khi chưa trả lời", () => {
  it("nhắc ở giây 20 và 60, nhỏ hơn lần đầu, rồi thôi", () => {
    const { st, center, advance, cues } = rig();
    const t0 = st.now;
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    advance(600_000);
    expect(cues()).toEqual(["need", "need", "need"]);
    expect(st.played.map((p) => p.at - t0)).toEqual([0, 20_000, 60_000]);
    expect(st.played[1]!.volume).toBeLessThan(st.played[0]!.volume);
  });
  it("trả lời thì ngừng ngay và bảo giao diện bỏ tiếng đang hoãn", () => {
    const { st, center, advance, cues } = rig();
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    advance(5_000);
    center.settle("n");
    advance(600_000);
    expect(cues()).toEqual(["need"]);
    expect(st.cancelled).toEqual(["need"]);
  });
  it("còn việc khác đang chờ thì không bảo giao diện bỏ", () => {
    const { st, center } = rig();
    center.raise({ cue: "need", key: "need:a:1", pending: still });
    center.raise({ cue: "need", key: "need:b:1", pending: still });
    center.settlePrefix("need:a:");
    expect(st.cancelled).toEqual([]);
    center.settlePrefix("need:b:");
    expect(st.cancelled).toEqual(["need"]);
  });
  it("hàm pending trả false (đã xem, hẹn lại, phiên đóng) thì không nhắc nữa", () => {
    const { center, advance, cues } = rig();
    let open = true;
    center.raise({ cue: "need", key: "n", pending: () => open, remind: true });
    open = false;
    advance(600_000);
    expect(cues()).toEqual(["need"]);
  });
  it("nhiều việc cùng chờ: mỗi đợt nhắc chỉ một tiếng", () => {
    const { center, advance, cues } = rig();
    for (let i = 0; i < 5; i++) center.raise({ cue: "need", key: `n${i}`, pending: still, remind: true });
    advance(30_000);
    expect(cues()).toEqual(["need", "need"]);
  });
  it("tắt nhắc lại trong Cài đặt thì chỉ kêu một lần", () => {
    const { center, advance, cues } = rig({ repeatNeed: false });
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    advance(600_000);
    expect(cues()).toEqual(["need"]);
  });
});

describe("tắt tiếng, Không làm phiền, hồ sơ", () => {
  it("công tắc chung và công tắc từng loại", () => {
    const off = rig({ enabled: false });
    off.center.raise({ cue: "need", key: "n", pending: still, remind: true });
    off.advance(100_000);
    expect(off.cues()).toEqual([]);
    const one = rig({ done: false });
    one.center.raise({ cue: "done", key: "d" });
    one.center.raise({ cue: "error", key: "e" });
    expect(one.cues()).toEqual(["error"]);
  });
  it("âm lượng theo Cài đặt", () => {
    const { st, center } = rig({ volume: 30 });
    center.raise({ cue: "done", key: "d" });
    expect(st.played[0]!.volume).toBeCloseTo(0.3);
  });
  it("Không làm phiền: “xong” bỏ; “cần bạn” giữ lại và kêu một lần khi hết, nếu vẫn chưa trả lời", () => {
    const { st, center, advance, cues } = rig();
    st.quiet = "all";
    center.raise({ cue: "done", key: "d" });
    center.raise({ cue: "need", key: "n", pending: still, remind: false });
    advance(120_000);
    expect(cues()).toEqual([]);
    st.quiet = "no";
    advance(120_000);
    expect(cues()).toEqual(["need"]);
  });
  it("Không làm phiền bật giữa chừng thì lời nhắc cũng im", () => {
    const { st, center, advance, cues } = rig();
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    st.quiet = "all";
    advance(300_000);
    expect(cues()).toEqual(["need"]);
  });
  it("trả lời trong lúc đang Không làm phiền thì về sau không kêu", () => {
    const { st, center, advance, cues } = rig();
    st.quiet = "all";
    center.raise({ cue: "need", key: "n", pending: still });
    center.settle("n");
    st.quiet = "no";
    advance(60_000);
    expect(cues()).toEqual([]);
  });
  it("hồ sơ “yên lặng vừa” (game, phim, toàn màn hình): chỉ cần bạn, lỗi và lời nhắc", () => {
    const { st, center, advance, cues } = rig();
    st.quiet = "minimal";
    for (const cue of ["done", "stopped", "limit", "error"] as const) { center.raise({ cue, key: cue }); advance(5_000); }
    center.raise({ cue: "reminder", key: "r" }); advance(5_000);
    center.raise({ cue: "need", key: "n", pending: still });
    expect(cues()).toEqual(["error", "reminder", "need"]);
  });
  it("lời nhắc họp khẩn vượt Không làm phiền", () => {
    const { st, center, cues } = rig();
    st.quiet = "all";
    center.raise({ cue: "reminder", key: "r", urgent: true });
    expect(cues()).toEqual(["reminder"]);
  });
  it("silent: ghi nhận để nhắc sau nhưng không kêu ngay", () => {
    const { center, advance, cues } = rig();
    center.raise({ cue: "need", key: "n", pending: still, remind: true, silent: true });
    expect(cues()).toEqual([]);
    advance(20_000);
    expect(cues()).toEqual(["need"]);
  });
});

describe("vắng mặt rồi quay lại", () => {
  it("xong trong lúc bạn đi vắng: kêu lại một lần khi bạn chạm máy", () => {
    const { st, center, advance, cues } = rig();
    st.idle = 10 * 60_000;
    center.raise({ cue: "done", key: "d" });
    advance(60_000);
    expect(cues()).toEqual(["done"]);
    st.idle = 1_000;
    advance(60_000);
    expect(cues()).toEqual(["done", "done"]);
  });
  it("còn việc chờ bạn thì lúc quay lại kêu “cần bạn”, không phải “xong”", () => {
    const { st, center, advance, cues } = rig();
    st.idle = 10 * 60_000;
    center.raise({ cue: "need", key: "n", pending: still, remind: true });
    advance(5_000);
    center.raise({ cue: "done", key: "d" });
    advance(200_000);
    st.played.length = 0;
    st.idle = 0;
    advance(30_000);
    expect(cues()).toEqual(["need"]);
  });
  it("việc đã trả lời (từ điện thoại) thì không nhắc; tắt tùy chọn thì không kêu lại", () => {
    const answered = rig();
    answered.st.idle = 10 * 60_000;
    answered.center.raise({ cue: "need", key: "n", pending: still });
    answered.center.settle("n");
    answered.st.idle = 0;
    answered.advance(30_000);
    expect(answered.cues()).toEqual(["need"]);
    const off = rig({ awayRecap: false });
    off.st.idle = 10 * 60_000;
    off.center.raise({ cue: "done", key: "d" });
    off.st.idle = 0;
    off.advance(30_000);
    expect(off.cues()).toEqual(["done"]);
  });
  it("vắng mặt làm hồ sơ yên lặng vừa: “xong” không kêu lúc đó nhưng vẫn được nhắc khi về", () => {
    const { st, center, advance, cues } = rig();
    st.idle = 10 * 60_000; st.quiet = "minimal";
    center.raise({ cue: "done", key: "d" });
    expect(cues()).toEqual([]);
    st.idle = 0; st.quiet = "no";
    advance(30_000);
    expect(cues()).toEqual(["done"]);
  });
});

describe("tin đã kêu một lần (câu hỏi tiếp theo) không chặn việc ngừng tiếng của việc khác", () => {
  it("phiên A còn câu hỏi chưa đáp, phiên B được trả lời: vẫn bảo giao diện dừng tiếng của B", () => {
    const { st, center, advance } = rig();
    center.raise({ cue: "need", key: "need:a:ask:1", pending: still, remind: false });
    advance(5_000);
    center.raise({ cue: "need", key: "need:b:1", pending: still, remind: true });
    center.settlePrefix("need:b:");
    expect(st.cancelled).toEqual(["need"]);
  });
  it("lỗi xảy ra trong lúc Không làm phiền được báo sau khi hết, nếu phiên vẫn còn lỗi", () => {
    const { st, center, advance, cues } = rig();
    st.quiet = "all";
    center.raise({ cue: "error", key: "e", pending: still });
    advance(60_000);
    st.quiet = "no";
    advance(60_000);
    expect(cues()).toEqual(["error"]);
  });
});

describe("quay lại máy lúc đang game/phim/toàn màn hình", () => {
  it("không chen tiếng “xong” vào; hết toàn màn hình mới kêu", () => {
    const { st, center, advance, cues } = rig();
    st.idle = 10 * 60_000;
    center.raise({ cue: "done", key: "d" });
    st.played.length = 0;
    st.idle = 0; st.quiet = "minimal";
    advance(30_000);
    expect(cues()).toEqual([]);
    st.quiet = "no";
    advance(30_000);
    expect(cues()).toEqual(["done"]);
  });
});
