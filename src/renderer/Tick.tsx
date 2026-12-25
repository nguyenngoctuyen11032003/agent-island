import type { ReactNode } from "react";
import { waitingBackground } from "../core/agent-roster";
import type { Snapshot } from "../core/types";
import { useClock } from "./useSnapshot";

/** Bước đồng hồ: 1 giây chỉ khi thật sự có số đếm giây trên màn hình, còn lại 1 phút (đủ cho giờ, "x phút trước"). */
export const SEC_STEP = 1000;
export const MIN_STEP = 60_000;

export function pomoRunning(snap: Snapshot): boolean {
  const pomo = snap.data.pomodoro as { mode?: string } | undefined;
  return !!pomo && !!pomo.mode && pomo.mode !== "idle";
}

/** Có thứ gì đang đếm theo giây không (phiên đang chạy, Pomodoro, cuộc gọi, nhạc đang phát)? */
export function needsSeconds(snap: Snapshot): boolean {
  if (pomoRunning(snap)) return true;
  if (snap.sessions.some((s) => !s.hidden && (s.state === "running" || s.state === "waiting" || s.state === "stale" || !!waitingBackground(s)))) return true;
  const calls = snap.data.calls as { apps?: unknown[] } | undefined;
  if (calls?.apps && calls.apps.length > 0) return true;
  const media = snap.data.media as { status?: string } | undefined;
  return media?.status === "Playing";
}

/**
 * Bộ đếm cô lập: chỉ phần con render lại khi đồng hồ nhích; phần còn lại của Expanded (dock, tab không dùng giờ) không bị đụng.
 * `step` đổi theo nhu cầu (xem needsSeconds).
 */
export function Tick({ step, children }: { step: number; children: (now: number) => ReactNode }) {
  const now = useClock(step);
  return <>{children(now)}</>;
}
