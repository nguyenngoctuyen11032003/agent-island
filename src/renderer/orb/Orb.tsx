import { forwardRef, useEffect, useMemo, useRef, type ButtonHTMLAttributes, type CSSProperties } from "react";
import { BLOBS, followLevel, frameTransforms, orbParams, paramVars, type OrbParams, type OrbProps } from "./model";
import { orbAriaLabel, useOrbLabels } from "./labels";
import "./orb.css";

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
}

/** Số liệu mức mic được làm tròn để chế độ giảm chuyển động không vẽ lại ở mỗi mẫu. */
const quant = (v: number) => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 6) / 6;

/**
 * Orb: khối cầu thủy tinh nhỏ, rìa hữu cơ, vòng sáng mảnh bao quanh, bóng sáng bên trong; KHÔNG có chữ/biểu tượng ở giữa.
 * Màu lấy từ token của island (`--accent`, `--accent2`, `--bg`, cảnh báo/nguy hiểm cho mức khẩn). Chỉ animate transform/opacity:
 * nghỉ/thông báo/nghĩ chạy bằng CSS (compositor, gần như không tốn CPU); nghe/nói có vòng JS giới hạn 30 khung/giây và tự dừng khi không cần.
 */
export const Orb = forwardRef<HTMLButtonElement, OrbViewProps>(function Orb({ shown, dragging, place = "windowed", inlineTop, buttonProps, ...props }, ref) {
  const labels = useOrbLabels();
  const params = useMemo(() => orbParams({ ...props, level: props.reducedMotion ? quant(props.level) : 0 }), [props.mode, props.assistant, props.attention, props.reducedMotion, props.reducedMotion ? quant(props.level) : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const lvl = useRef<HTMLSpanElement>(null);
  const core = useRef<HTMLSpanElement>(null);
  const blobs = useRef<Array<HTMLSpanElement | null>>([]);
  useOrbLoop(params, props.level, { lvl, core, blobs });

  const vars = paramVars(params) as CSSProperties;
  if (place === "inline" && inlineTop !== undefined) (vars as Record<string, string>)["--sorb-top"] = `${inlineTop}px`;
  return (
    <div className="sorb-root" data-shown={shown ? "true" : "false"} data-place={place} data-anim={params.animated ? "on" : "off"} data-motion={params.motion} data-tone={params.tone} data-att={params.attention} data-drag={dragging ? "true" : "false"} style={vars}>
      <span className="sorb-halo" aria-hidden="true" />
      <span className="sorb-wave sorb-wave-a" aria-hidden="true" />
      <span className="sorb-wave sorb-wave-b" aria-hidden="true" />
      <button type="button" className="sorb" ref={ref} aria-label={orbAriaLabel(labels, props)} title={labels.hint} tabIndex={shown ? 0 : -1} {...buttonProps}>
        <span className="sorb-breath" aria-hidden="true">
          <span className="sorb-pulse">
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
      </button>
    </div>
  );
});

interface Refs { lvl: React.RefObject<HTMLSpanElement | null>; core: React.RefObject<HTMLSpanElement | null>; blobs: React.RefObject<Array<HTMLSpanElement | null>> }

/** Vòng lặp JS cho nghe/nói: tối đa `params.fps` khung/giây, chỉ ghi transform/opacity trực tiếp (không render lại React), tự dừng khi không cần. */
function useOrbLoop(params: OrbParams, level: number, r: Refs) {
  const levelRef = useRef(level);
  levelRef.current = level;
  const on = params.visible && params.loop && params.animated;
  useEffect(() => {
    const reset = () => {
      if (r.lvl.current) r.lvl.current.style.transform = "";
      if (r.core.current) r.core.current.style.opacity = "";
      for (const b of r.blobs.current ?? []) if (b) b.style.transform = "";
    };
    if (!on) { reset(); return; }
    const gap = 1000 / params.fps;
    let raf = 0, t0 = 0, last = 0, smooth = 0, dead = false;
    const step = (t: number) => {
      if (dead) return;
      raf = requestAnimationFrame(step);
      if (!t0) { t0 = t; last = t - gap; }
      if (t - last < gap - 2) return;
      const dt = t - last;
      last = t;
      smooth = followLevel(smooth, levelRef.current, dt);
      const f = frameTransforms(params, t - t0, smooth);
      if (r.lvl.current) r.lvl.current.style.transform = `scale(${f.body.toFixed(4)})`;
      if (r.core.current) r.core.current.style.opacity = f.core.toFixed(3);
      (r.blobs.current ?? []).forEach((b, i) => { const x = f.blobs[i]; if (b && x) b.style.transform = `scale(${x.sx.toFixed(4)}, ${x.sy.toFixed(4)}) rotate(${x.rot.toFixed(2)}deg)`; });
    };
    raf = requestAnimationFrame(step);
    return () => { dead = true; cancelAnimationFrame(raf); reset(); };
  }, [on, params.motion, params.fps, params.waveAmp, params.levelGain, params.core]); // eslint-disable-line react-hooks/exhaustive-deps
}
