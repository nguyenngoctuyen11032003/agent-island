import { describe, expect, it } from "vitest";
import { DEFAULT_REMIND_POLICY, initRemind, policyFrom, remindStep, type RemindItem } from "../../src/core/inbox-remind";
import { mulberry32 } from "./helpers/source-contract";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const urgent = (p: Partial<RemindItem> = {}): RemindItem => {
  const base: RemindItem = { priority: 3, state: "new", silenced: false, receivedAt: T0, remind: { count: 0 } };
  const x = { ...base, ...p };
  return p.remind ? x : { ...x, remind: initRemind(x) };
};

describe("chính sách nhắc lại tin khẩn", () => {
  it("mặc định 15, 30, 30 phút, tối đa 3 lần", () => {
    expect(DEFAULT_REMIND_POLICY).toMatchObject({ minutes: [15, 30, 30], maxCount: 3, minPriority: 3 });
    let it = urgent();
    expect(it.remind).toEqual({ count: 0, nextAt: T0 + 15 * MIN });
    const fired: number[] = [];
    for (let t = T0; t <= T0 + 3 * 3600_000; t += MIN) {
      const r = remindStep(it, t);
      if (r.fire) fired.push((t - T0) / MIN);
      it = { ...it, remind: r.remind };
    }
    expect(fired).toEqual([15, 45, 75]);
    expect(it.remind).toEqual({ count: 3 });
  });
  it("policyFrom(settings.remindMinutes): tối đa 3 lần, bỏ giá trị hỏng", () => {
    expect(policyFrom([5, 10, 20, 40])).toMatchObject({ minutes: [5, 10, 20], maxCount: 3 });
    expect(policyFrom([5, -1, Number.NaN])).toMatchObject({ minutes: [5], maxCount: 1 });
    expect(policyFrom([])).toMatchObject({ maxCount: 0 });
  });
  it("không nhắc: mức < 3, đã đọc/xử lý/bỏ qua, im lặng, verdict silent", () => {
    for (const p of [{ priority: 2 as const }, { state: "read" as const }, { state: "handled" as const }, { state: "dismissed" as const }, { silenced: true }, { verdict: "silent" as const }]) {
      const it = urgent({ ...p, remind: { count: 0, nextAt: T0 + 15 * MIN } });
      const r = remindStep(it, T0 + 20 * MIN);
      expect(r.fire, JSON.stringify(p)).toBe(false);
      expect(r.remind.nextAt).toBeUndefined();
    }
    expect(initRemind(urgent({ priority: 2, remind: { count: 0 } }))).toEqual({ count: 0 });
  });
  it("đang hoãn: không nhắc, dời tới lúc hết hoãn", () => {
    const it = urgent({ snoozedUntil: T0 + 60 * MIN });
    const r = remindStep(it, T0 + 20 * MIN);
    expect(r.fire).toBe(false);
    expect(r.remind.nextAt).toBe(T0 + 60 * MIN);
    expect(remindStep({ ...it, remind: r.remind }, T0 + 60 * MIN).fire).toBe(true);
  });
  it("mức tăng lên sau khi nhập (chưa có lịch) ⇒ lên lịch từ lúc đó, không nhắc ngay", () => {
    const r = remindStep(urgent({ remind: { count: 0 } }), T0 + 100 * MIN);
    expect(r).toEqual({ fire: false, remind: { count: 0, nextAt: T0 + 115 * MIN } });
  });
  it("đồng hồ nhảy tiến vài giờ: nhắc MỘT lần, lần sau tính từ bây giờ (không dồn 3 lần)", () => {
    let it = urgent();
    const t = T0 + 5 * 3600_000;
    const r1 = remindStep(it, t);
    expect(r1.fire).toBe(true);
    expect(r1.remind).toEqual({ count: 1, nextAt: t + 30 * MIN });
    it = { ...it, remind: r1.remind };
    expect(remindStep(it, t).fire).toBe(false);
    expect(remindStep(it, t + MIN).fire).toBe(false);
  });
  it("đồng hồ nhảy lùi sau khi đã nhắc: không nhắc lại sớm, lịch dời về bây giờ + khoảng", () => {
    let it = urgent();
    const r1 = remindStep(it, T0 + 15 * MIN);
    it = { ...it, remind: r1.remind };
    const back = T0 - 2 * 3600_000;
    const r2 = remindStep(it, back);
    expect(r2.fire).toBe(false);
    expect(r2.remind.nextAt).toBe(back + 30 * MIN);
    expect(remindStep({ ...it, remind: r2.remind }, back + 29 * MIN).fire).toBe(false);
    expect(remindStep({ ...it, remind: r2.remind }, back + 30 * MIN).fire).toBe(true);
  });
  it("property: đồng hồ treo tường lùi ngẫu nhiên ⇒ ≤ 3 lần, khoảng cách THỜI GIAN THẬT giữa hai lần ≥ khoảng chính sách (seed in khi lỗi)", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = mulberry32(seed);
      let real = T0, offset = 0;
      let it = urgent();
      const fires: number[] = [];
      for (let step = 0; step < 400; step++) {
        real += Math.floor(r() * 3 * MIN);
        if (r() < 0.03) offset -= Math.floor(r() * 3 * 3600_000); // chỉnh giờ lùi (NTP / người dùng)
        const res = remindStep(it, real + offset);
        if (res.fire) fires.push(real);
        it = { ...it, remind: res.remind };
      }
      const msg = `seed=${seed}`;
      expect(fires.length, msg).toBeLessThanOrEqual(3);
      if (fires[0] !== undefined) expect(fires[0] - T0, msg).toBeGreaterThanOrEqual(15 * MIN);
      for (let i = 1; i < fires.length; i++) expect(fires[i]! - fires[i - 1]!, msg).toBeGreaterThanOrEqual(30 * MIN);
    }
  });
  it("property: đồng hồ nhảy cả tiến lẫn lùi ⇒ ≤ 3 lần; nếu từ lần nhắc trước đồng hồ không lùi thì hai lần cách ≥ khoảng (giờ treo tường)", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = mulberry32(seed);
      let wall = T0;
      let it = urgent();
      let fires = 0;
      let lastFireWall: number | undefined;
      let wentBack = false;
      for (let step = 0; step < 400; step++) {
        const prev = wall;
        wall += Math.floor(r() * 3 * MIN) + (r() < 0.03 ? Math.floor((r() - 0.5) * 6 * 3600_000) : 0);
        if (wall < prev) wentBack = true;
        const res = remindStep(it, wall);
        if (res.fire) {
          fires++;
          if (lastFireWall !== undefined && !wentBack) expect(wall - lastFireWall, `seed=${seed}`).toBeGreaterThanOrEqual(30 * MIN);
          lastFireWall = wall;
          wentBack = false;
        }
        it = { ...it, remind: res.remind };
      }
      expect(fires, `seed=${seed}`).toBeLessThanOrEqual(3);
    }
  });
});
