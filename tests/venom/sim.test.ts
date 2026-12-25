import { describe, expect, it } from "vitest";
import { VENOM_ORB, VENOM_PILL, VENOM_POINTS, createVenom, nextPhase, type VenomSim } from "../../src/core/venom-sim";
import type { VenomBody } from "../../src/core/venom-geometry";

const BODY: VenomBody = { x: 170, y: 8, w: 112, h: 36, r: 18 };
const ROOM = { x: 0, y: 0, w: 452, h: 214 };
const rng = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (s: VenomSim, sec: number, cursor: { x: number; y: number } | null, live = true, t0 = 0, dt = 1 / 60) => {
  let t = t0; for (let i = 0; i < Math.round(sec / dt); i++) { t += dt; s.step({ dt, t, body: BODY, cursor, live, room: ROOM }); } return t;
};
const below = (d: number) => ({ x: 226, y: 44 + d }); // cách mép dưới thân d px

describe("nextPhase", () => {
  it("idle -> seek dưới 150; không live thì đứng yên", () => {
    expect(nextPhase("idle", { d: 149, live: true, settled: true })).toBe("seek");
    expect(nextPhase("idle", { d: 150, live: true, settled: true })).toBe("idle");
    expect(nextPhase("idle", { d: 10, live: false, settled: true })).toBe("idle");
  });
  it("seek: dưới 70 thì vồ; trên 170 hoặc mất live thì rút êm; 150..170 vẫn mò", () => {
    expect(nextPhase("seek", { d: 69, live: true, settled: false })).toBe("grab");
    expect(nextPhase("seek", { d: 160, live: true, settled: false })).toBe("seek");
    expect(nextPhase("seek", { d: 171, live: true, settled: false })).toBe("retract");
    expect(nextPhase("seek", { d: 100, live: false, settled: false })).toBe("retract");
  });
  it("grab: trên 110 thì đứt; mất live thì rút êm, không đứt", () => {
    expect(nextPhase("grab", { d: 110, live: true, settled: false })).toBe("grab");
    expect(nextPhase("grab", { d: 111, live: true, settled: false })).toBe("snap");
    expect(nextPhase("grab", { d: 300, live: false, settled: false })).toBe("retract");
  });
  it("snap chạy hết rồi mới về idle; retract quay lại seek nếu chuột trở lại", () => {
    expect(nextPhase("snap", { d: 20, live: true, settled: false })).toBe("snap");
    expect(nextPhase("snap", { d: 20, live: true, settled: true })).toBe("idle");
    expect(nextPhase("retract", { d: 100, live: true, settled: false })).toBe("seek");
    expect(nextPhase("retract", { d: 500, live: true, settled: true })).toBe("idle");
  });
});

describe("mô phỏng", () => {
  it("số sợi: viên thuốc 5 dày + 4 tơ, bóng 4 + 3, mỗi sợi 10 điểm", () => {
    const p = createVenom(VENOM_PILL, rng()); run(p, 0.5, below(100));
    expect(p.strands.filter((s) => !s.hair)).toHaveLength(5);
    expect(p.strands.filter((s) => s.hair)).toHaveLength(4);
    expect(p.strands[0]!.pts).toHaveLength(2 * VENOM_POINTS);
    const o = createVenom(VENOM_ORB, rng()); run(o, 0.5, below(100));
    expect(o.strands).toHaveLength(7);
  });
  it("mới tạo và chuột ở xa: nghỉ, không có gì để vẽ", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(400));
    expect(s.phase).toBe("idle"); expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull(); expect(s.strands).toHaveLength(0);
  });
  it("mò: sợi mọc ra nhưng đầu sợi chưa tới con trỏ; có chỗ phồng", () => {
    const s = createVenom(VENOM_PILL, rng()); const c = below(110); run(s, 1.5, c);
    expect(s.phase).toBe("seek"); expect(s.mound).not.toBeNull();
    for (const st of s.strands) { const tx = st.pts[2 * VENOM_POINTS - 2]!, ty = st.pts[2 * VENOM_POINTS - 1]!; expect(Math.hypot(tx - c.x, ty - c.y)).toBeGreaterThan(8); }
  });
  it("vồ: sau 0,6 giây mọi đầu sợi dày nằm trong 8 px quanh con trỏ; có tơ ngang", () => {
    const s = createVenom(VENOM_PILL, rng()); const c = below(50); run(s, 1, below(100)); run(s, 0.6, c, true, 1);
    expect(s.phase).toBe("grab"); expect(s.webs.length).toBeGreaterThan(0);
    for (const st of s.strands.filter((x) => !x.hair)) { const tx = st.pts[2 * VENOM_POINTS - 2]!, ty = st.pts[2 * VENOM_POINTS - 1]!; expect(Math.hypot(tx - c.x, ty - c.y)).toBeLessThanOrEqual(8); }
  });
  it("sợi thuôn: bán kính gốc sợi dày trong 1,5..3,2 px, đầu sợi dưới 1,5 px; kéo dãn thì mảnh hơn", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    const near = s.strands.find((x) => !x.hair)!.rad[0]!;
    expect(near).toBeGreaterThanOrEqual(1.5); expect(near).toBeLessThanOrEqual(3.2);
    expect(s.strands.find((x) => !x.hair)!.rad[VENOM_POINTS - 1]!).toBeLessThan(1.5);
    run(s, 0.5, below(105), true, 1.6);
    expect(s.strands.find((x) => !x.hair)!.rad[0]!).toBeLessThan(near);
  });
  it("đứt: có gai (tối đa 5, dài 5..12), rồi mọi thứ lặn hết trong 2,5 giây", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1); run(s, 0.1, below(140), true, 1.6);
    expect(s.phase).toBe("snap");
    run(s, 0.4, below(400), true, 1.7);
    expect(s.spikes.length).toBeGreaterThan(0); expect(s.spikes.length).toBeLessThanOrEqual(5);
    for (const k of s.spikes) { expect(k.len).toBeGreaterThanOrEqual(0); expect(k.len).toBeLessThanOrEqual(12); }
    run(s, 2.5, below(400), true, 2.1);
    expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull();
  });
  it("gai ở mép trên không vượt khỏi room (chỉ có 8 px tới mép màn hình)", () => {
    const s = createVenom(VENOM_PILL, rng(7)); const above = { x: 226, y: 2 };
    run(s, 1, above); run(s, 0.1, { x: 226, y: 200 }, true, 1); run(s, 0.4, { x: 226, y: 400 }, true, 1.1);
    for (const k of s.spikes) expect(k.y + k.ny * k.len).toBeGreaterThanOrEqual(ROOM.y);
  });
  it("mất live khi đang giữ: rút êm, không gai, về nghỉ trong 0,5 giây", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    run(s, 0.05, below(50), false, 1.6); expect(s.phase).toBe("retract");
    run(s, 0.5, null, false, 1.65); expect(s.spikes).toHaveLength(0); expect(s.atRest()).toBe(true);
  });
  it("chuột nằm trong thân: đầu sợi kẹp trên mép thân, không chui vào trong", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1); run(s, 0.6, { x: 226, y: 26 }, true, 1.6);
    for (const st of s.strands) { const ty = st.pts[2 * VENOM_POINTS - 1]!; expect(ty).toBeGreaterThanOrEqual(BODY.y - 1); const tx = st.pts[2 * VENOM_POINTS - 2]!; const inside = tx > BODY.x + 2 && tx < BODY.x + BODY.w - 2 && ty > BODY.y + 2 && ty < BODY.y + BODY.h - 2; expect(inside).toBe(false); }
  });
  it("dt rất lớn vẫn hữu hạn và trong tầm (kẹp về 1/30 giây)", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100));
    s.step({ dt: 5, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    s.step({ dt: 0, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    for (const st of s.strands) for (const v of st.pts) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThan(-50); expect(v).toBeLessThan(600); }
  });
  it("bounds() bao mọi điểm sợi và nằm trong room", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    const b = s.bounds()!;
    for (const st of s.strands) for (let i = 0; i < VENOM_POINTS; i++) { expect(st.pts[2 * i]!).toBeGreaterThanOrEqual(b.x); expect(st.pts[2 * i + 1]!).toBeLessThanOrEqual(b.y + b.h); }
    expect(b.x).toBeGreaterThanOrEqual(ROOM.x); expect(b.y + b.h).toBeLessThanOrEqual(ROOM.y + ROOM.h);
  });
  it("cùng hạt giống cho cùng kết quả", () => {
    const a = createVenom(VENOM_PILL, rng(3)), b = createVenom(VENOM_PILL, rng(3)); run(a, 1.2, below(90)); run(b, 1.2, below(90));
    expect(Array.from(a.strands[0]!.pts)).toEqual(Array.from(b.strands[0]!.pts));
  });
});
