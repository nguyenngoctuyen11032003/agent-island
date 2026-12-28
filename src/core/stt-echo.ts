/**
 * Lọc tiếng của chính trợ lý lọt vào mic (thuần). Khử vọng của trình duyệt không sạch hoàn toàn: đuôi câu trợ lý vừa đọc có thể nằm ở đầu
 * bản ghi (nhất là khi nói chen, lúc đó bản ghi lấy lại 1–2 s trước) và bị nhận dạng thành lời của người dùng.
 * Ở đây so CHỮ nghe được với chữ vừa đọc: chuỗi ≥ 4 từ khớp gần trọn thì bỏ. Ngưỡng 4 từ để câu trả lời ngắn lặp lại
 * lựa chọn trợ lý vừa nêu ("mở Chrome") không bao giờ bị bỏ.
 *
 * So chữ thôi chưa đủ: trợ lý thường nhắc lại câu lệnh ("Mình mở … nhé"), người dùng nói lại câu đó thì bị coi là vọng và mất hẳn.
 * Khi biết loa kêu tới lúc nào (`playMs`) và lời nghe được bắt đầu lúc nào (`heardAt`), chỉ xét vọng nếu lời đó bắt đầu trước lúc loa im.
 */
const KEEP_MS = 60_000;
const MIN_WORDS = 4;
const MIN_MATCH = 0.8;
/** Loa im rồi còn đuôi vọng và độ trễ phát: lời bắt đầu trong khoảng này vẫn có thể là tiếng loa. */
const ECHO_AFTER_MS = 800;

const words = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/gi, "d").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Số từ của `a` khớp đúng thứ tự trong một cửa sổ liền của `b` (dài hơn `a` tối đa 2 từ). */
function overlap(a: string[], b: string[]): number {
  let best = 0;
  const span = a.length + 2;
  for (let s = 0; s < b.length; s++) {
    const w = b.slice(s, s + span);
    if (w.length <= best) break;
    let row = new Array<number>(w.length + 1).fill(0);
    for (const x of a) { const next = [0]; for (let j = 0; j < w.length; j++) next.push(x === w[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!)); row = next; }
    best = Math.max(best, row[w.length]!);
  }
  return best;
}

export class EchoMemory {
  private items: Array<{ w: string[]; at: number; until?: number }> = [];
  /** Lúc loa đọc xong mọi đoạn đã xếp hàng. */
  private until = 0;

  /** Trợ lý bắt đầu đọc đoạn chữ này; `playMs` = đoạn tiếng dài bao lâu (thiếu = không biết). */
  said(text: string, now: number, playMs?: number): void {
    const w = words(text);
    if (playMs !== undefined) this.until = Math.max(now, this.until) + playMs;
    if (w.length) this.items.push({ w, at: now, ...(playMs !== undefined ? { until: this.until } : {}) });
    this.items = this.items.filter((i) => now - i.at < KEEP_MS).slice(-12);
  }

  isEcho(text: string, now: number, heardAt?: number): boolean {
    const a = words(text);
    if (a.length < MIN_WORDS) return false;
    const b = this.items.filter((i) => now - i.at < KEEP_MS && (heardAt === undefined || i.until === undefined || heardAt <= i.until + ECHO_AFTER_MS)).flatMap((i) => i.w);
    return b.length > 0 && overlap(a, b) / a.length >= MIN_MATCH;
  }

  /** Bỏ các câu đầu là tiếng vọng; giữ nguyên phần còn lại. "" nếu toàn bộ là vọng. */
  strip(text: string, now: number, heardAt?: number): string {
    if (this.isEcho(text, now, heardAt)) return "";
    const parts = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [];
    let k = 0;
    while (k < parts.length && this.isEcho(parts[k]!, now, heardAt)) k++;
    return k ? parts.slice(k).join("").trim() : text;
  }
}
