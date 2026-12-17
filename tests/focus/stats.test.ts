import { describe, expect, it } from "vitest";
import { addRecord, buildStats, cleanTaskName, countsAsSession, dayKey, emptyLog, FOCUS_KEEP_DAYS, MIN_SESSION_MS, pruneLog, sanitizeLog } from "../../src/core/focus-stats";

const MIN = 60_000;
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0).getTime();
const NOW = at(2026, 6, 10, 15, 0);

describe("dayKey / cleanTaskName", () => {
  it("khóa ngày theo giờ địa phương, đệm số 0", () => {
    expect(dayKey(at(2026, 1, 5, 0, 0))).toBe("2026-01-05");
    expect(dayKey(at(2026, 12, 31, 23, 59))).toBe("2026-12-31");
  });
  it("tên việc: bỏ ký tự điều khiển, gộp khoảng trắng, cắt 80, không phải chuỗi → rỗng", () => {
    expect(cleanTaskName("  Viết \n\t báo   cáo ")).toBe("Viết báo cáo");
    expect(cleanTaskName("x".repeat(200))).toHaveLength(80);
    expect(cleanTaskName(5)).toBe("");
  });
});

describe("addRecord", () => {
  it("cộng thời gian và tên việc vào đúng ngày; phiên được đếm", () => {
    let l = addRecord(emptyLog(), { task: "Báo cáo", startedAt: at(2026, 6, 10, 9), ms: 25 * MIN, counted: true }, NOW);
    l = addRecord(l, { task: "Báo cáo", startedAt: at(2026, 6, 10, 10), ms: 10 * MIN, counted: true }, NOW);
    l = addRecord(l, { task: "Email", startedAt: at(2026, 6, 10, 11), ms: 5 * MIN, counted: false }, NOW);
    expect(l.days["2026-06-10"]).toEqual({ ms: 40 * MIN, sessions: 2, tasks: { "Báo cáo": 35 * MIN, Email: 5 * MIN } });
  });
  it("không sửa log cũ (bất biến)", () => {
    const l0 = emptyLog();
    addRecord(l0, { task: "a", startedAt: at(2026, 6, 10, 9), ms: MIN, counted: true }, NOW);
    expect(l0.days).toEqual({});
  });
  it("phiên vắt qua nửa đêm được chia theo ngày, phiên đếm ở ngày kết thúc", () => {
    const l = addRecord(emptyLog(), { task: "Khuya", startedAt: at(2026, 6, 9, 23, 50), ms: 25 * MIN, counted: true }, NOW);
    expect(l.days["2026-06-09"]!.ms).toBe(10 * MIN);
    expect(l.days["2026-06-10"]!.ms).toBe(15 * MIN);
    expect(l.days["2026-06-09"]!.sessions).toBe(0);
    expect(l.days["2026-06-10"]!.sessions).toBe(1);
  });
  it("bỏ qua dữ liệu rác: NaN, âm, dưới 1 giây", () => {
    for (const ms of [NaN, -5, 0, 500, Infinity]) expect(addRecord(emptyLog(), { task: "a", startedAt: NOW, ms, counted: true }, NOW).days).toEqual({});
    expect(addRecord(emptyLog(), { task: "a", startedAt: NaN, ms: MIN, counted: true }, NOW).days).toEqual({});
  });
  it("tên việc nguy hiểm (__proto__) không làm bẩn prototype", () => {
    const l = addRecord(emptyLog(), { task: "__proto__", startedAt: at(2026, 6, 10, 9), ms: MIN, counted: true }, NOW);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(l.days["2026-06-10"]!.tasks)).toEqual([]);
    expect(l.days["2026-06-10"]!.ms).toBe(MIN);
  });
  it("giới hạn số việc mỗi ngày (50) nhưng vẫn cộng vào tổng ngày", () => {
    let l = emptyLog();
    for (let i = 0; i < 60; i++) l = addRecord(l, { task: `v${i}`, startedAt: at(2026, 6, 10, 1) + i * MIN, ms: MIN, counted: false }, NOW);
    const e = l.days["2026-06-10"]!;
    expect(Object.keys(e.tasks)).toHaveLength(50);
    expect(e.ms).toBe(60 * MIN);
  });
});

describe("countsAsSession", () => {
  it("hoàn thành luôn đếm; hủy chỉ đếm khi đủ MIN_SESSION_MS", () => {
    expect(countsAsSession(true, 1000)).toBe(true);
    expect(countsAsSession(false, MIN_SESSION_MS - 1)).toBe(false);
    expect(countsAsSession(false, MIN_SESSION_MS)).toBe(true);
  });
});

describe("dọn dữ liệu cũ", () => {
  it("ghi mới dọn ngày cũ hơn 90 ngày, giữ ngày đúng biên", () => {
    const old = new Date(NOW); old.setDate(old.getDate() - (FOCUS_KEEP_DAYS + 1));
    const edge = new Date(NOW); edge.setDate(edge.getDate() - FOCUS_KEEP_DAYS);
    let l = emptyLog();
    l = { v: 1, days: { [dayKey(old.getTime())]: { ms: MIN, sessions: 1, tasks: {} }, [dayKey(edge.getTime())]: { ms: MIN, sessions: 1, tasks: {} } } };
    l = addRecord(l, { task: "a", startedAt: NOW - MIN, ms: MIN, counted: true }, NOW);
    expect(Object.keys(l.days)).toContain(dayKey(edge.getTime()));
    expect(Object.keys(l.days)).not.toContain(dayKey(old.getTime()));
  });
  it("pruneLog trả chính log khi không có gì để dọn", () => {
    const l = addRecord(emptyLog(), { task: "a", startedAt: NOW - MIN, ms: MIN, counted: true }, NOW);
    expect(pruneLog(l, NOW)).toBe(l);
  });
});

describe("buildStats", () => {
  const log = () => {
    let l = emptyLog();
    const add = (dBack: number, task: string, min: number, counted = true) => {
      const d = new Date(NOW); d.setDate(d.getDate() - dBack); d.setHours(9, 0, 0, 0);
      l = addRecord(l, { task, startedAt: d.getTime(), ms: min * MIN, counted }, NOW);
    };
    add(0, "A", 30); add(0, "B", 20); add(1, "A", 60); add(6, "C", 15); add(7, "Z", 99); add(30, "Y", 50);
    return l;
  };
  it("hôm nay, số phiên, tuần cuốn chiếu 7 ngày, last7 cũ → mới", () => {
    const s = buildStats(log(), NOW);
    expect(s.todayMs).toBe(50 * MIN);
    expect(s.sessionsToday).toBe(2);
    expect(s.last7).toHaveLength(7);
    expect(s.last7[6]).toBe(50 * MIN);
    expect(s.last7[5]).toBe(60 * MIN);
    expect(s.last7[0]).toBe(15 * MIN);
    expect(s.weekMs).toBe(125 * MIN); // ngày thứ 8 (99) và ngày -30 không tính
  });
  it("byTask: chỉ 7 ngày, giảm dần theo thời gian", () => {
    const s = buildStats(log(), NOW);
    expect(s.byTask).toEqual([{ task: "A", ms: 90 * MIN }, { task: "B", ms: 20 * MIN }, { task: "C", ms: 15 * MIN }]);
  });
  it("days chứa mọi ngày còn giữ (ms)", () => {
    const s = buildStats(log(), NOW);
    expect(Object.keys(s.days)).toHaveLength(5);
    expect(s.days[dayKey(NOW)]).toBe(50 * MIN);
  });
  it("log rỗng → toàn số 0", () => {
    const s = buildStats(emptyLog(), NOW);
    expect(s).toMatchObject({ sessionsToday: 0, todayMs: 0, weekMs: 0, byTask: [], last7: [0, 0, 0, 0, 0, 0, 0] });
  });
});

describe("sanitizeLog", () => {
  it("dữ liệu hỏng/độc hại → log hợp lệ", () => {
    expect(sanitizeLog(null, NOW)).toEqual(emptyLog());
    expect(sanitizeLog({ v: 2 }, NOW)).toEqual(emptyLog());
    expect(sanitizeLog({ v: 1, days: [] }, NOW).days).toEqual({});
    const l = sanitizeLog(JSON.parse('{"v":1,"days":{"2026-06-10":{"ms":-5,"sessions":"x","tasks":{"a":"b","__proto__":5,"ok":100}},"2026-13-40":{"ms":5},"bad":{}}}'), NOW);
    expect(Object.keys(l.days)).toEqual(["2026-06-10"]);
    expect(l.days["2026-06-10"]).toEqual({ ms: 0, sessions: 0, tasks: { ok: 100 } });
  });
  it("kẹp giá trị khổng lồ về tối đa 24 giờ/ngày", () => {
    const l = sanitizeLog({ v: 1, days: { "2026-06-10": { ms: 1e15, sessions: 1e9, tasks: { a: 1e15 } } } }, NOW);
    expect(l.days["2026-06-10"]).toEqual({ ms: 86_400_000, sessions: 1000, tasks: { a: 86_400_000 } });
  });
});
