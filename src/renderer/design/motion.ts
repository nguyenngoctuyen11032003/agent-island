import { useSyncExternalStore } from "react";
import { CROSSFADE, DUR, EASE, REDUCED, SPRING } from "./tokens";
import { resolveReducedMotion, type MotionSetting } from "./apply";

/**
 * Hỗ trợ chuyển động dùng chung cho `motion/react` (framer-motion). Cấu hình trả về là đối tượng thuần, truyền thẳng vào
 * `transition={...}` / `variants={...}`. Chỉ transform/opacity; `filter: blur` chỉ NHỎ (4 px) và chỉ trong một chuyển tiếp ngắn,
 * không bao giờ chạy liên tục (Prompt 11.2).
 */
export type TransitionKind = "snappy" | "smooth" | "bubble" | "fade";
export type TransitionConfig =
  | { type: "spring"; stiffness: number; damping: number; mass: number }
  | { duration: number; ease: readonly number[] | "linear" | "easeOut" };

/** Lò xo theo loại; giảm chuyển động: fade ngắn 120 ms (REDUCED). "fade" = fade thường (không lò xo) cho nội dung nhỏ. */
export function transitionFor(kind: TransitionKind, reduced: boolean): TransitionConfig {
  if (reduced) return { ...REDUCED };
  if (kind === "fade") return { duration: DUR.fast / 1000, ease: EASE.out };
  return { ...SPRING[kind] };
}

export interface CrossFadeVariant { opacity: number; y?: number; filter?: string }
export interface CrossFadeVariants { initial: CrossFadeVariant; animate: CrossFadeVariant; exit: CrossFadeVariant; }
const blur = (px: number) => `blur(${px}px)`;

/** Mờ nhẹ + dịch 4 px khi vào/ra. Dùng với `<AnimatePresence mode="wait" initial={false}>` + `<motion.div {...crossFade} />`. */
export const crossFade: CrossFadeVariants & { transition: TransitionConfig } = {
  initial: { opacity: 0, y: CROSSFADE.shiftPx, filter: blur(CROSSFADE.blurPx) },
  animate: { opacity: 1, y: 0, filter: blur(0) },
  exit: { opacity: 0, y: -CROSSFADE.shiftPx, filter: blur(CROSSFADE.blurPx) },
  transition: { duration: CROSSFADE.duration, ease: EASE.out },
};
/** Giảm chuyển động: chỉ opacity, không dịch, không blur. */
export const crossFadeReduced: CrossFadeVariants & { transition: TransitionConfig } = {
  initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { ...REDUCED },
};
export const crossFadeFor = (reduced: boolean) => (reduced ? crossFadeReduced : crossFade);

// ---------------------------------------------------------------- hook

export interface MotionPrefs {
  /** Cài đặt riêng của ứng dụng (đọc từ `<html data-motion>` do `applyUiSettings` đặt). */
  setting: MotionSetting;
  /** `prefers-reduced-motion: reduce` của hệ điều hành. */
  system: boolean;
  /** Kết quả cuối cùng: có nên giảm chuyển động không. */
  reduced: boolean;
}

const MQ = "(prefers-reduced-motion: reduce)";
const hasWindow = () => typeof window !== "undefined" && typeof window.matchMedia === "function";
const readSetting = (): MotionSetting => {
  const v = typeof document === "undefined" ? null : document.documentElement.getAttribute("data-motion");
  return v === "reduced" || v === "full" ? v : "system";
};
function subscribe(cb: () => void): () => void {
  if (!hasWindow()) return () => {};
  const mq = window.matchMedia(MQ);
  mq.addEventListener("change", cb);
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  return () => { mq.removeEventListener("change", cb); mo.disconnect(); };
}
// Snapshot phải ổn định (cùng chuỗi → cùng giá trị) để useSyncExternalStore không lặp vô hạn.
const getKey = () => `${readSetting()}|${hasWindow() && window.matchMedia(MQ).matches ? 1 : 0}`;

/** Đọc một lần, ngoài React (lúc sắp cuộn mượt…): có nên giảm chuyển động không. */
export const reducedMotionNow = (): boolean => resolveReducedMotion(readSetting(), hasWindow() && window.matchMedia(MQ).matches);

/** Kết hợp `prefers-reduced-motion` với cài đặt riêng (cài đặt "reduced"/"full" thắng hệ thống). */
export function useMotionPrefs(): MotionPrefs {
  const key = useSyncExternalStore(subscribe, getKey, () => "system|0");
  const [setting, sys] = key.split("|") as [MotionSetting, string];
  const system = sys === "1";
  return { setting, system, reduced: resolveReducedMotion(setting, system) };
}
