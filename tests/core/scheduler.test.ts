import { describe, expect, it } from "vitest";
import { FakeClock, Scheduler, type SchedulerOptions, type TaskContext } from "../../src/core/scheduler";

const T0 = 1_000_000;
const flush = () => new Promise<void>((r) => setImmediate(r));
const mk = (opts: SchedulerOptions = {}) => {
  const clock = new FakeClock(T0);
  const sched = new Scheduler(clock, { random: () => 0.5, ...opts });
  return { clock, sched };
};
/** Ghi lại thời điểm (so với T0) mỗi lần tác vụ chạy. */
const recorder = (clock: FakeClock) => {
  const times: number[] = [];
  const ctxs: TaskContext[] = [];
  return { times, ctxs, fn: (c: TaskContext) => { times.push(clock.now() - T0); ctxs.push(c); } };
};
const deferred = () => { let resolve!: () => void, reject!: (e: unknown) => void; const promise = new Promise<void>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

describe("FakeClock", () => {
  it("advance chạy bộ hẹn theo thứ tự, now đúng lúc chạy; jump đổi giờ hệ thống mà không chạy bộ hẹn", () => {
    const c = new FakeClock(100);
    const log: string[] = [];
    c.setTimeout(() => log.push(`b@${c.now()}`), 20);
    c.setTimeout(() => log.push(`a@${c.now()}`), 10);
    const h = c.setTimeout(() => log.push("x"), 15); c.clearTimeout(h);
    c.advance(30);
    expect(log).toEqual(["a@110", "b@120"]);
    expect(c.now()).toBe(130);
    c.setTimeout(() => log.push("late"), 5);
    c.jump(-1000);
    expect(c.now()).toBe(-870); expect(log).toHaveLength(2); expect(c.pending).toBe(1);
    c.advance(5); expect(log).toContain("late");
  });
});

describe("Scheduler: every cơ bản", () => {
  it("chạy đúng chu kỳ, hủy thì dừng và không còn bộ hẹn", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(3500);
    expect(r.times).toEqual([1000, 2000, 3000]);
    expect(sched.cancel("a")).toBe(true);
    expect(sched.cancel("a")).toBe(false);
    expect(clock.pending).toBe(0);
    clock.advance(10_000);
    expect(r.times).toHaveLength(3);
  });
  it("initialDelayMs = 0 chạy ngay ở lượt kế (không chạy đồng bộ trong every)", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000, initialDelayMs: 0 });
    expect(r.times).toEqual([]);
    clock.advance(0);
    expect(r.times).toEqual([0]);
    clock.advance(1000); expect(r.times).toEqual([0, 1000]);
  });
  it("đăng ký lại cùng id thì thay thế tác vụ cũ", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock);
    sched.every("x", a.fn, { intervalMs: 1000 });
    clock.advance(1500);
    sched.every("x", b.fn, { intervalMs: 1000 });
    clock.advance(3000);
    expect(a.times).toEqual([1000]);
    expect(b.times).toEqual([2500, 3500, 4500]);
  });
  it("tham số sai bị từ chối", () => {
    const { sched } = mk();
    expect(() => sched.every("a", () => {}, { intervalMs: 0 })).toThrow(RangeError);
    expect(() => sched.every("a", () => {}, { intervalMs: Number.NaN })).toThrow(RangeError);
  });
  it("jitter dùng random được tiêm vào (xác định)", () => {
    const { clock, sched } = mk({ random: () => 1 });
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000, jitter: 0.2 });
    clock.advance(2500);
    expect(r.times).toEqual([1000, 2200]);
  });
  it("runNow chạy sớm một lần rồi tính lại chu kỳ từ lúc đó", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(400);
    expect(sched.runNow("a")).toBe(true);
    clock.advance(0);
    expect(r.times).toEqual([400]);
    clock.advance(1100); expect(r.times).toEqual([400, 1400]);
    expect(sched.runNow("khong-co")).toBe(false);
  });
});

describe("Scheduler: gộp nhịp (coalescing)", () => {
  it("hai tác vụ lệch ≤ 250 ms chỉ tốn MỘT lần đánh thức", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 1000, initialDelayMs: 1200 });
    clock.advance(1000);
    expect(a.times).toEqual([1000]); expect(b.times).toEqual([1000]);
    expect(sched.stats().wakeups).toBe(1);
    clock.advance(1000);
    expect(sched.stats().wakeups).toBe(2);
    expect(a.times).toEqual([1000, 2000]); expect(b.times).toEqual([1000, 2000]);
  });
  it("lệch > 250 ms thì tách thành hai lần đánh thức", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 1000, initialDelayMs: 1500 });
    clock.advance(1500);
    expect(a.times).toEqual([1000]); expect(b.times).toEqual([1500]);
    expect(sched.stats().wakeups).toBe(2);
  });
  it("coalesce:false: tác vụ nhịp ngắn không bị kéo sớm theo nhịp của tác vụ khác", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), fast = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("fast", fast.fn, { intervalMs: 120, coalesce: false });
    clock.advance(1000);
    expect(fast.times).toEqual([120, 240, 360, 480, 600, 720, 840, 960]);
    // a (cho phép gộp) được ké nhịp 840 của fast, nhưng fast thì không bao giờ bị kéo sớm.
    expect(a.times).toEqual([840]);
  });
  it("coalesceMs = 0 tắt gộp", () => {
    const { clock, sched } = mk({ coalesceMs: 0 });
    sched.every("a", () => {}, { intervalMs: 1000 });
    sched.every("b", () => {}, { intervalMs: 1000, initialDelayMs: 1100 });
    clock.advance(1100);
    expect(sched.stats().wakeups).toBe(2);
  });
  it("minIntervalMs chặn việc kéo sớm của gộp nhịp", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 1000, initialDelayMs: 1200, minIntervalMs: 1100 });
    clock.advance(2300);
    expect(a.times).toEqual([1000, 2000]);
    // b chạy lần đầu lúc 1000 (gộp); lần sau đến hạn 2200 nhưng lúc 2000 mới cách 1000 < 1100 nên đợi tới 2200.
    expect(b.times).toEqual([1000, 2200]);
  });
  it("nhiều tác vụ cùng nhịp: số lần đánh thức ≈ số nhịp, không nhân theo số tác vụ", () => {
    const { clock, sched } = mk();
    for (let i = 0; i < 10; i++) sched.every(`t${i}`, () => {}, { intervalMs: 1000, initialDelayMs: 1000 + i * 20 });
    clock.advance(10_000);
    const st = sched.stats();
    expect(st.wakeups).toBe(10);
    for (let i = 0; i < 10; i++) expect(st.tasks[`t${i}`]!.runs).toBe(10);
  });
});

describe("Scheduler: eco ×3, paused, ngữ cảnh", () => {
  it("eco nhân chu kỳ theo hệ số, về normal thì co lại", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(3000); expect(r.times).toEqual([1000, 2000, 3000]);
    sched.setMode("eco");
    clock.advance(2999); expect(r.times).toHaveLength(3);
    clock.advance(1); expect(r.times).toEqual([1000, 2000, 3000, 6000]);
    clock.advance(3000); expect(r.times.at(-1)).toBe(9000);
    clock.advance(500); // 9500
    sched.setMode("normal");
    clock.advance(600); expect(r.times.at(-1)).toBe(10_000);
  });
  it("ecoFactor riêng cho từng tác vụ (1 = không giãn) và hệ số toàn cục cấu hình được", () => {
    const { clock, sched } = mk({ ecoFactor: 5 });
    const a = recorder(clock), b = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 1000, ecoFactor: 1 });
    sched.setMode("eco");
    clock.advance(5000);
    expect(b.times).toHaveLength(5);
    // a chưa chạy lần nào: lượt đầu giữ nguyên (initialDelay), các lượt sau mới ×5
    expect(a.times).toEqual([1000]);
    clock.advance(999); expect(a.times).toHaveLength(1);
    clock.advance(1); expect(a.times).toEqual([1000, 6000]);
  });
  it("paused: không còn bộ hẹn nào, không chạy, không đánh thức; hết paused thì chạy lại, không dồn", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(1000);
    sched.setMode("paused");
    expect(clock.pending).toBe(0);
    const w = sched.stats().wakeups;
    clock.advance(3_600_000);
    expect(r.times).toEqual([1000]); expect(sched.stats().wakeups).toBe(w);
    sched.setMode("normal");
    clock.advance(1);
    expect(r.times).toHaveLength(2); // bù đúng MỘT lần
    clock.advance(998); expect(r.times).toHaveLength(2);
    clock.advance(1); expect(r.times).toHaveLength(3);
  });
  it("runWhen 'visible' / 'expanded' / 'ac-power': chỉ chạy khi đủ điều kiện, đủ điều kiện thì chạy bù ngay", () => {
    const { clock, sched } = mk();
    const v = recorder(clock), e = recorder(clock), p = recorder(clock), al = recorder(clock);
    sched.every("v", v.fn, { intervalMs: 1000, runWhen: "visible" });
    sched.every("e", e.fn, { intervalMs: 1000, runWhen: "expanded" });
    sched.every("p", p.fn, { intervalMs: 1000, runWhen: "ac-power" });
    sched.every("al", al.fn, { intervalMs: 1000 });
    sched.setContext({ visible: false, expanded: false, onBattery: true });
    clock.advance(5000);
    expect(v.times).toEqual([]); expect(e.times).toEqual([]); expect(p.times).toEqual([]); expect(al.times).toHaveLength(5);
    sched.setContext({ visible: true });
    clock.advance(1); expect(v.times).toHaveLength(1);
    expect(e.times).toEqual([]); expect(p.times).toEqual([]);
    sched.setContext({ expanded: true });
    clock.advance(1); expect(e.times).toHaveLength(1);
    sched.setContext({ onBattery: false });
    clock.advance(1); expect(p.times).toHaveLength(1);
    clock.advance(1000);
    expect(v.times).toHaveLength(2); expect(e.times).toHaveLength(2); expect(p.times).toHaveLength(2);
    sched.setContext({ visible: false, expanded: false });
    clock.advance(10_000);
    expect(v.times).toHaveLength(2); expect(e.times).toHaveLength(2); expect(p.times.length).toBeGreaterThan(2);
  });
  it("mọi tác vụ đều không đủ điều kiện thì không có bộ hẹn", () => {
    const { clock, sched } = mk();
    sched.every("v", () => {}, { intervalMs: 1000, runWhen: "visible" });
    sched.setContext({ visible: false });
    expect(clock.pending).toBe(0);
  });
});

describe("Scheduler: onResume (sau khi máy dậy)", () => {
  it("chạy bù đúng MỘT lần tác vụ đáng bù (đánh dấu catchUp), tác vụ catchUp:false đặt lại pha, once quá hạn chạy bù", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock), c = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 1000, catchUp: false });
    sched.once("c", c.fn, { delayMs: 5000 });
    clock.advance(2500);
    sched.setMode("paused");
    clock.advance(3_600_000); // ngủ 1 giờ
    sched.setMode("normal");
    sched.onResume();
    clock.advance(10);
    expect(a.times).toHaveLength(3);
    const last = a.ctxs.at(-1)!;
    expect(last.catchUp).toBe(true);
    expect(last.missedMs).toBeGreaterThan(3_000_000);
    expect(a.ctxs.slice(0, 2).every((x) => !x.catchUp)).toBe(true);
    expect(b.times).toHaveLength(2);
    expect(c.times).toHaveLength(1); expect(c.ctxs[0]!.catchUp).toBe(true);
    // tác vụ tiếp theo là chạy thường
    clock.advance(1000);
    expect(a.times).toHaveLength(4); expect(a.ctxs.at(-1)!.catchUp).toBe(false);
    expect(b.times).toHaveLength(3);
    clock.advance(20_000); expect(c.times).toHaveLength(1);
  });
  it("tác vụ chưa tới hạn khi dậy thì giữ nguyên lịch, không chạy bù", () => {
    const { clock, sched } = mk();
    const a = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 10_000 });
    clock.advance(500);
    sched.setMode("paused"); clock.advance(1000); sched.setMode("normal"); sched.onResume();
    clock.advance(100); expect(a.times).toEqual([]);
    clock.advance(8400); expect(a.times).toEqual([10_000]);
  });
  it("delayMs làm chậm lượt chạy bù (chờ mạng sẵn sàng)", () => {
    const { clock, sched } = mk();
    const a = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    clock.advance(1000);
    sched.setMode("paused"); clock.advance(100_000); sched.setMode("normal"); sched.onResume({ delayMs: 3000 });
    clock.advance(2999); expect(a.times).toHaveLength(1);
    clock.advance(1); expect(a.times).toHaveLength(2); expect(a.ctxs[1]!.catchUp).toBe(true);
  });
});

describe("Scheduler: onTimeChange (đồng hồ hệ thống đổi)", () => {
  it("lùi 1 giờ: lịch được tính lại theo giờ mới, không đứng 1 giờ", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(2000);
    clock.jump(-3_600_000);
    sched.onTimeChange();
    const before = r.times.length;
    clock.advance(1000);
    expect(r.times.length).toBe(before + 1);
    clock.advance(1000);
    expect(r.times.length).toBe(before + 2);
  });
  it("lùi giờ mà không được báo: lần đánh thức kế tiếp tự phát hiện và sửa lịch", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 1000 });
    clock.advance(2000);
    clock.jump(-3_600_000);
    clock.advance(4000);
    expect(r.times.length).toBeGreaterThanOrEqual(3);
  });
  it("tiến 1 giờ: mỗi tác vụ chạy đúng MỘT lần (không dồn), rồi trở lại nhịp thường", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000 });
    sched.every("b", b.fn, { intervalMs: 30_000 });
    clock.advance(2000);
    clock.jump(3_600_000);
    sched.onTimeChange();
    clock.advance(10);
    expect(a.times).toHaveLength(3); expect(b.times).toHaveLength(1);
    expect(a.ctxs.at(-1)!.catchUp).toBe(false);
    clock.advance(990); expect(a.times).toHaveLength(4);
    clock.advance(1000); expect(a.times).toHaveLength(5);
  });
  it("tiến nhỏ không làm tác vụ chưa tới hạn chạy sớm", () => {
    const { clock, sched } = mk();
    const a = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 60_000 });
    clock.advance(1000); clock.jump(5000); sched.onTimeChange();
    clock.advance(100); expect(a.times).toEqual([]);
  });
  it("once theo delay lùi giờ: vẫn chạy trong khoảng delay; once theo mốc tuyệt đối `at`: theo giờ thực", () => {
    const { clock, sched } = mk();
    const d = recorder(clock), at = recorder(clock);
    sched.once("d", d.fn, { delayMs: 5000 });
    sched.once("at", at.fn, { at: T0 + 10_000 });
    clock.advance(1000);
    clock.jump(-3_600_000); sched.onTimeChange();
    clock.advance(5000);
    expect(d.times).toHaveLength(1);
    expect(at.times).toHaveLength(0); // mốc tuyệt đối còn 1 giờ + 9 giây theo giờ thực mới
    clock.jump(3_600_000); sched.onTimeChange();
    clock.advance(10_000);
    expect(at.times).toHaveLength(1);
  });
});

describe("Scheduler: lỗi, backoff, không chạy chồng, hủy khi đang chạy", () => {
  it("tác vụ ném lỗi không ảnh hưởng tác vụ khác và không dừng lịch của chính nó; lỗi liên tiếp thì lùi dần, thành công thì reset", () => {
    const errors: string[] = [];
    const { clock, sched } = mk({ onError: (id, e) => errors.push(`${id}:${(e as Error).message}`) });
    let fail = true;
    const a = recorder(clock), good = recorder(clock);
    sched.every("bad", (c) => { a.fn(c); if (fail) throw new Error("hong"); }, { intervalMs: 1000 });
    sched.every("good", good.fn, { intervalMs: 1000 });
    clock.advance(8000);
    expect(good.times).toHaveLength(8);
    expect(a.times).toEqual([1000, 2000, 4000, 8000]); // ×1, ×2, ×4, ×8
    fail = false;
    clock.advance(8000); // chạy lỗi lần 4 lúc 8000 → hẹn 16000
    expect(a.times).toEqual([1000, 2000, 4000, 8000, 16_000]);
    clock.advance(1000);
    expect(a.times.at(-1)).toBe(17_000); // thành công rồi → trở lại chu kỳ thường
    expect(errors).toEqual(["bad:hong", "bad:hong", "bad:hong", "bad:hong"]);
    const st = sched.stats().tasks.bad!;
    expect(st.errors).toBe(4); expect(st.runs).toBe(6); expect(st.consecutiveErrors).toBe(0);
  });
  it("backoff có trần maxBackoffFactor", () => {
    const { clock, sched } = mk({ maxBackoffFactor: 4 });
    const a = recorder(clock);
    sched.every("bad", (c) => { a.fn(c); throw new Error("x"); }, { intervalMs: 1000 });
    clock.advance(20_000);
    expect(a.times).toEqual([1000, 2000, 4000, 8000, 12_000, 16_000, 20_000]);
  });
  it("lỗi bất đồng bộ (reject) cũng được xử lý như vậy", async () => {
    const { clock, sched } = mk();
    const a = recorder(clock), good = recorder(clock);
    sched.every("bad", async (c) => { a.fn(c); throw new Error("reject"); }, { intervalMs: 1000 });
    sched.every("good", good.fn, { intervalMs: 1000 });
    clock.advance(1000); await flush();
    clock.advance(1000); await flush();
    clock.advance(2000); await flush();
    expect(good.times).toHaveLength(4);
    expect(a.times).toEqual([1000, 2000, 4000]);
    expect(sched.stats().tasks.bad!.errors).toBe(3);
  });
  it("tác vụ async đang chạy không bị chạy chồng (skip-if-running)", async () => {
    const { clock, sched } = mk();
    let active = 0, maxActive = 0, started = 0;
    const gates: Array<ReturnType<typeof deferred>> = [];
    sched.every("slow", () => {
      started++; active++; maxActive = Math.max(maxActive, active);
      const g = deferred(); gates.push(g);
      return g.promise.finally(() => { active--; });
    }, { intervalMs: 1000 });
    clock.advance(1000); expect(started).toBe(1);
    clock.advance(3000); // quá hạn 3 lần trong lúc chưa xong
    expect(started).toBe(1); expect(maxActive).toBe(1);
    expect(sched.stats().tasks.slow!.skipped).toBeGreaterThanOrEqual(1);
    gates[0]!.resolve(); await flush();
    clock.advance(1000);
    expect(started).toBe(2); expect(maxActive).toBe(1);
    gates[1]!.resolve(); await flush();
  });
  it("tác vụ tự hủy mình khi đang chạy (đồng bộ) thì không chạy nữa", () => {
    const { clock, sched } = mk();
    let n = 0;
    sched.every("self", () => { n++; sched.cancel("self"); }, { intervalMs: 1000 });
    clock.advance(10_000);
    expect(n).toBe(1); expect(clock.pending).toBe(0);
  });
  it("hủy khi tác vụ async đang chạy: signal bị abort, xong rồi không hẹn lại, không đụng tác vụ thay thế", async () => {
    const { clock, sched } = mk();
    const g = deferred();
    let sig: AbortSignal | undefined;
    sched.every("a", (c) => { sig = c.signal; return g.promise; }, { intervalMs: 1000 });
    clock.advance(1000);
    expect(sig!.aborted).toBe(false);
    sched.cancel("a");
    expect(sig!.aborted).toBe(true);
    const r = recorder(clock);
    sched.every("a", r.fn, { intervalMs: 5000 }); // thay thế bằng tác vụ mới cùng id
    g.resolve(); await flush();
    clock.advance(4999); expect(r.times).toEqual([]);
    clock.advance(1); expect(r.times).toHaveLength(1);
    expect(sched.stats().tasks.a!.runs).toBeGreaterThanOrEqual(1);
  });
  it("once bị thay thế khi đang chạy: lượt cũ xong không xóa nhầm tác vụ mới cùng id", async () => {
    const { clock, sched } = mk();
    const g = deferred();
    sched.once("o", () => g.promise, { delayMs: 100 });
    clock.advance(100);
    const r = recorder(clock);
    sched.once("o", r.fn, { delayMs: 500 });
    g.resolve(); await flush();
    expect(sched.has("o")).toBe(true);
    clock.advance(500); expect(r.times).toHaveLength(1);
  });
  it("cancel bởi tác vụ khác trong cùng một lần đánh thức: tác vụ bị hủy không chạy", () => {
    const { clock, sched } = mk();
    let bRuns = 0;
    sched.every("a", () => { sched.cancel("b"); }, { intervalMs: 1000 });
    sched.every("b", () => { bRuns++; }, { intervalMs: 1000, initialDelayMs: 1100 });
    clock.advance(5000);
    expect(bRuns).toBe(0);
  });
  it("cancelGroup hủy cả nhóm, giữ nhóm khác", () => {
    const { clock, sched } = mk();
    const a = recorder(clock), b = recorder(clock), c = recorder(clock);
    sched.every("a", a.fn, { intervalMs: 1000, group: "codex" });
    sched.every("b", b.fn, { intervalMs: 1000, group: "codex" });
    sched.every("c", c.fn, { intervalMs: 1000, group: "core" });
    expect(sched.cancelGroup("codex")).toBe(2);
    clock.advance(2000);
    expect(a.times).toEqual([]); expect(b.times).toEqual([]); expect(c.times).toHaveLength(2);
  });
});

describe("Scheduler: once", () => {
  it("chạy đúng một lần rồi tự gỡ; lỗi không gây chạy lại", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.once("o", (c) => { r.fn(c); throw new Error("x"); }, { delayMs: 300 });
    clock.advance(10_000);
    expect(r.times).toEqual([300]);
    expect(sched.has("o")).toBe(false); expect(clock.pending).toBe(0);
  });
  it("once chịu runWhen và bị hoãn khi paused", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.once("o", r.fn, { delayMs: 100, runWhen: "visible" });
    sched.setContext({ visible: false }); clock.advance(1000); expect(r.times).toEqual([]);
    sched.setContext({ visible: true }); clock.advance(1); expect(r.times).toHaveLength(1);
  });
});

describe("Scheduler: thống kê", () => {
  it("đếm số lần đánh thức, số lần chạy mỗi tác vụ, thời gian bận và busyMsPerMin", () => {
    const { clock, sched } = mk();
    sched.every("a", () => { clock.burn(30); }, { intervalMs: 1000 });
    sched.every("b", () => { clock.burn(10); }, { intervalMs: 2000 });
    clock.advance(60_000);
    const st = sched.stats();
    expect(st.tasks.a!.runs).toBeGreaterThanOrEqual(59);
    expect(st.tasks.b!.runs).toBeGreaterThanOrEqual(29);
    expect(st.tasks.a!.busyMs).toBe(st.tasks.a!.runs * 30);
    expect(st.busyMs).toBe(st.tasks.a!.busyMs + st.tasks.b!.busyMs);
    expect(st.wakeups).toBeGreaterThan(0);
    expect(st.wakeups).toBeLessThanOrEqual(st.tasks.a!.runs + st.tasks.b!.runs);
    expect(st.busyMsPerMin).toBeGreaterThan(0);
    expect(st.busyMsPerMin).toBeCloseTo(st.busyMs / (st.uptimeMs / 60_000), 5);
  });
  it("busy của tác vụ async tính từ lúc bắt đầu đến lúc xong; resetStats xóa số liệu", async () => {
    const { clock, sched } = mk();
    const g = deferred();
    sched.every("a", () => g.promise, { intervalMs: 1000 });
    clock.advance(1000); clock.burn(250); g.resolve(); await flush();
    expect(sched.stats().tasks.a!.busyMs).toBe(250);
    sched.resetStats();
    expect(sched.stats().wakeups).toBe(0); expect(sched.stats().tasks.a?.runs ?? 0).toBe(0);
  });
  it("ngủ dài (maxSleepMs) vẫn chạy đúng hạn và số lần thức tỉnh có trần", () => {
    const { clock, sched } = mk();
    const r = recorder(clock);
    sched.every("hourly", r.fn, { intervalMs: 3_600_000 });
    clock.advance(3_600_000);
    expect(r.times).toEqual([3_600_000]);
    expect(sched.stats().wakeups).toBeLessThanOrEqual(13);
  });
});
