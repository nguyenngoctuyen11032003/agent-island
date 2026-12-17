import { describe, expect, it } from "vitest";
import {
  backoffDelay, bumpCounter, emptyCounters, FAILURE_TABLE, initialHealth, localDay, NO_DATA_MS, reduceHealth, toHealthView, verifyCounters,
  type HealthEvent, type HealthState,
} from "../../src/core/inbox-health";
import type { BackoffPolicy } from "../../src/main/inbox/source";
import type { HealthReason } from "../../src/core/inbox-types";
import { mulberry32 } from "./helpers/source-contract";

const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const POLICY: BackoffPolicy = { baseMs: 2_000, capMs: 300_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: true };
const start = (): HealthState => reduceHealth({ health: initialHealth("windows-toast", "Thông báo Windows", "best-effort", "2026-12-17") }, { type: "start", at: T0 }, POLICY, () => 0.5);
const run = (s: HealthState, evs: HealthEvent[], rand: () => number = () => 0.5) => evs.reduce((acc, e) => reduceHealth(acc, e, POLICY, rand), s);

describe("backoff mũ có jitter (full)", () => {
  it("delay ∈ [0, min(cap, base·2^n)] với mọi PRNG; có thể bằng biên", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = mulberry32(seed);
      for (let n = 0; n < 40; n++) {
        const d = backoffDelay(n, POLICY, r);
        expect(d, `seed=${seed} n=${n}`).toBeGreaterThanOrEqual(0);
        expect(d, `seed=${seed} n=${n}`).toBeLessThanOrEqual(Math.min(POLICY.capMs, POLICY.baseMs * 2 ** n));
        expect(Number.isInteger(d)).toBe(true);
      }
    }
    expect(backoffDelay(3, POLICY, () => 0.999999999)).toBe(16_000);
    expect(backoffDelay(3, POLICY, () => 0)).toBe(0);
    expect(backoffDelay(1000, POLICY, () => 0.999999999)).toBe(300_000);
  });
  it("Retry-After lớn hơn thì tôn trọng (nếu policy cho phép)", () => {
    expect(backoffDelay(0, POLICY, () => 0.5, 120_000)).toBe(120_000);
    expect(backoffDelay(0, { ...POLICY, honorRetryAfter: false }, () => 0.5, 120_000)).toBe(1000);
  });
});

describe("máy trạng thái sức khỏe nguồn (P19)", () => {
  it("bắt đầu: starting → ok khi thành công đầu tiên", () => {
    const s0 = start();
    expect(s0.health.status).toBe("starting");
    const s1 = run(s0, [{ type: "success", at: T0 + 1000 }]);
    expect(s1.health).toMatchObject({ status: "ok", consecutiveFailures: 0, lastSuccessAt: T0 + 1000 });
    expect(s1.health.reason).toBeUndefined();
  });
  const FIVE: Array<[HealthReason, string, boolean]> = [
    ["permission-revoked", "needs-auth", true], ["app-notifications-off", "degraded", true], ["token-expired", "needs-auth", false],
    ["offline", "degraded", true], ["helper-died", "degraded", true],
  ];
  it.each(FIVE)("hỏng kiểu %s ⇒ status %s, đếm lỗi, nextRetryAt theo backoff", (reason, status, retry) => {
    const r = mulberry32(42);
    let s = run(start(), [{ type: "success", at: T0 }]);
    s = reduceHealth(s, { type: "failure", at: T0 + 10_000, reason, detail: "lỗi token=abc123SECRET" }, POLICY, r);
    expect(s.health.status).toBe(status);
    expect(s.health.reason).toBe(reason);
    expect(s.health.consecutiveFailures).toBe(1);
    expect(s.health.lastErrorAt).toBe(T0 + 10_000);
    expect(s.health.detail ?? "").not.toContain("abc123SECRET");
    if (retry) {
      expect(s.health.nextRetryAt).toBeGreaterThanOrEqual(T0 + 10_000);
      expect(s.health.nextRetryAt).toBeLessThanOrEqual(T0 + 10_000 + POLICY.baseMs);
    } else expect(s.health.nextRetryAt).toBeUndefined();
    expect(FAILURE_TABLE[reason].status).toBe(status);
  });
  it("helper chết lặp lại ⇒ failing từ lần 3; mất mạng lặp lại vẫn chỉ degraded (không làm phiền)", () => {
    const h = run(start(), [1, 2, 3].map((i) => ({ type: "failure" as const, at: T0 + i, reason: "helper-died" as const })));
    expect(h.health).toMatchObject({ status: "failing", consecutiveFailures: 3 });
    const two = run(start(), [1, 2].map((i) => ({ type: "failure" as const, at: T0 + i, reason: "helper-died" as const })));
    expect(two.health.status).toBe("degraded");
    const off = run(start(), Array.from({ length: 10 }, (_, i) => ({ type: "failure" as const, at: T0 + i, reason: "offline" as const })));
    expect(off.health).toMatchObject({ status: "degraded", reason: "offline", consecutiveFailures: 10 });
  });
  it("nextRetryAt ∈ [at, at + min(cap, base·2^(n-1))] theo số lỗi liên tiếp; thành công đặt lại", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = mulberry32(seed);
      let s = start();
      for (let n = 1; n <= 12; n++) {
        const at = T0 + n * 1000;
        s = reduceHealth(s, { type: "failure", at, reason: "unknown" }, POLICY, r);
        expect(s.health.nextRetryAt! - at, `seed=${seed} n=${n}`).toBeGreaterThanOrEqual(0);
        expect(s.health.nextRetryAt! - at, `seed=${seed} n=${n}`).toBeLessThanOrEqual(Math.min(POLICY.capMs, POLICY.baseMs * 2 ** (n - 1)));
      }
      s = reduceHealth(s, { type: "success", at: T0 + 99_000 }, POLICY, r);
      expect(s.health).toMatchObject({ status: "ok", consecutiveFailures: 0 });
      expect(s.health.nextRetryAt).toBeUndefined();
      s = reduceHealth(s, { type: "failure", at: T0 + 100_000, reason: "unknown" }, POLICY, r);
      expect(s.health.nextRetryAt! - (T0 + 100_000)).toBeLessThanOrEqual(POLICY.baseMs);
    }
  });
  it("Retry-After của nguồn bị giới hạn tốc độ", () => {
    const s = run(start(), [{ type: "failure", at: T0, reason: "rate-limited", retryAfterMs: 90_000 }]);
    expect(s.health).toMatchObject({ status: "degraded", reason: "rate-limited", nextRetryAt: T0 + 90_000 });
  });
  it("no-data-24h: 24 h không có dữ liệu (kể cả vẫn kết nối được) ⇒ degraded; có tin lại ⇒ ok", () => {
    let s = run(start(), [{ type: "success", at: T0 }, { type: "data", at: T0 + 1000 }]);
    expect(s.health.lastEventAt).toBe(T0 + 1000);
    s = run(s, [{ type: "tick", at: T0 + 1000 + NO_DATA_MS - 1 }, { type: "success", at: T0 + NO_DATA_MS - 1 }]);
    expect(s.health.status).toBe("ok");
    s = run(s, [{ type: "tick", at: T0 + 1000 + NO_DATA_MS }]);
    expect(s.health).toMatchObject({ status: "degraded", reason: "no-data-24h" });
    s = run(s, [{ type: "success", at: T0 + 1000 + NO_DATA_MS + 5 }]);
    expect(s.health.reason).toBe("no-data-24h"); // kết nối được nhưng vẫn không có tin
    s = run(s, [{ type: "data", at: T0 + 2 * NO_DATA_MS }]);
    expect(s.health.status).toBe("ok");
    expect(s.health.reason).toBeUndefined();
    // chưa từng có tin: tính từ lúc start
    const fresh = run(start(), [{ type: "success", at: T0 }, { type: "tick", at: T0 + NO_DATA_MS }]);
    expect(fresh.health.reason).toBe("no-data-24h");
  });
  it("disabled: bỏ qua lỗi/tick; enable ⇒ starting", () => {
    let s = run(start(), [{ type: "disable", at: T0 }, { type: "failure", at: T0 + 1, reason: "offline" }, { type: "tick", at: T0 + 2 * NO_DATA_MS }]);
    expect(s.health).toMatchObject({ status: "disabled", consecutiveFailures: 0 });
    expect(s.health.nextRetryAt).toBeUndefined();
    s = run(s, [{ type: "enable", at: T0 + 5 }]);
    expect(s.health.status).toBe("starting");
  });
  it("lỗi không thử lại (bad-config, unsupported-os) ⇒ failing, không nextRetryAt", () => {
    for (const reason of ["bad-config", "unsupported-os"] as const) {
      const s = run(start(), [{ type: "failure", at: T0, reason }]);
      expect(s.health.status).toBe("failing");
      expect(s.health.nextRetryAt).toBeUndefined();
    }
  });
  it("toHealthView: câu tiếng Việt, fixUri chỉ ms-settings/https, không lộ detail thô", () => {
    const s = run(start(), [{ type: "failure", at: T0, reason: "app-notifications-off" }]);
    const v = toHealthView(s.health, "Zalo");
    expect(v).toMatchObject({ sourceId: "windows-toast", label: "Zalo", status: "degraded", reason: "app-notifications-off", fixUri: "ms-settings:notifications" });
    expect(v.message).toContain("Zalo");
    const t = toHealthView(run(start(), [{ type: "failure", at: T0, reason: "token-expired" }]).health, "Gmail");
    expect(t.message).toMatch(/đăng nhập lại/i);
  });
  it("hàm thuần: không đổi state đầu vào", () => {
    const s = start();
    const snap = JSON.stringify(s);
    reduceHealth(s, { type: "failure", at: T0, reason: "offline" }, POLICY, () => 0.3);
    expect(JSON.stringify(s)).toBe(snap);
  });
});

describe("bộ đếm 'X vào = X ra'", () => {
  it("localDay theo giờ địa phương (offset tiêm được)", () => {
    expect(localDay(Date.UTC(2026, 11, 17, 18, 0), 420)).toBe("2026-12-18"); // UTC+7
    expect(localDay(Date.UTC(2026, 11, 17, 16, 59), 420)).toBe("2026-12-17");
    expect(localDay(Date.UTC(2026, 11, 17, 2, 0), -300)).toBe("2026-12-16");
  });
  it("bump sang ngày mới thì bắt đầu bộ đếm mới", () => {
    let c = emptyCounters("2026-12-17");
    c = bumpCounter(c, "received", "2026-12-17");
    c = bumpCounter(c, "storedNew", "2026-12-17");
    expect(c).toMatchObject({ day: "2026-12-17", received: 1, storedNew: 1 });
    c = bumpCounter(c, "received", "2026-12-18");
    expect(c).toMatchObject({ day: "2026-12-18", received: 1, storedNew: 0 });
  });
  it("property: mô phỏng nhập + quyết định ngẫu nhiên ⇒ I1, I2, I3 đúng; sửa lệch một số ⇒ phát hiện", () => {
    const OUT = ["storedNew", "merged", "replayed", "rejected"] as const;
    const VER = ["decidedShow", "decidedHold", "decidedInboxOnly", "decidedSilent"] as const;
    for (let seed = 1; seed <= 200; seed++) {
      const r = mulberry32(seed);
      let c = emptyCounters("2026-12-17");
      let pending = 0, removed = 0;
      for (let i = 0; i < 300; i++) {
        c = bumpCounter(c, "received", "2026-12-17");
        const o = OUT[Math.floor(r() * 4)]!;
        c = bumpCounter(c, o, "2026-12-17");
        if (o === "storedNew") {
          if (r() < 0.1) { pending++; continue; } // purge không bao giờ xóa item pending
          c = bumpCounter(c, VER[Math.floor(r() * 4)]!, "2026-12-17");
          if (r() < 0.05) { removed++; c = bumpCounter(c, r() < 0.5 ? "expired" : "purgedByUser", "2026-12-17"); }
        }
      }
      const obs = { pendingToday: pending, itemsToday: c.storedNew - removed, removedToday: removed };
      expect(verifyCounters(c, obs), `seed=${seed}`).toEqual([]);
      expect(verifyCounters({ ...c, merged: c.merged + 1 }, obs)).toContain("I1");
      expect(verifyCounters({ ...c, decidedShow: c.decidedShow + 1 }, obs)).toContain("I2");
      expect(verifyCounters(c, { ...obs, itemsToday: obs.itemsToday - 1 })).toContain("I3");
      expect(verifyCounters(c)).not.toContain("I1"); // I2/I3 chỉ kiểm khi có số quan sát
    }
  });
});
