import type { HTMLAttributes, ReactNode } from "react";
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
  /** Bấm bong bóng CHÍNH (hoặc phụ khi `secondaryOpens`): mở hoạt động đó. `target` = phần tử bị bấm, để mở đúng chip lồng bên trong. */
  onActivate?: (a: Activity, role: BubbleRole, target?: Element) => void;
  /** Bấm bong bóng PHỤ: hoán đổi chính/phụ (người dùng bấm vào cái mình muốn xem). Người tích hợp đặt `swap` cho `chooseView`. */
  onSwap?: () => void;
  /** Bong bóng phụ không phải hoạt động (dấu agent): bấm thì mở trang của nó thay vì đổi chỗ. */
  secondaryOpens?: boolean;
  /** Chữ dùng trong nhãn đọc / tooltip thay cho `summary.text`. */
  label?: (a: Activity, role: BubbleRole) => string | undefined;
  /** Thuộc tính thêm cho một bong bóng (cuộn chuột, vùng cử chỉ nhạc...). Có thì bong bóng đó có nút bên trong. */
  bubbleProps?: (a: Activity, role: BubbleRole) => (Pick<HTMLAttributes<HTMLButtonElement>, "onPointerMove" | "onWheel"> & { "data-gesture-zone"?: string }) | undefined;
  /** Thuộc tính thêm cho cả cụm (rê chuột vào/ra). */
  groupProps?: Pick<HTMLAttributes<HTMLDivElement>, "onPointerEnter" | "onPointerLeave">;
  className?: string;
  /** Tự vẽ nội dung bong bóng (vd tái dùng ảnh bìa nhạc/vòng xoay agent của Pill). Mặc định: icon (+ chữ ngắn với bong bóng chính). */
  renderBubble?: (a: Activity, role: BubbleRole) => ReactNode;
  /** Ý bổ sung cho nhãn đọc và tooltip (vd "1 đã xong, 2 chưa giao việc"), vì nội dung vẽ trong nút không được đọc. */
  describe?: (a: Activity, role: BubbleRole) => string | undefined;
  reduced?: boolean;
  labels?: Partial<IvLabels>;
}

const TONES = new Set(["run", "wait", "done", "warn", "danger", "info"]);
/** Bấm bong bóng chính → mở; bấm bong bóng phụ → đổi chính/phụ. (Tách ra để test không cần DOM.) */
export function bubblePress(role: BubbleRole, a: Activity, h: Pick<BubblePairProps, "onActivate" | "onSwap" | "secondaryOpens">, target?: Element): "activate" | "swap" | "none" {
  if (role === "primary" || h.secondaryOpens) { if (!h.onActivate) return "none"; if (target) h.onActivate(a, role, target); else h.onActivate(a, role); return "activate"; }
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
export function BubblePair({ primary, secondary, onActivate, onSwap, secondaryOpens, label, bubbleProps, groupProps, className, renderBubble, describe, reduced: reducedProp, labels }: BubblePairProps) {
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
    const text = label?.(a, role) || a.summary.text || a.summary.icon;
    const extra = describe?.(a, role);
    const aria = (role === "primary" || secondaryOpens ? fmt(L.openActivity, { text }) : fmt(L.swapActivity, { text })) + (extra ? `. ${extra}` : "");
    const more = bubbleProps?.(a, role);
    return (
      <motion.button
        key={idOf(a)}
        type="button"
        className={`iv-bubble is-${role} iv-tone-${toneOf(a)}${more ? " is-host" : ""}`}
        data-role={role}
        aria-label={aria}
        title={aria}
        layout={reduced ? false : "position"}
        initial={{ opacity: 0, scale: reduced ? 1 : 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        // Bong bóng có nút bên trong: nhấn nút không được làm co vùng bấm, nên co khi nhấn do CSS lo (trừ lúc nhấn trong ô nhạc).
        whileTap={more ? undefined : { scale: reduced ? 1 : PRESS_SCALE }}
        transition={transition}
        {...more}
        // Bấm vào khe giữa hai nút nhạc không mở / đổi chỗ: người dùng đang nhắm nút.
        onClick={(e) => { const el = e.target as Element; if (!el.closest(".pm-slot")) bubblePress(role, a, { onActivate, onSwap, secondaryOpens }, el); }}
      >
        {body(a, role)}
      </motion.button>
    );
  };
  return (
    <div className={`iv-bubbles${className ? ` ${className}` : ""}`} role="group" aria-label={L.bubblesGroup} {...groupProps}>
      {bubble(primary, "primary")}
      {bubble(secondary, "secondary")}
    </div>
  );
}
