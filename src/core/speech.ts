/** Chuẩn bị văn bản để ĐỌC TO: bỏ ký hiệu markdown, mã, URL; và tách từng câu để đọc ngay khi mô hình còn đang trả lời. */

/** Nhãn thay cho khối mã / URL theo ngôn ngữ giọng đọc (giọng Anh không được đọc chữ Việt). */
const SPOKEN_LABELS = { vi: { code: " (đoạn mã) ", link: " liên kết " }, en: { code: " (code block) ", link: " link " } } as const;

/** Văn bản thuần để đọc: không có khối hành động, khối mã, ký hiệu markdown hay URL dài. `lang`: ngôn ngữ giọng đọc (mặc định tiếng Việt). */
export function plainForSpeech(md: string, lang: "vi" | "en" = "vi"): string {
  const label = SPOKEN_LABELS[lang];
  return md
    .replace(/```island-action[\s\S]*?(```|$)/g, " ")
    .replace(/```[\s\S]*?(```|$)/g, label.code)
    .replace(/<br\s*\/?>/gi, "\n")
    // Dòng phân cách của bảng và đường kẻ ngang không có gì để đọc.
    .replace(/^[ \t]*(?=[^\n]*-)\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*(?:\n|$)/gm, "")
    .replace(/^[ \t]*([*_])(?:[ \t]*\1){2,}[ \t]*(?:\n|$)/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, label.link)
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}(?:>\s?)+/gm, "")
    .replace(/^\s{0,16}([-*+•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/(\*\*|__|~~)/g, "")
    // In nghiêng: nội dung không bắt đầu/kết thúc bằng khoảng trắng (nếu không, "5 * 3 * 2" bị nuốt dấu nhân thành "5 3 2").
    .replace(/(^|[\s(])[*_]([^\s*_](?:[^*_\n]*[^\s*_])?)[*_](?=[\s).,!?]|$)/g, "$1$2")
    // "5 > 3", "a -> b", "C#", "#3" có nghĩa: để bộ chuẩn hóa giọng đọc xử lý.
    .replace(/\|/g, " ")
    // Xuống dòng = ngắt câu; nhưng dòng đã kết bằng dấu câu thì không thêm "." (tránh "nhé.." → "nhé…").
    .replace(/([.!?…:;,])?[ \t]*\n\s*/g, (_, p?: string) => (p ? `${p} ` : ". "))
    .replace(/\.{2,}(?!\.)/g, "…")
    .replace(/([.!?…])\s*\.\s/g, "$1 ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Dấu chấm sau chữ viết tắt không phải hết câu ("TP. Hồ Chí Minh", "GS. Nguyễn Văn A", "Mr. Smith"). */
const ABBR_END = /(?:^|[\s(])(?:TP|Tp|Q|P|GS|PGS|TS|ThS|BS|KS|LS|Mr|Mrs|Ms|Dr|Prof|St|vs|e\.g|i\.e)\.\s+$/;

/** Có khối mã ``` mở mà chưa đóng. */
const openFence = (t: string) => (t.match(/```/g)?.length ?? 0) % 2 === 1;

/**
 * Gom chữ đang stream thành câu hoàn chỉnh. Câu quá ngắn được gộp với câu sau để giọng đọc không bị giật.
 * `push` trả về các câu đã đủ; `flush` trả phần còn lại khi mô hình trả lời xong.
 */
/** Câu ĐẦU của mỗi lượt trả lời được đọc ngay khi đủ chừng này ký tự (cụm mở đầu ngắn tự nhiên, ví dụ "Được rồi,"): rút độ trễ tới tiếng đầu tiên. */
export const FIRST_CHUNK_MIN = 8;

export class SentenceChunker {
  private buf = "";
  private emitted = 0;
  /**
   * `maxChars`: câu dài hơn mà chưa có dấu kết câu thì cắt ở dấu phẩy/chấm phẩy/hai chấm cuối cùng để đọc sớm.
   * `firstMin`: ngưỡng riêng cho phần ĐẦU TIÊN (mặc định = minChars, tức không đổi hành vi); phần đầu còn được cắt ở dấu phẩy/ngắt nhịp ĐẦU TIÊN đủ ngưỡng.
   */
  constructor(private minChars = 24, private maxChars = 120, private firstMin = minChars, private lang: "vi" | "en" = "vi") {}
  private need() { return this.emitted === 0 ? this.firstMin : this.minChars; }

  push(delta: string): string[] {
    this.buf += delta;
    const out: string[] = [];
    // Kết câu: . ! ? … rồi khoảng trắng; hoặc xuống dòng. Không cắt số thập phân (3.5) hay viết tắt đứng giữa.
    const re = /([.!?…]+["')\]]*)(\s+)|(\n+)/g;
    let last = 0, m: RegExpExecArray | null;
    let pending = "";
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      const piece = this.buf.slice(last, end);
      last = end;
      pending += piece;
      // Đang ở trong khối mã chưa đóng: chưa cắt (cắt lúc này thì phần mã còn lại bị đọc to như chữ thường).
      if (openFence(this.buf.slice(0, end)) || ABBR_END.test(piece)) continue;
      if (plainForSpeech(pending, this.lang).length >= this.need()) { const s = plainForSpeech(pending, this.lang); if (s) { out.push(s); this.emitted++; } pending = ""; }
    }
    this.buf = pending + this.buf.slice(last);
    // Câu đầu của lượt: chưa tới dấu kết câu nhưng đã có cụm mở đầu đủ ngắn + dấu ngắt nhịp (phẩy, chấm phẩy, hai chấm) → đọc ngay cụm đó.
    if (this.emitted === 0 && this.firstMin < this.minChars) {
      for (const m of this.buf.matchAll(/[,;:](?=\s)/g)) {
        const head = this.buf.slice(0, m.index + 1);
        if (openFence(head)) break;
        if (plainForSpeech(head, this.lang).length >= this.firstMin) {
          const s = plainForSpeech(head, this.lang);
          if (s) { out.push(s); this.emitted++; }
          this.buf = this.buf.slice(m.index + 1).replace(/^\s+/, "");
          break;
        }
      }
    }
    // Câu quá dài (mô hình viết một câu dài): đọc trước phần tới dấu phẩy cuối, ngắt hơi tự nhiên ở đó.
    while (plainForSpeech(this.buf, this.lang).length > this.maxChars) {
      let cut = -1;
      for (const m of this.buf.matchAll(/[,;:](?=\s)/g)) {
        const head = this.buf.slice(0, m.index + 1);
        if (openFence(head)) break; // trong khối mã đang mở
        if (plainForSpeech(head, this.lang).length >= this.minChars) cut = m.index + 1;
      }
      if (cut < 0) break;
      const s = plainForSpeech(this.buf.slice(0, cut), this.lang);
      if (s) { out.push(s); this.emitted++; }
      this.buf = this.buf.slice(cut).replace(/^\s+/, "");
    }
    return out;
  }

  flush(): string[] {
    const s = plainForSpeech(this.buf, this.lang);
    this.buf = "";
    return s ? [s] : [];
  }
}
