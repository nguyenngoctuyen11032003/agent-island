/**
 * Island thông minh — phím chụp/quay màn hình (thuần). Tiến trình nghe phím (main/smart/capture-keys.ts) CHỈ in
 * "<loại> <ms>" khi gặp đúng các tổ hợp dưới đây, không bao giờ in mã phím khác.
 *   prtsc      Print Screen (kể cả kèm Alt/Ctrl/Win)       → chụp ngay: cần che trong vài giây
 *   winshifts  Win+Shift+S                                    → lớp phủ cắt ảnh (ScreenClippingHost đảm nhận phần sau)
 *   gamebar    Win+Alt+PrtSc / Win+G                           → ảnh/Game Bar
 *   gamerec    Win+Alt+R                                       → bật/tắt quay của Game Bar (đoán theo số lần nhấn)
 */
export type CaptureKeyKind = "prtsc" | "winshifts" | "gamebar" | "gamerec";

export const KEY_HOLD_MS: Record<Exclude<CaptureKeyKind, "gamerec">, number> = { prtsc: 2500, winshifts: 3500, gamebar: 4000 };
/** Win+Alt+R đang "quay" tối đa bấy lâu nếu không thấy lần bấm thứ hai (phòng lệch nhịp bật/tắt). */
export const GAMEREC_MAX_MS = 3 * 3600_000;

export function parseKeyLine(line: string): { kind: CaptureKeyKind; t: number } | null {
  const m = /^(prtsc|winshifts|gamebar|gamerec) (\d{1,10})$/.exec(String(line).trim());
  return m ? { kind: m[1] as CaptureKeyKind, t: Number(m[2]) } : null;
}

export interface KeyEvidence { until: number; recording: boolean; recordingSince: number }
export const NO_KEY_EVIDENCE: KeyEvidence = { until: 0, recording: false, recordingSince: 0 };

/** Cập nhật bằng chứng từ một phím. `now` là đồng hồ main (không dùng thời gian của hook vì nó là GetTickCount). */
export function applyCaptureKey(e: KeyEvidence, kind: CaptureKeyKind, now: number): KeyEvidence {
  if (kind === "gamerec") {
    const rec = e.recording && now - e.recordingSince < GAMEREC_MAX_MS ? false : true;
    return { until: Math.max(e.until, now + KEY_HOLD_MS.gamebar), recording: rec, recordingSince: rec ? now : 0 };
  }
  return { ...e, until: Math.max(e.until, now + KEY_HOLD_MS[kind]) };
}

/** Còn bằng chứng từ phím không (kể cả đang quay theo Game Bar). */
export function keyEvidenceActive(e: KeyEvidence, now: number): boolean {
  if (now < e.until) return true;
  return e.recording && now - e.recordingSince < GAMEREC_MAX_MS;
}

/** Thời điểm gần nhất bằng chứng phím có thể hết (để đặt hẹn giờ); null nếu không có hạn. */
export function keyEvidenceExpiry(e: KeyEvidence, now: number): number | null {
  const rec = e.recording ? e.recordingSince + GAMEREC_MAX_MS : 0;
  const t = Math.max(e.until, rec);
  return t > now ? t : null;
}
