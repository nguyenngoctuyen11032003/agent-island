import { useCallback, useRef, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { animate, frame, frameData, motion, useMotionValue, type AnimationPlaybackControls } from "motion/react";
import type { IslandView } from "../../core/m7-types";
import { transitionKind, type ViewSize } from "../../core/island-view";
import { EASE, REDUCED } from "../design/tokens";
import { DOCK_SIDE_PAD, DOCK_SIZES } from "../dock-scroll";
import { dockScrollCap, dockShift } from "./dock-hold";
import { flipScale, radiusCss, springFor } from "./flip";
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

type Axis = "w" | "h" | "r";
interface Track { v: number; velocity: number; at: number }
const AXES: readonly Axis[] = ["w", "h", "r"];
const track = (v: number): Track => ({ v, velocity: 0, at: 0 });

/** Dock không bám lên quá mức này (px tính từ đỉnh khung): khung còn thấp hơn thì để mép khung che dock, không đè lên đầu trang. */
const DOCK_MIN_BOTTOM = 110;
/** Khung đang thấy lệch cỡ đích quá tỉ lệ này thì ẩn lớp bóng đổ (`.iv-shadow`): bóng và viền 1 px bị kéo giãn theo scale trông méo rõ. */
const SHADOW_FAR = 1.25;

/**
 * Khung island ĐẶC. Đổi kích thước KHÔNG animate width/height/box-shadow/blur:
 *  - `.iv-frame` có width/height = cỡ đích (đổi MỘT lần, không mỗi khung hình), đứng giữa-trên.
 *  - `.iv-clip` (nền đặc + overflow hidden) chạy `scale(sx, sy)` từ "cỡ đang thấy / cỡ đích" về 1 (FLIP) bằng lò xo (`springFor`); bo góc được bù theo tỉ lệ để luôn nhìn ra bán kính `r`.
 *  - `.iv-comp` BÙ ngược `scale(1/sx, 1/sy)` và có đúng cỡ đích: nội dung dàn sẵn ở cỡ đích, chữ không xuống dòng lại và không bị méo;
 *    cửa sổ `.iv-clip` chỉ "mở ra" quanh nó. Nội dung đổi bằng cross-fade (ViewSwitch).
 *  - Bị ngắt giữa chừng thì FLIP tiếp từ cỡ đang THẤY với vận tốc đang có (không giật về cỡ cũ, không khựng).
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
  const prev = useRef<{ view: IslandView; size: ViewSize }>({ view, size: eff });
  const flat = useRef(flatTop);
  flat.current = flatTop;
  // Cỡ ĐANG THẤY (px): mỗi trục một lò xo riêng, chạy tới cỡ đích. Đổi đích giữa chừng thì chạy tiếp từ đúng cỡ và VẬN TỐC đang có, không khựng lại.
  const seen = useRef<Record<Axis, Track>>({ w: track(eff.w), h: track(eff.h), r: track(eff.r) });
  const run = useRef<AnimationPlaybackControls[]>([]);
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
  // Lớp bóng đổ + viền ngoài: scale cùng cửa sổ nền khi lệch ít (như cũ); lệch nhiều thì ẩn ngay, gần tới cỡ đích mới mờ hiện lại (CSS, chỉ opacity).
  const shadowEl = useRef<HTMLDivElement | null>(null);
  const shadowOff = useRef(false);
  // Bật khi bề rộng đích đổi trong cùng một cảnh (đổi tab) lúc phần đang thấy đã rộng ít nhất bằng cỡ hẹp hơn trong hai cỡ; đổi cảnh thì tắt.
  const dockX = useRef(false);
  // Khung HẸP lại (rời tab Trợ lý, 560 → 460): dock được GIỮ bố cục ở bề rộng cũ (margin âm, đặt một lần) cho tới khi khung co xong,
  // nên chiều hẹp lại là hình ảnh soi gương của chiều rộng ra. Giá trị = bề rộng khung mà dock đang dàn theo; 0 = theo cỡ đích.
  const dockHold = useRef(0);
  const releaseDock = () => {
    dockHold.current = 0;
    const el = frameEl.current;
    if (!el) return;
    el.removeAttribute("data-dock-wide");
    el.querySelectorAll<HTMLElement>(".dock").forEach((d) => {
      d.style.marginInline = "";
      const sc = d.querySelector<HTMLElement>(":scope > .dock-scroll");
      if (sc) sc.style.maxWidth = "";
    });
  };
  /** Dàn dock theo bề rộng `wide` trong lúc khung đi giữa `wide` và `narrow`. Ghi/đọc bố cục MỘT lần mỗi lần đổi bề rộng, không theo khung hình. */
  const holdDock = (wide: number, narrow: number) => {
    const el = frameEl.current;
    if (!el) return;
    const extra = (wide - eff.w) / 2; // > 0 chỉ khi khung hẹp lại: dock rộng hơn khung bố cục mỗi bên chừng này
    dockHold.current = extra > 0 ? wide : 0;
    // CSS (island.css) nhả phần cắt ngang của `.expanded` trong lúc này; cửa sổ nền `.iv-clip` vẫn cắt đúng theo phần đang thấy.
    el.toggleAttribute("data-dock-wide", extra > 0);
    el.querySelectorAll<HTMLElement>(".dock").forEach((d) => {
      d.style.marginInline = extra > 0 ? `${-extra}px` : "";
      // Nhiều tab: cụm tab ở bố cục rộng dài hơn chỗ có trong phần đang thấy và sẽ đè lên cụm Cài đặt/Ghim; giữ nó ở cỡ của bố cục hẹp.
      const sc = d.querySelector<HTMLElement>(":scope > .dock-scroll"), fx = d.querySelector<HTMLElement>(":scope > .dock-fixed");
      if (!sc || !fx) return;
      let cap = dockScrollCap(sc.offsetWidth, parseFloat(getComputedStyle(fx).marginLeft) || 0, wide - narrow);
      // Trần cũng phải rơi đúng mép nút (không còn mờ mép để che nút bị cắt).
      if (cap !== null) {
        const size = DOCK_SIZES[d.hasAttribute("data-compact") ? "compact" : "normal"];
        const pitch = size.btn + size.gap;
        cap = Math.max(0, Math.floor((cap - 2 * DOCK_SIDE_PAD + size.gap) / pitch) * pitch - size.gap + 2 * DOCK_SIDE_PAD);
      }
      sc.style.maxWidth = cap === null ? "" : `${cap}px`;
    });
  };
  const apply = () => {
    const c = seen.current;
    const x = flipScale(c.w.v, eff.w), y = flipScale(c.h.v, eff.h);
    sx.set(x); sy.set(y); isx.set(1 / x); isy.set(1 / y);
    radius.set(radiusCss(Math.max(0, c.r.v), x, y, flat.current));
    const far = Math.max(x, 1 / x, y, 1 / y) > SHADOW_FAR;
    if (far !== shadowOff.current) { shadowOff.current = far; shadowEl.current?.toggleAttribute("data-off", far); }
    // Thanh dock bám mép dưới ĐANG THẤY: nội dung dàn ở cỡ đích nên không có dòng này thì dock bị cắt mất rồi mới hiện lại mỗi lần đổi chiều cao.
    // Đo theo chính khối chứa dock (không theo cỡ đích): dock của nội dung cũ đang mờ đi cũng phải bám đúng mép.
    const visible = y * eff.h;
    // Khung RỘNG ra (vd vào tab Trợ lý 460 → 560): bố cục đã ở bề rộng mới nên hai cụm nút của dock nhảy ra hai mép ngay khung hình đầu,
    // ngoài phần đang thấy. Dịch mỗi cụm vào trong đúng nửa phần chênh để chúng đi theo mép đang thấy. Khung HẸP lại: dock được giữ ở
    // bề rộng cũ (`dockHold`) nên cùng một phép bù này đưa hai cụm đi dần vào theo mép đang thấy. Chỉ bù khi đổi bề rộng trong CÙNG một cảnh
    // (`dockX`): lúc bung từ viên thuốc, phần đang thấy còn hẹp hơn cả hai cụm nút, dồn chúng vào sẽ đè lên nhau.
    const dx = dockX.current ? dockShift(dockHold.current || eff.w, c.w.v) : 0;
    frameEl.current?.querySelectorAll<HTMLElement>(".dock").forEach((d) => {
      let own = dockBox.current.get(d);
      if (!own) { own = d.parentElement?.offsetHeight ?? 0; dockBox.current.set(d, own); }
      const dy = y === 1 || !own ? 0 : Math.max(visible - own, Math.min(0, DOCK_MIN_BOTTOM - own));
      d.style.transform = dy ? `translateY(${dy}px)` : "";
      for (const g of d.children as HTMLCollectionOf<HTMLElement>) {
        const side = g.classList.contains("dock-scroll") || g.classList.contains("dock-more") ? 1 : g.classList.contains("dock-fixed") ? -1 : 0;
        if (side) g.style.transform = dx ? `translateX(${side * dx}px)` : "";
      }
    });
  };

  const applyRef = useRef(apply);
  const flush = useCallback(() => applyRef.current(), []);

  useIsoLayoutEffect(() => {
    const p = prev.current;
    prev.current = { view, size: eff };
    applyRef.current = apply;
    if (p.view === view && p.size.w === eff.w && p.size.h === eff.h && p.size.r === eff.r) { apply(); return; }
    for (const a of run.current) a.stop();
    run.current = [];
    dockBox.current = new WeakMap();
    const c = seen.current;
    const target: Record<Axis, number> = { w: eff.w, h: eff.h, r: eff.r };
    const noFlip = reduced || hidden || p.view === "hidden" || eff.w <= 0 || eff.h <= 0 || p.size.w <= 0 || p.size.h <= 0;
    if (p.view !== view || noFlip) { dockX.current = false; releaseDock(); }
    else if (p.size.w !== eff.w) {
      // Đổi bề rộng giữa chừng (bấm qua lại nhanh): tính từ bề rộng dock ĐANG dàn, hai cụm nút đi tiếp từ đúng chỗ đang đứng.
      const laid = dockHold.current || p.size.w;
      const narrow = Math.min(laid, eff.w, p.size.w);
      releaseDock();
      dockX.current = c.w.v >= narrow - 1;
      if (dockX.current) holdDock(Math.max(laid, eff.w), narrow);
    }
    if (noFlip) {
      for (const k of AXES) c[k] = track(target[k]);
      apply(); setFlip(false);
      return;
    }
    // Khung bố cục đã ở cỡ mới: đặt lại tỉ lệ ngay trong lượt này để mắt vẫn thấy đúng cỡ cũ.
    apply();
    setFlip(true);
    const spring = springFor(p.view, view, Math.max(Math.abs(eff.w - c.w.v), Math.abs(eff.h - c.h.v)));
    let left = AXES.length;
    // Trục cuối cùng xong: nhả dock trong cùng khung hình đó (hai cụm nút lúc này đã đứng đúng chỗ của bố cục đích, không nhảy).
    const done = () => { if (--left === 0) setFlip(false); if (left === 0) releaseDock(); };
    run.current = AXES.map((k) => {
      const t = c[k];
      t.at = 0; // khung đầu chưa có mốc thời gian: giữ vận tốc cũ
      return animate(t.v, target[k], {
        ...spring, velocity: t.velocity, restDelta: 0.5, restSpeed: 10,
        onUpdate: (v) => {
          const now = frameData.timestamp;
          if (t.at && now > t.at) t.velocity = ((v - t.v) / (now - t.at)) * 1000;
          t.v = v; t.at = now;
          frame.preRender(flush); // ba trục, một lần ghi mỗi khung hình
        },
        onComplete: () => { t.v = target[k]; t.velocity = 0; frame.preRender(flush); done(); },
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, eff.w, eff.h, eff.r, reduced, flatTop]);

  // Hướng của lần đổi cảnh gần nhất: đang to ra hay nhỏ lại (ViewSwitch chọn nhịp mờ theo hướng).
  const lastView = useRef(view);
  const dir = useRef<"grow" | "shrink" | "same">("same");
  if (lastView.current !== view) {
    lastView.current = view;
    const before = prev.current.size.w * prev.current.size.h, after = eff.w * eff.h;
    dir.current = after > before * 1.5 ? "grow" : before > after * 1.5 ? "shrink" : "same";
  }
  const bubbles = view === "bubbles";
  // Nội dung giữ dưới khung nhỏ: mờ xong (CSS, ~120 ms) thì đưa ra ngoài vùng cắt; thôi giữ thì về chỗ ngay trong cùng lượt render.
  // Cờ đặt thẳng trên DOM (như `data-flip`), không qua state: không render lại cả khung chỉ vì một thuộc tính trang trí.
  const kept = !!contentSize;
  const compEl = useRef<HTMLDivElement | null>(null);
  useIsoLayoutEffect(() => {
    const el = compEl.current;
    if (!el) return;
    el.removeAttribute("data-away");
    if (!kept) return;
    const t = setTimeout(() => el.setAttribute("data-away", ""), 160);
    return () => clearTimeout(t);
  }, [kept]);
  // --iv-radius: góc bo đang dùng, cho viền nằm TRONG nội dung (vd .notice.waiting) khớp mép khung.
  const frameStyle: CSSProperties = { width: eff.w, height: eff.h, ["--iv-radius" as string]: flatTop ? `0 0 ${eff.r}px ${eff.r}px` : `${eff.r}px`, ...style };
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
      <motion.div ref={shadowEl} className="iv-shadow" aria-hidden="true" style={{ scaleX: sx, scaleY: sy, borderRadius: radius }} />
      <motion.div ref={clipRef} className={`iv-clip${clipClassName ? ` ${clipClassName}` : ""}`} style={{ scaleX: sx, scaleY: sy, borderRadius: radius }}>
        <div className="iv-bg" aria-hidden="true" data-solid={bubbles ? "off" : "on"} />
        {/* Nội dung rộng hơn khung (contentSize): căn GIỮA theo khung, đúng trục của phép scale (50% 0). Để sát trái thì tâm nội dung lệch tâm khung và
            phép bù tỉ lệ hất nó văng ngang ngay khung hình đầu (rồi trượt ngược vào khi khung co xong). */}
        <motion.div ref={compEl} className="iv-comp" data-kept={kept ? "" : undefined} style={{ width: contentSize?.w ?? eff.w, height: contentSize?.h ?? eff.h, ...(contentSize && contentSize.w !== eff.w ? { left: (eff.w - contentSize.w) / 2 } : {}), scaleX: isx, scaleY: isy }}>
          <ViewSwitch viewKey={contentKey ?? view} reduced={reduced} dir={dir.current}>{hidden ? null : children}</ViewSwitch>
        </motion.div>
      </motion.div>
    </div>
  );
}
