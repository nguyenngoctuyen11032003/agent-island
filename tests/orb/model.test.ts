import { describe, expect, it } from "vitest";
import {
  BLOBS, ORB_FPS, ORB_FPS_REST, beat, waveAt, attentionOf, followLevel, frameTransforms, orbParams, paramVars, shapeLevel, speechEnvelope, statusKeyOf,
  type OrbProps,
} from "../../src/renderer/orb/model";

const base: OrbProps = { mode: "orb", assistant: "idle", level: 0, attention: 0, reducedMotion: false };
const P = (o: Partial<OrbProps> = {}) => orbParams({ ...base, ...o });

describe("orbParams: trạng thái nghỉ", () => {
  it("thở chậm, không sóng, bộ hẹn giờ thưa (8 khung/giây)", () => {
    const p = P();
    expect(p.visible).toBe(true);
    expect(p.motion).toBe("rest");
    expect(p.animated).toBe(true);
    expect(p.breathMs).toBeGreaterThanOrEqual(4000);
    expect(p.breathAmp).toBeGreaterThan(0);
    expect(p.breathAmp).toBeLessThanOrEqual(0.05);
    expect(p.rippleMs).toBe(0);
    expect(p.pulseAmp).toBe(0);
    expect(p.loop).toBe(true);
    expect(p.fps).toBe(ORB_FPS_REST);
    expect(p.fps).toBeLessThanOrEqual(10);
    expect(p.tone).toBe("accent");
  });
  it("không hiện khi mode khác orb", () => {
    expect(P({ mode: "normal" }).visible).toBe(false);
    expect(P({ mode: "hidden" }).visible).toBe(false);
  });
});

describe("orbParams: thông báo 1–4", () => {
  it("chu kỳ sóng ngắn dần, biên độ nhịp đập tăng dần theo mức khẩn", () => {
    const ps = [1, 2, 3, 4].map((a) => P({ attention: a as OrbProps["attention"] }));
    for (let i = 1; i < ps.length; i++) {
      expect(ps[i]!.rippleMs).toBeLessThan(ps[i - 1]!.rippleMs);
      expect(ps[i]!.pulseAmp).toBeGreaterThan(ps[i - 1]!.pulseAmp);
    }
    expect(ps.every((p) => p.rippleMs > 0 && p.pulseMs > 0)).toBe(true);
    expect(ps.every((p) => p.fps > ORB_FPS_REST && p.fps <= ORB_FPS)).toBe(true);
    for (let i = 1; i < ps.length; i++) expect(ps[i]!.fps).toBeGreaterThanOrEqual(ps[i - 1]!.fps);
  });
  it("mức 3 màu cảnh báo, mức 4 màu nguy hiểm, còn lại màu nhấn", () => {
    expect([0, 1, 2, 3, 4].map((a) => P({ attention: a as OrbProps["attention"] }).tone)).toEqual(["accent", "accent", "accent", "warn", "danger"]);
  });
  it("giá trị lạ (âm, lớn, NaN) về 0 chứ không ném lỗi", () => {
    for (const a of [-1, 5, 99, Number.NaN]) expect(P({ attention: a as never }).attention).toBe(0);
  });
  it("biên độ nhịp đập ≤ 8% để cả khối + vòng sóng nằm gọn trong cửa sổ", () => {
    expect(P({ attention: 4 }).pulseAmp).toBeLessThanOrEqual(0.08);
  });
});

describe("orbParams: trợ lý", () => {
  it("nghe: có vòng lặp JS, co giãn theo mức mic, fps có trần", () => {
    const p = P({ assistant: "listening", level: 0.5 });
    expect(p.motion).toBe("listen");
    expect(p.loop).toBe(true);
    expect(p.levelGain).toBeGreaterThan(0);
    expect(p.fps).toBeGreaterThanOrEqual(20);
    expect(p.fps).toBeLessThanOrEqual(ORB_FPS);
  });
  it("nói: rìa biến dạng, không thở CSS (tránh xung đột transform)", () => {
    const p = P({ assistant: "speaking" });
    expect(p.motion).toBe("speak");
    expect(p.loop).toBe(true);
    expect(p.waveAmp).toBeGreaterThan(0);
    expect(p.breathMs).toBe(0);
  });
  it("nghĩ: xoáy nhanh hơn nghỉ, nhiều khung/giây hơn nghỉ", () => {
    const p = P({ assistant: "thinking" });
    expect(p.motion).toBe("think");
    expect(p.fps).toBeGreaterThan(ORB_FPS_REST);
    expect(p.swirlMs).toBeGreaterThan(0);
    expect(p.swirlMs).toBeLessThan(P().swirlMs);
  });
  it("trợ lý đang hoạt động sáng hơn lúc nghỉ", () => {
    const idle = P();
    for (const a of ["listening", "speaking", "thinking"] as const) expect(P({ assistant: a }).glow).toBeGreaterThan(idle.glow);
  });
});

describe("orbParams: giảm chuyển động", () => {
  const states: Array<Partial<OrbProps>> = [{}, { attention: 1 }, { attention: 4 }, { assistant: "listening", level: 0.8 }, { assistant: "speaking" }, { assistant: "thinking" }];
  it("không có hoạt ảnh nào, không vòng lặp JS", () => {
    for (const s of states) {
      const p = P({ ...s, reducedMotion: true });
      expect(p.animated).toBe(false);
      expect(p.loop).toBe(false);
      expect([p.breathMs, p.rippleMs, p.pulseMs, p.pulseAmp, p.swirlMs, p.waveAmp, p.levelGain]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    }
  });
  it("trạng thái thể hiện bằng độ sáng và độ dày viền", () => {
    const rest = P({ reducedMotion: true });
    expect(P({ reducedMotion: true, assistant: "speaking" }).core).toBeGreaterThan(rest.core);
    expect(P({ reducedMotion: true, assistant: "speaking" }).ringWidth).toBeGreaterThan(rest.ringWidth);
    expect(P({ reducedMotion: true, attention: 4 }).ringWidth).toBeGreaterThan(P({ reducedMotion: true, attention: 1 }).ringWidth);
    expect(P({ reducedMotion: true, attention: 4 }).glow).toBeGreaterThan(rest.glow);
    expect(P({ reducedMotion: true, assistant: "listening", level: 1 }).core).toBeGreaterThan(P({ reducedMotion: true, assistant: "listening", level: 0 }).core);
  });
  it("mọi giá trị sáng nằm trong 0..1", () => {
    for (const s of states) for (const r of [true, false]) {
      const p = P({ ...s, reducedMotion: r });
      for (const v of [p.glow, p.ring, p.core]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
});

describe("shapeLevel / followLevel", () => {
  it("shapeLevel đơn điệu, 0→0, 1→1, kẹp, xử lý NaN", () => {
    expect(shapeLevel(0)).toBe(0);
    expect(shapeLevel(1)).toBe(1);
    expect(shapeLevel(2)).toBe(1);
    expect(shapeLevel(-1)).toBe(0);
    expect(shapeLevel(Number.NaN)).toBe(0);
    expect(shapeLevel(0.3)).toBeGreaterThan(0.3);
    let prev = -1;
    for (let i = 0; i <= 20; i++) { const v = shapeLevel(i / 20); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
  });
  it("lên nhanh hơn xuống", () => {
    expect(followLevel(0, 1, 33) - 0).toBeGreaterThan(1 - followLevel(1, 0, 33));
  });
  it("không vượt đích kể cả bước thời gian rất dài; dt xấu = giữ nguyên", () => {
    expect(followLevel(0, 0.6, 1e9)).toBeCloseTo(0.6, 6);
    expect(followLevel(0.9, 0.2, 1e9)).toBeCloseTo(0.2, 6);
    expect(followLevel(0.4, 1, 0)).toBe(0.4);
    expect(followLevel(0.4, 1, -5)).toBe(0.4);
    expect(followLevel(0.4, 1, Number.NaN)).toBe(0.4);
    expect(followLevel(0.4, Number.NaN, 16)).toBeLessThan(0.4);
  });
  it("hội tụ về đích khi lặp nhiều khung", () => {
    let v = 0;
    for (let i = 0; i < 60; i++) v = followLevel(v, 0.7, 33);
    expect(v).toBeCloseTo(0.7, 2);
  });
});

describe("speechEnvelope / frameTransforms", () => {
  it("speechEnvelope luôn trong 0..1 và có dao động thật", () => {
    let lo = 1, hi = 0;
    for (let t = 0; t < 10_000; t += 7) { const v = speechEnvelope(t); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    expect(hi - lo).toBeGreaterThan(0.3);
  });
  it("xác định: cùng đầu vào → cùng đầu ra", () => {
    const p = P({ assistant: "speaking" });
    expect(frameTransforms(p, 1234, 0.3)).toEqual(frameTransforms(p, 1234, 0.3));
  });
  it("nghỉ: khối đứng yên (scale 1, các giọt không biến dạng)", () => {
    const f = frameTransforms(P(), 5000, 0.9);
    expect(f.body).toBe(1);
    expect(f.blobs).toHaveLength(BLOBS);
    for (const b of f.blobs) { expect(b.sx).toBe(1); expect(b.sy).toBe(1); expect(Math.abs(b.rot)).toBe(0); }
  });
  it("nghe: scale theo mức mic, trong biên [1, 1+gain]", () => {
    const p = P({ assistant: "listening" });
    const quiet = frameTransforms(p, 0, 0).body, loud = frameTransforms(p, 0, 1).body;
    expect(quiet).toBe(1);
    expect(loud).toBeGreaterThan(quiet);
    expect(loud).toBeLessThanOrEqual(1 + p.levelGain + 1e-9);
  });
  it("nói: giọt biến dạng, nhưng luôn trong biên an toàn (rìa không vượt cửa sổ)", () => {
    const p = P({ assistant: "speaking" });
    let maxDev = 0, maxBody = 0;
    for (let t = 0; t < 8000; t += 11) {
      const f = frameTransforms(p, t, 0);
      maxBody = Math.max(maxBody, f.body);
      for (const b of f.blobs) maxDev = Math.max(maxDev, Math.abs(b.sx - 1), Math.abs(b.sy - 1));
      expect(f.core).toBeGreaterThanOrEqual(0);
      expect(f.core).toBeLessThanOrEqual(1);
    }
    expect(maxDev).toBeGreaterThan(0.02);
    expect(maxDev).toBeLessThanOrEqual(p.waveAmp + 1e-9);
    expect(maxBody).toBeLessThanOrEqual(1.03);
  });
  it("các giọt lệch pha nhau (rìa hợp lại lượn sóng, không co đều)", () => {
    const f = frameTransforms(P({ assistant: "speaking" }), 700, 0);
    expect(new Set(f.blobs.map((b) => b.sx.toFixed(4))).size).toBeGreaterThan(1);
  });
});

describe("khung hình: thở, nhịp đập, sóng, xoáy", () => {
  const sweep = (p: ReturnType<typeof P>, ms: number, step = 13) => { const out = []; for (let t = 0; t < ms; t += step) out.push(frameTransforms(p, t, 0.4)); return out; };
  it("thở: scale trong [1-amp, 1+amp], bắt đầu ở đáy, đạt đỉnh giữa chu kỳ, tuần hoàn", () => {
    const p = P();
    const f0 = frameTransforms(p, 0, 0).breath, fh = frameTransforms(p, p.breathMs / 2, 0).breath, fT = frameTransforms(p, p.breathMs, 0).breath;
    expect(f0).toBeCloseTo(1 - p.breathAmp, 9);
    expect(fh).toBeCloseTo(1 + p.breathAmp, 9);
    expect(fT).toBeCloseTo(f0, 9);
    for (const f of sweep(p, p.breathMs * 2)) { expect(f.breath).toBeGreaterThanOrEqual(1 - p.breathAmp - 1e-9); expect(f.breath).toBeLessThanOrEqual(1 + p.breathAmp + 1e-9); }
  });
  it("quầng sáng dao động 72–100 % của glow, không vượt 1", () => {
    const p = P({ attention: 4 });
    for (const f of sweep(p, p.breathMs)) { expect(f.halo).toBeLessThanOrEqual(1); expect(f.halo).toBeGreaterThanOrEqual(p.glow * 0.72 - 1e-9); expect(f.halo).toBeLessThanOrEqual(p.glow + 1e-9); }
  });
  it("nói: không thở (scale 1), quầng không dao động", () => {
    const p = P({ assistant: "speaking" });
    for (const f of sweep(p, 3000)) { expect(f.breath).toBe(1); expect(f.halo).toBeCloseTo(p.glow, 9); }
  });
  it("nhịp đập: hai nhịp mỗi chu kỳ, biên độ ≤ pulseAmp, về đúng 1 ở cuối chu kỳ", () => {
    const p = P({ attention: 4 });
    const vals = sweep(p, p.pulseMs, 5).map((f) => f.pulse);
    expect(Math.max(...vals)).toBeLessThanOrEqual(1 + p.pulseAmp + 1e-9);
    expect(Math.max(...vals)).toBeGreaterThan(1 + p.pulseAmp * 0.9);
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(1);
    let peaks = 0;
    for (let i = 1; i < vals.length - 1; i++) if (vals[i]! > vals[i - 1]! && vals[i]! >= vals[i + 1]! && vals[i]! > 1 + p.pulseAmp * 0.3) peaks++;
    expect(peaks).toBe(2);
    expect(frameTransforms(p, p.pulseMs * 0.9, 0).pulse).toBe(1);
    expect(frameTransforms(P(), 1234, 0).pulse).toBe(1);
  });
  it("beat luôn trong [0,1], tuần hoàn, kể cả pha âm", () => {
    for (let x = -3; x < 3; x += 0.013) { const v = beat(x); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); expect(beat(x + 1)).toBeCloseTo(v, 9); }
    expect(beat(0.1)).toBe(1);
    expect(beat(0.32)).toBeCloseTo(0.55, 9);
  });
  it("sóng lan: không có thông báo → ẩn; có → hai vòng lệch nửa chu kỳ, nở tới 1,6×, mờ dần về 0", () => {
    expect(frameTransforms(P(), 777, 0).waves.every((w) => w.opacity === 0)).toBe(true);
    const p = P({ attention: 2 });
    const a = frameTransforms(p, 0, 0).waves, b = frameTransforms(p, p.rippleMs / 2, 0).waves;
    expect(a[0].scale).toBe(1);
    expect(a[0].opacity).toBeCloseTo(0.6, 9);
    expect(a[1].opacity).toBeCloseTo(0.6 - 0.52 * (0.5 / 0.7), 6);
    expect(b[1].scale).toBeCloseTo(a[0].scale, 6);
    expect(b[0].opacity).toBeCloseTo(a[1].opacity, 6);
    for (let x = 0; x < 1; x += 0.01) { const w = waveAt(x); expect(w.scale).toBeGreaterThanOrEqual(1); expect(w.scale).toBeLessThanOrEqual(1.6 + 1e-9); expect(w.opacity).toBeGreaterThanOrEqual(0); expect(w.opacity).toBeLessThanOrEqual(0.6 + 1e-9); }
    expect(waveAt(0.9999).opacity).toBeLessThan(0.001);
  });
  it("xoáy: các lớp chẵn quay ngược, chu kỳ khác nhau, góc luôn trong (-360, 360)", () => {
    const p = P();
    const f = frameTransforms(p, p.swirlMs / 4, 0);
    expect(f.blobs[0]!.swirl).toBeCloseTo(90, 6);
    expect(f.blobs[1]!.swirl).toBeLessThan(0);
    expect(f.blobs[2]!.swirl).toBeGreaterThan(f.blobs[0]!.swirl);
    for (const fr of sweep(p, 90_000, 997)) for (const b of fr.blobs) { expect(Math.abs(b.swirl)).toBeLessThan(360); expect(Number.isFinite(b.swirl)).toBe(true); }
  });
  it("giảm chuyển động → hàm vẫn an toàn nhưng không có chu kỳ: mọi thứ đứng yên", () => {
    const p = P({ reducedMotion: true, attention: 4, assistant: "speaking" });
    const f = frameTransforms({ ...p, motion: "rest" }, 4321, 0);
    expect(f.breath).toBe(1);
    expect(f.pulse).toBe(1);
    expect(f.waves.every((w) => w.opacity === 0)).toBe(true);
    expect(f.blobs.every((b) => b.swirl === 0)).toBe(true);
  });
  it("đầu vào xấu (NaN/âm) không sinh NaN", () => {
    const f = frameTransforms(P({ attention: 4 }), Number.NaN, Number.NaN);
    for (const v of [f.body, f.core, f.breath, f.pulse, f.halo, ...f.waves.flatMap((w) => [w.scale, w.opacity]), ...f.blobs.flatMap((b) => [b.sx, b.sy, b.rot, b.swirl])]) expect(Number.isFinite(v)).toBe(true);
    expect(Number.isFinite(frameTransforms(P({ attention: 4 }), -5000, 0.5).pulse)).toBe(true);
  });
});

describe("attentionOf", () => {
  it("yêu cầu quyền chờ → 4, bất kể gì khác", () => {
    expect(attentionOf({ permissionsPending: 1 })).toBe(4);
    expect(attentionOf({ permissionsPending: 3, arbMode: "none" })).toBe(4);
  });
  it("thông báo đang bung → theo ưu tiên, kẹp 1..4", () => {
    expect(attentionOf({ permissionsPending: 0, arbMode: "notice", primaryPriority: 0 })).toBe(1);
    expect(attentionOf({ permissionsPending: 0, arbMode: "notice", primaryPriority: 2 })).toBe(2);
    expect(attentionOf({ permissionsPending: 0, arbMode: "notice", primaryPriority: 3 })).toBe(3);
    expect(attentionOf({ permissionsPending: 0, arbMode: "notice", primaryPriority: 9 })).toBe(4);
    expect(attentionOf({ permissionsPending: 0, arbMode: "notice" })).toBe(1);
  });
  it("hoạt động nền không làm Orb gợn mãi", () => {
    expect(attentionOf({ permissionsPending: 0, arbMode: "compact", primaryPriority: 4 })).toBe(0);
    expect(attentionOf({ permissionsPending: 0 })).toBe(0);
  });
});

describe("statusKeyOf / paramVars", () => {
  it("ánh xạ pha trợ lý", () => {
    expect(["idle", "listening", "speaking", "thinking"].map((a) => statusKeyOf(a as never))).toEqual(["idle", "listening", "speaking", "thinking"]);
    expect(statusKeyOf("khác" as never)).toBe("idle");
  });
  it("biến CSS chỉ là số/px viền, không có màu, không có chu kỳ hoạt ảnh CSS", () => {
    for (const s of [{}, { attention: 4 }, { assistant: "speaking" }, { reducedMotion: true }] as Array<Partial<OrbProps>>) {
      const v = paramVars(P(s));
      for (const [k, val] of Object.entries(v)) {
        expect(k.startsWith("--sorb-")).toBe(true);
        expect(val).toMatch(/^-?\d+(\.\d+)?(px)?$/);
      }
      expect(Object.keys(v).some((k) => /ripple|breath|swirl|pulse/.test(k))).toBe(false);
    }
  });
});

describe("bóng trò chuyện (chat): sóng theo biên độ", () => {
  it("không chat: nghe không có sóng lan (hành vi cũ giữ nguyên)", () => {
    const p = P({ assistant: "listening" });
    expect(p.rippleMs).toBe(0);
    expect(p.levelWaves).toBe(false);
  });
  it("chat + nghe: sóng sonar lan, sáng theo tiếng (im thì mờ, to thì sáng)", () => {
    const p = P({ assistant: "listening", chat: true });
    expect(p.rippleMs).toBeGreaterThan(0);
    expect(p.levelWaves).toBe(true);
    const quiet = frameTransforms(p, 700, 0), loud = frameTransforms(p, 700, 1);
    expect(loud.waves[0].opacity).toBeGreaterThan(quiet.waves[0].opacity);
    expect(loud.body).toBeGreaterThan(quiet.body);
    for (const w of [...quiet.waves, ...loud.waves]) { expect(w.opacity).toBeGreaterThanOrEqual(0); expect(w.opacity).toBeLessThanOrEqual(1); expect(w.scale).toBeLessThanOrEqual(1.6 + 1e-9); }
  });
  it("chat + nói: sóng lan đều; nghĩ: xoáy (không thêm sóng); lỗi cảnh báo giữ nguyên chu kỳ sóng cảnh báo", () => {
    expect(P({ assistant: "speaking", chat: true }).rippleMs).toBeGreaterThan(0);
    expect(P({ assistant: "thinking", chat: true }).rippleMs).toBe(0);
    expect(P({ assistant: "listening", chat: true, attention: 3 }).rippleMs).toBe(P({ attention: 3 }).rippleMs);
  });
  it("giảm chuyển động: chat không bật vòng lặp nào", () => {
    const p = P({ assistant: "listening", chat: true, reducedMotion: true });
    expect(p.loop).toBe(false);
    expect(p.animated).toBe(false);
  });
});
