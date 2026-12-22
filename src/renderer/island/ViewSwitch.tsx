import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CROSSFADE, EASE, REDUCED } from "../design/tokens";
import { useReducedPref } from "./reduced";

const EXIT_S = 0.18;

export interface ViewSwitchProps {
  /** Đổi khóa thì nội dung cũ mờ đi và nội dung mới hiện lên (cross-fade). */
  viewKey: string;
  children?: ReactNode;
  /** Ghi đè giảm chuyển động (mặc định đọc từ `data-motion` / prefers-reduced-motion). */
  reduced?: boolean;
  /** Thêm làm mờ nhẹ (blur nhỏ, chỉ trong lúc chuyển). Mặc định tắt: chỉ opacity + dịch 4 px. */
  blur?: boolean;
  className?: string;
}

/**
 * Cross-fade nội dung giữa các trạng thái: mờ nhẹ + dịch rất ngắn (CROSSFADE: 120 ms, 4 px). Giảm chuyển động: chỉ fade 120 ms,
 * không dịch. Nội dung cũ rời ra khỏi dòng bố cục (popLayout) nên chữ mới không bị đẩy; chỉ animate opacity/transform.
 */
export function ViewSwitch({ viewKey, children, reduced: reducedProp, blur = false, className }: ViewSwitchProps) {
  const reduced = useReducedPref(reducedProp);
  const shift = reduced ? 0 : CROSSFADE.shiftPx;
  const blurPx = !reduced && blur ? CROSSFADE.blurPx : 0;
  const filter = (px: number) => (blur ? { filter: `blur(${px}px)` } : {});
  const transition = reduced ? { duration: REDUCED.duration, ease: REDUCED.ease } : { duration: CROSSFADE.duration, ease: EASE.out as unknown as [number, number, number, number] };
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={viewKey}
        className={`iv-switch${className ? ` ${className}` : ""}`}
        data-view-key={viewKey}
        initial={{ opacity: 0, y: shift, ...filter(blurPx) }}
        animate={{ opacity: 1, y: 0, ...filter(0) }}
        // Mờ ra chậm lúc đầu (ease-in): khung co mất ~350 ms, nội dung cũ tắt ngay thì còn trơ một hộp rỗng.
        exit={{ opacity: 0, y: -shift, ...filter(blurPx), transition: reduced ? transition : { duration: EXIT_S, ease: EASE.in as unknown as [number, number, number, number] } }}
        transition={transition}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
