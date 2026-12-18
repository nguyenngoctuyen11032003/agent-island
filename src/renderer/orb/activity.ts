import { useEffect, useState, type RefObject } from "react";
import type { SmartAssistantState } from "../../core/smart-types";

/**
 * Hoạt động của trợ lý đọc từ giao diện trợ lý đang dựng (AssistantView/LiveView) — CẦU NỐI AN TOÀN, không sửa các tệp đó.
 * Mọi tiếng nói/nghe/TTS/barge-in của trợ lý chạy TRONG AssistantView (Speaker, MicSession, useBargeIn): nếu nó bị gỡ khỏi cây thì
 * nghe/nói dừng. Vì vậy khi island thu về orb mà trợ lý còn đang nói chuyện, App GIỮ NGUYÊN cây Expanded (ẩn) và dùng bộ đọc này để
 * (1) biết còn phải giữ, (2) lấy pha + mức mic cho Orb.
 * Tín hiệu: `.ai-live` (đang ở chế độ nói trực tiếp), `.aix-sphere.<pha>` + `--lv` (nút quả cầu của LiveView) (pha, mức mic), `.ai-thread[aria-busy="true"]` (đang trả lời).
 * Giới hạn: phụ thuộc tên lớp CSS của LiveView (có test canh); xem YÊU CẦU CHO NGƯỜI TÍCH HỢP trong NOTES/ux-smart-ui.md.
 */
export interface AssistantActivity { live: boolean; busy: boolean; assistant: SmartAssistantState; level: number }
export const IDLE_ACTIVITY: AssistantActivity = { live: false, busy: false, assistant: "idle", level: 0 };

export interface ProbeEl { className?: string; style?: { getPropertyValue(k: string): string }; getAttribute?(k: string): string | null }
export interface ProbeRoot { querySelector(sel: string): ProbeEl | null }

const PHASES = ["listening", "speaking", "transcribing", "thinking"] as const;

/** `--lv` của LiveView = 1 + mức × 0,5 → mức. */
export function levelFromVar(v: string | null | undefined): number {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.min(1, Math.max(0, (n - 1) * 2)) : 0;
}

export function readAssistantActivity(root: ProbeRoot): AssistantActivity {
  const live = !!root.querySelector(".ai-live");
  const busy = root.querySelector('.ai-thread[aria-busy="true"]') !== null;
  const orb = live ? root.querySelector(".aix-sphere") : null;
  const cls = String(orb?.className ?? "").split(/\s+/);
  const ph = PHASES.find((p) => cls.includes(p));
  const assistant: SmartAssistantState = ph === "listening" ? "listening" : ph === "speaking" ? "speaking" : ph === "thinking" || ph === "transcribing" ? "thinking" : live && busy ? "thinking" : "idle";
  return { live, busy, assistant, level: levelFromVar(orb?.style?.getPropertyValue("--lv")) };
}

const sameAct = (a: AssistantActivity, b: AssistantActivity) => a.live === b.live && a.busy === b.busy && a.assistant === b.assistant && Math.abs(a.level - b.level) < 0.03;

/**
 * Theo dõi `root` (phần tử chứa island bung) khi `enabled`. Gom các thay đổi DOM vào một lần đọc mỗi ~66 ms.
 * Không bật thì không có observer/timer nào.
 */
export function useAssistantActivity(rootRef: RefObject<HTMLElement | null>, enabled: boolean): AssistantActivity {
  const [act, setAct] = useState<AssistantActivity>(IDLE_ACTIVITY);
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root || typeof MutationObserver === "undefined") { setAct((p) => (sameAct(p, IDLE_ACTIVITY) ? p : IDLE_ACTIVITY)); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => { timer = undefined; const n = readAssistantActivity(root); setAct((p) => (sameAct(p, n) ? p : n)); };
    const schedule = () => { if (timer === undefined) timer = setTimeout(read, 66); };
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-busy"] });
    read();
    return () => { mo.disconnect(); if (timer !== undefined) clearTimeout(timer); };
  }, [rootRef, enabled]);
  return act;
}
