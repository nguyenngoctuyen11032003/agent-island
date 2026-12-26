import { describe, expect, it } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { slices } from "../../src/core/symbi/flow";
import { createGovernor, type Governor, type Quality } from "../../src/core/symbi/governor";
import { createPulse } from "../../src/core/symbi/pulse";
import type { SymbiFrame } from "../../src/core/symbi/types";

/** chạy `sec` giây; cost: ms một khung cần ở mức đang chọn. Khung không kịp thì rơi vào nhịp màn hình kế tiếp */
function live(g: Governor, hz: number, sec: number, cost: (q: Quality) => number): Quality[] {
  const seen: Quality[] = [], beat = 1000 / hz;
  for (let t = 0; t < sec * 1000; ) { const c = cost(g.q), gap = beat * Math.max(g.q.every, Math.ceil(c / beat)); g.feed(gap, c); seen.push({ ...g.q }); t += gap; }
  return seen;
}
const steps = (s: Quality[]) => s.filter((q, i) => i && (q.detail !== s[i - 1]!.detail || q.every !== s[i - 1]!.every)).length;

describe("bộ tự hạ chất lượng", () => {
  it("máy khỏe: giữ đủ hình; 60, 75, 100 Hz vẽ đủ nhịp, màn hình nhanh hơn thì cách nhịp mà vẫn từ 58 khung/giây", () => {
    for (const [hz, every] of [[59.94, 1], [60, 1], [75, 1], [100, 1], [120, 2], [144, 2], [165, 2], [240, 4]] as const) { const g = createGovernor(hz); live(g, hz, 20, () => 1.5); expect(g.q, String(hz)).toEqual({ detail: 2, res: 1, every }); expect(hz / every).toBeGreaterThanOrEqual(58); }
  });
  it("60 Hz mà đuối: bớt lớp sáng, rồi độ phân giải, sau cùng mới tới nhịp; không bao giờ dưới 29 khung/giây", () => {
    const g = createGovernor(60), s = live(g, 60, 30, () => 25), first = (f: (q: Quality) => boolean) => s.findIndex(f);
    expect(first((q) => q.detail === 1)).toBeGreaterThan(0); expect(first((q) => q.res < 1)).toBeGreaterThan(first((q) => q.detail === 1)); expect(first((q) => q.every > 1)).toBeGreaterThan(first((q) => q.detail === 0 && q.res <= 0.55));
    expect(g.q).toEqual({ detail: 0, res: 0.55, every: 2 });
  });
  it("144 Hz mà nét vẽ hơi nặng: đã vẽ cách nhịp nên vẫn đủ hình, trên 60 khung/giây", () => {
    const g = createGovernor(144); live(g, 144, 20, () => 5.5); expect(g.q).toEqual({ detail: 2, res: 1, every: 2 });
  });
  it("một cú khựng lẻ, hay vừa nghỉ dậy, không làm hạ mức", () => {
    const g = createGovernor(60); for (let i = 0; i < 1200; i++) { if (i % 300 === 299) g.rest(); g.feed(i % 120 === 60 ? 90 : i % 300 === 0 ? 400 : 16.7, 2); } expect(g.level).toBe(0);
  });
  it("hết đuối thì lên lại chậm, độ phân giải trượt êm", () => {
    const g = createGovernor(60); live(g, 60, 12, () => 25); const low = g.level; expect(low).toBeGreaterThan(3);
    live(g, 60, 5, () => 1); expect(g.level).toBe(low); const s = live(g, 60, 60, () => 1); expect(g.q).toEqual({ detail: 2, res: 1, every: 1 });
    for (let i = 1; i < s.length; i++) expect(Math.abs(s[i]!.res - s[i - 1]!.res)).toBeLessThanOrEqual(0.051);
  });
  it("ở ranh giới (mức cao thì đuối, mức thấp thì thừa) không nhấp nháy qua lại", () => {
    const g = createGovernor(60), heavy = (q: Quality) => (q.detail === 2 ? 20 : 3); live(g, 60, 60, heavy); expect(steps(live(g, 60, 300, heavy))).toBeLessThanOrEqual(8);
  });
  it("sang màn hình khác tần số thì tính lại từ đầu", () => { const g = createGovernor(60); live(g, 60, 12, () => 25); g.screen(144); expect(g.level).toBe(0); expect(g.q.every).toBe(2); });
});

describe("nhịp thật của màn hình", () => {
  /** chạy như lớp phủ: nhịp thật `real`, main báo `said`, mỗi khung vẽ hết `cost` ms */
  const live = (real: number, said: number, sec: number, cost: number, /** ms ngoài phần đo được (tô, ghép hình) ở một mức */ extra: (q: Quality) => number = () => 0) => {
    const g = createGovernor(), p = createPulse(), beat = 1000 / real; let skip = 0, frames = 0, last = 0, from = 0;
    for (let t = 0, was = 0; t < sec * 1000; ) { g.screen(p.hz(said)); let used = 0, late = 0; if (++skip >= Math.max(g.q.every, p.room)) { skip = 0; used = cost; late = extra(g.q); if (last && p.room === 1) g.feed(t - last, cost); last = t; if (t > (sec - 2) * 1000) { frames++; from ||= t; } } was = t; t += beat * Math.max(1, Math.ceil((used + late) / beat)); p.feed(t - was, used > 0); }
    return { g, hz: p.hz(said), fps: frames / 2 };
  };
  it("màn hình chạy 60 mà main báo 144: nhận ra 60, giữ đủ hình, đủ 60 khung/giây", () => { const r = live(60, 144, 8, 3); expect(r.hz).toBeCloseTo(60, 0); expect(r.g.level).toBe(0); expect(r.fps).toBeGreaterThan(57); });
  it("vẽ nặng thì không nhận nhầm là màn hình chậm: vẫn hạ mức", () => { const r = live(60, 60, 8, 25); expect(r.hz).toBe(60); expect(r.g.level).toBeGreaterThan(0); expect(live(144, 144, 8, 12).hz).toBe(144); });
  it("nặng ở phần không đo được (tô, ghép hình): vẫn hạ mức chứ không coi là màn hình chậm", () => {
    const r = live(60, 60, 12, 6, (q) => 20 * (q.detail / 2) * q.res ** 2); expect(r.hz).toBe(60); expect(r.g.level).toBeGreaterThan(0); expect(r.fps).toBeGreaterThan(57);
  });
  it("màn hình 30 Hz thật mà báo 60: nhận ra, vẫn đủ hình", () => { const r = live(30, 60, 25, 3); expect(r.hz).toBeCloseTo(30, 0); expect(r.g.level).toBe(0); expect(r.fps).toBeGreaterThan(28); });
  it.each([[100, 120], [144, 180], [200, 240]])("nhịp thật %i mà báo %i: vẫn từ 58 khung/giây", (real, said) => { expect(live(real, said, 8, 1.5).fps).toBeGreaterThanOrEqual(58); });
  it("máy đuối tới mức nào cũng không tin là màn hình chậm, và luôn hạ được tới mức thưa nhất", () => { for (const ms of [12, 18, 30]) { const r = live(144, 144, 20, 8, () => ms); expect(r.hz).toBe(144); expect(r.g.q.every, String(ms)).toBe(4); } });
  it("báo đúng thì tin số báo; vài nhịp hụt lúc đang đo không đổi; đo xong thì thôi, đổi màn hình thì đo lại, chạy lâu trên màn hình nhanh thì sau lần nghỉ cũng đo lại", () => {
    for (const hz of [60, 120, 144]) expect(live(hz, hz, 4, 1).hz).toBe(hz);
    const p = createPulse(), beat = (ms: number, n: number) => { for (let i = 0; i < n; i++) p.feed(ms, false); };
    p.hz(144); expect(p.room).toBe(3); beat(13.9, 3); beat(6.94, 4); expect([p.hz(144), p.room]).toEqual([144, 1]); beat(16.7, 60); p.rest(); expect([p.hz(144), p.room]).toEqual([144, 1]);
    expect(p.hz(120)).toBe(120); expect(p.room).toBe(3); for (let i = 0; i < 40; i++) p.feed(16.7, i % 2 === 0); expect(p.room).toBe(3); beat(16.7, 7); expect(p.hz(120)).toBeCloseTo(60, 0);
    beat(16.7, 4000); expect(p.room).toBe(1); p.rest(); expect(p.room).toBe(3); beat(8.33, 7); expect([p.hz(120), p.room]).toEqual([120, 1]);
  });
});

describe("khung trễ", () => {
  const frames = (dt: number) => { const b = createSymbiBrain({ scale: 1, sleepSec: 30, mode: "follow", calm: false }); b.pointer(500, 500, 0); for (let i = 0; i < 90; i++) b.step(1 / 60); const was = { ...b.frame }; b.pointer(520, 505, 1600); b.button("left", true); return { was, f: { ...b.step(dt) } as SymbiFrame }; };
  it("khung thường đi nguyên; khung trễ chia thành bước ngắn, nối liền và cộng lại đủ thời gian", () => {
    const a = frames(1 / 60); expect(slices(a.was, a.f)).toEqual([a.f]);
    const { was, f } = frames(0.12), s = slices(was, f); expect(s.length).toBe(5); expect(s.reduce((t, x) => t + x.dt, 0)).toBeCloseTo(f.dt, 6); expect(s.at(-1)).toMatchObject({ x: f.x, y: f.y, cx: f.cx, at: f.at, life: f.life });
    let x = was.x; const far = Math.abs(f.x - was.x) / s.length; for (const k of s) { expect(Math.abs(k.x - x)).toBeLessThanOrEqual(far + 1e-6); x = k.x; }
    expect(s.map((k) => k.hits.length)).toEqual([1, 0, 0, 0, 0]);
  });
  it("khung đầu tiên không có gì để nối: giữ nguyên", () => { const { f } = frames(0.1); expect(slices(null, f)).toEqual([f]); });
});
