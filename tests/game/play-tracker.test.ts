import { describe, expect, it } from "vitest";
import { createPlayTracker, gameDigestText, localDayKey, splitByLocalDay, MAX_HISTORY, MERGE_GAP_MS, MIN_SESSION_MS, type PlayEvent, type PlayTracker } from "../../src/core/ent-game";

// Mọi mốc dựng bằng giờ ĐỊA PHƯƠNG nên test đúng ở mọi múi giờ.
const at = (h: number, m = 0, s = 0, day = 17): number => new Date(2026, 11, day, h, m, s).getTime();
const MIN = 60_000;

/** Giả lập thăm dò mỗi `step` ms: ở trong game từ `from` tới `to` (gồm cả hai đầu). */
function inGameFor(t: PlayTracker, from: number, to: number, exe = "eldenring", name = "Elden Ring", step = 5000): PlayEvent[] {
  const ev: PlayEvent[] = [];
  for (let x = from; x <= to; x += step) ev.push(...t.update(x, true, exe, name));
  return ev;
}
function outFor(t: PlayTracker, from: number, to: number, step = 5000): PlayEvent[] {
  const ev: PlayEvent[] = [];
  for (let x = from; x <= to; x += step) ev.push(...t.update(x, false));
  return ev;
}

describe("play tracker: vào/ra game", () => {
  it("phát enter khi vào, exit khi thoát (sau thời gian ghép), todayMs cộng đúng", () => {
    const t = createPlayTracker();
    const e1 = inGameFor(t, at(20), at(21));
    expect(e1.map((e) => e.type)).toEqual(["enter"]);
    expect(t.current()).toMatchObject({ exe: "eldenring", name: "Elden Ring", from: at(20) });
    expect(t.todayMs(at(21))).toBe(60 * MIN);

    // vừa thoát: chưa chốt (còn trong thời gian ghép)
    expect(outFor(t, at(21, 0, 5), at(21, 0, 15))).toEqual([]);
    expect(t.current()).toBeUndefined();
    const e2 = outFor(t, at(21, 0, 20), at(21, 0, 40));
    expect(e2).toHaveLength(1);
    expect(e2[0]).toMatchObject({ type: "exit", durationMs: 60 * MIN, record: { exe: "eldenring", from: at(20), to: at(21) } });
    expect(t.history()).toHaveLength(1);
    expect(t.todayMs(at(22))).toBe(60 * MIN);
    expect(t.sessionsToday(at(22))).toBe(1);
  });

  it("chuẩn hóa exe: bỏ .exe, chữ thường; tên rỗng dùng exe", () => {
    const t = createPlayTracker();
    t.update(at(20), true, "EldenRing.EXE", "");
    expect(t.current()).toMatchObject({ exe: "eldenring", name: "eldenring" });
  });

  it("thiếu exe khi inGame: giữ nguyên, không mở phiên", () => {
    const t = createPlayTracker();
    expect(t.update(at(20), true)).toEqual([]);
    expect(t.current()).toBeUndefined();
  });

  it("bỏ phiên ngắn hơn 30 s (không vào lịch sử, không cộng giờ)", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20, 0, 20));
    const ev = outFor(t, at(20, 0, 25), at(20, 1, 0));
    expect(ev.map((e) => e.type)).toEqual(["discard"]);
    expect(t.history()).toEqual([]);
    expect(t.todayMs(at(20, 2))).toBe(0);
  });

  it("đúng ngưỡng 30 s thì giữ", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20) + MIN_SESSION_MS);
    const ev = outFor(t, at(20, 1, 0), at(20, 2, 0));
    expect(ev.map((e) => e.type)).toEqual(["exit"]);
  });

  it("ghép phiên: thoát ≤ 20 s rồi vào lại cùng exe thành MỘT phiên", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20, 10));
    outFor(t, at(20, 10, 5), at(20, 10, 15)); // Alt+Tab 15 s
    const ev = inGameFor(t, at(20, 10, 20), at(20, 30));
    expect(ev.map((e) => e.type)).toEqual(["resume"]);
    expect(t.current()?.from).toBe(at(20)); // vẫn là phiên gốc
    const out = outFor(t, at(20, 30, 5), at(20, 31));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: "exit", record: { from: at(20), to: at(20, 30) } });
    expect(t.history()).toHaveLength(1);
  });

  it("không ghép khi quá 20 s", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20, 10));
    outFor(t, at(20, 10, 5), at(20, 10, 5) + MERGE_GAP_MS + 10_000);
    expect(t.history()).toHaveLength(1);
    const ev = inGameFor(t, at(20, 11), at(20, 20));
    expect(ev.map((e) => e.type)).toEqual(["enter"]);
  });

  it("vào game KHÁC trong thời gian chờ: không ghép, chốt phiên cũ", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20, 10), "a", "A");
    outFor(t, at(20, 10, 5), at(20, 10, 10));
    const ev = inGameFor(t, at(20, 10, 15), at(20, 10, 20), "b", "B");
    expect(ev.map((e) => e.type)).toEqual(["exit", "enter"]);
    expect(t.history()[0]).toMatchObject({ exe: "a" });
    expect(t.current()).toMatchObject({ exe: "b" });
  });

  it("đổi game thẳng (không qua trạng thái không-game) chốt phiên cũ rồi mở phiên mới", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(20, 10), "a", "A");
    const ev = inGameFor(t, at(20, 10, 5), at(20, 12), "b", "B");
    expect(ev.map((e) => e.type)).toEqual(["exit", "enter"]);
    expect(t.todayMs(at(20, 12))).toBe(10 * MIN + (2 * MIN - 5000)); // khoảng 5 s giữa hai game không tính
  });
});

describe("play tracker: ngày địa phương", () => {
  it("phiên qua nửa đêm: todayMs chỉ tính phần của ngày hiện tại, chốt xong tách theo ngày", () => {
    const t = createPlayTracker();
    inGameFor(t, at(23, 50), at(23, 59, 55));
    expect(t.todayMs(at(23, 59, 55))).toBe(9 * MIN + 55_000);
    inGameFor(t, at(23, 59, 55) + 5000, at(0, 10, 0, 18));
    expect(t.todayMs(at(0, 5, 0, 18))).toBe(5 * MIN); // chỉ phần sau 00:00
    outFor(t, at(0, 10, 5, 18), at(0, 11, 0, 18));
    expect(t.todayMs(at(0, 30, 0, 18))).toBe(10 * MIN);
    expect(t.todayMs(at(23, 0, 0, 17))).toBe(10 * MIN);
    const snap = t.snapshot();
    expect(snap.days[localDayKey(at(12, 0, 0, 17))]).toBe(10 * MIN);
    expect(snap.days[localDayKey(at(12, 0, 0, 18))]).toBe(10 * MIN);
  });

  it("splitByLocalDay tách nhiều ngày", () => {
    const r = splitByLocalDay(at(22, 0, 0, 17), at(2, 0, 0, 19));
    expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(28 * 60 * MIN);
    expect(Object.keys(r)).toHaveLength(3);
  });

  it("todayMs của ngày mới không dính giờ ngày cũ", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(21));
    outFor(t, at(21, 0, 5), at(21, 1));
    expect(t.todayMs(at(9, 0, 0, 18))).toBe(0);
  });
});

describe("play tracker: lịch sử và tuần tự hóa", () => {
  it("giữ tối đa 30 phiên, trả mới → cũ", () => {
    const t = createPlayTracker();
    let x = at(0);
    for (let i = 0; i < 35; i++) {
      inGameFor(t, x, x + 2 * MIN, `g${i}`, `G${i}`, 10_000);
      outFor(t, x + 2 * MIN + 10_000, x + 3 * MIN, 10_000);
      x += 10 * MIN;
    }
    const h = t.history();
    expect(h).toHaveLength(MAX_HISTORY);
    expect(h[0]!.exe).toBe("g34");
    expect(h[h.length - 1]!.exe).toBe("g5");
  });

  it("snapshot đi qua JSON rồi khôi phục giữa phiên: chơi tiếp không mất giờ", () => {
    const a = createPlayTracker();
    inGameFor(a, at(20), at(20, 30));
    const restored = createPlayTracker(JSON.parse(JSON.stringify(a.snapshot())));
    expect(restored.current()).toMatchObject({ exe: "eldenring", from: at(20) });
    expect(inGameFor(restored, at(20, 30, 5), at(21))).toEqual([]);
    expect(restored.todayMs(at(21))).toBe(60 * MIN);
  });

  it("khôi phục phiên mở nhưng game đã tắt: chốt `to` đúng lần cuối thấy trong game", () => {
    const a = createPlayTracker();
    inGameFor(a, at(20), at(20, 30));
    const restored = createPlayTracker(JSON.parse(JSON.stringify(a.snapshot())));
    // ứng dụng bật lại 3 giờ sau, game không còn chạy
    const ev = restored.update(at(23, 30), false);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: "exit", durationMs: 30 * MIN, record: { to: at(20, 30) } });
  });

  it("snapshot có lịch sử và ngày: khôi phục nguyên vẹn", () => {
    const a = createPlayTracker();
    inGameFor(a, at(20), at(21));
    outFor(a, at(21, 0, 5), at(21, 1));
    const b = createPlayTracker(JSON.parse(JSON.stringify(a.snapshot())));
    expect(b.history()).toEqual(a.history());
    expect(b.todayMs(at(22))).toBe(60 * MIN);
    expect(b.snapshot()).toEqual(a.snapshot());
  });

  it("dữ liệu rác không làm sập, bỏ bản ghi hỏng", () => {
    for (const bad of [null, 5, "x", [], { history: "x" }, { history: [null, { exe: 1 }, { exe: "a", from: "x" }, { exe: "ok", from: 1, to: 2 }], days: { bad: 5, "2026-01-01": -3, "2026-01-02": 7 }, current: { exe: "" } }]) {
      const t = createPlayTracker(bad);
      expect(Array.isArray(t.history())).toBe(true);
      expect(t.current()).toBeUndefined();
    }
    const t = createPlayTracker({ history: [{ exe: "ok", from: 1, to: 2 }], days: { "2026-01-02": 7, bad: 3 } });
    expect(t.history()).toHaveLength(1);
    expect(Object.keys(t.snapshot().days)).toEqual(["2026-01-02"]);
  });

  it("clearHistory xóa lịch sử và tổng theo ngày nhưng không đụng phiên đang chạy", () => {
    const t = createPlayTracker();
    inGameFor(t, at(20), at(21));
    outFor(t, at(21, 0, 5), at(21, 1));
    inGameFor(t, at(21, 5), at(21, 6), "b", "B");
    t.clearHistory();
    expect(t.history()).toEqual([]);
    expect(t.current()).toMatchObject({ exe: "b" });
    expect(t.todayMs(at(21, 6))).toBe(MIN);
  });
});

describe("gameDigestText", () => {
  it("chỉ trả cấu trúc, không chuỗi", () => {
    const d = gameDigestText({ exe: "x", name: "Game X", from: 1000, to: 1000 + 5400_000 }, { todayMs: 7200_000, sessionsToday: 2 });
    expect(d).toEqual({ durationMs: 5400_000, name: "Game X", todayMs: 7200_000, sessionsToday: 2 });
    for (const v of Object.values(d)) expect(typeof v === "number" || v === "Game X").toBe(true);
  });
  it("todayMs không bao giờ nhỏ hơn phiên; tên rỗng dùng exe; bản ghi chưa đóng = 0", () => {
    expect(gameDigestText({ exe: "x", name: "", from: 0, to: 100 }, { todayMs: 10 })).toEqual({ durationMs: 100, name: "x", todayMs: 100, sessionsToday: 0 });
    expect(gameDigestText({ exe: "x", name: "X", from: 50 }, { todayMs: 0 }).durationMs).toBe(0);
  });
});
