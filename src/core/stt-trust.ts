/**
 * Câu vừa nhận dạng có đáng tin để LÀM NGAY không (thuần, không I/O).
 *
 * Tiếng tivi/người khác ở xa vẫn qua được mọi bộ lọc rác: trên máy người dùng, một đoạn đọc nhỏ 17,7 s (đỉnh thô 0,095) được khuếch đại rồi
 * thành một đoạn văn dài có avg_logprob ≈ -0,4. Cờ `lowTrust` KHÔNG bỏ chữ (tiếng nói nhỏ thật đỉnh 0,18 vẫn phải dùng được); nó chỉ báo cho
 * giao diện hỏi lại thay vì tự làm.
 */
export interface TrustInput {
  /** Đỉnh biên độ TRƯỚC khi khuếch đại (0..1), xem core/audio.ts. */
  peak: number;
  /** Lượng tiếng nói trong bản ghi (ms). */
  speechMs: number;
  /** Do whisper-server báo; null khi chạy whisper-cli. */
  avgLogprob: number | null;
  noSpeech: number | null;
  /** Đỉnh quen thuộc của người dùng qua các câu tin được gần đây (0 = chưa biết). */
  userPeak: number;
}

/** Dưới mức này là tiếng ở xa hoặc quá nhỏ. */
const QUIET_PEAK = 0.12;
/** Nhỏ hơn mức giọng quen thuộc ngần này lần cũng coi là ở xa (cùng tỉ lệ mở lượt nói của core/stt-turn.ts)… */
const FAR_RATIO = 0.35;
/** …nhưng không bao giờ vượt mức này: một lần nói to không được làm giọng nhỏ thật (0,18) bị nghi. */
const FAR_CAP = 0.16;
const WEAK_LOGPROB = -0.7;
const DOUBT_NO_SPEECH = 0.5;
/** Câu lệnh nói một hơi hiếm khi dài hơn; đoạn dài hơn thường là video/tivi. */
const LONG_SPEECH_MS = 12_000;
/** Chỉ học mức giọng từ câu đủ dài. */
const LEARN_MS = 500;

export function isLowTrust(i: TrustInput): boolean {
  if (i.peak < Math.max(QUIET_PEAK, Math.min(FAR_CAP, i.userPeak * FAR_RATIO))) return true;
  if (i.avgLogprob !== null && i.avgLogprob < WEAK_LOGPROB) return true;
  if (i.noSpeech !== null && i.noSpeech > DOUBT_NO_SPEECH) return true;
  return i.speechMs >= LONG_SPEECH_MS;
}

/** Bị nghi CHỈ vì dài: còn lại đều rõ. Người dùng tự mở lượt nói (phím tắt) thì đọc một yêu cầu dài là chuyện thường. */
export function isLongOnly(i: TrustInput): boolean {
  return isLowTrust(i) && !isLowTrust({ ...i, speechMs: 0 });
}

/** Câu này có cần hỏi lại thay vì tự làm không. `userStarted`: lượt do chính người dùng mở (không phải Live, không phải app tự mở). */
export const doubtful = (meta: { lowTrust: boolean; longOnly?: boolean } | undefined, userStarted: boolean): boolean => !!meta?.lowTrust && !(meta.longOnly && userStarted);

/** Mức giọng quen thuộc sau câu vừa rồi. Câu không tin được chỉ hạ dần mức cũ: ngồi lùi ra thật thì vài câu sau lại được tin. */
export function nextUserPeak(userPeak: number, i: Pick<TrustInput, "peak" | "speechMs">, lowTrust: boolean): number {
  if (lowTrust) return userPeak * 0.9;
  if (i.speechMs < LEARN_MS) return userPeak;
  return userPeak ? userPeak * 0.8 + i.peak * 0.2 : i.peak;
}
