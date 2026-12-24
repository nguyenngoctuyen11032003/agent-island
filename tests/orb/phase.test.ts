import { describe, expect, it } from "vitest";
import {
  PHASE_MS, PHASE_MS_APART, PHASE_MS_REDUCED, initialPhase, isTimedPhase, isWindowPhase, phaseMs, phaseReduce, phaseView,
  type OrbPhase, type PhaseEvent, type PhaseState,
} from "../../src/renderer/orb/phase";

const run = (events: PhaseEvent[], from: PhaseState = initialPhase) => events.reduce(phaseReduce, from);
const want = (w: "orb" | "normal", seamless = false): PhaseEvent => ({ type: "want", want: w, seamless });
const T: PhaseEvent = { type: "timer" };
const done = (ok = true): PhaseEvent => ({ type: "window-done", ok });

describe("vào orb", () => {
  it("không liền mạch: shrink → fadeout → entering → orb", () => {
    let s = run([want("orb")]);
    expect(s.phase).toBe("shrink");
    s = run([T], s); expect(s.phase).toBe("fadeout");
    s = run([T], s); expect(s.phase).toBe("entering");
    s = run([done()], s);
    expect(s).toMatchObject({ phase: "orb", windowed: true, want: "orb" });
  });
  it("liền mạch: bỏ bước fadeout (đĩa đứng sẵn chỗ Orb)", () => {
    const s = run([want("orb", true), T]);
    expect(s.phase).toBe("entering");
    expect(phaseView(s).frameGone).toBe(false);
  });
  it("cửa sổ không đổi cỡ được → Orb vẽ ngay trong cửa sổ lớn (windowed=false), không kẹt", () => {
    const s = run([want("orb"), T, T, done(false)]);
    expect(s).toMatchObject({ phase: "orb", windowed: false });
    expect(phaseView(s).orbShown).toBe(true);
  });
  it("want trùng thì không đổi gì (cùng tham chiếu)", () => {
    const s = run([want("orb")]);
    expect(phaseReduce(s, want("orb"))).toBe(s);
    expect(phaseReduce(initialPhase, want("normal"))).toBe(initialPhase);
  });
});

describe("ra khỏi orb", () => {
  const inOrb = () => run([want("orb"), T, T, done()]);
  it("orb → leaving → restoring → grow → off", () => {
    let s = run([want("normal")], inOrb());
    expect(s.phase).toBe("leaving");
    s = run([T], s); expect(s.phase).toBe("restoring");
    s = run([done()], s); expect(s).toMatchObject({ phase: "grow", windowed: false });
    s = run([T], s); expect(s.phase).toBe("off");
  });
  it("cửa sổ không trả được cỡ: vẫn đi tiếp, không kẹt ở restoring", () => {
    const s = run([want("normal"), T, done(false)], inOrb());
    expect(s.phase).toBe("grow");
    expect(s.windowed).toBe(false);
  });
});

describe("đổi ý giữa chừng", () => {
  it("đang shrink/fadeout (chưa đụng cửa sổ) mà muốn bình thường → về off ngay", () => {
    expect(run([want("orb"), want("normal")]).phase).toBe("off");
    expect(run([want("orb"), T, want("normal")]).phase).toBe("off");
  });
  it("đang gọi main (entering) mà đổi ý → đợi xong rồi đi ngược: leaving, không bỏ rơi cửa sổ đã thu", () => {
    let s = run([want("orb"), T, T, want("normal")]);
    expect(s.phase).toBe("entering");
    s = run([done()], s);
    expect(s).toMatchObject({ phase: "leaving", windowed: true });
  });
  it("entering thất bại + đã đổi ý → grow (cửa sổ chưa đổi nên không cần khôi phục)", () => {
    const s = run([want("orb"), T, T, want("normal"), done(false)]);
    expect(s.phase).toBe("grow");
  });
  it("đang leaving mà lại muốn orb → quay lại orb không qua cửa sổ", () => {
    const s = run([want("orb"), T, T, done(), want("normal"), want("orb")]);
    expect(s.phase).toBe("orb");
    expect(s.windowed).toBe(true);
  });
  it("đang restoring mà lại muốn orb → đợi xong rồi grow, sau đó vào lại shrink", () => {
    let s = run([want("orb"), T, T, done(), want("normal"), T, want("orb")]);
    expect(s.phase).toBe("restoring");
    s = run([done()], s); expect(s.phase).toBe("grow");
    s = run([T], s); expect(s.phase).toBe("shrink");
  });
  it("đang grow mà muốn orb → shrink ngay", () => {
    const s = run([want("orb"), T, T, done(), want("normal"), T, done(), want("orb")]);
    expect(s.phase).toBe("shrink");
  });
});

describe("bất biến", () => {
  const phases: OrbPhase[] = ["off", "shrink", "fadeout", "entering", "orb", "leaving", "restoring", "grow"];
  it("sự kiện không liên quan tới bước hiện tại bị bỏ qua", () => {
    for (const p of phases) {
      const s: PhaseState = { phase: p, want: p === "off" ? "normal" : "orb", windowed: false, seamless: false };
      if (!isTimedPhase(p)) expect(phaseReduce(s, T)).toBe(s);
      if (!isWindowPhase(p)) expect(phaseReduce(s, done())).toBe(s);
    }
  });
  it("chuỗi sự kiện ngẫu nhiên (có seed) luôn cho trạng thái hợp lệ và cuối cùng về được off khi muốn bình thường", () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let run1 = 0; run1 < 300; run1++) {
      let s = initialPhase;
      for (let i = 0; i < 40; i++) {
        const r = rnd();
        const e: PhaseEvent = r < 0.3 ? want(rnd() < 0.5 ? "orb" : "normal", rnd() < 0.5) : r < 0.65 ? T : done(rnd() < 0.8);
        s = phaseReduce(s, e);
        expect(phases).toContain(s.phase);
        const v = phaseView(s);
        // Orb chỉ có trong cây khi cửa sổ đã/đang ở chế độ orb hoặc đang mờ vào/ra.
        if (v.orbMounted) expect(v.disc).toBe(true);
        if (!v.disc) expect(v.windowed).toBe(false);
      }
      s = phaseReduce(s, want("normal"));
      for (let i = 0; i < 12 && s.phase !== "off"; i++) s = phaseReduce(phaseReduce(s, T), done());
      expect(s.phase).toBe("off");
    }
  });
});

describe("phaseView & thời lượng", () => {
  it("off/grow: island thường, không Orb", () => {
    for (const p of ["off", "grow"] as const) expect(phaseView({ ...initialPhase, phase: p })).toMatchObject({ disc: false, orbMounted: false, windowed: false });
  });
  it("orb: đĩa ẩn, Orb hiện rõ", () => {
    expect(phaseView({ phase: "orb", want: "orb", windowed: true, seamless: false })).toMatchObject({ disc: true, frameGone: true, orbMounted: true, orbShown: true, windowed: true });
  });
  it("liền mạch: đĩa còn hiện lúc đổi cỡ cửa sổ (không có khoảng trống)", () => {
    expect(phaseView({ phase: "entering", want: "orb", windowed: false, seamless: true }).frameGone).toBe(false);
    expect(phaseView({ phase: "entering", want: "orb", windowed: false, seamless: false }).frameGone).toBe(true);
    expect(phaseView({ phase: "restoring", want: "normal", windowed: true, seamless: true }).frameGone).toBe(false);
  });
  it("thời lượng: giảm chuyển động không FLIP, chỉ mờ ngắn", () => {
    expect(phaseMs("shrink", false)).toBe(PHASE_MS.shrink);
    expect(phaseMs("shrink", true)).toBe(PHASE_MS_REDUCED.shrink);
    expect(phaseMs("shrink", true)).toBe(0);
    expect(phaseMs("grow", true)).toBe(0);
    expect(phaseMs("fadeout", true)).toBeGreaterThan(0);
    expect(phaseMs("orb", false)).toBe(0);
    expect(phaseMs("entering", false)).toBe(0);
    for (const p of ["shrink", "fadeout", "leaving", "grow"] as const) expect(isTimedPhase(p)).toBe(true);
  });
  it("không liền mạch: khung mờ ngay trong lúc co, bước co ngắn và không chờ thêm ở fadeout (Orb hiện nhanh sau phím tắt)", () => {
    const apart: PhaseState = { phase: "shrink", want: "orb", windowed: false, seamless: false };
    expect(phaseView(apart).frameGone).toBe(true);
    expect(phaseView({ ...apart, seamless: true }).frameGone).toBe(false);
    expect(phaseMs("shrink", false, false)).toBe(PHASE_MS_APART.shrink);
    expect(phaseMs("shrink", false, false)).toBeLessThan(PHASE_MS.shrink);
    expect(phaseMs("fadeout", false, false)).toBe(0);
    // Liền mạch và giảm chuyển động giữ nguyên nhịp cũ.
    expect(phaseMs("shrink", false, true)).toBe(PHASE_MS.shrink);
    expect(phaseMs("fadeout", true, false)).toBe(PHASE_MS_REDUCED.fadeout);
    expect(phaseMs("leaving", false, false)).toBe(PHASE_MS.leaving);
  });
});
