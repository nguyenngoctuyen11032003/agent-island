/** Chuẩn bị văn bản để ĐỌC TO: bỏ ký hiệu markdown, mã, URL; và tách từng câu để đọc ngay khi mô hình còn đang trả lời. */

/** Văn bản thuần để đọc: không có khối hành động, khối mã, ký hiệu markdown hay URL dài. */
export function plainForSpeech(md: string): string {
  return md
    .replace(/```island-action[\s\S]*?(```|$)/g, " ")
    .replace(/```[\s\S]*?(```|$)/g, " (đoạn mã) ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " liên kết ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,6}([-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|~~)/g, "")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?]|$)/g, "$1$2")
    .replace(/[|#>]/g, " ")
    .replace(/\s*\n\s*/g, ". ")
    .replace(/\.{2,}(?!\.)/g, "…")
    .replace(/([.!?…])\s*\.\s/g, "$1 ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Gom chữ đang stream thành câu hoàn chỉnh. Câu quá ngắn được gộp với câu sau để giọng đọc không bị giật.
 * `push` trả về các câu đã đủ; `flush` trả phần còn lại khi mô hình trả lời xong.
 */
export class SentenceChunker {
  private buf = "";
  constructor(private minChars = 24) {}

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
      if (plainForSpeech(pending).length >= this.minChars) { const s = plainForSpeech(pending); if (s) out.push(s); pending = ""; }
    }
    this.buf = pending + this.buf.slice(last);
    return out;
  }

  flush(): string[] {
    const s = plainForSpeech(this.buf);
    this.buf = "";
    return s ? [s] : [];
  }
}
