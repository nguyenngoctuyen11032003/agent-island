import { describe, expect, it } from "vitest";
import { VENOM_COIL, VENOM_POINTS, VENOM_REACH, createVenom, type VenomSim } from "../../src/core/venom-sim";
import type { VenomBody } from "../../src/core/venom-geometry";

const BODY: VenomBody = { x: 170, y: 8, w: 112, h: 36, r: 18 };
const ROOM = { x: 0, y: 0, w: 452, h: 214 };
const rng = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
type P = { x: number; y: number };
const run = (s: VenomSim, sec: number, cursor: P | null, live = true, t0 = 0, dt = 1 / 60) => {
  let t = t0; for (let i = 0; i < Math.round(sec / dt); i++) { t += dt; s.step({ dt, t, body: BODY, cursor, live, room: ROOM }); } return t;
};
const below = (d: number) => ({ x: 226, y: 44 + d }); // cách mép dưới thân d px
const on = (s: VenomSim) => s.strands.filter((x) => x.on);
const reach = (s: VenomSim) => on(s).filter((x) => x.kind === "reach");
const tip = (p: Float32Array) => ({ x: p[2 * VENOM_POINTS - 2]!, y: p[2 * VENOM_POINTS - 1]! });
const gap = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

describe("mô phỏng", () => {
  it("mới tạo và chuột ở xa: nghỉ, không có gì để vẽ", () => {
    const s = createVenom(rng()); run(s, 1, below(400));
    expect(s.phase).toBe("idle"); expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull(); expect(on(s)).toHaveLength(0);
  });
  it("trong vùng cảm nhận nhưng ngoài tầm phóng: chỉ tua nhỏ, chưa chạm con trỏ", () => {
    const s = createVenom(rng()); const c = below(120); run(s, 0.8, c);
    expect(s.phase).toBe("seek"); expect(reach(s)).toHaveLength(0); expect(on(s).length).toBeGreaterThan(0);
    for (const st of on(s)) expect(gap(tip(st.pts), c)).toBeGreaterThan(8);
  });
  it("phóng lần lượt từng sợi cách nhau 30..60 ms, 2..6 sợi tùy khoảng cách", () => {
    const s = createVenom(rng()); run(s, 0.025, below(20)); expect(reach(s)).toHaveLength(1);
    run(s, 0.6, below(20)); expect(reach(s)).toHaveLength(VENOM_REACH);
    const far = createVenom(rng()); run(far, 0.8, below(99)); expect(reach(far)).toHaveLength(2);
  });
  it("lò xo phóng: lấy đà lùi nhẹ rồi vọt tới, đầu sợi bám vào vòng quanh con trỏ", () => {
    const s = createVenom(rng()); const c = below(60);
    run(s, 1 / 60, c); const first = tip(reach(s)[0]!.pts); expect(first.y).toBeLessThan(44);
    run(s, 0.8, c);
    for (const st of reach(s)) { expect(st.state).toBe("held"); expect(gap(tip(st.pts), c)).toBeLessThanOrEqual(30); }
  });
  it("giữ: nhiều vòng elip quấn quanh mũi tên, chừa đầu nhọn; có cầu tơ giữa các sợi", () => {
    const s = createVenom(rng()); const c = below(50); run(s, 1.2, c);
    const coiled = on(s).filter((x) => x.coilN > 0);
    expect(coiled.length).toBeGreaterThanOrEqual(3); expect(s.webCount).toBeGreaterThan(0);
    for (const st of coiled) {
      expect(st.coilN).toBe(VENOM_COIL); expect(st.front.includes(1)).toBe(true); expect(st.front.includes(0)).toBe(true);
      for (let i = 0; i < VENOM_COIL; i++) { const q = { x: st.coil[2 * i]!, y: st.coil[2 * i + 1]! }; expect(gap(q, c)).toBeGreaterThan(5); expect(gap(q, c)).toBeLessThan(40); }
    }
  });
  it("kéo dãn thì sợi mảnh đi, gốc loe to hơn giữa sợi", () => {
    const s = createVenom(rng()); run(s, 1, below(40));
    const st = reach(s).find((x) => x.state === "held")!;
    const mid = st.rad[VENOM_POINTS >> 1]!;
    expect(st.rad[0]!).toBeGreaterThan(mid);
    run(s, 0.1, below(75), true, 1);
    expect(st.kind).toBe("reach"); expect(st.stretch).toBeGreaterThan(1.1); expect(st.rad[VENOM_POINTS >> 1]!).toBeLessThan(mid); expect(st.fray).toBeGreaterThan(0);
  });
  it("kéo quá xa: thắt đứt thành hai mảnh, có gợn trên mép, gai nhọn còn lại hơn 2 giây rồi lặn hết", () => {
    const s = createVenom(rng()); run(s, 1, below(50)); run(s, 0.2, below(165), true, 1);
    expect(s.phase).toBe("snap"); expect(reach(s)).toHaveLength(0);
    expect(on(s).filter((x) => x.kind === "piece").length).toBeGreaterThan(2);
    expect(s.ripples.some((r) => r.on)).toBe(true);
    run(s, 1.5, below(400), true, 1.2);
    const spikes = s.spikes.filter((k) => k.on);
    expect(spikes.length).toBeGreaterThanOrEqual(8); expect(s.atRest()).toBe(false);
    expect(spikes.some((k) => Math.hypot(k.tx - k.x, k.ty - k.y) > 9)).toBe(true);
    for (const k of spikes) expect(k.ty).toBeGreaterThanOrEqual(ROOM.y);
    run(s, 1.7, below(400), true, 2.7);
    expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull(); expect(s.phase).toBe("idle"); expect(s.webCount).toBe(0);
  });
  it("mất live khi đang giữ: rút êm, về nghỉ trong 1,2 giây", () => {
    const s = createVenom(rng()); run(s, 1, below(50));
    run(s, 0.05, below(50), false, 1); expect(s.phase).toBe("retract"); expect(reach(s)).toHaveLength(0);
    run(s, 1.2, null, false, 1.05); expect(s.atRest()).toBe(true);
  });
  it("chuột chui vào thân: nuốt hết sợi, không quấn trên đảo", () => {
    const s = createVenom(rng()); run(s, 1, below(50)); run(s, 1.2, { x: 226, y: 26 }, true, 1);
    expect(reach(s)).toHaveLength(0); expect(s.atRest()).toBe(true);
  });
  it("tua lúc rảnh: nhú 2..3 tua, trôi rồi lặn hết, không cần con trỏ", () => {
    const s = createVenom(rng()); s.probe(BODY);
    expect(on(s).length).toBeGreaterThanOrEqual(2); expect(on(s).length).toBeLessThanOrEqual(3);
    run(s, 0.4, null, false); expect(s.phase).toBe("probe"); expect(s.urgent).toBe(false);
    run(s, 2, null, false, 0.4); expect(s.atRest()).toBe(true);
  });
  it("sợi và vòng quấn không vượt khỏi room (mép trên chỉ cách màn hình 8 px)", () => {
    const s = createVenom(rng(7)); run(s, 1, { x: 226, y: 2 }); s.probe(BODY); run(s, 0.3, { x: 226, y: 200 }, true, 1);
    for (const st of on(s)) {
      for (let i = 1; i < st.pts.length; i += 2) expect(st.pts[i]!).toBeGreaterThanOrEqual(ROOM.y);
      for (let i = 0; i < st.coilN; i++) expect(st.coil[2 * i + 1]!).toBeGreaterThanOrEqual(ROOM.y);
    }
  });
  it("dt rất lớn hoặc bằng 0 vẫn hữu hạn và trong tầm", () => {
    const s = createVenom(rng()); run(s, 1, below(50));
    s.step({ dt: 5, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    s.step({ dt: 0, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    for (const st of on(s)) for (const v of st.pts) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(452); }
  });
  it("bounds() bao mọi điểm sợi và vòng quấn", () => {
    const s = createVenom(rng()); run(s, 1, below(50));
    const b = s.bounds()!;
    for (const st of on(s)) {
      for (let i = 0; i < VENOM_POINTS; i++) { expect(st.pts[2 * i]!).toBeGreaterThanOrEqual(b.x); expect(st.pts[2 * i + 1]!).toBeLessThanOrEqual(b.y + b.h); }
      for (let i = 0; i < st.coilN; i++) expect(st.coil[2 * i + 1]!).toBeLessThanOrEqual(b.y + b.h);
    }
  });
  it("cùng hạt giống cho cùng kết quả", () => {
    const a = createVenom(rng(3)), b = createVenom(rng(3)); run(a, 1.2, below(60)); run(b, 1.2, below(60));
    expect(Array.from(a.strands[0]!.pts)).toEqual(Array.from(b.strands[0]!.pts));
  });
});
