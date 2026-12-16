/**
 * Bộ đệm vòng giữ vài giây âm thanh mic gần nhất (thuần, không I/O — dễ kiểm thử).
 * Chế độ nói trực tiếp giữ mic mở suốt; mỗi lượt nghe lấy thêm đoạn "trước khi bắt đầu nghe" từ đây,
 * nên tiếng nói bắt đầu trước lúc mic kịp ghi (lúc vừa nói chen, lúc trợ lý vừa đọc xong) không bị mất đầu câu.
 */
export class PreRoll {
  private chunks: Float32Array[] = [];
  private len = 0;
  private readonly cap: number;
  constructor(readonly rate: number, capMs: number) { this.cap = Math.ceil((rate * capMs) / 1000); }

  push(d: Float32Array) {
    this.chunks.push(d);
    this.len += d.length;
    while (this.chunks.length > 1 && this.len - this.chunks[0]!.length >= this.cap) this.len -= this.chunks.shift()!.length;
  }

  /** Bản sao `ms` mili-giây cuối (ít hơn nếu chưa đủ). */
  take(ms: number): Float32Array[] {
    let need = Math.min(this.len, Math.round((this.rate * Math.max(0, ms)) / 1000));
    const out: Float32Array[] = [];
    for (let i = this.chunks.length - 1; i >= 0 && need > 0; i--) {
      const c = this.chunks[i]!;
      const k = Math.min(need, c.length);
      out.unshift(c.slice(c.length - k));
      need -= k;
    }
    return out;
  }
}

/** Lượt thường: tối đa ngần này (chỉ phần im sau khi trợ lý đọc xong, để không lẫn tiếng của chính trợ lý). */
export const PREROLL_MS = 600;
/** Sau khi nói chen: lùi về trước lúc phát hiện ngần này (bộ phát hiện cần ~320 ms tiếng nói liên tục + độ trễ). */
const BARGE_LEAD_MS = 1000;
const BARGE_MAX_MS = 2000;
const BARGE_FRESH_MS = 3000;
/**
 * Lượt đầu ngay sau khi mở mic: lấy tối đa ngần này (bằng bộ đệm của phiên mic). Từ lúc mic mở tới lúc bắt đầu nghe
 * còn chờ dựng giao diện + 250 ms; máy bận thì quá 600 ms → ai nói ngay khi vừa bấm bị mất đầu câu.
 */
export const FIRST_TURN_MAX_MS = 4000;

/**
 * Bao nhiêu ms âm thanh trước lúc bắt đầu nghe cần lấy lại.
 * `quietSince` = lúc trợ lý thôi nói / thôi trả lời; `bargeAt` = lúc phát hiện người dùng nói chen (null nếu không);
 * `openedAt` = lúc phiên mic mở, chỉ truyền ở lượt đầu tiên của phiên (null ở các lượt sau).
 */
export function prerollMs(now: number, quietSince: number, bargeAt: number | null, openedAt: number | null = null): number {
  if (bargeAt !== null && now - bargeAt <= BARGE_FRESH_MS) return Math.min(BARGE_MAX_MS, Math.max(0, now - bargeAt) + BARGE_LEAD_MS);
  // Lượt đầu: trước đó trợ lý chưa nói gì trong phiên này → lấy hết từ lúc mở mic (hoặc từ lúc trợ lý thôi nói, nếu muộn hơn).
  if (openedAt !== null) return Math.min(FIRST_TURN_MAX_MS, Math.max(0, now - Math.max(openedAt, quietSince)));
  return Math.min(PREROLL_MS, Math.max(0, now - quietSince));
}
