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
export interface AssistantActivity {
  live: boolean; busy: boolean; assistant: SmartAssistantState; level: number;
  /** Phụ đề cho bóng trò chuyện: lời bạn / lời AI (màn Live), câu trả lời mới nhất (ô nhập), mic lỗi. `ai`/`reply` là markdown thô (giữ xuống dòng, cắt ở MD_CAP ký tự đầu); `you` cắt ở TEXT_CAP ký tự cuối. */
  you: string; ai: string; reply: string; failed: boolean;
  /** Đề xuất hành động đang CHỜ xác nhận (thẻ `.action-card.pending`): bong bóng cạnh Orb hiện nội dung để duyệt/bỏ ngay, khỏi mở island. */
  proposals: Proposal[];
}
export interface Proposal { text: string; detail: string }
export const IDLE_ACTIVITY: AssistantActivity = { live: false, busy: false, assistant: "idle", level: 0, you: "", ai: "", reply: "", failed: false, proposals: [] };
/** Lời bạn và thẻ đề xuất: chỉ đọc phần cuối của chữ dài. */
const TEXT_CAP = 600;
/** Câu trả lời: giữ phần ĐẦU (bong bóng đọc từ đầu rồi cuộn). */
const MD_CAP = 8000;

export interface ProbeEl { className?: string; textContent?: string | null; style?: { getPropertyValue(k: string): string }; getAttribute?(k: string): string | null; querySelector?(sel: string): ProbeEl | null }
export interface ProbeRoot { querySelector(sel: string): ProbeEl | null; querySelectorAll?(sel: string): ArrayLike<ProbeEl> }
const textOf = (el: ProbeEl | null | undefined): string => { const t = String(el?.textContent ?? "").replace(/\s+/g, " ").trim(); return t.length > TEXT_CAP ? t.slice(t.length - TEXT_CAP) : t; };

/** Markdown thô ở `data-md` (textContent của bản đã dựng dính liền các khối); thiếu thì lấy chữ. */
const mdOf = (el: ProbeEl | null | undefined): string => String(el?.getAttribute?.("data-md") ?? el?.textContent ?? "").trim().slice(0, MD_CAP);

const PHASES = ["listening", "speaking", "transcribing", "thinking"] as const;

/** `--lv` của LiveView = 1 + mức × 0,5 → mức. */
export function levelFromVar(v: string | null | undefined): number {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.min(1, Math.max(0, (n - 1) * 2)) : 0;
}

/** Nội dung đề xuất chờ duyệt: dòng mô tả (`.act-text`) + dòng xem trước (`.sub.wrap`), bỏ trùng (màn Live và luồng chat có thể cùng dựng một thẻ). */
function readProposals(root: ProbeRoot): Proposal[] {
  if (!root.querySelectorAll) return [];
  const out: Proposal[] = [];
  for (const card of Array.from(root.querySelectorAll(".action-card.pending"))) {
    const text = textOf(card.querySelector?.(".act-text") ?? null);
    if (!text || out.some((p) => p.text === text)) continue;
    out.push({ text, detail: textOf(card.querySelector?.(".sub.wrap") ?? null) });
    if (out.length >= 5) break;
  }
  return out;
}

export function readAssistantActivity(root: ProbeRoot): AssistantActivity {
  const live = !!root.querySelector(".ai-live");
  const busy = root.querySelector('.ai-thread[aria-busy="true"]') !== null;
  const orb = live ? root.querySelector(".aix-sphere") : null;
  const cls = String(orb?.className ?? "").split(/\s+/);
  const ph = PHASES.find((p) => cls.includes(p));
  const assistant: SmartAssistantState = ph === "listening" ? "listening" : ph === "speaking" ? "speaking" : ph === "thinking" || ph === "transcribing" ? "thinking" : live && busy ? "thinking" : "idle";
  let reply = "";
  if (!live && root.querySelectorAll) { const all = root.querySelectorAll(".aix-row.assistant .bubble.assistant"); reply = mdOf(all[all.length - 1]); }
  return {
    live, busy, assistant, level: levelFromVar(orb?.style?.getPropertyValue("--lv")),
    you: live ? textOf(root.querySelector(".aix-lv-you")) : "", ai: live ? mdOf(root.querySelector(".aix-lv-ai")) : "", reply,
    failed: cls.includes("failed"), proposals: readProposals(root),
  };
}

const sameAct = (a: AssistantActivity, b: AssistantActivity) => a.live === b.live && a.busy === b.busy && a.assistant === b.assistant && Math.abs(a.level - b.level) < 0.03
  && a.you === b.you && a.ai === b.ai && a.reply === b.reply && a.failed === b.failed
  && a.proposals.length === b.proposals.length && a.proposals.every((p, i) => p.text === b.proposals[i]!.text && p.detail === b.proposals[i]!.detail);

/**
 * Theo dõi `root` (phần tử chứa island bung) khi `enabled`. Gom các thay đổi DOM vào một lần đọc mỗi ~66 ms.
 * `wantLevel`: có cần mức mic không (hàm: hỏi ở mỗi lần đọc); không cần thì mức mic đổi không làm bên gọi render lại.
 * `wantText`: có ai hiện chữ (bong bóng cạnh Orb) không; không thì bỏ you/ai/reply, nếu không mỗi đoạn chữ đang tuôn lại render cả App.
 * Không bật thì không có observer/timer nào.
 */
export function useAssistantActivity(rootRef: RefObject<HTMLElement | null>, enabled: boolean, wantLevel: boolean | (() => boolean) = true, wantText = true): AssistantActivity {
  const [act, setAct] = useState<AssistantActivity>(IDLE_ACTIVITY);
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root || typeof MutationObserver === "undefined") { setAct((p) => (sameAct(p, IDLE_ACTIVITY) ? p : IDLE_ACTIVITY)); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => { timer = undefined; const n = readAssistantActivity(root); if (!(typeof wantLevel === "function" ? wantLevel() : wantLevel)) n.level = 0; if (!wantText) n.you = n.ai = n.reply = ""; setAct((p) => (sameAct(p, n) ? p : n)); };
    const schedule = () => { if (timer === undefined) timer = setTimeout(read, 66); };
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "aria-busy", "data-md"] });
    read();
    return () => { mo.disconnect(); if (timer !== undefined) clearTimeout(timer); };
  }, [rootRef, enabled, wantLevel, wantText]);
  return act;
}
