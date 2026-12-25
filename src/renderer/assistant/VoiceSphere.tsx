import { useEffect, useRef } from "react";
import { bandsFromLevel, ORB_BARS, OrbDynamics, type Bands, type OrbMode } from "../../core/orb-model";
import { orbAudio } from "../orbAudio";
import { FALLBACK_PALETTE, resolvePalette, type OrbPalette } from "./orb-draw";
import { createOrbSurface } from "./orb-surface";

/** Kích thước logic cố định của canvas (CSS đặt kích thước hiển thị; không có layout thrash). */
export const SPHERE_PX = 240;
const MAX_DPR = 2;

/**
 * Nhịp vẽ theo trạng thái. Nghỉ/lỗi/tiết kiệm: cố ý 30 khung/s, hẹn bằng timer (không thức dậy theo từng vsync) và KHÔNG đo tốc độ,
 * vì khoảng cách 32 ms là chủ ý chứ không phải máy chậm. Nghe/nói/nghĩ: vòng rAF, có bộ điều tốc.
 */
export function orbPace(mode: OrbMode, tier: number, eco: boolean): { gap: number; calm: boolean } {
  const calm = eco || mode === "idle" || mode === "error";
  return { gap: calm || tier > 0 ? 1000 / 31 : 1000 / 61, calm };
}

/** Bộ điều tốc: khung hình thật sự trôi chậm (máy yếu/không có GPU) thì tier 1 = 30 khung/s, tier 2 = thêm giảm độ phân giải. */
export function createOrbGovernor(tier: number) {
  let slow = 0, ema = 16.7, lastTs = 0;
  return {
    get tier() { return tier; },
    /** Quên mốc cũ: khoảng nghỉ hoặc nhịp 30 khung/s chủ ý không được tính là chậm. */
    reset() { lastTs = 0; },
    sample(now: number) {
      if (lastTs) ema += (Math.min(200, now - lastTs) - ema) * 0.05;
      lastTs = now;
      const want = tier === 0 ? 17 : 34;
      if (ema > want * 1.5) { if (++slow > 40 && tier < 2) { tier++; slow = 0; ema = want; } } else slow = Math.max(0, slow - 1);
    },
  };
}

/**
 * Quả cầu trò chuyện: MỘT canvas 2D + MỘT vòng vẽ (rAF hoặc timer), tự dừng khi ẩn (document.hidden / ngoài khung nhìn / bị gỡ).
 * Âm thanh thật từ orbAudio (phổ mic / phổ TTS); chuyển động mượt nhờ OrbDynamics (core/orb-model.ts).
 * Giảm chuyển động (hệ thống, html[data-motion=reduced], .stage.rm): không có vòng lặp, chỉ vẽ tĩnh khi đổi trạng thái/mức.
 * Tiết kiệm (.stage.eco): 30 khung/giây. Nghỉ/lỗi: 30 khung/giây; nghe/nói/nghĩ: 60.
 */
export function VoiceSphere({ mode, level = 0, className = "" }: { mode: OrbMode; level?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const levelRef = useRef(level); levelRef.current = level;
  const api = useRef<{ restyle(): void; staticDraw(): void; setMode(m: OrbMode): void } | null>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const stage = cv.closest(".stage") as HTMLElement | null;
    const dyn = new OrbDynamics();
    let pal: OrbPalette = FALLBACK_PALETTE;
    let raf = 0, timer = 0, last = 0, due = 0, t0 = performance.now(), frames = 0, visible = true, dead = false;
    const bands: Bands = { level: 0, low: 0, mid: 0, high: 0 };
    const spare = new Float32Array(ORB_BARS);
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = () => rm.matches || document.documentElement.dataset.motion === "reduced" || !!stage?.classList.contains("rm");
    const eco = () => !!stage?.classList.contains("eco");

    // Độ phân giải = kích thước hiển thị × dpr (≤ 2, và không bao giờ cao hơn mức cần): không vẽ thừa điểm ảnh. Đọc kích thước qua ResizeObserver, không đọc bố cục mỗi khung.
    let cssPx = SPHERE_PX, scale = 1;
    const sizeFor = () => {
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1) * scale;
      return Math.max(64, Math.round(cssPx * dpr));
    };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver((e) => { const w = e[0]?.contentRect.width; if (w && Math.abs(w - cssPx) > 0.5) cssPx = w; }) : null;
    ro?.observe(cv);
    const gov = createOrbGovernor((navigator.hardwareConcurrency || 8) <= 4 ? 1 : 0);
    const restyle = () => { try { pal = resolvePalette(cv.parentElement ?? cv); } catch { pal = FALLBACK_PALETTE; } };

    const step = (now: number, dtOverride?: number) => {
      const m = modeRef.current;
      const dt = dtOverride ?? Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      const t = (now - t0) / 1000;
      let src: Bands = bands, bars: Float32Array = spare;
      if (m === "listening" || m === "speaking") {
        const s = orbAudio.read(m === "listening" ? "mic" : "tts", t);
        if (s.source === "none") { bandsFromLevel(levelRef.current, bands); bars.fill(levelRef.current * 0.5); } else { src = s.bands; bars = s.bars; }
      }
      const p = dyn.step(dt, src, bars);
      if (++frames % 45 === 0) cv.dataset.src = m === "listening" || m === "speaking" ? orbAudio.read(m === "listening" ? "mic" : "tts", t).source : "none";
      return { p, t };
    };
    // Mặt vẽ (ưu tiên luồng riêng). Vừa sẵn sàng thì vẽ ngay khung hiện tại.
    const surface = createOrbSurface(cv, SPHERE_PX, () => { if (dead) return; if (reduced()) staticDraw(); else frame(performance.now(), 0.05); });
    const frame = (now: number, dtOverride?: number) => { const s = step(now, dtOverride); surface.draw(s.p, pal, s.t, sizeFor()); };

    const schedule = (calm: boolean) => {
      if (calm) timer = window.setTimeout(loop, Math.max(0, due - performance.now()));
      else raf = requestAnimationFrame(loop);
    };
    const loop = (now = performance.now()) => {
      raf = 0; timer = 0;
      if (dead || !visible || document.hidden || reduced()) return;
      const { gap, calm } = orbPace(modeRef.current, gov.tier, eco());
      if (now < due - 3) { schedule(calm); return; }
      due = now > due + gap ? now + gap : due + gap;
      if (calm) gov.reset(); else gov.sample(now);
      if (gov.tier === 2) scale = 0.7;
      schedule(calm);
      frame(now);
    };
    const kick = () => { if (!raf && !timer && !dead && visible && !document.hidden && !reduced()) { last = performance.now(); gov.reset(); raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); window.clearTimeout(timer); raf = 0; timer = 0; };
    /** Vẽ tĩnh (giảm chuyển động): cho động lực học lắng về trạng thái hiện tại rồi vẽ đúng một khung. */
    const staticDraw = () => {
      if (dead) return;
      dyn.setMode(modeRef.current);
      for (let i = 0; i < 29; i++) step(performance.now(), 0.1);
      frame(performance.now(), 0.1);
    };
    let prev: OrbMode = modeRef.current;
    api.current = {
      restyle,
      staticDraw,
      setMode: (m) => {
        // Ngắt lời: đang nói mà chuyển ngay sang nghe/nghỉ => chuyển nhanh + nháy sáng.
        dyn.setMode(m, prev === "speaking" && (m === "listening" || m === "idle"));
        prev = m; restyle();
        if (reduced()) staticDraw(); else kick();
      },
    };
    restyle();
    dyn.setMode(modeRef.current);
    if (reduced()) staticDraw(); else { frame(performance.now(), 0.05); kick(); }

    const onVis = () => { if (document.hidden) stop(); else if (reduced()) staticDraw(); else kick(); };
    document.addEventListener("visibilitychange", onVis);
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((e) => { visible = !!e[e.length - 1]?.isIntersecting; if (!visible) stop(); else kick(); }) : null;
    io?.observe(cv);
    const onRm = () => { if (reduced()) { stop(); staticDraw(); } else kick(); };
    rm.addEventListener("change", onRm);
    const mo = new MutationObserver(onRm);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    if (stage) mo.observe(stage, { attributes: true, attributeFilter: ["class"] });
    return () => { dead = true; surface.dispose(); stop(); document.removeEventListener("visibilitychange", onVis); io?.disconnect(); ro?.disconnect(); rm.removeEventListener("change", onRm); mo.disconnect(); api.current = null; };
  }, []);

  useEffect(() => { api.current?.setMode(mode); }, [mode]);
  // Giảm chuyển động: vẽ lại khi mức âm đổi đáng kể (làm tròn 0,1) — không vòng lặp.
  useEffect(() => { const a = api.current; if (a && document.documentElement.dataset.motion === "reduced") a.staticDraw(); }, [Math.round(level * 10)]);

  return <canvas ref={ref} className={`aix-sphere-cv ${className}`} width={SPHERE_PX} height={SPHERE_PX} aria-hidden="true" data-mode={mode} />;
}
