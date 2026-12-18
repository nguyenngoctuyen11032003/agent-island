// Harness quả cầu trò chuyện: chạy ĐÚNG mô hình (core/orb-model) + ĐÚNG bộ vẽ (orb-draw) trên một trang tĩnh, với tín hiệu âm giả lập xác định.
// Dùng bởi scripts/visual/orb-sheet.mjs (chụp trạng thái, đo chi phí vẽ). Không thuộc bản phát hành.
import { bandsFromSpectrum, ORB_BARS, OrbDynamics, simulatedSpeech, type Bands, type OrbMode } from "../../../src/core/orb-model";
import { drawOrb, resolvePalette } from "../../../src/renderer/assistant/orb-draw";

const S = 240;
/** Phổ byte giả của giọng nói: nền thấp + formant dịch chuyển theo t. */
function fakeSpectrum(t: number, gain: number, buf: Uint8Array) {
  const f1 = 350 + 250 * Math.sin(t * 3.1), f2 = 1500 + 700 * Math.sin(t * 2.3 + 1);
  const env = gain * (0.55 + 0.45 * Math.sin(t * 2 * Math.PI * 3.7));
  for (let i = 0; i < buf.length; i++) {
    const hz = (i * 16000) / 512;
    const v = env * (Math.exp(-(((hz - 140) / 90) ** 2)) * 1.0 + Math.exp(-(((hz - f1) / 160) ** 2)) * 0.8 + Math.exp(-(((hz - f2) / 500) ** 2)) * 0.55 + Math.exp(-(((hz - 4200) / 1500) ** 2)) * 0.25 * (0.5 + 0.5 * Math.sin(t * 9)));
    buf[i] = Math.max(0, Math.min(255, v * 255));
  }
}
const buf = new Uint8Array(256), bars = new Float32Array(ORB_BARS);
const bands: Bands = { level: 0, low: 0, mid: 0, high: 0 };

function mkCanvas(dpr: number) { const c = document.createElement("canvas"); c.width = c.height = S * dpr; c.style.width = c.style.height = `${S}px`; return c; }

/** Chạy mô hình `secs` giây ở 60 fps với kịch bản âm cho trạng thái `mode`; trả về hàm vẽ khung hiện tại. */
export function runState(mode: OrbMode, secs: number, dpr: number, host: HTMLElement) {
  const dyn = new OrbDynamics();
  const pal = resolvePalette(host);
  dyn.setMode(mode);
  const cv = mkCanvas(dpr), ctx = cv.getContext("2d")!;
  let t = 0;
  const live = mode === "listening" || mode === "speaking";
  const N = Math.round(secs * 60);
  for (let i = 0; i < N; i++) {
    t += 1 / 60;
    if (live) {
      if (mode === "listening") fakeSpectrum(t, 0.5 + 0.4 * Math.sin(t * 1.7) ** 2, buf); else fakeSpectrum(t, 0.7, buf);
      bandsFromSpectrum(buf, 16000, 512, bars, bands);
    } else { bands.level = bands.low = bands.mid = bands.high = 0; bars.fill(0); }
    const p = dyn.step(1 / 60, bands, bars);
    if (i === N - 1) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawOrb(ctx, S, p, pal, t); }
  }
  return cv;
}

/** Đo chi phí vẽ: 600 khung ở trạng thái nói (nặng nhất). Trả ms trung bình / khung, p95, tối đa. */
export function bench(dpr: number, host: HTMLElement, readback = true) {
  const dyn = new OrbDynamics(); dyn.setMode("speaking");
  const pal = resolvePalette(host);
  const cv = mkCanvas(dpr), ctx = cv.getContext("2d")!;
  const ts: number[] = [];
  let t = 0;
  for (let i = 0; i < 660; i++) {
    t += 1 / 60;
    const a = performance.now();
    simulatedSpeech(t, bands); fakeSpectrum(t, 0.7, buf); bandsFromSpectrum(buf, 16000, 512, bars, bands);
    const p = dyn.step(1 / 60, bands, bars);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawOrb(ctx, S, p, pal, t);
    if (readback) ctx.getImageData(0, 0, 1, 1); // ép raster hoàn tất để đo chi phí thật (bi quan: đọc lại đồng bộ)
    if (i >= 60) ts.push(performance.now() - a);
  }
  ts.sort((x, y) => x - y);
  const mean = ts.reduce((a, b) => a + b, 0) / ts.length;
  return { frames: ts.length, meanMs: +mean.toFixed(3), p95Ms: +ts[Math.floor(ts.length * 0.95)]!.toFixed(3), maxMs: +ts[ts.length - 1]!.toFixed(3) };
}
(globalThis as Record<string, unknown>).orbHarness = { runState, bench };
