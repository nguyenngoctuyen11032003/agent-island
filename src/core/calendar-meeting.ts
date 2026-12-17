/**
 * Trạng thái "đang họp" (Prompt mục 7.3), thuần. Ba tín hiệu:
 *   lịch (bận + đã chấp nhận + không cả ngày + đang diễn ra)  → possible (calendar)
 *   mic/camera đang dùng (module Calls)                        → possible (call)
 *   cả hai                                                     → certain  (both)
 * "Tôi không họp" (notMeeting, theo sự kiện) bỏ tín hiệu lịch của sự kiện đó. Học: uid (calId|uid) bị bấm ≥ ngưỡng lần
 * thì tín hiệu lịch của nó tự nó không còn đủ để đoán (none); đi cùng mic/camera chỉ còn possible, không certain.
 */
import type { MeetingCertainty, MeetingState, MeetingStateInput } from "./calendar-types";

type Ev = MeetingStateInput["items"][number];

/** Loại: đã từ chối / tentative / chưa trả lời; STATUS:TENTATIVE (flag) chỉ qua khi đã chấp nhận rõ ràng. response "none"/thiếu = không biết → coi như chấp nhận. */
function acceptedLike(e: Ev): boolean {
  const r = e.response;
  if (r === "declined" || r === "tentative" || r === "needsAction") return false;
  if (e.tentative === true && r !== "accepted") return false;
  return true;
}

/** Khóa theo uid (calId|uid) từ khóa sự kiện calId|uid|giờ; nếu đã là calId|uid thì giữ nguyên. */
export function uidKeyOf(key: string): string {
  const parts = key.split("|");
  return parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1] ?? "") ? parts.slice(0, -1).join("|") : key;
}

export function meetingState(input: MeetingStateInput): MeetingState {
  const { now } = input;
  let best: Ev | undefined, bestLearned = true;
  for (const e of input.items) {
    if (e.allDay || !e.busy || !(e.start <= now && now < e.end) || !acceptedLike(e)) continue;
    if (input.notMeeting.has(e.key)) continue;
    const learned = input.learnedNotMeeting.has(`${e.calId}|${e.uid}`);
    // Ưu tiên sự kiện chưa bị "học" là không họp, rồi có link họp, rồi bắt đầu muộn nhất.
    const better = !best
      || (bestLearned && !learned)
      || (bestLearned === learned && (Number(!!e.join) - Number(!!best.join) > 0 || (!!e.join === !!best.join && e.start > best.start)));
    if (better) { best = e; bestLearned = learned; }
  }
  const call = input.callActive;
  if (!best) return call ? { certainty: "possible", reason: "call" } : { certainty: "none", reason: "none" };
  if (!call) return bestLearned ? { certainty: "none", reason: "none" } : { certainty: "possible", key: best.key, reason: "calendar" };
  const certainty: MeetingCertainty = bestLearned ? "possible" : "certain";
  return { certainty, key: best.key, reason: "both" };
}

/**
 * Ghi nhận một lần bấm "Tôi không họp". `counts` được CẬP NHẬT TẠI CHỖ (người gọi giữ và lưu); trả tập uid
 * (calId|uid) đã đạt ngưỡng. `key` là calId|uid hoặc khóa sự kiện calId|uid|giờ (các lần lặp cộng dồn).
 */
export function learnNotMeeting(counts: Map<string, number>, key: string, threshold = 2): Set<string> {
  const k = uidKeyOf(key);
  counts.set(k, (counts.get(k) ?? 0) + 1);
  const th = Math.max(1, Math.floor(threshold) || 1);
  const learned = new Set<string>();
  for (const [kk, n] of counts) if (n >= th) learned.add(kk);
  return learned;
}
