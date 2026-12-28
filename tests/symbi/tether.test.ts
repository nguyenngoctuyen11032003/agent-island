// Thú cưng làm con trỏ: chuột đi tới đâu thân bị kéo sát theo tới đó, trừ lúc ngủ, được vuốt, né menu.
import { describe, expect, it } from "vitest";
import { createSymbiBrain, TETHER, type BrainOptions, type SymbiBrain } from "../../src/core/symbi/brain";
import { createBeast } from "../../src/core/symbi/beast";
import { DEFAULT_SYMBI, petAsCursor, SYMBI_KINDS, type SymbiKind } from "../../src/core/symbi/types";

const seeded = (r = 7) => () => (r = (r * 16807) % 2147483647) / 2147483647, ROOM = { x: 0, y: 0, width: 1920, height: 1080 };
const make = (kind: SymbiKind, o: Partial<BrainOptions> = {}) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded(), asCursor: true, ...o }); b.room(ROOM); b.pointer(900, 500, 0); still(b, 1); return b; };
const still = (b: SymbiBrain, sec: number, each?: () => void) => { for (let i = 0; i < sec * 60; i++) { b.step(1 / 60); each?.(); } };
/** đi theo đường `at` trong `sec` giây; gọi each sau mỗi khung */
const ride = (b: SymbiBrain, sec: number, at: (t: number) => readonly [number, number], each: (t: number) => void = () => {}, hz = 60) => { for (let i = 1; i <= sec * hz; i++) { const [x, y] = at(i / hz); b.pointer(Math.round(x), Math.round(y), 5000 + (i * 1000) / hz); b.step(1 / hz); each(i / hz); } };
/** bàn chân cách điểm trỏ (px) */
const gap = (b: SymbiBrain, s = 1) => Math.hypot(b.frame.x - b.frame.cx, b.frame.y + 21 * s - b.frame.cy);

describe.each(SYMBI_KINDS)("thú cưng làm con trỏ: %s", (kind) => {
  const reach = 54 * TETHER.leash[kind];
  it("rê nhanh chậm đủ hướng: không bao giờ tụt lại quá một gang", () => {
    for (const v of [80, 400, 1200, 4000]) for (let d = 0; d < 8; d++) {
      const b = make(kind), a = (d * Math.PI) / 4, sec = Math.min(0.8, 380 / v); let far = 0;
      ride(b, sec, (t) => [900 + Math.cos(a) * v * t, 500 + Math.sin(a) * v * t], () => { far = Math.max(far, gap(b)); });
      expect(far, `${v}px/s hướng ${d}`).toBeLessThan(reach + Math.min(TETHER.stretch, v * 0.03) + 3);
    }
  });
  it("chuột dừng: 0,15 giây là tới nơi, không lố, rồi đứng yên hẳn", () => {
    const b = make(kind), was: number[] = []; ride(b, 0.3, (t) => [900 + 1500 * t, 500]); still(b, 0.15); expect(gap(b)).toBeLessThan(reach + 2);
    still(b, 0.2, () => was.push(b.frame.x)); for (let i = 1; i < was.length; i++) expect(was[i]!).toBeGreaterThan(was[i - 1]! - 0.5); expect(was.at(-1)!).toBeLessThan(b.frame.cx - reach * 0.7);
    still(b, 0.6); const x = b.frame.x; still(b, 0.3); expect(Math.abs(b.frame.x - x)).toBeLessThan(1);
  });
  // chủ dự án muốn mèo và chó đi lên, đi xuống thì đứng thẳng phía sau mà vỗ; Umbra vẫn đứng lệch
  it("rê lên: Umbra lệch sang một bên; mèo và chó đứng thẳng ngay phía sau", () => { const b = make(kind); ride(b, 0.5, (t) => [900, 500 - 700 * t], (t) => { const dx = Math.abs(b.frame.x - b.frame.cx); if (t > 0.15 && kind === "venom") expect(dx).toBeGreaterThan(reach * 0.7); if (t > 0.3 && kind !== "venom") { expect(dx).toBeLessThan(9); expect(b.frame.y + 21).toBeGreaterThan(b.frame.cy + 5); } }); });
  it("30, 60, 144 khung/giây đi như nhau", () => {
    const end = (hz: number) => { const b = make(kind); ride(b, 1, (t) => [900 + Math.sin(t * 5) * 300, 500 + Math.sin(t * 9) * 120], undefined, hz); return b.frame; }, a = end(60);
    for (const hz of [30, 144]) { const c = end(hz); expect(Math.hypot(c.x - a.x, c.y - a.y)).toBeLessThan(6); }
  });
  // trước đây choáng thì nằm lại chỗ cũ 3,4 giây trong khi con trỏ đi mất: chủ dự án muốn thao tác nào cũng đáp ngay, mà con vật này đang là con trỏ
  it("lắc mạnh: vẫn choáng mà vẫn theo con trỏ; hết choáng không giật", () => {
    const b = make(kind); b.demo("dizzy"); still(b, 0.2); let far = 0; ride(b, 1, (t) => [900 + 500 * t, 500], () => { far = Math.max(far, gap(b)); }); expect(b.frame.act).toBe("dizzy"); expect(far).toBeLessThan(reach + TETHER.stretch + 3);
    let most = 0, px = b.frame.x; for (let i = 0; i < 300 && b.frame.act === "dizzy"; i++) b.step(1 / 60); still(b, 0.7, () => { most = Math.max(most, Math.abs(b.frame.x - px)); px = b.frame.x; }); expect(gap(b)).toBeLessThan(reach + 8); expect(most).toBeLessThan(60);
  });
  it("đang ngủ mà chuột đi: 0,7 giây sau đã ở cạnh con trỏ", () => { const b = make(kind, { sleepSec: 10 }); still(b, 14); expect(b.frame.act).toBe("sleep"); ride(b, 0.7, (t) => [900 + 400 * Math.min(1, t * 3), 500]); expect(gap(b)).toBeLessThan(reach + 30); });
  it("con trỏ nhảy sang chỗ xa: chạy tới, không hiện ra ở đó", () => { const b = make(kind); b.pointer(1700, 800, 9000); let px = b.frame.x, most = 0; still(b, 0.6, () => { most = Math.max(most, Math.abs(b.frame.x - px)); px = b.frame.x; }); expect(most).toBeLessThan(75); expect(gap(b)).toBeLessThan(reach + 8); });
  it("sát mép và góc màn hình: không ra ngoài, không rung", () => {
    for (const [x, y] of [[2, 2], [1917, 2], [2, 1077], [1917, 1077]] as const) { const b = make(kind); ride(b, 0.4, (t) => [900 + (x - 900) * Math.min(1, t * 3), 500 + (y - 500) * Math.min(1, t * 3)]); still(b, 1.2); const f = b.frame; expect(f.x).toBeGreaterThan(25); expect(f.x).toBeLessThan(1895); expect(f.y).toBeGreaterThan(40); expect(f.y).toBeLessThan(1055); const at = [f.x, f.y]; still(b, 0.1); expect(Math.hypot(f.x - at[0]!, f.y - at[1]!)).toBeLessThan(1); }
  });
  it("sang màn hình khác: trượt qua, không nhảy", () => { const b = make(kind); let px = b.frame.x, most = 0; ride(b, 1, (t) => { const x = 1500 + 900 * t; b.room(x < 1920 ? ROOM : { x: 1920, y: 0, width: 1920, height: 1080 }); return [x, 500]; }, (t) => { if (t > 0.3) most = Math.max(most, Math.abs(b.frame.x - px)); px = b.frame.x; }); expect(most).toBeLessThan(34); });
  it("lướt qua ô chữ, dừng ở ô chữ, đang gõ: vẫn ở sát con trỏ; dừng lâu thì yên lặng", () => {
    const b = make(kind); b.shape("text"); ride(b, 1, (t) => [900 + 300 * t, 500]); expect(b.frame.quiet).toBeLessThan(0.02); expect(gap(b)).toBeLessThan(reach + 14); still(b, 4); expect(b.frame.quiet).toBeGreaterThan(0.6); b.shape("hidden"); still(b, 1); expect(b.frame.quiet).toBeGreaterThan(0.9); if (kind !== "venom") expect(gap(b)).toBeLessThan(reach + 14);
  });
  it("làm việc với chuột cả phút vẫn không nép; cỡ 50% và 200% cũng bám sát", () => {
    const b = make(kind); ride(b, 25, (t) => [900 + Math.sin(t * 2) * 300, 500]); expect(b.frame.quiet).toBe(0);
    for (const s of [0.5, 2]) { const c = make(kind, { scale: s }); ride(c, 0.6, (t) => [900 + 700 * t, 500]); expect(gap(c, s)).toBeLessThan(reach * s + 22); }
  });
  it("nằm góc màn hình thì không bị kéo đi", () => { const b = make(kind, { mode: "corner" }); still(b, 3); const x = b.frame.x; ride(b, 0.5, (t) => [900 - 600 * t, 500]); expect(Math.abs(b.frame.x - x)).toBeLessThan(2); });
  it("con trỏ áp mép trên (thẻ, thanh tiêu đề): thân đứng sang bên, không nằm ngay dưới chỗ đang trỏ", () => {
    for (const y of [2, 10, 30]) {
      const b = make(kind); ride(b, 0.5, (t) => [900, 500 + (y - 500) * Math.min(1, t * 2.5)]); still(b, 0.3); expect(Math.abs(b.frame.x - b.frame.cx), `nghỉ y=${y}`).toBeGreaterThan(reach * 0.75);
      ride(b, 1, (t) => [900 + 300 * t, y], (t) => { if (t > 0.3) expect(Math.abs(b.frame.x - b.frame.cx), `đi y=${y}`).toBeGreaterThan(reach * 0.6); }); still(b, 3); expect(Math.abs(b.frame.x - b.frame.cx)).toBeGreaterThan(reach * 0.75);
    }
  });
  it("lắc mạnh sát mép: choáng vẫn nằm trong màn hình", () => {
    let dizzy = 0; const T = 0.2;
    for (const [x, y, ax, ay] of [[900, 5, 0, 1], [5, 500, 1, 0], [900, 1075, 0, -1], [1915, 500, -1, 0]] as const) for (let p = 0; p < 10; p++) {
      const at = (t: number) => { const u = ((t / T + p / 10) % 1) * 2, d = 500 * (u < 1 ? u : 2 - u); return [x + ax * d, y + ay * d] as const; };
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded(), asCursor: true }), seen = () => { const f = b.frame; if (f.act === "dizzy") dizzy++; expect(Math.min(f.x, 1920 - f.x)).toBeGreaterThan(20); expect(Math.min(f.y, 1080 - f.y)).toBeGreaterThan(20); };
      b.room(ROOM); b.pointer(...at(0), 0); still(b, 1); ride(b, 1.2, at, seen); still(b, 1, seen);
    }
    expect(dizzy).toBeGreaterThan(1000);
  });
  it("đang nằm góc hoặc đi thường mà bật làm con trỏ: chạy tới, không hiện ra ở đó", () => {
    const o = { scale: 1, sleepSec: 300, calm: false, kind, rand: seeded() }, b = make(kind, { mode: "corner" }); still(b, 3); b.options({ ...o, mode: "follow", asCursor: true });
    let px = b.frame.x, py = b.frame.y, most = 0; still(b, 1, () => { most = Math.max(most, Math.hypot(b.frame.x - px, b.frame.y - py)); px = b.frame.x; py = b.frame.y; }); expect(most).toBeLessThan(110); expect(gap(b)).toBeLessThan(reach + 8);
  });
  it("rê thẳng xuống rồi dừng: đã đứng sẵn đúng chỗ, không tự lết thêm", () => { for (const v of [150, 900]) { const b = make(kind); ride(b, Math.min(1.5, 450 / v), (t) => [900, 500 + v * t]); still(b, 0.25); const x = b.frame.x; if (kind === "venom") expect(Math.abs(x - b.frame.cx)).toBeGreaterThan(reach * 0.6); else { expect(Math.abs(x - b.frame.cx)).toBeLessThan(9); expect(b.frame.y + 21).toBeLessThan(b.frame.cy - 5); } still(b, 1.2); expect(Math.abs(b.frame.x - x), `${v}px/s`).toBeLessThan(8); } });
  it("con trỏ lấn vào chân: lùi ra", () => { const b = make(kind), x = b.frame.x, y = b.frame.y + 21; ride(b, 0.2, (t) => [900 + (x - 900) * t * 5, 500 + (y - 500) * t * 5]); still(b, 0.3); expect(gap(b)).toBeGreaterThan(reach - 2); });
  it("đang được vuốt mà con trỏ đi xa, vừa mở mắt mà con trỏ đang đi: thôi ngay để theo", () => {
    const b = make(kind); b.demo("purr"); still(b, 0.35); ride(b, 0.5, (t) => [900 + 800 * t, 500]); expect(b.frame.act).not.toBe("purr"); still(b, 0.7); expect(gap(b)).toBeLessThan(reach + 8);
    const c = make(kind, { sleepSec: 10 }); still(c, 14); expect(c.frame.act).toBe("sleep"); ride(c, 0.6, (t) => [900 + 500 * t, 500]); expect(["sleep", "wake"]).not.toContain(c.frame.act);
  });
  it("chuột loạn xạ, bấm, cuộn: số luôn hữu hạn", () => {
    const r = seeded(99), b = make(kind); for (let i = 0; i < 4000; i++) { if (r() < 0.6) b.pointer(Math.round(r() * 1919), Math.round(r() * 1079), 5000 + i * 16); if (r() < 0.05) b.button(r() < 0.5 ? "left" : "right", r() < 0.5); if (r() < 0.03) b.wheel(r() * 6 - 3); if (r() < 0.02) b.shape((["arrow", "text", "wait", "hidden"] as const)[Math.floor(r() * 4)]!); const f = b.step(r() < 0.1 ? 0.13 : 1 / 60); expect(Number.isFinite(f.x + f.y + f.vx + f.vy)).toBe(true); }
  });
});

it("chỉ làm con trỏ khi đang bật và đi theo chuột", () => {
  const on = { ...DEFAULT_SYMBI, pet: true, hideCursor: true, mode: "follow" as const }; expect(petAsCursor(on)).toBe(true);
  for (const off of [{ pet: false }, { hideCursor: false }, { mode: "corner" as const }]) expect(petAsCursor({ ...on, ...off })).toBe(false);
});
it("mèo và chó vụt theo con trỏ 4000 px/s: chân không giãn quá tầm", () => {
  for (const kind of ["cat", "dog"] as const) { const b = make(kind), c = createBeast(kind, seeded()); let most = 0; still(b, 0.5, () => c.step(b.frame, 1)); ride(b, 0.2, (t) => [500 + 4000 * t, 500], () => { c.step(b.frame, 1); for (const p of c.paws) most = Math.max(most, Math.hypot(p.px - p.jx, p.py - p.jy)); }); expect(most).toBeLessThan(kind === "cat" ? 27 : 31); }
});
