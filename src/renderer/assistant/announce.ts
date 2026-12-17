import { visibleText } from "../../core/actions";
import { SentenceChunker } from "../../core/speech";

/**
 * Thông báo cho trình đọc màn hình khi câu trả lời đang stream: KHÔNG đọc lại từng ký tự.
 * Khung tin nhắn đặt aria-live="off"; vùng riêng (aria-live="polite") chỉ nhận từng CÂU/ĐOẠN đã hoàn chỉnh
 * (cùng bộ cắt câu với giọng đọc: SentenceChunker), phần còn lại được đọc khi trả lời xong.
 */
export interface AnnounceMsg { id: string; content: string; streaming?: boolean; error?: boolean; stopped?: boolean }

export class StreamAnnouncer {
  private id: string | null = null;
  private len = 0;
  private chunker = new SentenceChunker(40, 200);

  /** Gọi mỗi lần danh sách tin đổi; trả về các câu mới cần đọc (lịch sự) và tin lỗi cần đọc ngay (khẩn; người gọi tự dựng câu theo ngôn ngữ). */
  update<M extends AnnounceMsg>(m: M | undefined): { polite: string[]; error: M | null } {
    const none = { polite: [], error: null };
    if (!m) return none;
    if (m.id !== this.id) {
      // Tin mới (hoặc đã có sẵn khi mở lại hội thoại): chỉ theo dõi tin đang stream, không đọc lại tin cũ.
      this.id = m.streaming ? m.id : null; this.len = 0; this.chunker = new SentenceChunker(40, 200);
      if (!m.streaming) return none; // tin đã có sẵn (mở lại hội thoại): không đọc lại, kể cả tin lỗi cũ
    }
    if (this.id !== m.id) return none;
    if (m.error) { this.id = null; return { polite: [], error: m }; }
    const vis = visibleText(m.content);
    const polite = this.chunker.push(vis.slice(this.len));
    this.len = vis.length;
    if (!m.streaming) { polite.push(...this.chunker.flush()); this.id = null; }
    return { polite, error: null };
  }
}
