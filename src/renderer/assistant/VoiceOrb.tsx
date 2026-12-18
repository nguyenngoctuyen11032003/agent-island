import type { CSSProperties } from "react";
import type { OrbState } from "../../core/voice-modes";

/**
 * Biểu tượng "Trò chuyện trực tiếp" chuyển động: 5 thanh, chỉ animate transform/opacity (CSS, không rAF, không layout).
 *  - idle: tĩnh gọn · listening: thanh phản ứng theo mức mic THẬT (level 0..1) · thinking: nhịp thở lan dọc các chấm
 *  - speaking: sóng theo âm. Dừng hẳn khi bị ẩn (CSS không chạy animation của phần tử display:none) và khi giảm chuyển động.
 * Kiểu dáng ở styles/voice-orb.css.
 */
export function VoiceOrb({ state, level = 0, size = "sm" }: { state: OrbState; level?: number; size?: "sm" | "lg" }) {
  return (
    <span className={`aix-vo aix-vo-${size}`} data-state={state} style={{ ["--lv" as string]: Math.max(0, Math.min(1, level)).toFixed(2) } as CSSProperties} aria-hidden="true">
      <i /><i /><i /><i /><i />
    </span>
  );
}
