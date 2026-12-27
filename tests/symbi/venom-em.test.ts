// Umbra phải êm: đứng yên không rung, đi theo chuột không xoay lắc; tua nhỏ chỉ ra khi bị giữ kéo.
import { describe, expect, it } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { createVenomPet, type VenomPet } from "../../src/core/symbi/venom-pet";

/** chạy `frames` khung; `at(i)` là chỗ chuột, null là đứng yên. Trả về gia tốc trung bình của các đốt tua (px mỗi khung mỗi khung) và độ xoay người (rad/s) */
function play(frames: number, at: ((t: number) => [number, number]) | null, grip = false, seen?: (pet: VenomPet) => void): { rung: number; xoay: number } {
  let q = 11; const rand = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const brain = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "venom", rand }), pet = createVenomPet(8, rand);
  brain.pointer(2000, 1500, 0); for (let i = 0; i < 120; i++) pet.step(brain.step(1 / 60), 1);
  if (grip) brain.button("left", true);
  const past: number[][] = []; let rung = 0, xoay = 0, was = pet.yaw;
  for (let i = 0; i < frames; i++) {
    if (at) { const [x, y] = at(i / 60); brain.pointer(x, y, 3000 + i * 16); }
    const f = brain.step(1 / 60); pet.step(f, 1); seen?.(pet);
    past.push(pet.arms.flatMap((a) => Array.from(a.px.slice(2), (x, k) => [x - f.x, a.py[k + 2]! - f.y]).flat())); if (past.length > 3) past.shift();
    if (past.length === 3) { const [a, b, c] = past as [number[], number[], number[]]; let sum = 0; for (let j = 0; j < c.length; j += 2) sum += Math.hypot(c[j]! - 2 * b[j]! + a[j]!, c[j + 1]! - 2 * b[j + 1]! + a[j + 1]!); rung += sum / (c.length / 2); }
    xoay += Math.abs(Math.atan2(Math.sin(pet.yaw - was), Math.cos(pet.yaw - was))); was = pet.yaw;
  }
  return { rung: rung / (frames - 2), xoay: (xoay * 60) / frames };
}
const wander = (t: number): [number, number] => [Math.round(2000 + 260 * Math.sin(t * 1.3) + 3 * Math.sin(t * 31)), Math.round(1500 + 150 * Math.sin(t * 2.1) + 3 * Math.cos(t * 27))];
const strands = (pet: VenomPet) => pet.goo.strands.filter((s) => s.on).length;

describe("Umbra êm", () => {
  it("đứng yên thì tua gần như không rung và không mọc tua nhỏ", () => {
    let most = 0;
    expect(play(600, null, false, (p) => { most = Math.max(most, strands(p)); }).rung).toBeLessThan(0.02);
    expect(most).toBe(0);
  });
  it("đi theo chuột lượn qua lại thì người không xoay lắc theo", () => {
    expect(play(600, wander).xoay).toBeLessThan(2.4);
  });
  it("bị giữ kéo thì mới phóng tua nhỏ ra quấn", () => {
    let most = 0;
    play(240, wander, true, (p) => { most = Math.max(most, strands(p)); });
    expect(most).toBeGreaterThan(1);
  });
});
