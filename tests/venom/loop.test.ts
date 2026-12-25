import { describe, expect, it } from "vitest";
import { createVenomLoop, type LoopHost } from "../../src/renderer/venom/loop";
import type { VenomScene } from "../../src/core/venom-scene";

const SCENE: VenomScene = { kind: "pill", bodies: [{ x: 170, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [{ x: 0, y: 150, w: 100, h: 60 }], active: true };
function setup() {
  let q: ((ms: number) => void)[] = []; const log: string[] = []; let seed = 1; let now = 0;
  const host: LoopHost = { raf: (cb) => (q.push(cb), q.length), cancel: () => { q = []; }, rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647, clear: () => log.push("clear"), paint: (sim) => log.push(`paint ${sim.phase}`), size: () => ({ x: 0, y: 0, w: 452, h: 214 }) };
  const tick = (dms: number) => { now += dms; const cbs = q; q = []; for (const cb of cbs) cb(now); };
  const spin = (ms: number, step = 16.7) => { for (let t = 0; t < ms; t += step) tick(step); };
  return { loop: createVenomLoop(host), log, tick, spin, queued: () => q.length };
}

describe("vòng vẽ lớp phủ", () => {
  it("có cảnh nhưng chưa có con trỏ: không xin khung hình nào", () => { const k = setup(); k.loop.scene(SCENE); expect(k.queued()).toBe(0); expect(k.loop.running).toBe(false); });
  it("con trỏ tới: bắt đầu vẽ; con trỏ ở xa và mô phỏng nghỉ: dừng, xóa lần cuối", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); expect(k.loop.running).toBe(true);
    k.spin(1000); expect(k.log.some((l) => l === "paint seek")).toBe(true);
    k.loop.cursor(null); k.spin(1500); expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
  });
  it("trần 60 khung/giây: nhịp 6,9 ms (144 Hz) trong 1 giây vẽ không quá 62 lần", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(1000, 6.9);
    expect(k.log.filter((l) => l.startsWith("paint")).length).toBeLessThanOrEqual(62);
  });
  it("con trỏ trong vùng tránh coi như không có: không rời nghỉ", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 50, y: 180 }); k.spin(500);
    expect(k.log.filter((l) => l === "paint seek" || l === "paint grab")).toHaveLength(0);
  });
  it("cảnh thành không active khi đang giữ: rút êm rồi dừng, không qua pha đứt", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(800); k.loop.cursor({ x: 226, y: 90 }); k.spin(700);
    expect(k.log.at(-1)).toBe("paint grab"); const n = k.log.length;
    k.loop.scene({ ...SCENE, active: false }); k.spin(900);
    expect(k.log.slice(n)).not.toContain("paint snap"); expect(k.loop.running).toBe(false);
  });
  it("cảnh không còn thân (đảo ẩn, máy khóa) giữa lúc đứt: xóa ngay, không vẽ tiếp, gai cũ không sống lại", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(800); k.loop.cursor({ x: 226, y: 90 }); k.spin(700); k.loop.cursor({ x: 420, y: 200 }); k.spin(100);
    expect(k.log.at(-1)).toBe("paint snap");
    k.loop.scene({ ...SCENE, active: false, bodies: [] });
    expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
    const n = k.log.length; k.loop.cursor(null); k.loop.scene(SCENE); k.spin(500); expect(k.log).toHaveLength(n);
  });
  it("dispose hủy khung đang chờ", () => { const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.loop.dispose(); expect(k.queued()).toBe(0); });
  it("chuột đứng yên 4 giây cạnh đảo thì ngừng vẽ, giữ nguyên hình; chuột động thì chạy lại", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(600); k.loop.cursor({ x: 226, y: 90 }); k.spin(5000);
    expect(k.loop.running).toBe(false); expect(k.log.at(-1)).toBe("paint grab");
    k.loop.cursor({ x: 226.4, y: 90 }); expect(k.loop.running).toBe(false); // rung dưới 1 px không tính
    k.loop.cursor({ x: 240, y: 92 }); expect(k.loop.running).toBe(true);
  });
});
