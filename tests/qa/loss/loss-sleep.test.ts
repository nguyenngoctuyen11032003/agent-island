// Gạch 2 của Prompt 15.2: máy NGỦ 8 giờ (đồng hồ giả nhảy một phát, không tick nào chạy trong lúc ngủ) → khi dậy,
// catch-up lấy đủ tin + lịch bị lỡ (mỗi tin đúng một lần) và hiện "Bạn đã bỏ lỡ" đủ số tin đã bị giữ.
import { afterEach, describe, expect, it } from "vitest";
import { BASE, HOUR, MIN, makeRig, reminderAt, toastAt, type Rig } from "./svc-harness";

const rigs: Rig[] = [];
afterEach(() => { for (const r of rigs.splice(0)) r.close(); });
const rig = async (o: Parameters<typeof makeRig>[0] = {}) => { const r = await makeRig(o); rigs.push(r); return r; };

/** Mọi item trong kho (kể cả handled) theo verdict. */
const all = (r: Rig) => r.store.exportAll({ includeAliases: true });
const wakeAt = BASE + 8 * HOUR;

/** Người dùng khóa máy lúc `lockAt` (và máy ngủ ngay). `tickBeforeSleep`: có một nhịp tick chạy giữa lúc khóa và lúc ngủ không. */
async function sleepScenario(r: Rig, o: { toasts: number; urgentEvery: number; lockAt: number; tickBeforeSleep: boolean }) {
  // 5 phút đầu: đang dùng máy bình thường, vài tin hiện ngay
  for (let m = 1; m <= 5; m++) { r.clock.set(BASE + m * MIN); r.svc.tick(); }
  r.toast(toastAt(9_000, BASE + 3 * MIN, { title: "Lan", body: "tin trước khi khóa máy" }));
  expect(r.svc.counts().total).toBe(1);
  r.clock.set(o.lockAt);
  r.ctx.locked = true;
  if (o.tickBeforeSleep) { r.clock.advance(MIN); r.svc.tick(); }
  // Ngủ: Windows nhận toast vào Action Center nhưng helper bị treo, nguồn không nhận gì (không tick, không emit).
  r.state.helperAlive = false;
  for (let i = 0; i < o.toasts; i++) {
    const at = BASE + 10 * MIN + Math.floor((i / o.toasts) * 7.5 * HOUR);
    r.toast(toastAt(i + 1, at, i % o.urgentEvery === 0 ? { title: `Người ${i % 11}`, body: `việc gấp số ${i}` } : {}));
  }
  expect(r.svc.counts().total, "ngủ: không tin nào vào kho").toBe(1);
  // Dậy (máy vẫn ở màn hình khóa): helper sống lại, hệ điều hành báo resume
  r.clock.set(wakeAt);
  r.state.helperAlive = true;
  await r.svc.catchUpAll("resume");
}

describe("mất tin = 0 — gạch 2: ngủ 8 giờ rồi catch-up", () => {
  it("120 toast + 3 lời nhắc lịch bỏ lỡ: đủ, mỗi tin đúng một lần, phát lại lần hai/ba không nhân đôi", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    await sleepScenario(r, { toasts: 120, urgentEvery: 8, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    // module lịch báo các cuộc họp đã lỡ khi dậy (at = lúc dậy; một cuộc đã bắt đầu từ 2 giờ trước)
    const missed = [wakeAt - 2 * HOUR, wakeAt - 90 * MIN, wakeAt + 3 * MIN];
    missed.forEach((start, i) => r.cal.push(reminderAt(i, wakeAt, start)));
    missed.forEach((start, i) => r.cal.push(reminderAt(i, wakeAt, start))); // module phát lại khi làm mới
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");   // mở khóa: Windows phát lại cả Action Center lần nữa
    await r.svc.catchUpAll("network-back");

    const recs = all(r);
    expect(recs.length, "1 trước ngủ + 120 toast + 3 lịch").toBe(124);
    expect(recs.filter((x) => x.logicalSource === "calendar")).toHaveLength(3);
    expect(new Set(recs.map((x) => x.externalId)).size, "mỗi item một externalId riêng").toBe(recs.length);
    expect(r.store.verifyInvariants()).toEqual([]);
    const t = r.store.totals();
    expect(t.replayed, "hai lần phát lại Action Center + lịch phát lại").toBeGreaterThanOrEqual(240);
    expect(t.storedNew).toBe(124);
  });

  it("'Bạn đã bỏ lỡ' có đủ MỌI tin bị giữ trong lúc khóa/ngủ (có tick trước lúc ngủ)", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    await sleepScenario(r, { toasts: 120, urgentEvery: 8, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const held = all(r).filter((x) => x.verdict === "hold" && (x.state === "new" || x.state === "seen"));
    expect(held.length, "phép thử không rỗng").toBeGreaterThanOrEqual(100);
    const dg = r.svc.digest();
    expect(dg, "phải hiện thẻ Bạn đã bỏ lỡ").not.toBeNull();
    const inDigest = new Set(dg!.groups.flatMap((g) => g.itemIds));
    expect(dg!.total).toBe(held.length);
    console.log(`[qa-loss/sleep] ngủ 8 giờ: ${all(r).length} tin trong kho (120 toast + 1 trước khi khóa), ${held.length} tin bị giữ → bản tóm tắt ${dg!.total} tin / ${dg!.groups.length} nhóm; cửa sổ từ ${new Date(dg!.since).toISOString()}`);
    for (const h of held) expect(inDigest.has(h.id), `tin bị giữ ${h.id} (${h.preview}) không có trong bản tóm tắt`).toBe(true);
  });

  it("khóa máy và ngủ NGAY (không kịp có tick nào lúc đã khóa): bản tóm tắt vẫn đủ tin của cả đêm", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    await sleepScenario(r, { toasts: 120, urgentEvery: 8, lockAt: BASE + 5 * MIN + 30_000, tickBeforeSleep: false });
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const held = all(r).filter((x) => x.verdict === "hold" && (x.state === "new" || x.state === "seen"));
    expect(held.length).toBeGreaterThanOrEqual(100);
    const dg = r.svc.digest();
    expect(dg?.total, `bản tóm tắt chỉ có ${dg?.total ?? 0}/${held.length} tin bị giữ`).toBe(held.length);
  });

  it("800 tin bị giữ qua đêm: bản tóm tắt không bị cắt ở 500", async () => {
    const r = await rig();
    await sleepScenario(r, { toasts: 800, urgentEvery: 1_000_000, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const held = all(r).filter((x) => x.verdict === "hold" && (x.state === "new" || x.state === "seen"));
    expect(held.length).toBeGreaterThanOrEqual(790);
    expect(r.svc.digest()?.total).toBe(held.length);
  });

  it("dậy không nhấp nháy: số lời nhắc lại bắn ra island trong nhịp đầu ≤ 3 dù có hàng chục tin khẩn quá hạn nhắc", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    await sleepScenario(r, { toasts: 120, urgentEvery: 2, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const urgent = all(r).filter((x) => x.priority >= 3 && (x.state === "new" || x.state === "seen"));
    expect(urgent.length, "có nhiều tin khẩn chưa xử lý").toBeGreaterThanOrEqual(40);
    expect(r.reminded.length, `${r.reminded.length} lời nhắc dội cùng lúc lên island`).toBeLessThanOrEqual(3);
  });

  it("tin đã xử lý trước khi ngủ không sống lại; tin đã đọc không vào bản tóm tắt", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    await sleepScenario(r, { toasts: 30, urgentEvery: 3, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    const first = all(r).find((x) => x.preview === "tin trước khi khóa máy")!;
    r.svc.mark(first.id, "handled");
    const some = all(r).filter((x) => x.verdict === "hold").slice(0, 5);
    for (const s of some) r.svc.mark(s.id, "read");
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const dg = r.svc.digest();
    const ids = new Set(dg?.groups.flatMap((g) => g.itemIds) ?? []);
    for (const s of some) expect(ids.has(s.id)).toBe(false);
    expect(ids.has(first.id)).toBe(false);
    expect(all(r).find((x) => x.id === first.id)?.state).toBe("handled");
  });

  it("đóng thẻ 'Bạn đã bỏ lỡ' (dismissDigest): không hiện lại, nhưng tin vẫn nằm nguyên trong hộp thư", async () => {
    const r = await rig();
    await sleepScenario(r, { toasts: 40, urgentEvery: 1_000_000, lockAt: BASE + 6 * MIN, tickBeforeSleep: true });
    r.ctx.locked = false;
    await r.svc.catchUpAll("unlock");
    const before = r.store.counts().total;
    expect(r.svc.digest()?.total).toBeGreaterThanOrEqual(40);
    expect(r.svc.dismissDigest()).toBeGreaterThanOrEqual(40);
    expect(r.svc.digest()).toBeNull();
    expect(r.store.counts().total).toBe(before);
  });
});
