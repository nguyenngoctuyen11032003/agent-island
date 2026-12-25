import { describe, expect, it } from "vitest";
import { createOrbGovernor, orbPace } from "../../src/renderer/assistant/VoiceSphere";

const run = (g: ReturnType<typeof createOrbGovernor>, gap: number, n: number) => { for (let i = 1; i <= n; i++) g.sample(i * gap); };

describe("nhịp vẽ quả cầu", () => {
  it("nghỉ/lỗi/tiết kiệm: 30 khung/s bằng timer; nghe/nói/nghĩ: 60, máy yếu 30 nhưng vẫn rAF", () => {
    for (const m of ["idle", "error"] as const) expect(orbPace(m, 0, false)).toEqual({ gap: 1000 / 31, calm: true });
    expect(orbPace("listening", 0, true).calm).toBe(true);
    for (const m of ["listening", "speaking", "thinking"] as const) expect(orbPace(m, 0, false)).toEqual({ gap: 1000 / 61, calm: false });
    expect(orbPace("speaking", 1, false)).toEqual({ gap: 1000 / 31, calm: false });
  });
  it("đúng nhịp thì không hạ bậc; trôi chậm thì hạ dần tới bậc 2", () => {
    const ok = createOrbGovernor(0); run(ok, 16.4, 600); expect(ok.tier).toBe(0);
    const slow = createOrbGovernor(0); run(slow, 50, 100); expect(slow.tier).toBe(1);
    const worse = createOrbGovernor(1); run(worse, 80, 100); expect(worse.tier).toBe(2);
  });
  it("reset sau quãng nghỉ: khoảng cách dài không tính là chậm", () => {
    const g = createOrbGovernor(0);
    for (let i = 0; i < 300; i++) { g.reset(); g.sample(i * 200); }
    expect(g.tier).toBe(0);
  });
});
