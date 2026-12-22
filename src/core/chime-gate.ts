/**
 * Cổng chuông CHUNG giữa mọi phiên agent (audit A17/H3): 20 phiên xong cùng lúc không còn là 20 tiếng.
 *  - Tối đa 1 tiếng mỗi `CHIME_GAP_MS` (2 giây) cho mọi phiên.
 *  - Tin "đảm bảo" (Cần bạn mức chặn, hỏi-tiếp/lỗi) luôn có ÍT NHẤT 1 tiếng: nếu cửa sổ đang bị một tiếng KHÔNG đảm bảo chiếm
 *    thì tiếng này hoãn tới hết cửa sổ rồi phát (một tiếng hoãn duy nhất, dù có bao nhiêu tin dồn lại).
 * Thuần: đồng hồ, bộ hẹn giờ và hàm phát được đưa vào.
 */
export const CHIME_GAP_MS = 2_000;
export type GateKind = "waiting" | "done";

export interface ChimeGateDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  emit(kind: GateKind): void;
}

export interface ChimeGate {
  /** `guaranteed`: tin phải có tiếng (Cần bạn mức chặn / hỏi-tiếp / lỗi). */
  request(kind: GateKind, guaranteed: boolean): "played" | "deferred" | "dropped";
  dispose(): void;
}

export function createChimeGate(d: ChimeGateDeps, gapMs = CHIME_GAP_MS): ChimeGate {
  let lastAt = -Infinity;
  let lastGuaranteed = false;
  let pending: unknown;
  const play = (kind: GateKind, guaranteed: boolean) => { lastAt = d.now(); lastGuaranteed = guaranteed; d.emit(kind); };
  return {
    request(kind, guaranteed) {
      const now = d.now();
      if (now - lastAt >= gapMs) {
        // Cửa sổ đã mở mà tiếng hoãn chưa kịp phát (hẹn giờ trễ): tiếng đảm bảo đang chờ chiếm chỗ trước, không phát hai tiếng sát nhau.
        if (pending !== undefined) { d.clearTimer(pending); pending = undefined; play("waiting", true); return guaranteed ? "played" : "dropped"; }
        play(kind, guaranteed);
        return "played";
      }
      // Trong cửa sổ: chỉ tin đảm bảo mà cửa sổ chưa có tiếng đảm bảo nào thì được hoãn (một lần).
      if (guaranteed && !lastGuaranteed && pending === undefined) {
        pending = d.setTimer(() => { pending = undefined; play(kind, true); }, Math.max(0, lastAt + gapMs - now));
        return "deferred";
      }
      return "dropped";
    },
    dispose() { if (pending !== undefined) { d.clearTimer(pending); pending = undefined; } },
  };
}
