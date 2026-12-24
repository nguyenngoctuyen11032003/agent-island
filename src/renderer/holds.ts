import { useEffect, useState, useSyncExternalStore } from "react";
import { HOLD_MAX_IDLE_MS, NO_HOLDS, acquire, expire, nextExpiryAt, release, touch, type HoldReason, type Holds } from "../core/activity-holds";

/**
 * Kho "bộ giữ hoạt động" phía renderer (lõi thuần: core/activity-holds.ts). Nơi nào có hoạt động người dùng đang tham gia
 * (hội thoại Live, đang đọc trả lời, bản nháp, kéo thả...) gọi `setHold(lý do, bật/tắt)`; App hỏi `decideCollapse(holdsNow(), sự kiện)`
 * trước mọi lần tự thu gọn island. Hold quá hạn an toàn (HOLD_MAX_IDLE_MS) tự thả và báo qua `onHoldExpired` để hiện thông báo.
 */
let holds: Holds = NO_HOLDS;
const subs = new Set<() => void>();
const expSubs = new Set<(reasons: HoldReason[]) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

export const holdsNow = (): Holds => holds;
export const now = (): number => Date.now();

function emit(next: Holds): void {
  if (next === holds) return;
  const changed = next.length !== holds.length || next.some((x, i) => holds[i]?.reason !== x.reason);
  holds = next;
  arm();
  if (changed) subs.forEach((f) => f());
}

function arm(): void {
  if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
  const at = nextExpiryAt(holds);
  if (at === null) return;
  timer = setTimeout(() => {
    timer = undefined;
    const r = expire(holds, now());
    emit(r.holds);
    if (r.expired.length) expSubs.forEach((f) => f(r.expired));
    arm();
  }, Math.min(2_147_000_000, Math.max(50, at - now())));
}

/** Bật/tắt hold; bật lại khi đang bật = làm tươi hạn treo (dấu hiệu sống). */
export function setHold(reason: HoldReason, on: boolean): void { emit(on ? acquire(holds, reason, now()) : release(holds, reason)); }
export function touchHold(reason: HoldReason): void { emit(touch(holds, reason, now())); }
export function onHoldExpired(f: (reasons: HoldReason[]) => void): () => void { expSubs.add(f); return () => { expSubs.delete(f); }; }
/** Chỉ cho test. */
export function resetHolds(): void { holds = NO_HOLDS; if (timer !== undefined) { clearTimeout(timer); timer = undefined; } }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useHolds(): Holds { return useSyncExternalStore(subscribe, holdsNow, holdsNow); }
export { HOLD_MAX_IDLE_MS };

/* ---------------- Bản nháp đang gõ: phát hiện chung cho MỌI ô nhập (không phải sửa từng tab) ---------------- */

const isTextField = (el: unknown): el is HTMLInputElement | HTMLTextAreaElement | HTMLElement => {
  if (!el || typeof (el as Element).tagName !== "string") return false;
  const e = el as HTMLElement;
  if (e.tagName === "TEXTAREA") return true;
  if (e.tagName === "INPUT") { const t = (e as HTMLInputElement).type; return ["text", "search", "url", "email", "tel", ""].includes(t); }
  return e.isContentEditable === true;
};
const textOf = (el: HTMLElement): string => (el.tagName === "TEXTAREA" || el.tagName === "INPUT" ? (el as HTMLInputElement).value : el.textContent ?? "");

/**
 * Theo dõi mọi ô nhập văn bản trong tài liệu: ĐANG GÕ (có sự kiện `input` gần đây, ô còn chữ chưa gửi) ⇒ hold "draft".
 * Hạn treo ngắn (HOLD_MAX_IDLE_MS.draft, tính từ lần gõ cuối): chữ bỏ dở không giữ island mở mãi; bản nháp của trợ lý còn được nhớ
 * (setAssistantDraft) nên thu gọn rồi mở lại vẫn thấy. Ô bị gỡ khỏi trang hoặc rỗng thì thôi tính. Trả hàm hủy; gọi MỘT lần ở App.
 */
export function watchDrafts(doc: Document = document): () => void {
  const dirty = new Set<HTMLElement>();
  let prune: ReturnType<typeof setInterval> | undefined;
  const sweep = () => {
    for (const el of [...dirty]) if (!el.isConnected || textOf(el).trim() === "") dirty.delete(el);
    if (!dirty.size) { setHold("draft", false); if (prune !== undefined) { clearInterval(prune); prune = undefined; } }
  };
  const onInput = (e: Event) => {
    const t = e.target;
    if (!isTextField(t)) return;
    const el = t as HTMLElement;
    if (textOf(el).trim() === "") dirty.delete(el); else dirty.add(el);
    sweep();
    if (dirty.size) { setHold("draft", true); if (prune === undefined) prune = setInterval(sweep, 4000); }
  };
  // PHẢI nghe ở pha nổi bọt (sau React, vốn gắn ở #root), KHÔNG ở pha capture: hold đổi làm App vẽ lại ngay, giữa hai lắng nghe.
  // Vẽ lại trước khi React ghi chữ vào state thì ô nhập bị trả về giá trị cũ: mất chữ đầu tiên, và xóa sạch ô thì chữ hiện lại.
  doc.addEventListener("input", onInput);
  return () => { doc.removeEventListener("input", onInput);if (prune !== undefined) clearInterval(prune); dirty.clear(); setHold("draft", false); };
}

/* ---------------- Kéo thả: chuột không gửi mousemove trong lúc kéo (HĐH giữ), nên dùng sự kiện drag* ---------------- */

export function watchDrag(win: Window = window): () => void {
  let gone: ReturnType<typeof setTimeout> | undefined;
  const stay = () => { if (gone !== undefined) { clearTimeout(gone); gone = undefined; } };
  const on = () => { stay(); setHold("drag", true); };
  const off = () => { stay(); setHold("drag", false); };
  const leave = (e: DragEvent) => {
    if (e.relatedTarget !== null) return;
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= win.innerWidth || e.clientY >= win.innerHeight) { off(); return; }
    // Ra khỏi vùng hình dạng cửa sổ thì toạ độ vẫn nằm giữa cửa sổ và `dragend` không tới (tệp kéo từ Explorer):
    // còn trên island thì `dragover` tới liên tục (~50 ms), hết dragover tức là đã mang đi nơi khác.
    stay();
    gone = setTimeout(off, 150);
  };
  win.addEventListener("dragenter", on, true);
  win.addEventListener("dragover", on, true);
  win.addEventListener("dragleave", leave, true);
  win.addEventListener("drop", off, true);
  win.addEventListener("dragend", off, true);
  return () => { win.removeEventListener("dragenter", on, true); win.removeEventListener("dragover", on, true); win.removeEventListener("dragleave", leave, true); win.removeEventListener("drop", off, true); win.removeEventListener("dragend", off, true); off(); };
}

/* ---------------- Bản nháp của trợ lý sống sót qua việc thu gọn island (cây trợ lý bị gỡ khỏi trang) ---------------- */

let assistantDraft = "";
export const getAssistantDraft = (): string => assistantDraft;
export const setAssistantDraft = (s: string): void => { assistantDraft = s; };
/** Đang "Sửa tin cuối" (cuộc nào, bản nháp bị cất đi): sống cùng bản nháp, không thì mở lại island Enter tạo tin trùng. */
export interface AssistantEdit { convId: string | null; stash: string }
let assistantEdit: AssistantEdit | null = null;
export const getAssistantEdit = (): AssistantEdit | null => assistantEdit;
export const setAssistantEdit = (e: AssistantEdit | null): void => { assistantEdit = e; };

/* ---------------- Thông báo "hội thoại Live đã kết thúc vì ..." khi người dùng có thể không nhìn thấy island ---------------- */

const endSubs = new Set<(why: string) => void>();
/** Hoạt động tự kết thúc vì lỗi thật / im lặng quá hạn: App hiện island lên kèm lý do (đường quay lại). */
export function announceActivityEnd(why: string): void { endSubs.forEach((f) => f(why)); }
export function onActivityEnd(f: (why: string) => void): () => void { endSubs.add(f); return () => { endSubs.delete(f); }; }

/**
 * `active` (đang giữ) → true ngay; thả → còn true thêm `graceMs` rồi mới false. Để island không "sập" ngay lúc câu trả lời vừa xong / Live vừa kết thúc
 * khi con trỏ đang ở chỗ khác: người dùng còn kịp nhìn kết quả.
 */
export function useGrace(active: boolean, graceMs: number): boolean {
  const [on, setOn] = useState(active);
  useEffect(() => {
    if (active) { setOn(true); return; }
    const t = setTimeout(() => setOn(false), graceMs);
    return () => clearTimeout(t);
  }, [active, graceMs]);
  return active || on;
}
