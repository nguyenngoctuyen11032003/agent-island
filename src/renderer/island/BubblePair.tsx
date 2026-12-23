import type { ReactNode } from "react";
import { motion } from "motion/react";
import type { Activity } from "../../core/activity";
import { Icon } from "../icons";
import { SPRING, REDUCED } from "../design/tokens";
import { fmt, useIvLabels, type IvLabels } from "./labels";
import { useReducedPref } from "./reduced";

/** Khớp --ai-press-scale trong tokens.css. */
const PRESS_SCALE = 0.96;

export type BubbleRole = "primary" | "secondary";

export interface BubblePairProps {
  /** Hoạt động chính (bong bóng lớn, bên trái). */
  primary: Activity;
  /** Hoạt động phụ (bong bóng tròn nhỏ, bên phải). */
  secondary: Activity;
  /** Bấm bong bóng CHÍNH: mở hoạt động đó. */
  onActivate?: (a: Activity, role: BubbleRole) => void;
  /** Bấm bong bóng PHỤ: hoán đổi chính/phụ (người dùng bấm vào cái mình muốn xem). Người tích hợp đặt `swap` cho `chooseView`. */
  onSwap?: () => void;
  /** Tự vẽ nội dung bong bóng (vd tái dùng ảnh bìa nhạc/vòng xoay agent của Pill). Mặc định: icon (+ chữ ngắn với bong bóng chính). */
  renderBubble?: (a: Activity, role: BubbleRole) => ReactNode;
  /** Ý bổ sung cho nhãn đọc và tooltip (vd "1 đã xong, 2 chưa giao việc"), vì nội dung vẽ trong nút không được đọc. */
  describe?: (a: Activity, role: BubbleRole) => string | undefined;
  reduced?: boolean;
  labels?: Partial<IvLabels>;
}

const TONES = new Set(["run", "wait", "done", "warn", "danger", "info"]);
/** Bấm bong bóng chính → mở; bấm bong bóng phụ → đổi chính/phụ. (Tách ra để test không cần DOM.) */
export function bubblePress(role: BubbleRole, a: Activity, h: Pick<BubblePairProps, "onActivate" | "onSwap">): "activate" | "swap" | "none" {
  if (role === "primary") { if (!h.onActivate) return "none"; h.onActivate(a, role); return "activate"; }
  if (!h.onSwap) return "none";
  h.onSwap();
  return "swap";
}
const toneOf = (a: Activity) => (a.summary.tone && TONES.has(a.summary.tone) ? a.summary.tone : "info");
const idOf = (a: Activity) => `${a.moduleId}:${a.key}`;

/**
 * Hai bong bóng kiểu iPhone: mỗi bong bóng MỘT hoạt động, nền đặc, nảy nhẹ khi hiện (SPRING.bubble). Mỗi bong bóng là một nút thật
 * có `aria-label` ("Mở X" / "Đưa X lên làm hoạt động chính"), bàn phím Enter/Space. Bấm bong bóng phụ đổi chính/phụ; vị trí
 * đổi chỗ bằng dịch chuyển (layout="position": chỉ translate, không co giãn chữ). Giảm chuyển động: chỉ fade 120 ms.
 */
export function BubblePair({ primary, secondary, onActivate, onSwap, renderBubble, describe, reduced: reducedProp, labels }: BubblePairProps) {
  const L = useIvLabels(labels);
  const reduced = useReducedPref(reducedProp);
  const transition = reduced ? { duration: REDUCED.duration, ease: REDUCED.ease } : SPRING.bubble;
  const body = (a: Activity, role: BubbleRole) =>
    renderBubble ? renderBubble(a, role) : (
      <>
        <Icon name={a.summary.icon} size={role === "primary" ? 14 : 16} />
        {role === "primary" && a.summary.text && <span className="iv-bubble-text">{a.summary.text}</span>}
      </>
    );
  const bubble = (a: Activity, role: BubbleRole) => {
    const text = a.summary.text || a.summary.icon;
    const extra = describe?.(a, role);
    const aria = (role === "primary" ? fmt(L.openActivity, { text }) : fmt(L.swapActivity, { text })) + (extra ? `. ${extra}` : "");
    return (
      <motion.button
        key={idOf(a)}
        type="button"
        className={`iv-bubble is-${role} iv-tone-${toneOf(a)}`}
        data-role={role}
        aria-label={aria}
        title={aria}
        layout={reduced ? false : "position"}
        initial={{ opacity: 0, scale: reduced ? 1 : 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        whileTap={{ scale: reduced ? 1 : PRESS_SCALE }}
        transition={transition}
        onClick={() => bubblePress(role, a, { onActivate, onSwap })}
      >
        {body(a, role)}
      </motion.button>
    );
  };
  return (
    <div className="iv-bubbles" role="group" aria-label={L.bubblesGroup}>
      {bubble(primary, "primary")}
      {bubble(secondary, "secondary")}
    </div>
  );
}
