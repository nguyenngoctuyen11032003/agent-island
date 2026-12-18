import { describe, expect, it } from "vitest";
import {
  AUTO_TRIGGERS, FORCED_TRIGGERS, HOLD_MAX_IDLE_MS, HOLD_REASONS, LIVE_IDLE_LIMIT_MS, LIVE_IDLE_WARN_MS, NO_HOLDS, USER_TRIGGERS,
  acquire, clampLimit, decideCollapse, LIVE_SOFT_TRIGGERS, expire, isHeld, liveIdle, nextExpiryAt, release, sync, touch,
  type CollapseTrigger, type HoldReason, type Holds,
} from "../../src/core/activity-holds";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe("activity-holds: cơ bản", () => {
  it("acquire/release idempotent, không trùng lý do", () => {
    let h: Holds = NO_HOLDS;
    h = acquire(h, "live", 1); h = acquire(h, "live", 2); h = acquire(h, "draft", 3);
    expect(h.map((x) => x.reason)).toEqual(["live", "draft"]);
    expect(h[0]).toMatchObject({ since: 1, touched: 2 });
    h = release(h, "live"); h = release(h, "live");
    expect(h.map((x) => x.reason)).toEqual(["draft"]);
    expect(release(NO_HOLDS, "live")).toBe(NO_HOLDS);
  });
  it("sync theo cờ; touch không tạo hold mới", () => {
    expect(isHeld(sync(NO_HOLDS, "reply", true, 5), "reply")).toBe(true);
    expect(isHeld(sync(acquire(NO_HOLDS, "reply", 1), "reply", false, 5))).toBe(false);
    expect(touch(NO_HOLDS, "live", 9)).toBe(NO_HOLDS);
  });
  it("lý do lạ bị bỏ qua", () => { expect(acquire(NO_HOLDS, "x" as HoldReason, 1)).toBe(NO_HOLDS); });
});

describe("activity-holds: cổng thu gọn decideCollapse", () => {
  const live = acquire(NO_HOLDS, "live", 0);
  it("sự kiện phụ khi đang giữ: bỏ qua; khi rảnh: thu như cũ", () => {
    const draft = acquire(NO_HOLDS, "draft", 0);
    for (const t of AUTO_TRIGGERS) { expect(decideCollapse(draft, t)).toBe("ignore"); expect(decideCollapse(NO_HOLDS, t)).toBe("collapse"); }
    // Live: sự kiện phụ KHÔNG liên quan chuột/focus (thông báo, hook, đổi hồ sơ...) vẫn bỏ qua
    for (const t of AUTO_TRIGGERS.filter((x) => !LIVE_SOFT_TRIGGERS.includes(x))) expect(decideCollapse(live, t)).toBe("ignore");
  });
  it("Live + chuột/focus rời (không ghim): thu về Orb, Live KHÔNG ngắt; còn bản nháp/kéo thả/quyền chờ thì đứng yên", () => {
    for (const t of LIVE_SOFT_TRIGGERS) {
      expect(decideCollapse(live, t)).toBe("to-orb");
      expect(decideCollapse(acquire(acquire(live, "reply", 0), "speech", 0), t)).toBe("to-orb"); // AI đang nghĩ/nói: Orb vẫn tiếp tục, không cắt câu
      for (const r of ["draft", "drag", "permission", "capture", "pointer"] as const) expect(decideCollapse(acquire(live, r, 0), t), `${t}+${r}`).toBe("ignore");
      expect(decideCollapse(acquire(NO_HOLDS, "speech", 0), t)).toBe("ignore"); // không Live: giữ chính sách cũ
    }
  });
  it("bỏ ghim khi Live (unpin): sang Orb; không Live thì thu thường", () => {
    expect(decideCollapse(live, "unpin")).toBe("to-orb");
    expect(decideCollapse(acquire(live, "speech", 0), "unpin")).toBe("to-orb");
    expect(decideCollapse(acquire(live, "permission", 0), "unpin")).toBe("to-orb");
    expect(decideCollapse(NO_HOLDS, "unpin")).toBe("collapse");
    expect(decideCollapse(acquire(NO_HOLDS, "draft", 0), "unpin")).toBe("collapse");
  });
  it("người dùng chủ ý thu / hệ thống buộc ẩn lúc Live: sang Orb, KHÔNG ngắt", () => {
    for (const t of [...USER_TRIGGERS, ...FORCED_TRIGGERS]) { expect(decideCollapse(live, t)).toBe("to-orb"); expect(decideCollapse(NO_HOLDS, t)).toBe("collapse"); }
  });
  it("đang đọc to (loa) cũng sang Orb; chỉ stream chữ / bản nháp / kéo thả thì thu bình thường", () => {
    expect(decideCollapse(acquire(NO_HOLDS, "speech", 0), "fullscreen")).toBe("to-orb");
    expect(decideCollapse(acquire(NO_HOLDS, "reply", 0), "hotkey")).toBe("collapse");
    expect(decideCollapse(acquire(NO_HOLDS, "reply", 0), "blur")).toBe("ignore");
    expect(decideCollapse(acquire(NO_HOLDS, "draft", 0), "hotkey")).toBe("collapse");
    expect(decideCollapse(acquire(NO_HOLDS, "drag", 0), "pointer-leave")).toBe("ignore");
  });
  it("Esc: Live tự xử lý (consume), còn lại thu", () => {
    expect(decideCollapse(live, "esc")).toBe("consume");
    expect(decideCollapse(acquire(NO_HOLDS, "draft", 0), "esc")).toBe("collapse");
    expect(decideCollapse(NO_HOLDS, "esc")).toBe("collapse");
  });
});

describe("activity-holds: hạn treo an toàn (không kẹt vĩnh viễn)", () => {
  it("quá hạn không có dấu hiệu sống thì thả và báo; chạm thì được thêm hạn", () => {
    let h = acquire(NO_HOLDS, "pointer", 0);
    h = acquire(h, "live", 0);
    let r = expire(h, HOLD_MAX_IDLE_MS.pointer + 1);
    expect(r.expired).toEqual(["pointer"]);
    expect(r.holds.map((x) => x.reason)).toEqual(["live"]);
    h = touch(r.holds, "live", HOLD_MAX_IDLE_MS.pointer + 1);
    r = expire(h, HOLD_MAX_IDLE_MS.live);
    expect(r.expired).toEqual([]);
    r = expire(h, HOLD_MAX_IDLE_MS.pointer + 1 + HOLD_MAX_IDLE_MS.live + 1);
    expect(r.expired).toEqual(["live"]);
    expect(r.holds).toHaveLength(0);
  });
  it("nextExpiryAt cho hold sớm nhất; null khi trống", () => {
    expect(nextExpiryAt(NO_HOLDS)).toBeNull();
    const h = acquire(acquire(NO_HOLDS, "live", 100), "drag", 200);
    expect(nextExpiryAt(h)).toBe(200 + HOLD_MAX_IDLE_MS.drag + 1);
  });
  it("mọi lý do đều có hạn hữu hạn dương", () => { for (const r of HOLD_REASONS) { expect(HOLD_MAX_IDLE_MS[r]).toBeGreaterThan(0); expect(Number.isFinite(HOLD_MAX_IDLE_MS[r])).toBe(true); } });
});

describe("activity-holds: test thuộc tính (chuỗi sự kiện ngẫu nhiên, seed cố định)", () => {
  const ALL: CollapseTrigger[] = [...AUTO_TRIGGERS, ...USER_TRIGGERS, ...FORCED_TRIGGERS, "esc"];
  type Op = { k: "acq"; r: HoldReason } | { k: "rel"; r: HoldReason } | { k: "touch"; r: HoldReason } | { k: "trig"; t: CollapseTrigger } | { k: "tick"; ms: number };
  const gen = (rnd: () => number): Op => {
    const x = rnd(), pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
    if (x < 0.25) return { k: "acq", r: pick(HOLD_REASONS) };
    if (x < 0.45) return { k: "rel", r: pick(HOLD_REASONS) };
    if (x < 0.55) return { k: "touch", r: pick(HOLD_REASONS) };
    if (x < 0.9) return { k: "trig", t: pick(ALL) };
    return { k: "tick", ms: Math.floor(rnd() * 40 * 60_000) };
  };
  it("còn hold ⇒ sự kiện phụ KHÔNG BAO GIỜ thu gọn; Live chỉ đi Orb khi bị buộc ẩn", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = mulberry32(seed);
      let h: Holds = NO_HOLDS, now = 0;
      for (let i = 0; i < 300; i++) {
        const op = gen(rnd);
        if (op.k === "acq") h = acquire(h, op.r, now);
        else if (op.k === "rel") h = release(h, op.r);
        else if (op.k === "touch") h = touch(h, op.r, now);
        else if (op.k === "tick") { now += op.ms; h = expire(h, now).holds; }
        else {
          const d = decideCollapse(h, op.t);
          checked++;
          if ((AUTO_TRIGGERS as readonly string[]).includes(op.t)) {
            const soft = isHeld(h, "live") && h.every((x) => x.reason === "live" || x.reason === "reply" || x.reason === "speech") && (LIVE_SOFT_TRIGGERS as readonly string[]).includes(op.t);
            expect(d, `seed ${seed} #${i} ${op.t}`).toBe(!isHeld(h) ? "collapse" : soft ? "to-orb" : "ignore");
          }
          if (isHeld(h, "live") && op.t !== "esc") expect(d, `seed ${seed} #${i} ${op.t}`).not.toBe("collapse");
          if (isHeld(h, "live")) expect(d).not.toBe("collapse");
          if (!isHeld(h)) expect(d).toBe("collapse");
        }
        // bất biến cấu trúc: không trùng lý do
        expect(new Set(h.map((x) => x.reason)).size).toBe(h.length);
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });
  it("hold luôn được nhả khi hoạt động kết thúc; và dù không ai nhả cũng không kẹt quá hạn lớn nhất", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rnd = mulberry32(seed * 7919);
      let h: Holds = NO_HOLDS;
      for (const r of HOLD_REASONS) if (rnd() < 0.7) h = acquire(h, r, 0);
      // (1) nhả có chủ ý
      let a = h;
      for (const r of HOLD_REASONS) a = release(a, r);
      expect(a).toHaveLength(0);
      // (2) bỏ quên: sau hạn lớn nhất + 1 không còn gì
      const max = Math.max(...Object.values(HOLD_MAX_IDLE_MS));
      expect(expire(h, max + 2).holds).toHaveLength(0);
      const at = nextExpiryAt(h);
      if (h.length) expect(at).not.toBeNull(); else expect(at).toBeNull();
    }
  });
});

describe("liveIdle: im lặng không kết thúc đột ngột", () => {
  it("mặc định ≥ 5 phút, báo trước 45 s, và mỗi mốc là đơn điệu", () => {
    expect(LIVE_IDLE_LIMIT_MS).toBeGreaterThanOrEqual(5 * 60_000);
    expect(liveIdle(0).phase).toBe("active");
    expect(liveIdle(30_000).phase).toBe("active"); // trước đây ~25 s là tắt
    expect(liveIdle(60_000).phase).toBe("active");
    expect(liveIdle(LIVE_IDLE_LIMIT_MS - LIVE_IDLE_WARN_MS)).toMatchObject({ phase: "warn" });
    const w = liveIdle(LIVE_IDLE_LIMIT_MS - 10_000);
    expect(w).toEqual({ phase: "warn", secondsLeft: 10 });
    expect(liveIdle(LIVE_IDLE_LIMIT_MS)).toEqual({ phase: "end" });
    const order = { active: 0, warn: 1, end: 2 } as const;
    let prev = 0;
    for (let q = 0; q <= LIVE_IDLE_LIMIT_MS + 5000; q += 1000) { const o = order[liveIdle(q).phase]; expect(o).toBeGreaterThanOrEqual(prev); prev = o; }
  });
  it("cấu hình được và được kẹp; giá trị xấu → mặc định", () => {
    expect(clampLimit(Number.NaN)).toBe(LIVE_IDLE_LIMIT_MS);
    expect(clampLimit(-5)).toBe(LIVE_IDLE_LIMIT_MS);
    expect(clampLimit(10)).toBe(60_000);
    expect(clampLimit(1e12)).toBe(3_600_000);
    expect(liveIdle(80_000, 120_000)).toMatchObject({ phase: "warn" });
    expect(liveIdle(70_000, 120_000)).toEqual({ phase: "active" });
    expect(liveIdle(120_000, 120_000)).toEqual({ phase: "end" });
    expect(liveIdle(-1)).toEqual({ phase: "active" });
  });
});
