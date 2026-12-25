import { describe, expect, it } from "vitest";
import { createVenomLoop, type LoopHost } from "../../src/renderer/venom/loop";
import { VENOM, type VenomScene } from "../../src/core/venom-scene";

const SCENE: VenomScene = { bodies: [{ x: 170, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [{ x: 0, y: 150, w: 100, h: 60 }], active: true };
function setup(o: { lowEnd?: boolean } = {}) {
  let q: { at: number; cb: (ms: number) => void }[] = []; const log: string[] = []; const waits: number[] = []; let seed = 1; let now = 0;
  const host: LoopHost = {
    raf: (cb, ms) => { waits.push(ms); q.push({ at: now + ms, cb }); return q.length; }, cancel: () => { q = []; }, now: () => now,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647, clear: () => log.push("clear"), paint: (sim) => log.push(`paint ${sim.phase}`), size: () => ({ x: 0, y: 0, w: 452, h: 214 }),
  };
  const spin = (ms: number) => { const end = now + ms; for (;;) { q.sort((a, b) => a.at - b.at); if (!q.length || q[0]!.at > end) break; const n = q.shift()!; now = Math.max(now, n.at); n.cb(now); } now = end; };
  /** bỏ qua hẹn giờ, gọi mọi khung đang chờ mỗi `step` ms */
  const force = (ms: number, step: number) => { for (let t = 0; t < ms; t += step) { now += step; const cbs = q; q = []; for (const c of cbs) c.cb(now); } };
  const paints = () => log.filter((l) => l.startsWith("paint")).length;
  return { loop: createVenomLoop(host, o), log, waits, spin, force, paints, queued: () => q.length };
}
const hold = (k: ReturnType<typeof setup>) => { k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 90 }); k.spin(900); };

describe("vòng vẽ lớp phủ", () => {
  it("có cảnh nhưng chưa có con trỏ: không xin khung hình nào", () => { const k = setup(); k.loop.scene(SCENE); expect(k.queued()).toBe(0); expect(k.loop.running).toBe(false); });
  it("con trỏ tới: bắt đầu vẽ; con trỏ mất: rút hết rồi dừng, xóa lần cuối", () => {
    const k = setup(); hold(k); expect(k.log.at(-1)).toBe("paint grab"); expect(k.loop.running).toBe(true);
    k.loop.cursor(null); k.spin(1500); expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
  });
  it("trần 60 khung/giây: nhịp 6,9 ms (144 Hz) trong 1 giây vẽ không quá 62 lần", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 90 }); k.force(1000, 6.9);
    expect(k.paints()).toBeLessThanOrEqual(62);
  });
  it("nhịp nhanh khi phóng, thưa khi đang giữ; máy yếu còn thưa hơn", () => {
    for (const lowEnd of [false, true]) {
      const k = setup({ lowEnd }); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 90 }); k.spin(100);
      expect(k.waits.at(-1)).toBe(lowEnd ? VENOM.slowFastMs : VENOM.fastMs);
      k.spin(1500); expect(k.waits.at(-1)).toBe(lowEnd ? VENOM.slowHoldMs : VENOM.holdMs);
      const n = k.paints(); k.spin(1000); expect(k.paints() - n).toBeLessThanOrEqual(lowEnd ? 15 : 23);
    }
  });
  it("chuột lia nhanh: quay lại nhịp nhanh", () => {
    const k = setup(); hold(k); k.spin(600); k.loop.cursor({ x: 270, y: 90 }); k.spin(VENOM.holdMs);
    expect(k.waits.at(-1)).toBe(VENOM.fastMs);
  });
  it("chuột cử động ngoài tầm cảm nhận: nhú tua một đợt rồi nghỉ hẳn, không hẹn giờ chờ", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 430, y: 190 }); k.spin(400);
    expect(k.log.at(-1)).toBe("paint probe"); k.spin(1600); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
    k.loop.cursor({ x: 425, y: 190 }); expect(k.queued()).toBe(0); // chưa đủ giãn cách
    k.spin(1000); k.loop.cursor({ x: 430, y: 190 }); expect(k.queued()).toBe(1);
  });
  it("con trỏ trong vùng tránh coi như không có: không rời nghỉ", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 50, y: 180 }); k.spin(500);
    expect(k.paints()).toBe(0);
  });
  it("cảnh thành không active khi đang giữ: rút êm rồi dừng, không đứt", () => {
    const k = setup(); hold(k); const n = k.log.length;
    k.loop.scene({ ...SCENE, active: false }); k.spin(1500);
    expect(k.log.slice(n)).not.toContain("paint snap"); expect(k.loop.running).toBe(false);
  });
  it("cảnh không còn thân (đảo ẩn, máy khóa) giữa lúc đứt: xóa ngay, không vẽ tiếp, sợi cũ không sống lại", () => {
    const k = setup(); hold(k); k.loop.cursor({ x: 420, y: 200 }); k.spin(200);
    expect(k.log.at(-1)).toBe("paint snap");
    k.loop.scene({ ...SCENE, active: false, bodies: [] });
    expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
    const n = k.log.length; k.loop.cursor(null); k.loop.scene(SCENE); k.spin(500); expect(k.log).toHaveLength(n);
  });
  it("dispose hủy khung đang chờ", () => { const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 90 }); k.loop.dispose(); expect(k.queued()).toBe(0); });
  it("chuột đứng yên 4 giây cạnh đảo thì ngừng vẽ, giữ nguyên hình; chuột động thì chạy lại", () => {
    const k = setup(); hold(k); k.spin(5000);
    expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("paint grab");
    k.loop.cursor({ x: 226.4, y: 90 }); expect(k.loop.running).toBe(false); // rung dưới 1 px không tính
    k.loop.cursor({ x: 240, y: 92 }); expect(k.loop.running).toBe(true);
  });
});
describe("kéo lại khung thưa", () => {
  it("chuột lia nhanh khi đang chờ khung nhịp thưa: vẽ ngay, không chờ hết nhịp", () => {
    const k = setup(); hold(k); k.spin(600);
    const n = k.paints();
    k.loop.cursor({ x: 270, y: 90 }); k.spin(15);
    expect(k.paints()).toBe(n + 1);
  });
});
