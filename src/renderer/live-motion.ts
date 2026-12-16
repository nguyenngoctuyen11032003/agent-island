import { useEffect, useRef, useState } from "react";

/**
 * Hoạt ảnh "đang diễn ra" trên viên thuốc (sóng âm, vòng agent) chạy từng đợt thay vì vô hạn.
 * Lý do: island tắt tăng tốc phần cứng (src/main/index.ts), cửa sổ trong suốt 661×820 được vẽ lại bằng phần mềm
 * mỗi khung hình; 4 thanh sóng lặp vô hạn đủ để tốn ~1/4 lõi CPU. Đợt chạy: khi trạng thái vừa đổi (BURST_MS),
 * khi rê chuột, và một nhịp "thở" ngắn mỗi PULSE_EVERY_MS cho biết vẫn đang sống. Ngoài đợt: hoạt ảnh tạm dừng
 * (animation-play-state: paused) nên giữ nguyên khung đang có, không giật về vị trí đầu, và không vẽ lại khung nào.
 */
export const BURST_MS = 4000;
export const PULSE_EVERY_MS = 30_000;
export const PULSE_MS = 1800;

export interface MotionFacts {
  now: number;
  /** Lúc trạng thái đổi gần nhất (hoặc lúc gắn viên thuốc). */
  triggeredAt: number;
  hovered: boolean;
  /** Tiết kiệm pin đang bật. */
  saving: boolean;
  /** prefers-reduced-motion. */
  reduced: boolean;
  /** Cửa sổ bị ẩn (toàn màn hình, thu nhỏ). */
  hidden: boolean;
}

/** Hoạt ảnh có được chạy ở thời điểm `now` không. */
export function livePlaying(f: MotionFacts): boolean {
  if (f.saving || f.reduced || f.hidden) return false;
  if (f.hovered) return true;
  const dt = Math.max(0, f.now - f.triggeredAt);
  if (dt < BURST_MS) return true;
  return dt % PULSE_EVERY_MS < PULSE_MS;
}

/** Bao lâu nữa (ms) thì livePlaying đổi giá trị; Infinity = không đổi nếu không có sự kiện mới. */
export function nextFlip(f: MotionFacts): number {
  if (f.saving || f.reduced || f.hidden || f.hovered) return Infinity;
  const dt = Math.max(0, f.now - f.triggeredAt);
  if (dt < BURST_MS) return BURST_MS - dt;
  const phase = dt % PULSE_EVERY_MS;
  return phase < PULSE_MS ? PULSE_MS - phase : PULSE_EVERY_MS - phase;
}

const reducedQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null);

/** true khi hoạt ảnh lặp được chạy. `sig` đổi (trạng thái mới) thì chạy lại một đợt. */
export function useLiveMotion(sig: string, hovered: boolean, saving: boolean): boolean {
  const [triggeredAt, setTriggeredAt] = useState(() => Date.now());
  const [, force] = useState(0);
  const lastSig = useRef(sig);
  if (lastSig.current !== sig) { lastSig.current = sig; setTriggeredAt(Date.now()); }
  // Rê chuột vào: tính đợt mới từ lúc rời chuột, để hoạt ảnh không tắt ngay khi vừa rời.
  useEffect(() => { if (!hovered) setTriggeredAt((t) => Math.max(t, Date.now() - BURST_MS + 1500)); }, [hovered]);
  useEffect(() => {
    const rerender = () => force((n) => n + 1);
    const mq = reducedQuery();
    document.addEventListener("visibilitychange", rerender);
    mq?.addEventListener?.("change", rerender);
    return () => { document.removeEventListener("visibilitychange", rerender); mq?.removeEventListener?.("change", rerender); };
  }, []);
  const facts: MotionFacts = { now: Date.now(), triggeredAt, hovered, saving, reduced: !!reducedQuery()?.matches, hidden: document.hidden };
  const playing = livePlaying(facts);
  const wait = nextFlip(facts);
  useEffect(() => {
    if (!Number.isFinite(wait)) return;
    const t = setTimeout(() => force((n) => n + 1), Math.max(16, wait + 5));
    return () => clearTimeout(t);
  });
  return playing;
}

/** Bước âm lượng khi cuộn chuột trên viên thuốc. */
export const VOLUME_STEP = 4;

/** Mức âm lượng mới (0–100, số nguyên) sau `ticks` nấc cuộn (dương = to hơn). */
export function wheelVolume(level: number, ticks: number, step = VOLUME_STEP): number {
  const base = Number.isFinite(level) ? level : 0;
  const t = Number.isFinite(ticks) ? Math.trunc(ticks) : 0;
  return Math.min(100, Math.max(0, Math.round(base + t * step)));
}

/** deltaY của sự kiện wheel → số nấc (cuộn lên = dương). Bàn di chuột gửi delta nhỏ: cộng dồn tới ~100 px mới tính một nấc. */
export function wheelTicks(acc: number, deltaY: number, deltaMode = 0): { ticks: number; rest: number } {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const total = acc - (Number.isFinite(px) ? px : 0);
  const ticks = Math.trunc(total / 100);
  return { ticks, rest: total - ticks * 100 };
}

/**
 * Giữ island không tự bung khi rê chuột vào viên thuốc đang có nút nhạc (để kịp bấm ⏯/⏭ hoặc cuộn chỉnh âm lượng).
 * App đọc hoverOpenDelay(); Pill gọi setHold / setMediaPill.
 */
let holdUntil = 0;
let mediaPill = false;
const holdSubs = new Set<() => void>();
const emitHold = () => { for (const f of [...holdSubs]) f(); };
/** Giữ thêm `ms` (Infinity = tới khi releaseHold). */
export function setHold(ms: number): void {
  const until = ms === Infinity ? Infinity : Date.now() + Math.max(0, ms);
  if (until <= holdUntil) return;
  holdUntil = until; emitHold();
}
export function releaseHold(): void { if (holdUntil === 0) return; holdUntil = 0; emitHold(); }
export function setMediaPill(on: boolean): void { if (on === mediaPill) return; mediaPill = on; emitHold(); }
export function onHoldChange(cb: () => void): () => void { holdSubs.add(cb); return () => { holdSubs.delete(cb); }; }

/** Viên thuốc có nút nhạc: đợi lâu hơn một chút trước khi tự bung (đủ để nhìn thấy và với tới nút). */
export const MEDIA_HOVER_MS = 450;

/** Độ trễ tự bung khi rê chuột (ms); Infinity = đang giữ, không bung. */
export function hoverOpenDelay(base: number, o: { mediaPill: boolean; holdUntil: number; now: number }): number {
  if (o.holdUntil === Infinity) return Infinity;
  return Math.max(base, o.mediaPill ? MEDIA_HOVER_MS : 0, o.holdUntil - o.now);
}
export const currentHoverDelay = (base: number): number => hoverOpenDelay(base, { mediaPill, holdUntil, now: Date.now() });
