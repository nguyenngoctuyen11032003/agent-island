import { useCallback, useRef, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { animate, motion, useMotionValue, type AnimationPlaybackControls } from "motion/react";
import type { IslandView } from "../../core/m7-types";
import { transitionKind, type ViewSize } from "../../core/island-view";
import { EASE, REDUCED, SPRING } from "../design/tokens";
import { flipScale, lerp, radiusCss } from "./flip";
import { useIsoLayoutEffect, useReducedPref } from "./reduced";
import { ViewSwitch } from "./ViewSwitch";

export interface IslandFrameProps {
  /** Trạng thái hiển thị (từ `chooseView`). */
  view: IslandView;
  /** Kích thước đích (từ `viewSize`). Đổi giá trị này là đổi cỡ: khung dàn bố cục ngay ở cỡ mới rồi FLIP bằng transform. */
  size: ViewSize;
  /** Đổi khóa thì nội dung cross-fade (mặc định = `view`). Dùng khi cùng một view nhưng nội dung khác hẳn. */
  contentKey?: string;
  children?: ReactNode;
  /** Ghi đè giảm chuyển động. */
  reduced?: boolean;
  /**
   * Cỡ dàn bố cục của nội dung (`.iv-comp`), mặc định = cỡ đích. Orb dùng nó để GIỮ cây nội dung (vd trợ lý đang nói chuyện) ở cỡ cũ,
   * ẩn dưới khung đã thu về đĩa tròn, nên nội dung không bị dàn lại trong ô 60 px và không mất trạng thái.
   */
  contentSize?: ViewSize;
  /** Hai góc trên vuông (island dính mép trên màn hình, `layout.floating === false`). */
  flatTop?: boolean;
  className?: string;
  /**
   * Lớp CSS gắn lên CỬA SỔ NỀN (`.iv-clip`, phần được scale) chứ không phải khung bố cục: đặt các lớp chủ đề hiện có ở đây
   * (vd `island pill`, `island expanded`) để nền/bóng/bo góc của chúng co giãn theo cửa sổ. Vẫn gắn khi `view === "bubbles"`
   * (bong bóng: lớp này vẫn được gắn để CSS riêng của bong bóng làm trong suốt nền khung).
   */
  clipClassName?: string;
  /** Tham chiếu tới cửa sổ nền `.iv-clip` (phần NHÌN THẤY, đang được scale): dùng cho hit-test/cử chỉ, khác `frameRef` luôn ở cỡ đích. */
  clipRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  frameRef?: Ref<HTMLDivElement>;
  onClick?: (e: MouseEvent<HTMLDivElement>) => void;
  onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void;
  "aria-label"?: string;
}

type Flip = { sx: number; sy: number; r: number };

/** Dock không bám lên quá mức này (px tính từ đỉnh khung): khung còn thấp hơn thì để mép khung che dock, không đè lên đầu trang. */
const DOCK_MIN_BOTTOM = 110;

/**
 * Khung island ĐẶC. Đổi kích thước KHÔNG animate width/height/box-shadow/blur:
 *  - `.iv-frame` có width/height = cỡ đích (đổi MỘT lần, không mỗi khung hình), đứng giữa-trên.
 *  - `.iv-clip` (nền đặc + overflow hidden) chạy `scale(sx, sy)` từ "cỡ đang thấy / cỡ đích" về 1 (FLIP) bằng lò xo (SPRING.snappy
 *    khi gần, SPRING.smooth khi xa, theo `transitionKind`); bo góc được bù theo tỉ lệ để luôn nhìn ra bán kính `r`.
 *  - `.iv-comp` BÙ ngược `scale(1/sx, 1/sy)` và có đúng cỡ đích: nội dung dàn sẵn ở cỡ đích, chữ không xuống dòng lại và không bị méo;
 *    cửa sổ `.iv-clip` chỉ "mở ra" quanh nó. Nội dung đổi bằng cross-fade (ViewSwitch).
 *  - Bị ngắt giữa chừng thì FLIP tiếp từ cỡ đang THẤY (không giật về cỡ cũ).
 *  - Giảm chuyển động (prefers-reduced-motion hoặc data-motion="reduced"): đổi cỡ tức thì, nội dung fade 120 ms.
 *  - Ẩn: giữ cỡ cuối cùng, mờ 120 ms rồi `visibility: hidden` (CSS). Ra/vào Ẩn không FLIP.
 * Không dùng filter/blur hay box-shadow động; bóng tĩnh do CSS lo.
 */
export function IslandFrame({ view, size, contentKey, contentSize, children, reduced: reducedProp, flatTop = false, className, clipClassName, clipRef, style, frameRef, onClick, onContextMenu, ...rest }: IslandFrameProps) {
  const reduced = useReducedPref(reducedProp);
  const hidden = view === "hidden";
  // Khi Ẩn, giữ cỡ cuối để mờ dần đúng chỗ thay vì co về 0.
  const lastVisible = useRef<ViewSize>(size);
  if (!hidden && size.w > 0 && size.h > 0) lastVisible.current = size;
  const eff = hidden ? lastVisible.current : size;

  const sx = useMotionValue(1), sy = useMotionValue(1), isx = useMotionValue(1), isy = useMotionValue(1);
  const radius = useMotionValue(radiusCss(eff.r, 1, 1, flatTop));
  const from = useRef<Flip>({ sx: 1, sy: 1, r: eff.r });
  const cur = useRef<Flip>({ sx: 1, sy: 1, r: eff.r });
  const prev = useRef<{ view: IslandView; size: ViewSize }>({ view, size: eff });
  const flat = useRef(flatTop);
  flat.current = flatTop;
  const progress = useMotionValue(1);
  const run = useRef<AnimationPlaybackControls | null>(null);
  // Cờ `data-flip` (đặt/gỡ thẳng trên DOM, không render lại React) bật suốt lúc FLIP đang chạy: CSS dùng nó để tạm tắt lớp trang trí đắt tiền
  // (viền phản quang mask-composite) và đưa lớp ánh sáng lên lớp riêng, vì bo góc đổi MỖI khung hình làm vẽ lại cả khung (xem NOTES/perf-render.md).
  const frameEl = useRef<HTMLDivElement | null>(null);
  const setFlip = (on: boolean) => { const el = frameEl.current; if (!el) return; if (on) el.setAttribute("data-flip", ""); else el.removeAttribute("data-flip"); };
  const setFrame = useCallback((el: HTMLDivElement | null) => {
    frameEl.current = el;
    if (typeof frameRef === "function") frameRef(el); else if (frameRef) (frameRef as { current: HTMLDivElement | null }).current = el;
  }, [frameRef]);

  // Chiều cao khối chứa dock: đọc một lần mỗi lần đổi cỡ, không đọc layout ở từng khung hình.
  const dockBox = useRef(new WeakMap<HTMLElement, number>());
  const apply = (t: number) => {
    const f = from.current;
    const x = lerp(f.sx, 1, t), y = lerp(f.sy, 1, t), r = Math.max(0, lerp(f.r, eff.r, t));
    cur.current = { sx: x, sy: y, r };
    sx.set(x); sy.set(y); isx.set(1 / x); isy.set(1 / y);
    radius.set(radiusCss(r, x, y, flat.current));
    // Thanh dock bám mép dưới ĐANG THẤY: nội dung dàn ở cỡ đích nên không có dòng này thì dock bị cắt mất rồi mới hiện lại mỗi lần đổi chiều cao.
    // Đo theo chính khối chứa dock (không theo cỡ đích): dock của nội dung cũ đang mờ đi cũng phải bám đúng mép.
    const visible = y * eff.h;
    frameEl.current?.querySelectorAll<HTMLElement>(".dock").forEach((d) => {
      let own = dockBox.current.get(d);
      if (!own) { own = d.parentElement?.offsetHeight ?? 0; dockBox.current.set(d, own); }
      const dy = y === 1 || !own ? 0 : Math.max(visible - own, Math.min(0, DOCK_MIN_BOTTOM - own));
      d.style.transform = dy ? `translateY(${dy}px)` : "";
    });
  };

  useIsoLayoutEffect(() => {
    const p = prev.current;
    prev.current = { view, size: eff };
    if (p.view === view && p.size.w === eff.w && p.size.h === eff.h && p.size.r === eff.r) { apply(progress.get()); return; }
    run.current?.stop();
    dockBox.current = new WeakMap();
    const c = cur.current;
    const noFlip = reduced || hidden || p.view === "hidden" || eff.w <= 0 || eff.h <= 0 || p.size.w <= 0 || p.size.h <= 0;
    if (noFlip) {
      from.current = { sx: 1, sy: 1, r: eff.r };
      progress.jump(1); apply(1); setFlip(false);
      return;
    }
    // Cỡ đang thấy (có thể đang giữa một lần FLIP khác) → tỉ lệ so với cỡ đích mới.
    from.current = { sx: flipScale(p.size.w * c.sx, eff.w), sy: flipScale(p.size.h * c.sy, eff.h), r: c.r };
    progress.jump(0); apply(0);
    const kind = transitionKind(p.view, view);
    const spring = p.view === "bubbles" || view === "bubbles" ? SPRING.bubble : kind === "far" ? SPRING.smooth : SPRING.snappy;
    setFlip(true);
    run.current = animate(progress, 1, { ...spring, onUpdate: apply, onComplete: () => setFlip(false) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, eff.w, eff.h, eff.r, reduced, flatTop]);

  const bubbles = view === "bubbles";
  const frameStyle: CSSProperties = { width: eff.w, height: eff.h, ...style };
  // Phần mờ/hiện bằng CSS của khung (ra/vào Ẩn, nền bong bóng): luôn 120 ms, chỉ opacity.
  const dur = Math.round(REDUCED.duration * 1000);
  return (
    <div
      ref={setFrame}
      className={`iv-frame${className ? ` ${className}` : ""}`}
      data-view={view}
      data-motion={reduced ? "reduced" : "full"}
      data-kind={transitionKind(prev.current.view, view)}
      style={{ ...frameStyle, ["--iv-fade" as string]: `${dur}ms`, ["--iv-ease" as string]: `cubic-bezier(${EASE.out.join(",")})` }}
      aria-hidden={hidden || undefined}
      onClick={onClick}
      onContextMenu={onContextMenu}
      {...rest}
    >
      <motion.div ref={clipRef} className={`iv-clip${clipClassName ? ` ${clipClassName}` : ""}`} style={{ scaleX: sx, scaleY: sy, borderRadius: radius }}>
        <div className="iv-bg" aria-hidden="true" data-solid={bubbles ? "off" : "on"} />
        <motion.div className="iv-comp" style={{ width: contentSize?.w ?? eff.w, height: contentSize?.h ?? eff.h, scaleX: isx, scaleY: isy }}>
          <ViewSwitch viewKey={contentKey ?? view} reduced={reduced}>{hidden ? null : children}</ViewSwitch>
        </motion.div>
      </motion.div>
    </div>
  );
}
