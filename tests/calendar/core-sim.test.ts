import { afterEach, describe, expect, it, vi } from "vitest";
import { REMIND_GRACE_MS, type CalItem } from "../../src/core/calendar-model";
import { DEFAULT_REMINDER_SETTINGS, type EventOverride, type ReminderSettings } from "../../src/core/calendar-types";
import { missedOnWake, planReminders, reminderPoints } from "../../src/core/calendar-remind";

const MIN = 60_000, HOUR = 3_600_000, SEC = 1000;
const T0 = Date.parse("2026-12-16T00:00:00Z");

/** Bộ sinh số giả ngẫu nhiên có hạt giống (mulberry32): cùng hạt giống → cùng kết quả. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), chance: (p: number) => next() < p };
}
type Rng = ReturnType<typeof rng>;

function randomItems(r: Rng, n: number, from: number, to: number): CalItem[] {
  return Array.from({ length: n }, (_, i) => {
    const start = from + r.int(0, Math.floor((to - from) / SEC)) * SEC + (r.chance(0.3) ? r.int(0, 999) : 0);
    const dur = r.int(10, 90) * MIN;
    const join = r.chance(0.3) ? { url: `https://meet.google.com/aaa-bbbb-${i}`, service: "meet" as const } : undefined;
    const it: CalItem = {
      key: `c${i % 3}|u${i}|${start}`, calId: `c${i % 3}`, uid: `u${i}`, start, end: start + dur, allDay: r.chance(0.03), title: `S${i}`, location: "", color: "#000",
      busy: r.chance(0.8), attendees: r.chance(0.5) ? r.int(0, 6) : undefined, starred: r.chance(0.05) || undefined,
      tentative: r.chance(0.05) || undefined, response: r.chance(0.04) ? "declined" : r.chance(0.05) ? "tentative" : undefined,
      physicalLocation: r.chance(0.12) || undefined, alarms: r.chance(0.1) ? [r.int(1, 30)] : undefined,
    };
    if (join) it.join = join;
    return it;
  });
}

interface Delivery { key: string; offset: number; stage: string; at: number }
interface SimResult { deliveries: Delivery[]; ticks: number[]; missed: Array<{ at: number; last: number; keys: string[] }>; ticksCount: number }

function simulate(o: {
  items: CalItem[]; settings: ReminderSettings; overrides?: Record<string, EventOverride>;
  gaps: Array<[number, number]>; jitter: () => number; t0: number; t1: number; onTick?: (t: number, wake?: number) => void;
}): SimResult {
  const ov = o.overrides ?? {};
  const lastTuple = new Map<string, string>();
  const deliveries: Delivery[] = [], ticks: number[] = [], missed: SimResult["missed"] = [];
  let last = o.t0;
  const tick = (t: number, resume: boolean): number | undefined => {
    const r = planReminders({ items: o.items, now: t, settings: o.settings, overrides: ov, dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false });
    ticks.push(t);
    for (const a of r.active) {
      const tuple = `${a.stage}|${a.offsetMin}`;
      if (lastTuple.get(a.key) !== tuple) { deliveries.push({ key: a.key, offset: a.offsetMin, stage: a.stage, at: t }); lastTuple.set(a.key, tuple); }
    }
    if (resume) {
      const m = missedOnWake({ items: o.items, lastCheckAt: last, now: t, handled: new Set(), settings: o.settings, overrides: ov });
      missed.push({ at: t, last, keys: m.map((x) => x.key) });
      const act = new Set(r.active.map((a) => a.key));
      for (const x of m) expect(act.has(x.key), "thẻ lỡ và lời nhắc đang hiện không được trùng nhau").toBe(false);
    }
    o.onTick?.(t, r.wakeAt);
    last = t;
    return r.wakeAt;
  };
  let now = o.t0;
  let wake = tick(now, false);
  for (;;) {
    const gap = o.gaps.find(([, e]) => e > now);
    let next: number, resume = false;
    if (wake === undefined) {
      if (!gap || gap[1] > o.t1) break;
      next = gap[1]; resume = true;
    } else {
      const due = wake + o.jitter();
      if (gap && due >= gap[0]) { next = gap[1]; resume = true; } else next = due;
    }
    if (next > o.t1) break;
    now = next;
    wake = tick(now, resume);
  }
  return { deliveries, ticks, missed, ticksCount: ticks.length };
}

function verify(items: CalItem[], settings: ReminderSettings, ov: Record<string, EventOverride>, res: SimResult, gaps: Array<[number, number]>, maxJitter: number, t0: number, t1: number) {
  const byKey = new Map<string, Delivery[]>();
  for (const d of res.deliveries) (byKey.get(d.key) ?? byKey.set(d.key, []).get(d.key)!).push(d);
  const firstTickAtOrAfter = (f: number) => { let lo = 0, hi = res.ticks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (res.ticks[m] < f) lo = m + 1; else hi = m; } return res.ticks[lo]; };
  const missedKeys = new Set(res.missed.flatMap((m) => m.keys));
  let pointsChecked = 0, delivered = 0, viaMissed = 0, maxLate = 0, dup = 0;
  for (const it of items) {
    const ds = byKey.get(it.key) ?? [];
    const tuples = ds.map((d) => `${d.stage}|${d.offset}`);
    if (new Set(tuples).size !== tuples.length) dup++; // nhắc trùng: cùng giai đoạn/mốc hiện hai lần
    const declined = it.response === "declined";
    if (it.allDay || declined) { expect(ds.length, `${it.key} không được nhắc`).toBe(0); continue; }
    const pts = reminderPoints(it, settings, ov[`${it.calId}|${it.uid}`]);
    if (!pts.length) { expect(ds.length).toBe(0); continue; }
    const E = it.start + REMIND_GRACE_MS;
    if (pts[0].at < t0 + MIN || E > t1 - MIN) continue; // sát biên mô phỏng
    for (let j = 0; j < pts.length; j++) {
      const f = pts[j].at;
      if (f >= E) continue;
      const tk = firstTickAtOrAfter(f);
      if (tk === undefined || tk >= E) continue;
      const next = pts[j + 1]?.at;
      if (next !== undefined && next <= tk) continue; // đã bị mốc sau thay thế trong cùng lần thức dậy
      const gap = gaps.find(([s, e]) => s <= f && f < e);
      const lateness = tk - f;
      if (gap) expect(tk, `${it.key} mốc rơi vào lúc ngủ phải hiện ngay khi dậy`).toBeLessThanOrEqual(gap[1] + maxJitter);
      else { expect(lateness, `${it.key} mốc ${pts[j].offset}`).toBeLessThanOrEqual(maxJitter); maxLate = Math.max(maxLate, lateness); }
      // Nếu dậy sau giờ bắt đầu thì giai đoạn là now/started (offsetMin âm), còn lại phải đúng mốc.
      const hit = ds.find((d) => d.at === tk && (tk >= it.start || d.offset === pts[j].offset));
      expect(hit, `${it.key} thiếu lời nhắc mốc ${pts[j].offset} lúc ${new Date(f).toISOString()}`).toBeDefined();
      pointsChecked++;
    }
    if (ds.length) delivered++;
    else {
      // Không có lời nhắc nào: toàn bộ cửa sổ nhắc rơi vào lúc máy ngủ → phải có thẻ "bạn lỡ" (trừ khi họp đã kết thúc quá 2 giờ trước khi dậy)
      const gap = gaps.find(([s, e]) => s <= pts[0].at + maxJitter && e >= E);
      expect(gap, `${it.key} không được nhắc mà không nằm trong lúc ngủ`).toBeDefined();
      if (missedKeys.has(it.key)) viaMissed++;
      else expect(gap![1] - it.end, `${it.key} bị bỏ lỡ không có thẻ`).toBeGreaterThan(2 * HOUR);
    }
  }
  expect(dup, "số sự kiện bị nhắc trùng").toBe(0);
  return { pointsChecked, delivered, viaMissed, maxLate };
}

function randomGaps(r: Rng, t0: number, t1: number, count: number, maxHours: number): Array<[number, number]> {
  const gaps: Array<[number, number]> = [];
  let cur = t0 + 2 * HOUR;
  for (let i = 0; i < count && cur < t1 - maxHours * HOUR; i++) {
    cur += r.int(30, 600) * MIN;
    const len = r.int(5, maxHours * 60) * MIN + r.int(0, 59) * SEC;
    gaps.push([cur, cur + len]);
    cur += len + 30 * MIN;
  }
  return gaps;
}

describe("mô phỏng đồng hồ ảo + chuỗi timer theo wakeAt", () => {
  it("1000 sự kiện ngẫu nhiên × 6 chuỗi ngủ/dậy: không bỏ lỡ, không trùng, mỗi lời nhắc sai lệch ≤ 2000 ms", () => {
    let totalChecked = 0, totalMissed = 0, totalTicks = 0;
    const t0 = T0, t1 = T0 + 4 * 24 * HOUR;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = rng(seed);
      const items = randomItems(r, 1000, t0 + 3 * HOUR, t1 - 3 * HOUR);
      const maxJitter = seed % 2 ? 0 : 1500; // số chẵn: timer của hệ điều hành trễ ngẫu nhiên tới 1,5 giây
      const gaps = randomGaps(r, t0, t1, 7, 10);
      const settings = seed === 3 ? { ...DEFAULT_REMINDER_SETTINGS, offsets: [30, 5], travelMin: 12, perCalendar: { c1: [20, 3, 0], c2: [] } } : seed === 4 ? { ...DEFAULT_REMINDER_SETTINGS, escalate: false, respectAlarms: false } : DEFAULT_REMINDER_SETTINGS;
      const ov: Record<string, EventOverride> = {};
      if (seed === 5) for (const it of items.slice(0, 80)) ov[`${it.calId}|${it.uid}`] = { offsets: [r.int(0, 40), r.int(0, 40)], travelMin: r.int(0, 20) };
      const sim = simulate({ items, settings, overrides: ov, gaps, jitter: () => (maxJitter ? r.int(0, maxJitter) : 0), t0, t1 });
      const v = verify(items, settings, ov, sim, gaps, maxJitter, t0, t1);
      expect(v.pointsChecked, `seed ${seed}`).toBeGreaterThan(800);
      if (!maxJitter) expect(v.maxLate, "không trễ timer thì phải đúng từng mili-giây").toBe(0);
      totalChecked += v.pointsChecked; totalMissed += v.viaMissed; totalTicks += sim.ticksCount;
    }
    expect(totalChecked).toBeGreaterThan(10_000);
    expect(totalMissed).toBeGreaterThan(0); // các chuỗi ngủ có thật sự tạo ra thẻ "bạn lỡ"
    expect(totalTicks).toBeGreaterThan(10_000);
  }, 120_000);

  it("giữa hai lần thức dậy, mọi thời điểm ngẫu nhiên cho cùng kết quả (wakeAt không bỏ sót thay đổi nào)", () => {
    const r = rng(77);
    const items = randomItems(r, 300, T0, T0 + 24 * HOUR);
    let verified = 0;
    simulate({
      items, settings: DEFAULT_REMINDER_SETTINGS, gaps: [], jitter: () => 0, t0: T0, t1: T0 + 24 * HOUR,
      onTick: (t, wake) => {
        if (wake === undefined) return;
        const base = planReminders({ items, now: t, settings: DEFAULT_REMINDER_SETTINGS, overrides: {}, dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false });
        for (const probe of [t + 1, wake - 1, t + Math.floor((wake - t) / 2), t + r.int(0, wake - t - 1)]) {
          if (probe < t || probe >= wake) continue;
          const p = planReminders({ items, now: probe, settings: DEFAULT_REMINDER_SETTINGS, overrides: {}, dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false });
          expect(p.active).toEqual(base.active);
          verified++;
        }
      },
    });
    expect(verified).toBeGreaterThan(2000);
  }, 60_000);

  it("cùng hạt giống, cùng mô phỏng: kết quả y hệt (xác định)", () => {
    const run = () => { const r = rng(9); const items = randomItems(r, 200, T0, T0 + 12 * HOUR); const gaps = randomGaps(r, T0, T0 + 12 * HOUR, 2, 3); return simulate({ items, settings: DEFAULT_REMINDER_SETTINGS, gaps, jitter: () => r.int(0, 900), t0: T0, t1: T0 + 12 * HOUR }); };
    const a = run(), b = run();
    expect(b.deliveries).toEqual(a.deliveries);
    expect(b.missed).toEqual(a.missed);
  });

  it("kịch bản cụ thể: ngủ qua giờ họp 09:00 rồi dậy 09:12 → thẻ lỡ 'đang diễn ra' có Tham gia", () => {
    const start = T0 + 9 * HOUR;
    const it: CalItem = { key: `c0|m|${start}`, calId: "c0", uid: "m", start, end: start + HOUR, allDay: false, title: "Họp lớp", location: "", color: "#000", busy: true, join: { url: "https://meet.google.com/abc-defg-hij", service: "meet" } };
    const res = simulate({ items: [it], settings: DEFAULT_REMINDER_SETTINGS, gaps: [[start - 30 * MIN, start + 12 * MIN]], jitter: () => 0, t0: start - 2 * HOUR, t1: start + 3 * HOUR });
    // mốc đầu của sự kiện quan trọng là T-15, rơi vào lúc ngủ; dậy sau khi hết thời gian giữ lời nhắc nên chỉ có thẻ lỡ
    expect(res.deliveries.map((d) => d.at)).toEqual([]);
    expect(res.missed.length).toBe(1);
    expect(res.missed[0].at).toBe(start + 12 * MIN);
    expect(res.missed[0].keys).toEqual([it.key]);
  });

  it("ngủ lúc đang nhắc: dậy trước khi họp bắt đầu thì lời nhắc hiện ngay ở giai đoạn đúng, không có thẻ lỡ", () => {
    const start = T0 + 9 * HOUR;
    const it: CalItem = { key: `c0|m|${start}`, calId: "c0", uid: "m", start, end: start + HOUR, allDay: false, title: "Họp", location: "", color: "#000", busy: true };
    const res = simulate({ items: [it], settings: DEFAULT_REMINDER_SETTINGS, gaps: [[start - 20 * MIN, start - 90 * SEC]], jitter: () => 0, t0: start - 2 * HOUR, t1: start + 3 * HOUR });
    // dậy lúc T-90s: mốc 10 và mốc 2 đều đã qua, chỉ hiện giai đoạn đúng của lúc này (mốc 2), rồi đúng giờ, rồi started
    expect(res.deliveries.map((d) => [d.stage, d.offset, d.at - start])).toEqual([["imminent", 2, -90 * SEC], ["now", 0, 0], ["started", -1, MIN]]);
    expect(res.missed[0].keys).toEqual([]);
  });
});

describe("thuộc tính ngẫu nhiên của planReminders (cài đặt, hoãn, yên lặng ngẫu nhiên)", () => {
  const shuffle = <T,>(r: Rng, xs: T[]): T[] => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = r.int(0, i); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };
  it("500 trạng thái ngẫu nhiên: wakeAt chính xác, đầu ra không phụ thuộc thứ tự đầu vào, không đổi đầu vào", () => {
    const r = rng(2026);
    let nonTrivial = 0;
    for (let n = 0; n < 500; n++) {
      const items = randomItems(r, r.int(1, 25), T0, T0 + 3 * HOUR);
      const settings: ReminderSettings = {
        offsets: r.chance(0.5) ? [10, 2, 0] : [r.int(0, 30) + (r.chance(0.3) ? 0.5 : 0), r.int(0, 6), r.int(0, 3)],
        perCalendar: r.chance(0.3) ? { c1: [r.int(0, 20)] } : {}, respectAlarms: r.chance(0.7), escalate: r.chance(0.7),
        meetingBreaksProfiles: r.chance(0.8), travelMin: r.chance(0.3) ? r.int(0, 15) : 0,
      };
      const dismissed = new Set(items.filter(() => r.chance(0.1)).map((x) => x.key));
      const snoozedUntil = new Map(items.filter(() => r.chance(0.2)).map((x) => [x.key, x.start - r.int(-12, 12) * MIN + r.int(0, 999)] as const));
      const freeSnoozed = new Set(items.filter(() => r.chance(0.1)).map((x) => x.key));
      const quietNow = r.chance(0.5);
      const now = T0 + r.int(0, 3 * 3600) * SEC + r.int(0, 999);
      const frozen = JSON.stringify(items);
      const base = { settings, overrides: {}, dismissed, snoozedUntil, freeSnoozed, quietNow, now };
      const res = planReminders({ items, ...base });
      expect(JSON.stringify(items)).toBe(frozen);
      const shuffled = planReminders({ items: shuffle(r, items), ...base });
      expect(shuffled).toEqual(res);
      expect(planReminders({ items: [...items].reverse(), ...base })).toEqual(res);
      if (res.wakeAt === undefined) continue;
      nonTrivial++;
      expect(res.wakeAt).toBeGreaterThan(now);
      expect(planReminders({ items, ...base, now: res.wakeAt - 1 }).active, `before wakeAt (n=${n})`).toEqual(res.active);
      expect(planReminders({ items, ...base, now: res.wakeAt }).active, `at wakeAt (n=${n})`).not.toEqual(res.active);
    }
    expect(nonTrivial).toBeGreaterThan(400);
  }, 60_000);
});

describe("tiêu chí nghiệm thu: đúng giờ sai lệch không quá 2 giây (setTimeout giả theo wakeAt)", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("chuỗi setTimeout(wakeAt − Date.now()) với đồng hồ giả: mỗi lời nhắc xuất hiện đúng mili-giây đến hạn", () => {
    vi.useFakeTimers();
    const start = T0 + 9 * HOUR + 321;
    vi.setSystemTime(start - 3 * HOUR);
    const a: CalItem = { key: `c0|a|${start}`, calId: "c0", uid: "a", start, end: start + HOUR, allDay: false, title: "A", location: "", color: "#000", busy: true, attendees: 5 };
    const b: CalItem = { key: `c0|b|${start + 4 * MIN}`, calId: "c0", uid: "b", start: start + 4 * MIN, end: start + 34 * MIN, allDay: false, title: "B", location: "", color: "#000", busy: true };
    const seen: Array<{ key: string; offset: number; at: number }> = [];
    const lastTuple = new Map<string, string>();
    const arm = () => {
      const r = planReminders({ items: [a, b], now: Date.now(), settings: DEFAULT_REMINDER_SETTINGS, overrides: {}, dismissed: new Set(), snoozedUntil: new Map(), freeSnoozed: new Set(), quietNow: false });
      for (const x of r.active) { const t = `${x.stage}|${x.offsetMin}`; if (lastTuple.get(x.key) !== t) { lastTuple.set(x.key, t); seen.push({ key: x.key, offset: x.offsetMin, at: Date.now() }); } }
      if (r.wakeAt !== undefined) setTimeout(arm, r.wakeAt - Date.now());
    };
    arm();
    vi.advanceTimersByTime(4 * HOUR);
    const dueA = [15, 10, 5, 2, 1, 0].map((m) => start - m * MIN);
    expect(seen.filter((s) => s.key === a.key && s.offset >= 0).map((s) => s.at)).toEqual(dueA);
    for (const [i, s] of seen.filter((x) => x.key === a.key && x.offset >= 0).entries()) expect(Math.abs(s.at - dueA[i])).toBeLessThanOrEqual(2000);
    const dueB = [10, 2, 0].map((m) => b.start - m * MIN);
    expect(seen.filter((s) => s.key === b.key && s.offset >= 0).map((s) => s.at)).toEqual(dueB);
  });
});
