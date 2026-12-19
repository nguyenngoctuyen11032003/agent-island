import { forwardRef, useEffect, useMemo, useRef, type ButtonHTMLAttributes, type CSSProperties } from "react";
import { BLOBS, followLevel, frameTransforms, orbParams, paramVars, type OrbParams, type OrbProps } from "./model";
import { orbAriaLabel, useOrbLabels } from "./labels";
import { VoiceSphere } from "../assistant/VoiceSphere";
import "./orb.css";
import "../styles/voice-sphere.css";

export interface OrbViewProps extends OrbProps {
  /** Hiện rõ (opacity 1, scale 1). false: đang mờ vào/ra. */
  shown: boolean;
  /** Đang kéo (nổi lên nhẹ). */
  dragging?: boolean;
  /** `windowed`: cửa sổ đã thu về cỡ orb, Orb ở giữa cửa sổ. `inline`: vẽ trong cửa sổ island lớn, ngay vị trí viên thuốc. */
  place?: "windowed" | "inline";
  /** Chiều cao của đỉnh cửa sổ tới tâm orb khi `inline` (px). */
  inlineTop?: number;
  buttonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Bóng trò chuyện: cửa sổ rộng, Orb nằm ở phía đối diện `side` (phía có bong bóng phụ đề). */
  side?: "left" | "right";
  /** Tooltip thay cho gợi ý mặc định (ví dụ có kèm phím tắt). */
  hint?: string;
}

/** Số liệu mức mic được làm tròn để chế độ giảm chuyển động không vẽ lại ở mỗi mẫu. */
const quant = (v: number) => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 6) / 6;

/**
 * Orb: khối cầu thủy tinh nhỏ, rìa hữu cơ, vòng sáng mảnh bao quanh, bóng sáng bên trong; KHÔNG có chữ/biểu tượng ở giữa.
 * Màu lấy từ token của island (`--accent`, `--accent2`, `--bg`, cảnh báo/nguy hiểm cho mức khẩn). Chỉ animate transform/opacity:
 * mọi chuyển động do MỘT bộ hẹn giờ JS ghi (8 khung/giây khi nghỉ, 15–24 khi có thông báo/nghĩ/nghe/nói), tự dừng khi ẩn/giảm chuyển động; tĩnh thì không tốn CPU.
 */
export const Orb = forwardRef<HTMLButtonElement, OrbViewProps>(function Orb({ shown, dragging, place = "windowed", inlineTop, buttonProps, side, hint, ...props }, ref) {
  const labels = useOrbLabels();
  const params = useMemo(() => orbParams({ ...props, level: props.reducedMotion ? quant(props.level) : 0 }), [props.mode, props.assistant, props.attention, props.reducedMotion, props.chat, props.reducedMotion ? quant(props.level) : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const breath = useRef<HTMLSpanElement>(null), pulse = useRef<HTMLSpanElement>(null), halo = useRef<HTMLSpanElement>(null);
  const waveA = useRef<HTMLSpanElement>(null), waveB = useRef<HTMLSpanElement>(null);
  const lvl = useRef<HTMLSpanElement>(null);
  const core = useRef<HTMLSpanElement>(null);
  const blobs = useRef<Array<HTMLSpanElement | null>>([]);
  // Trợ lý đang nghe/nói/nghĩ (hoặc bóng trò chuyện đang mở): vẽ ĐÚNG quả cầu của màn Live trong island (VoiceSphere) để thu nhỏ vẫn đẹp và đồng bộ.
  const sphere = props.assistant !== "idle" || !!props.chat;
  useOrbLoop(params, props.level, shown && !sphere, { breath, pulse, halo, waveA, waveB, lvl, core, blobs });

  const vars = paramVars(params) as CSSProperties;
  if (place === "inline" && inlineTop !== undefined) (vars as Record<string, string>)["--sorb-top"] = `${inlineTop}px`;
  return (
    <div className="sorb-root" data-shown={shown ? "true" : "false"} data-place={place} data-anim={params.animated ? "on" : "off"} data-motion={params.motion} data-tone={params.tone} data-att={params.attention} data-drag={dragging ? "true" : "false"} data-sphere={sphere ? "true" : undefined} data-chat={props.chat && place === "windowed" ? "true" : undefined} data-side={props.chat && place === "windowed" ? side ?? "right" : undefined} style={vars}>
      <span className="sorb-halo" ref={halo} aria-hidden="true" />
      <span className="sorb-wave sorb-wave-a" ref={waveA} aria-hidden="true" />
      <span className="sorb-wave sorb-wave-b" ref={waveB} aria-hidden="true" />
      <button type="button" className="sorb" ref={ref} aria-label={orbAriaLabel(labels, props)} title={hint ?? labels.hint} tabIndex={shown ? 0 : -1} {...buttonProps}>
        <span className="sorb-breath" ref={breath} aria-hidden="true">
          <span className="sorb-pulse" ref={pulse}>
            <span className="sorb-lvl" ref={lvl}>
              <span className="sorb-glass" />
              {Array.from({ length: BLOBS }, (_, i) => (
                <span key={i} className={`sorb-blob sorb-b${i + 1}`} ref={(el) => { blobs.current[i] = el; }}><i /></span>
              ))}
              <span className="sorb-core" ref={core} />
              <span className="sorb-gloss" />
            </span>
          </span>
        </span>
        <span className="sorb-ring" aria-hidden="true" />
        {sphere && <span className="sorb-sphere" aria-hidden="true"><VoiceSphere mode={props.assistant} level={props.level} /></span>}
      </button>
    </div>
  );
});

interface Refs {
  breath: R; pulse: R; halo: R; waveA: R; waveB: R; lvl: R; core: R;
  blobs: React.RefObject<Array<HTMLSpanElement | null>>;
}
type R = React.RefObject<HTMLElement | null>;

/**
 * Bộ hẹn giờ JS DUY NHẤT cho mọi chuyển động (thở, nhịp đập, sóng, xoáy, nghe, nói): mỗi nhịp ghi transform/opacity của tất cả các lớp
 * trong CÙNG một lần (một lần ghép lớp mỗi nhịp), không render lại React. Số khung/giây thấp khi nghỉ (xem model.ts: vì sao không dùng
 * CSS keyframes). Tự dừng khi giảm chuyển động, khi cửa sổ bị ẩn (visibilitychange) hoặc khi Orb đang mờ vào/ra.
 */
function useOrbLoop(params: OrbParams, level: number, active: boolean, r: Refs) {
  const levelRef = useRef(level);
  levelRef.current = level;
  const on = params.visible && params.loop && params.animated && active;
  useEffect(() => {
    const els = () => [r.breath.current, r.pulse.current, r.halo.current, r.waveA.current, r.waveB.current, r.lvl.current, r.core.current];
    const reset = () => {
      for (const e of els()) if (e) { e.style.transform = ""; e.style.opacity = ""; }
      for (const b of r.blobs.current ?? []) if (b) { b.style.transform = ""; const i = b.firstElementChild as HTMLElement | null; if (i) i.style.transform = ""; }
    };
    if (!on) { reset(); return; }
    const gap = 1000 / params.fps;
    let timer: ReturnType<typeof setTimeout> | undefined, t0 = 0, last = 0, smooth = levelRef.current, dead = false;
    const f1 = (v: number) => v.toFixed(4);
    const step = () => {
      timer = undefined;
      if (dead) return;
      const t = performance.now();
      if (!t0) { t0 = t; last = t - gap; }
      smooth = followLevel(smooth, levelRef.current, t - last);
      last = t;
      const f = frameTransforms(params, t - t0, smooth);
      // Chỉ ghi khi giá trị đổi (nghỉ: các lớp giọt/sóng đứng yên → không đụng tới style của chúng).
      const set = (e: HTMLElement | null, tr?: string, op?: number) => {
        if (!e) return;
        if (tr !== undefined && e.style.transform !== tr) e.style.transform = tr;
        if (op !== undefined) { const v = op.toFixed(3); if (e.style.opacity !== v) e.style.opacity = v; }
      };
      set(r.breath.current, `scale(${f1(f.breath)})`);
      set(r.pulse.current, `scale(${f1(f.pulse)})`);
      set(r.halo.current, undefined, f.halo);
      set(r.lvl.current, `scale(${f1(f.body)})`);
      set(r.core.current, undefined, f.core);
      set(r.waveA.current, `scale(${f1(f.waves[0].scale)})`, f.waves[0].opacity);
      set(r.waveB.current, `scale(${f1(f.waves[1].scale)})`, f.waves[1].opacity);
      (r.blobs.current ?? []).forEach((b, i) => {
        const x = f.blobs[i];
        if (!b || !x) return;
        set(b, `scale(${f1(x.sx)}, ${f1(x.sy)}) rotate(${x.rot.toFixed(2)}deg)`);
        set(b.firstElementChild as HTMLElement | null, `rotate(${x.swirl.toFixed(2)}deg)`);
      });
      // Bù thời gian xử lý để giữ đúng nhịp, nhưng không bao giờ dồn nhịp (không chạy bù khi bị trễ).
      timer = setTimeout(step, Math.max(gap / 2, gap - (performance.now() - t)));
    };
    const onVis = () => {
      if (document.hidden) { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } }
      else if (timer === undefined && !dead) { last = performance.now() - gap; timer = setTimeout(step, 0); }
    };
    document.addEventListener("visibilitychange", onVis);
    if (!document.hidden) step();
    return () => { dead = true; if (timer !== undefined) clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); reset(); };
  }, [on, params.motion, params.fps, params.waveAmp, params.levelGain, params.core, params.breathMs, params.breathAmp, params.swirlMs, params.rippleMs, params.pulseMs, params.pulseAmp, params.glow, params.levelWaves]); // eslint-disable-line react-hooks/exhaustive-deps
}
