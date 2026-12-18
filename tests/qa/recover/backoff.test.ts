// Lõi thuần khôi phục helper (M11 / 15.4): nextBackoff + createRecoveryTracker. Ví dụ cụ thể + thuộc tính (hạt giống cố định).
import { describe, expect, it } from "vitest";
import { createRecoveryTracker, nextBackoff, type RecoveryTracker } from "../../../src/core/recovery-backoff";
import { forAll, g, makeRng } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 1103);

describe("nextBackoff", () => {
  it("công thức mặc định 500·2^(n-1), trần 30 s", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => nextBackoff(n))).toEqual([500, 1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });
  it("tham số tùy chỉnh: base/factor/max", () => {
    expect([1, 2, 3, 4].map((n) => nextBackoff(n, { baseMs: 100, factor: 3, maxMs: 1000 }))).toEqual([100, 300, 900, 1000]);
  });
  it("bảng tường minh: dùng đúng giá trị, quá bảng lấy phần tử cuối", () => {
    const o = { delaysMs: [500, 1500, 4000] };
    expect([1, 2, 3, 4, 99].map((n) => nextBackoff(n, o))).toEqual([500, 1500, 4000, 4000, 4000]);
  });
  it("jitter chỉ GIẢM độ trễ (không vượt công thức), rand=0 → nguyên giá trị, rand→1 → (1-jitter)", () => {
    expect(nextBackoff(3, { jitter: 0.5, rand: () => 0 })).toBe(2000);
    expect(nextBackoff(3, { jitter: 0.5, rand: () => 0.999999 })).toBe(1000);
  });
  it("đầu vào xấu không bao giờ cho NaN/âm/vô hạn", () => {
    for (const a of [NaN, -5, 0, 0.4, Infinity, -Infinity, 1e300, Number.MAX_SAFE_INTEGER]) {
      const d = nextBackoff(a);
      expect(Number.isFinite(d) && d >= 0 && d <= 30000).toBe(true);
    }
    const bad = nextBackoff(5, { baseMs: NaN, factor: -3, maxMs: Infinity, jitter: 9, rand: () => NaN, delaysMs: [] });
    expect(Number.isFinite(bad) && bad >= 0).toBe(true);
    expect(nextBackoff(1000, { baseMs: 0 })).toBe(0);
    expect(nextBackoff(1000, { baseMs: 1, factor: 1e9, maxMs: 777 })).toBe(777);
  });

  it("[thuộc tính] không giảm theo số lần, không vượt trần, không âm — mọi tham số hợp lệ", async () => {
    const gen = g.record({ base: g.int(0, 5000), factor: g.int(1, 5), max: g.int(0, 120_000), n: g.int(1, 80) });
    await forAll(gen, ({ base, factor, max, n }) => {
      const o = { baseMs: base, factor, maxMs: max };
      const a = nextBackoff(n, o), b = nextBackoff(n + 1, o);
      return a >= 0 && b >= a && b <= max && Number.isInteger(a);
    }, { seed: SEED, name: "nextBackoff đơn điệu/trần" });
  });
  it("[thuộc tính] với jitter, kết quả luôn trong [d·(1-j), d] của bản không jitter", async () => {
    const gen = g.record({ n: g.int(1, 30), j: g.int(0, 100), r: g.int(0, 1000) });
    await forAll(gen, ({ n, j, r }) => {
      const full = nextBackoff(n);
      const v = nextBackoff(n, { jitter: j / 100, rand: () => r / 1000 });
      return v <= full && v >= Math.floor(full * (1 - j / 100)) - 1;
    }, { seed: SEED + 1, name: "jitter trong khoảng" });
  });
});

function clock(t0 = 1_000) { let t = t0; return { now: () => t, adv: (ms: number) => { t += ms; } }; }

describe("createRecoveryTracker", () => {
  it("chết → retry theo bảng, hết số lần → give-up và KHÓA (failed) tới start()", () => {
    const c = clock();
    const tr = createRecoveryTracker({ backoff: { delaysMs: [500, 1500, 4000] }, now: c.now });
    tr.start(); tr.launched(); tr.ready();
    expect(tr.info()).toMatchObject({ phase: "running", attempt: 0, maxAttempts: 3 });
    expect(tr.died("x")).toEqual({ action: "retry", attempt: 1, delayMs: 500 });
    expect(tr.info()).toMatchObject({ phase: "recovering", attempt: 1, retryInMs: 500, nextRetryAt: c.now() + 500, lastReason: "x" });
    c.adv(200);
    expect(tr.info().retryInMs).toBe(300);
    tr.launched(); expect(tr.info().phase).toBe("starting"); expect(tr.info().retryInMs).toBeUndefined();
    expect(tr.died()).toEqual({ action: "retry", attempt: 2, delayMs: 1500 });
    tr.launched();
    expect(tr.died()).toEqual({ action: "retry", attempt: 3, delayMs: 4000 });
    tr.launched();
    expect(tr.died()).toEqual({ action: "give-up", attempts: 3 });
    expect(tr.info()).toMatchObject({ phase: "failed", attempt: 4 });
    expect(tr.died()).toEqual({ action: "give-up", attempts: 4 }); // đã failed: không tự sống lại
    tr.ready(); tr.launched();
    expect(tr.info().phase).toBe("failed");
    tr.start();
    expect(tr.info()).toMatchObject({ phase: "starting", attempt: 0 });
  });
  it("sống đủ lâu (>healthyAfterMs từ lúc có dữ liệu) thì lần chết kế tiếp tính lại từ 1", () => {
    const c = clock();
    const tr = createRecoveryTracker({ backoff: { delaysMs: [500, 1500, 4000] }, healthyAfterMs: 60_000, now: c.now });
    tr.start(); tr.launched(); tr.ready();
    tr.died(); tr.launched(); tr.ready();
    c.adv(61_000);
    expect(tr.died()).toEqual({ action: "retry", attempt: 1, delayMs: 500 });
  });
  it("chết khi CHƯA có dữ liệu thì không được tính là 'khỏe' dù chạy lâu", () => {
    const c = clock();
    const tr = createRecoveryTracker({ backoff: { delaysMs: [500, 1500, 4000] }, now: c.now });
    tr.start(); tr.launched();
    c.adv(10 * 60_000);
    expect(tr.died()).toMatchObject({ attempt: 1 });
    tr.launched(); c.adv(10 * 60_000);
    expect(tr.died()).toMatchObject({ attempt: 2 });
  });
  it("idle: died() không đổi trạng thái; stop() về idle và xóa bộ đếm", () => {
    const tr = createRecoveryTracker();
    expect(tr.died()).toMatchObject({ action: "give-up" });
    expect(tr.info().phase).toBe("idle");
    tr.start(); tr.died(); tr.stop();
    expect(tr.info()).toMatchObject({ phase: "idle", attempt: 0 });
  });

  it("[thuộc tính] chuỗi sự kiện ngẫu nhiên: phase hợp lệ, attempt ≤ max+1, retryInMs ≥ 0 và chỉ khi recovering, độ trễ trong cùng chuỗi lỗi không giảm", async () => {
    type Ev = "launched" | "ready" | "died" | "adv" | "adv-long" | "stop" | "start";
    const evGen = g.array(g.oneOf<Ev>("launched", "ready", "died", "died", "adv", "adv-long", "stop", "start"), 0, 80);
    await forAll(evGen, (evs) => {
      const c = clock();
      const tr: RecoveryTracker = createRecoveryTracker({ backoff: { baseMs: 100, factor: 2, maxMs: 5000 }, maxAttempts: 5, healthyAfterMs: 10_000, now: c.now });
      let lastDelay = 0, lastWasRetry = false;
      for (const e of evs) {
        if (e === "adv") c.adv(300); else if (e === "adv-long") c.adv(20_000);
        else if (e === "launched") { tr.launched(); lastWasRetry = false; } else if (e === "ready") tr.ready();
        else if (e === "stop") { tr.stop(); lastDelay = 0; lastWasRetry = false; } else if (e === "start") { tr.start(); lastDelay = 0; lastWasRetry = false; }
        else {
          const before = tr.info();
          const d = tr.died();
          if (d.action === "retry") {
            if (d.delayMs < 0 || d.delayMs > 5000) throw new Error(`delay ngoài khoảng: ${d.delayMs}`);
            if (d.attempt > 1 && lastWasRetry && d.delayMs < lastDelay && before.phase !== "running") throw new Error(`delay giảm ${lastDelay}→${d.delayMs}`);
            lastDelay = d.delayMs; lastWasRetry = true;
          } else lastWasRetry = false;
        }
        const i = tr.info();
        if (!["idle", "starting", "running", "recovering", "failed"].includes(i.phase)) throw new Error("phase lạ " + i.phase);
        if (i.attempt > i.maxAttempts + 1) throw new Error(`attempt ${i.attempt} > max+1`);
        if (i.retryInMs !== undefined && (i.phase !== "recovering" || i.retryInMs < 0)) throw new Error("retryInMs sai chỗ");
        if (i.phase === "recovering" && i.retryInMs === undefined) throw new Error("recovering thiếu retryInMs");
      }
    }, { seed: SEED + 2, runs: 300, name: "tracker bất biến" });
  });
  it("[thuộc tính] bảng độ trễ tường minh: tổng thời gian chờ trước khi bỏ cuộc = tổng bảng", async () => {
    await forAll(g.array(g.int(0, 10_000), 1, 8), (tbl) => {
      const c = clock();
      const tr = createRecoveryTracker({ backoff: { delaysMs: tbl }, now: c.now });
      tr.start(); tr.launched();
      let total = 0, n = 0;
      for (;;) { const d = tr.died(); if (d.action === "give-up") break; total += d.delayMs; n++; tr.launched(); if (n > 50) throw new Error("không bỏ cuộc"); }
      return n === tbl.length && total === tbl.reduce((a, b) => a + b, 0);
    }, { seed: SEED + 3, name: "tổng chờ" });
  });
  it("rng cố định cho cùng kết quả (kiểm tra tính xác định của hạt giống)", () => {
    const a = makeRng(SEED), b = makeRng(SEED);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  });
});
