import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CROSSFADE, EASE, REDUCED } from "../design/tokens";
import { useReducedPref } from "./reduced";

/**
 * Nhịp mờ theo hướng (giây): mờ ra / chờ trước khi hiện. Hai cảnh không bao giờ cùng rõ một lúc (chữ chồng chữ trông như giật),
 * nhưng cũng không để khung rỗng: cảnh cũ còn khoảng nửa khi cảnh mới bắt đầu hiện.
 */
export type SwitchDir = "grow" | "shrink" | "same";
export const SWITCH_TIMING: Record<SwitchDir, { exit: number; delay: number }> = {
  grow: { exit: 0.09, delay: 0.03 },
  shrink: { exit: 0.14, delay: 0.08 },
  same: { exit: 0.12, delay: 0.04 },
};
interface Custom { reduced: boolean; shift: number; blurPx: number; blur: boolean; dir: SwitchDir }
const REDUCED_T = { duration: REDUCED.duration, ease: REDUCED.ease };
const blurOf = (c: Custom, px: number) => (c.blur ? { filter: `blur(${px}px)` } : {});
// Biến thể nhận `custom` từ AnimatePresence: cảnh đang RA cũng theo đúng hướng của lần đổi này (props cũ của nó đã đóng băng).
const VARIANTS = {
  enter: (c: Custom) => ({ opacity: 0, y: c.shift, ...blurOf(c, c.blurPx) }),
  shown: (c: Custom) => ({ opacity: 1, y: 0, ...blurOf(c, 0), transition: c.reduced ? REDUCED_T : { duration: CROSSFADE.duration, delay: SWITCH_TIMING[c.dir].delay, ease: EASE.out as unknown as [number, number, number, number] } }),
  exit: (c: Custom) => ({ opacity: 0, y: -c.shift, ...blurOf(c, c.blurPx), transition: c.reduced ? REDUCED_T : { duration: SWITCH_TIMING[c.dir].exit, ease: "linear" as const } }),
};

export interface ViewSwitchProps {
  /** Đổi khóa thì nội dung cũ mờ đi và nội dung mới hiện lên (cross-fade). */
  viewKey: string;
  children?: ReactNode;
  /** Ghi đè giảm chuyển động (mặc định đọc từ `data-motion` / prefers-reduced-motion). */
  reduced?: boolean;
  /** Thêm làm mờ nhẹ (blur nhỏ, chỉ trong lúc chuyển). Mặc định tắt: chỉ opacity + dịch 4 px. */
  blur?: boolean;
  className?: string;
  /** Khung đang to ra hay nhỏ lại (mặc định: cỡ gần như không đổi). */
  dir?: SwitchDir;
}

/**
 * Cross-fade nội dung giữa các trạng thái: mờ nhẹ + dịch rất ngắn (CROSSFADE: 120 ms, 4 px). Giảm chuyển động: chỉ fade 120 ms,
 * không dịch. Nội dung cũ rời ra khỏi dòng bố cục (popLayout) nên chữ mới không bị đẩy; chỉ animate opacity/transform.
 */
export function ViewSwitch({ viewKey, children, reduced: reducedProp, blur = false, className, dir = "same" }: ViewSwitchProps) {
  const reduced = useReducedPref(reducedProp);
  const custom: Custom = { reduced, shift: reduced ? 0 : CROSSFADE.shiftPx, blurPx: !reduced && blur ? CROSSFADE.blurPx : 0, blur, dir };
  return (
    <AnimatePresence mode="popLayout" initial={false} custom={custom}>
      <motion.div
        key={viewKey}
        className={`iv-switch${className ? ` ${className}` : ""}`}
        data-view-key={viewKey}
        custom={custom}
        variants={VARIANTS}
        initial="enter"
        animate="shown"
        exit="exit"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
