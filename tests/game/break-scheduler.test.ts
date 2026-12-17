import { describe, expect, it } from "vitest";
import { BREAK_MIN_GAP_MS, createBreakScheduler, type BreakContext, type BreakNotice, type BreakScheduler, type BreakSettings } from "../../src/core/ent-game";

const MIN = 60_000;
const STEP = 10_000;
const T0 = new Date(2026, 11, 17, 9, 0, 0).getTime();

const settings = (over: Partial<{ water: number; eyes: number; rest: number }> = {}): BreakSettings => ({
  water: { enabled: over.water !== undefined, everyMin: over.water ?? 45 },
  eyes: { enabled: over.eyes !== undefined, everyMin: over.eyes ?? 20 },
  rest: { enabled: over.rest !== undefined, afterMin: over.rest ?? 120 },
});
const ACTIVE: BreakContext = { active: true, inGame: false };

/** Chạy từ `from` tới `to` (ms), mỗi STEP một tick; trả các nhắc phát ra kèm số phút kể từ T0. */
function run(s: BreakScheduler, from: number, to: number, ctx: BreakContext): { notice: BreakNotice; min: number }[] {
  const out: { notice: BreakNotice; min: number }[] = [];
  for (let t = from; t <= to; t += STEP) {
    const r = s.tick(t, ctx);
    if (r.notice) out.push({ notice: r.notice, min: (t - T0) / MIN });
  }
  return out;
}

describe("nhắc nghỉ: đến hạn theo thời gian dùng máy", () => {
  it("mắt 20 phút, nước 45 phút, nghỉ 120 phút: đúng mốc và lặp lại", () => {
    const s = createBreakScheduler(settings({ water: 45, eyes: 20, rest: 120 }));
    const got = run(s, T0, T0 + 130 * MIN, ACTIVE);
    const kinds = got.map((g) => [Math.round(g.min), g.notice.kinds.join("+")]);
    expect(kinds).toEqual([
      [20, "eyes"], [40, "eyes"], [45, "water"], [60, "eyes"], [80, "eyes"], [90, "water"], [100, "eyes"], [120, "rest+eyes"],
    ]);
  });

  it("loại tắt thì không bao giờ phát", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    const got = run(s, T0, T0 + 100 * MIN, ACTIVE);
    expect(got.every((g) => g.notice.kinds.length === 1 && g.notice.kinds[0] === "eyes")).toBe(true);
    expect(got).toHaveLength(5);
  });

  it("upcoming cho dueAt ước tính theo thời gian đã dùng", () => {
    const s = createBreakScheduler(settings({ eyes: 20, water: 45 }));
    run(s, T0, T0 + 10 * MIN, ACTIVE);
    const up = s.upcoming(T0 + 10 * MIN);
    expect(up.map((u) => u.kind)).toEqual(["eyes", "water"]);
    expect(up[0]!.dueAt).toBe(T0 + 20 * MIN);
    expect(up[1]!.dueAt).toBe(T0 + 45 * MIN);
  });
});

describe("nhắc nghỉ: không làm phiền giữa trận", () => {
  it("trong game không phát, giữ ở held; thoát game thì phát ngay một lần", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    const inGame: BreakContext = { active: true, inGame: true };
    expect(run(s, T0, T0 + 50 * MIN, inGame)).toEqual([]);
    expect(s.held().map((h) => h.kind)).toEqual(["eyes"]);
    expect(s.held()[0]!.dueAt).toBe(T0 + 20 * MIN);
    const r = s.tick(T0 + 50 * MIN + STEP, ACTIVE);
    expect(r.notice?.kinds).toEqual(["eyes"]);
    expect(r.held).toEqual([]);
    // không bị phát lặp vì đã quá hạn nhiều lần
    expect(run(s, T0 + 50 * MIN + 2 * STEP, T0 + 60 * MIN, ACTIVE)).toEqual([]);
  });

  it("hoãn nhiều loại: khi thoát game gộp thành MỘT nhắc", () => {
    const s = createBreakScheduler(settings({ eyes: 20, water: 45, rest: 60 }));
    run(s, T0, T0 + 70 * MIN, { active: true, inGame: true });
    expect(s.held().map((h) => h.kind).sort()).toEqual(["eyes", "rest", "water"]);
    const r = s.tick(T0 + 70 * MIN + STEP, ACTIVE);
    expect(r.notice?.kinds).toEqual(["rest", "eyes", "water"]);
    expect(s.held()).toEqual([]);
  });

  it("cờ lobby cho phép phát ngay cả khi đang ở game", () => {
    const s = createBreakScheduler(settings({ water: 30 }));
    const got = run(s, T0, T0 + 40 * MIN, { active: true, inGame: true, lobby: true });
    expect(got).toHaveLength(1);
    expect(got[0]!.notice.kinds).toEqual(["water"]);
  });

  it("máy khóa/vắng: không phát lúc vắng, đồng hồ dừng; quay lại thì phát khi đủ giờ dùng máy", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    const away: BreakContext = { active: false, inGame: false };
    run(s, T0, T0 + 19 * MIN + 50_000, ACTIVE); // còn 10 s nữa là đến hạn
    expect(run(s, T0 + 19 * MIN + 60_000, T0 + 22 * MIN, away)).toEqual([]);
    expect(s.held()).toEqual([]);
    const got = run(s, T0 + 22 * MIN + STEP, T0 + 23 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    expect(got[0]!.notice.kinds).toEqual(["eyes"]);
  });

  it("đến hạn khi đang ở game rồi người dùng vắng: giữ nguyên hàng chờ, không phát khi vắng, phát khi quay lại ngoài game", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    run(s, T0, T0 + 25 * MIN, { active: true, inGame: true });
    expect(s.held()).toHaveLength(1);
    expect(run(s, T0 + 25 * MIN + STEP, T0 + 28 * MIN, { active: false, inGame: false })).toEqual([]);
    expect(s.held()).toHaveLength(1);
    expect(s.tick(T0 + 28 * MIN + STEP, ACTIVE).notice?.kinds).toEqual(["eyes"]);
  });
});

describe("nhắc nghỉ: gộp và giãn cách", () => {
  it("hai loại cùng đến hạn: một nhắc duy nhất", () => {
    const s = createBreakScheduler(settings({ eyes: 30, water: 30 }));
    const got = run(s, T0, T0 + 31 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    expect(got[0]!.notice.kinds).toEqual(["eyes", "water"]);
  });

  it("loại đến hạn sát nhau (trong giãn cách tối thiểu) không dồn thành hai nhắc liền", () => {
    const s = createBreakScheduler(settings({ eyes: 20, water: 21 }));
    const got = run(s, T0, T0 + 25 * MIN, ACTIVE);
    expect(got).toHaveLength(2);
    expect(got[1]!.min * MIN - got[0]!.min * MIN).toBeGreaterThanOrEqual(BREAK_MIN_GAP_MS);
  });

  it("nghỉ dài cũng đặt lại đồng hồ mắt", () => {
    const s = createBreakScheduler(settings({ eyes: 20, rest: 20 }));
    const got = run(s, T0, T0 + 30 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    expect(got[0]!.notice.kinds).toEqual(["rest", "eyes"]);
  });
});

describe("nhắc nghỉ: snooze / done", () => {
  it("snooze gỡ khỏi hàng chờ và nhắc lại sau N phút DÙNG MÁY", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    run(s, T0, T0 + 30 * MIN, { active: true, inGame: true });
    expect(s.held()).toHaveLength(1);
    expect(s.snooze("eyes", 10, T0 + 30 * MIN)).toBe(true);
    expect(s.held()).toEqual([]);
    expect(run(s, T0 + 30 * MIN + STEP, T0 + 39 * MIN, ACTIVE)).toEqual([]);
    const got = run(s, T0 + 39 * MIN + STEP, T0 + 41 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    expect(Math.round(got[0]!.min)).toBe(40);
  });

  it("snooze loại đang tắt hoặc số phút xấu: false", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    expect(s.snooze("water", 5, T0)).toBe(false);
    expect(s.snooze("eyes", 0, T0)).toBe(false);
    expect(s.snooze("eyes", Number.NaN, T0)).toBe(false);
  });

  it("done đặt lại đồng hồ: không phát đúng mốc cũ", () => {
    const s = createBreakScheduler(settings({ water: 45 }));
    run(s, T0, T0 + 30 * MIN, ACTIVE);
    expect(s.done("water", T0 + 30 * MIN)).toBe(true);
    expect(run(s, T0 + 30 * MIN + STEP, T0 + 70 * MIN, ACTIVE)).toEqual([]);
    expect(run(s, T0 + 70 * MIN + STEP, T0 + 80 * MIN, ACTIVE)).toHaveLength(1);
  });

  it("done một mục đang chờ trong game: gỡ khỏi held, thoát game không phát", () => {
    const s = createBreakScheduler(settings({ water: 30 }));
    run(s, T0, T0 + 35 * MIN, { active: true, inGame: true });
    expect(s.held()).toHaveLength(1);
    s.done("water", T0 + 35 * MIN);
    expect(s.held()).toEqual([]);
    expect(s.tick(T0 + 36 * MIN, ACTIVE).notice).toBeUndefined();
  });
});

describe("nhắc nghỉ: tạm dừng đồng hồ khi khóa/vắng", () => {
  it("vắng 3 phút (ngắn) chỉ tạm dừng đồng hồ, không đặt lại", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    let t = T0;
    run(s, t, (t += 10 * MIN), ACTIVE);
    run(s, t + STEP, (t += 3 * MIN), { active: false, inGame: false });
    const got = run(s, t + STEP, t + 15 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    // đến hạn sau đúng 10 phút dùng máy nữa, không tính 3 phút vắng
    expect(Math.round((got[0]!.min * MIN - (t - T0)) / MIN)).toBe(10);
  });

  it("vắng từ 5 phút trở lên = đã nghỉ thật: mắt và nghỉ về 0, nước thì không", () => {
    const s = createBreakScheduler(settings({ eyes: 20, water: 30 }));
    let t = T0;
    run(s, t, (t += 15 * MIN), ACTIVE);
    run(s, t + STEP, (t += 6 * MIN), { active: false, inGame: false });
    const got = run(s, t + STEP, t + 40 * MIN, ACTIVE);
    // nước vẫn đến hạn khi tổng dùng máy đủ 30 phút (còn 15 phút nữa); mắt phải đủ lại 20 phút
    const eyes = got.find((g) => g.notice.kinds.includes("eyes"))!;
    const water = got.find((g) => g.notice.kinds.includes("water"))!;
    expect(Math.round((water.min * MIN - (t - T0)) / MIN)).toBe(15);
    expect(Math.round((eyes.min * MIN - (t - T0)) / MIN)).toBe(20);
  });

  it("máy ngủ (khoảng trống lớn giữa hai tick) không bị tính là thời gian dùng", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    s.tick(T0, ACTIVE);
    s.tick(T0 + 8 * 3600_000, ACTIVE); // ngủ 8 giờ rồi tick lại
    expect(s.held()).toEqual([]);
    expect(s.snapshot().elapsed.eyes).toBe(0);
  });
});

describe("nhắc nghỉ: tuần tự hóa và cài đặt", () => {
  it("snapshot qua JSON giữa chừng rồi khôi phục: phát đúng mốc", () => {
    const a = createBreakScheduler(settings({ eyes: 20 }));
    run(a, T0, T0 + 12 * MIN, ACTIVE);
    const b = createBreakScheduler(settings({ eyes: 20 }), JSON.parse(JSON.stringify(a.snapshot())));
    const got = run(b, T0 + 12 * MIN + STEP, T0 + 25 * MIN, ACTIVE);
    expect(got).toHaveLength(1);
    expect(Math.round(got[0]!.min)).toBe(20);
  });

  it("snapshot rác không làm sập", () => {
    for (const bad of [null, 1, "x", { elapsed: "x" }, { elapsed: { eyes: "a" }, pending: 3 }]) {
      const s = createBreakScheduler(settings({ eyes: 20 }), bad);
      expect(() => s.tick(T0, ACTIVE)).not.toThrow();
    }
  });

  it("configure: tắt loại thì xóa hàng chờ; bật lại bắt đầu từ 0", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    run(s, T0, T0 + 30 * MIN, { active: true, inGame: true });
    expect(s.held()).toHaveLength(1);
    s.configure(settings({}));
    expect(s.held()).toEqual([]);
    s.configure(settings({ eyes: 20 }));
    expect(s.snapshot().elapsed.eyes).toBe(0);
  });

  it("configure: tăng chu kỳ thì mục chờ chưa đến hạn bị gỡ", () => {
    const s = createBreakScheduler(settings({ eyes: 20 }));
    run(s, T0, T0 + 25 * MIN, { active: true, inGame: true });
    expect(s.held()).toHaveLength(1);
    s.configure(settings({ eyes: 60 }));
    expect(s.held()).toEqual([]);
  });
});
