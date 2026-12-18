// Gạch 4 của Prompt 15.2: BÃO thông báo — 500 tin trong 1 phút từ MỘT nhóm chat. Island không nhấp nháy liên tục
// ("kích hoạt island" = số lần verdict "show" + số lời nhắc lại bắn lên island; đếm từ quyết định đã ghi và từ callback thật),
// các tin còn lại được GOM (inbox-only + conversation-cooldown/grouped), và không mất tin nào.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InboxStore } from "../../../src/main/inbox/store";
import { fakeWrapper, utcDay } from "../../inbox/store-helpers";
import { genStream } from "./stream";
import { DEFAULT_CAPS } from "../../../src/core/inbox-decide";
import { MAX_REMINDS_PER_MIN } from "../../../src/main/inbox/service";
import { BASE, HOUR, MIN, makeRig, toastAt, type Rig } from "./svc-harness";

const rigs: Rig[] = [];
afterEach(() => { for (const r of rigs.splice(0)) r.close(); });
const rig = async (o: Parameters<typeof makeRig>[0] = {}) => { const r = await makeRig(o); rigs.push(r); return r; };

/** Thời điểm mỗi quyết định "show" đã ghi (mọi item, mọi lần quyết định). */
const showTimes = (r: Rig): number[] =>
  r.store.db().all<{ at: number }>("SELECT at FROM decisions WHERE verdict = 'show' ORDER BY at").map((x) => x.at);
/** Số lần "show" lớn nhất trong MỘT cửa sổ trượt 60 s. */
function maxPerMinute(ts: number[]): number {
  let best = 0;
  for (let i = 0, j = 0; i < ts.length; i++) { while (ts[i]! - ts[j]! >= MIN) j++; best = Math.max(best, i - j + 1); }
  return best;
}
const GROUP = { app: "Zalo", aumid: "Zalo.App", title: "Nhóm Dự án Alpha" };
/** Phát `n` tin của nhóm trong `spanMs`, đồng hồ giả chạy theo; mỗi 10 tin có thêm một bản phát lại (Windows đọc lại Action Center). */
function storm(r: Rig, o: { n: number; spanMs: number; from?: number; body?: (i: number) => string; start?: number; group?: Partial<typeof GROUP> }) {
  const t0 = o.from ?? r.clock.now();
  for (let i = 0; i < o.n; i++) {
    const at = t0 + Math.floor((i * o.spanMs) / o.n);
    r.clock.set(at);
    const a = toastAt((o.start ?? 0) + i + 1, at, { ...GROUP, ...o.group, body: o.body ? o.body(i) : `tin nhóm số ${i} nội dung ${i * 7}` });
    r.toast(a);
    if (i % 10 === 9) r.hooks().add({ ...a, replay: true });
  }
}

describe("mất tin = 0 — gạch 4: bão 500 tin / phút từ một nhóm chat", () => {
  it("500 tin trong 60 s: ≤ 3 lần kích hoạt island, phần còn lại gom, đủ 500 tin, mỗi tin một lần", async () => {
    const r = await rig();
    const t0 = performance.now();
    storm(r, { n: 500, spanMs: 59_000 });
    const ms = Math.round(performance.now() - t0);

    const recs = r.store.exportAll({ includeAliases: true });
    expect(recs).toHaveLength(500);
    expect(new Set(recs.map((x) => x.externalId)).size).toBe(500);
    expect(new Set(recs.map((x) => x.conversationId)).size, "cả bão thuộc MỘT cuộc trò chuyện").toBe(1);
    expect(r.store.verifyInvariants()).toEqual([]);
    expect(r.store.totals().replayed, "50 bản phát lại không thành tin mới").toBe(50);

    const shows = recs.filter((x) => x.verdict === "show");
    const grouped = recs.filter((x) => x.verdict === "inbox-only");
    expect(shows.length + grouped.length).toBe(500);
    expect(shows.length, "island chỉ được kích hoạt tối đa trần mỗi-cuộc-trò-chuyện").toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
    expect(shows.length).toBeGreaterThanOrEqual(1); // vẫn có tin đầu tiên được báo
    expect(maxPerMinute(showTimes(r))).toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
    // phần gom có lý do giải thích được, và vẫn nằm trong hộp thư (đếm vào huy hiệu)
    for (const g of grouped.slice(0, 20)) {
      const why = r.svc.explain(g.id)!.reasons.map((x) => x.code);
      expect(why, g.id).toContain("grouped");
      expect(why).toContain("conversation-cooldown");
    }
    expect(r.svc.counts().total).toBe(500);
    expect(r.svc.counts().unread).toBe(500);
    // danh sách trả đủ (phân trang 500) và nhóm được theo conversationId ở renderer
    expect(r.svc.list({ filter: "all", limit: 500 }).items).toHaveLength(500);
    console.log(`[qa-loss/storm] 500 tin/59 s (+50 phát lại): kích hoạt island=${shows.length} (trần ${DEFAULT_CAPS.perConversationPerMin}/phút), gom=${grouped.length}, tin trong kho=${recs.length}, onChanged=${r.changed.mock.calls.length} lần, ${ms} ms thật`);
  });

  it("bão kéo dài 5 phút (2.500 tin): trần/phút luôn đúng ở MỌI cửa sổ trượt 60 s, không mất tin", async () => {
    const r = await rig();
    storm(r, { n: 2500, spanMs: 5 * MIN - 1000 });
    const ts = showTimes(r);
    expect(r.store.exportAll()).toHaveLength(2500);
    expect(maxPerMinute(ts)).toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
    expect(ts.length, "5 phút: tối đa trần × 5 + 1 lần").toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin * 5 + 1);
    expect(ts.length, "bão kéo dài vẫn thỉnh thoảng báo (không câm hẳn)").toBeGreaterThanOrEqual(5);
    expect(r.store.verifyInvariants()).toEqual([]);
    console.log(`[qa-loss/storm] 2.500 tin/5 phút: kích hoạt island=${ts.length}, tối đa trong 1 phút trượt=${maxPerMinute(ts)}`);
  }, 120_000);

  it("hai nhóm cùng nguồn bão song song: tổng ≤ trần nguồn (6/phút); tin ưu tiên 4 vẫn không vượt trần nhóm", async () => {
    const r = await rig({ settings: { vipNames: ["Sếp"], keywords: ["gấp"] } });
    const g2 = { title: "Nhóm Kinh doanh" };
    for (let i = 0; i < 400; i++) {
      const at = BASE + Math.floor((i * 55_000) / 400);
      r.clock.set(at);
      r.toast(toastAt(i * 2 + 1, at, { ...GROUP, body: `a ${i} gấp lắm` }));
      r.toast(toastAt(i * 2 + 2, at, { ...g2, app: "Zalo", aumid: "Zalo.App", body: `b ${i} bình thường ${i}` }));
    }
    expect(r.store.exportAll()).toHaveLength(800);
    const shows = showTimes(r);
    expect(maxPerMinute(shows)).toBeLessThanOrEqual(DEFAULT_CAPS.perSourcePerMin);
    expect(shows.length).toBeGreaterThanOrEqual(2);
  });

  it("sau bão tin khẩn: lời nhắc lại không dội cùng lúc — ≤ 3/phút, mỗi nhóm một lời, và cuối cùng không bỏ rơi nhóm nào", async () => {
    const r = await rig({ settings: { keywords: ["gấp"] } });
    // 6 nhóm, mỗi nhóm bão 80 tin khẩn (từ khóa 'gấp' ⇒ mức 3)
    for (let k = 0; k < 6; k++) storm(r, { n: 80, spanMs: 10_000, from: BASE + k * 15_000, start: k * 1000, group: { title: `Nhóm ${k}` }, body: (i) => `việc gấp ${k}-${i}` });
    const urgent = r.store.exportAll().filter((x) => x.priority >= 3);
    expect(urgent).toHaveLength(480);
    r.reminded.length = 0;
    const groupsReminded = new Set<string>();
    let perMin: number[] = [];
    for (let m = 1; m <= 40; m++) {
      r.clock.set(BASE + 2 * MIN + m * MIN);
      const before = r.reminded.length;
      r.svc.tick();
      const n = r.reminded.length - before;
      perMin.push(n);
      for (const x of r.reminded.slice(before)) groupsReminded.add(x.view.conversationId ?? x.view.id);
      expect(n, `phút ${m}`).toBeLessThanOrEqual(MAX_REMINDS_PER_MIN);
    }
    expect(Math.max(...perMin)).toBeLessThanOrEqual(MAX_REMINDS_PER_MIN);
    expect(r.reminded.length, "mỗi nhóm đúng một lời nhắc mỗi mốc (tối đa 3 mốc)").toBeLessThanOrEqual(6 * 3);
    expect(groupsReminded.size, "cả 6 nhóm đều được nhắc ít nhất một lần").toBe(6);
    console.log(`[qa-loss/storm] 6 nhóm × 80 tin khẩn: sau 40 phút bắn ${r.reminded.length} lời nhắc (không phải 480), tối đa ${Math.max(...perMin)}/phút`);
    perMin = [];
  });

  it("bão ngay lúc đang họp (DND): mọi tin vào hộp thư (hold), không tin nào bung; hết họp có bản tóm tắt đủ 500", async () => {
    const r = await rig({ ctx: { dnd: true, dndOwners: ["meeting"] } });
    r.clock.set(BASE); r.svc.tick();
    storm(r, { n: 500, spanMs: 59_000, from: BASE + 30_000 });
    expect(r.store.exportAll()).toHaveLength(500);
    expect(showTimes(r)).toEqual([]);
    r.ctx.dnd = false;
    r.clock.set(BASE + 10 * MIN); r.svc.tick();
    const dg = r.svc.digest();
    expect(dg?.total).toBe(500);
    expect(dg?.groups).toHaveLength(1);
  });

  it("bão rồi phát lại toàn bộ sau 1 giờ (resync Action Center): không nhân đôi, không bung lại", async () => {
    const r = await rig();
    storm(r, { n: 300, spanMs: 50_000 });
    const showsBefore = showTimes(r).length;
    r.clock.advance(HOUR);
    await r.svc.catchUpAll("resume");
    expect(r.store.exportAll()).toHaveLength(300);
    expect(showTimes(r).length, "phát lại không tạo thêm lần kích hoạt").toBe(showsBefore);
    expect(r.store.totals().replayed).toBeGreaterThanOrEqual(300);
  });

  it("bão 500 tin trên kho ĐĨA đã có hàng nghìn tin: vẫn đủ, đúng trần, và đo chi phí luồng chính mỗi tin (nhập + quyết định + đếm)", async () => {
    const work = mkdtempSync(join(tmpdir(), "agent-island-qa-storm-"));
    try {
      const store = await InboxStore.open({ persist: true, dir: join(work, "inbox"), keyWrapper: fakeWrapper(), now: () => BASE + 8 * HOUR, dayOf: utcDay, maxItems: 100_000 });
      expect(store.mode).toBe("disk");
      // Mặc định 3.000 sự kiện (runner CI chậm gấp nhiều lần máy dev: 10.000 mất > 4 phút); QA_RUNS=1000 → quy mô đầy đủ.
      const pre = genStream(77, process.env.QA_RUNS ? 10_000 : 3_000).events.filter((e) => e.role !== "bad");
      for (let i = 0; i < pre.length; i += 200) { store.ingestBatch("pre", pre.slice(i, i + 200).map((e) => e.input)); await new Promise<void>((res) => setImmediate(res)); }
      const before = store.exportAll().length;
      expect(before).toBeGreaterThan(process.env.QA_RUNS ? 5000 : 1500);
      const r = await rig({ store, start: BASE + 8 * HOUR });   // svc.start() quyết định lại các tin ghi sẵn (đang pending)
      const per: number[] = [];
      const t0 = r.clock.now() + 5 * MIN;
      for (let i = 0; i < 500; i++) {
        const at = t0 + Math.floor((i * 59_000) / 500);
        r.clock.set(at);
        const t = performance.now();
        r.toast(toastAt(100_000 + i, at, { ...GROUP, body: `bão đĩa ${i} số ${i * 13}` }));
        per.push(performance.now() - t);
      }
      per.sort((a, b) => a - b);
      const total = per.reduce((x, y) => x + y, 0);
      const p = (q: number) => Math.round(per[Math.min(per.length - 1, Math.floor(per.length * q))]! * 100) / 100;
      expect(store.exportAll().length - before, "đủ 500 tin mới").toBe(500);
      expect(maxPerMinute(showTimes(r).filter((t) => t >= t0))).toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
      expect(store.verifyInvariants()).toEqual([]);
      console.log(`[qa-loss/storm] bão 500 tin trên kho đĩa ${before} tin: p50=${p(0.5)} ms p95=${p(0.95)} max=${p(1)} ms/tin; tổng ${Math.round(total)} ms luồng chính cho 500 tin (≈ ${(total / 590).toFixed(1)}% một lõi trong phút bão)`);
      expect(p(0.95), "mỗi tin xử lý < 1000 ms ở p95 (biên rất rộng: runner CI dùng chung, máy đang chạy nhiều việc; dev đo p95 ≈ 10 ms)").toBeLessThan(1000);
    } finally { try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows giữ tệp */ } }
  }, 180_000);

  it("sau SẬP với hàng trăm tin còn 'pending' của một nhóm: quyết định lại vẫn tuân trần chống bão (≤ 3 bung/cuộc trò chuyện/phút), đủ tin", async () => {
    const r = await rig({ noStart: true });
    for (let i = 0; i < 300; i++) {
      r.store.ingest({
        sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", routeHint: "Zalo.App", logicalSource: "zalo", externalId: `pend|${i}`, kind: "message",
        receivedAt: r.clock.now() - 1000, sender: { name: "Nhóm" }, title: `Nhóm: tin ${i}`, preview: `tin ${i}`, matchText: `tin ${i} chờ`,
        conversation: { key: "Zalo.App|Nhóm", kind: "dm", keyQuality: "derived", title: "Nhóm" }, priority: 2, sensitivity: "none",
      });
    }
    expect(r.store.listPending()).toHaveLength(300);
    await r.svc.start();
    expect(r.store.listPending()).toEqual([]);
    expect(r.store.exportAll()).toHaveLength(300);
    expect(showTimes(r).length, "bung tối đa trần của một cuộc trò chuyện").toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
  });
});
