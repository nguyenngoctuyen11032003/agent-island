/**
 * Câu trả lời đang stream → các đoạn đưa cho giọng đọc (thuần, không I/O). AssistantView gọi mỗi khi tin nhắn đổi.
 * Luật: mỗi tin đọc đúng một lần, trong một tin mỗi câu đọc đúng một lần.
 */
import { FIRST_CHUNK_MIN, SentenceChunker } from "../../core/speech";
import { pickSpeechId } from "./input-rules";

/** Câu ngắn hơn ngần này từ ("Không.", "Được rồi.") được phép lặp: người ta nói thế thật. */
const REPEAT_MIN_WORDS = 3;
/** Rào ``` mới ra được một phần ("`", "``", "```isl"): chưa biết là khối gì, chưa đưa cho giọng đọc. */
const HALF_FENCE = /(?:```[\w-]*|(?<=^|\n)[ \t]*`{1,2})$/;
const plain = (s: string) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

export class SpeechFeed {
  /** Tin đang được đọc (null = không có). */
  id: string | null = null;
  private chunker!: SentenceChunker;
  /** Phần chữ đã đưa vào bộ tách câu. */
  private fed = "";
  /** Các câu đã đưa cho giọng đọc trong tin này (chỉ còn từ, đã bỏ dấu câu). */
  private said: string[] = [];
  /** Chữ vừa bị thay và đang đọc lại từ đầu: những câu đã đọc trước đó, mỗi câu được bỏ qua một lần (kể cả câu ngắn). */
  private replay: string[] = [];
  private lang: "vi" | "en" = "vi";
  /** Tin đã đọc xong hoặc đã bỏ: không bao giờ mở lại (chữ, thẻ hành động của nó còn đổi sau đó). */
  private readonly done = new Set<string>();

  /** Chọn tin cần đọc; true = vừa bắt đầu một tin mới (đã gỡ khỏi `fresh`). */
  open(activeId: string | null, last: { id: string } | undefined, fresh: Set<string>, quiet: ReadonlySet<string>, muted: string | null, lang: "vi" | "en"): boolean {
    const picked = pickSpeechId(activeId, last, fresh, quiet);
    if (this.id && this.id === muted) this.close();
    if (!picked || picked === muted || picked === this.id || this.done.has(picked)) return false;
    this.id = picked; this.fed = ""; this.said = []; this.replay = []; this.lang = lang; this.chunker = this.newChunker();
    fresh.delete(picked);
    return true;
  }

  /** Chưa đưa chữ nào của tin này cho giọng đọc. */
  get empty(): boolean { return !this.fed; }

  /** `vis`: toàn bộ chữ đang hiện của tin. `streaming` = false thì đọc nốt phần còn lại và đóng tin. */
  push(vis: string, streaming: boolean): string[] {
    // Chỉ cắt rào dở, giữ dấu xuống dòng trước nó: đó là chỗ kết câu, lời xác nhận được đọc ngay chứ không chờ khối ra hết.
    const text = streaming ? vis.replace(HALF_FENCE, "") : vis;
    let out: string[] = [];
    // Chữ co lại (khối hành động vừa được cắt đi) thì không có gì mới.
    if (!this.fed.startsWith(text)) {
      let add = text.slice(this.fed.length);
      // Chữ bị thay (chữ chốt sau khi tra web chỉ còn câu trả lời, lời dẫn bị bỏ): nối tiếp vào đuôi cũ thì dính chữ và đọc lại.
      // Bỏ đuôi cũ, tách câu lại từ đầu chữ mới, câu nào đã đọc thì bỏ qua.
      if (!text.startsWith(this.fed)) { this.chunker = this.newChunker(); this.replay = [...this.said]; add = text; }
      out = this.chunker.push(add);
      this.fed = text;
    }
    if (!streaming) out.push(...this.chunker.flush());
    const fresh = out.map((c) => this.unsaid(c)).filter(Boolean);
    if (!streaming) this.close();
    return fresh;
  }

  /** Bỏ những câu tin này đã đọc rồi (mô hình nói lại lời xác nhận sau khi tra web hay sau khối hành động). */
  private unsaid(chunk: string): string {
    return chunk.split(/(?<=[.!?…])\s+/).filter((s) => {
      const w = plain(s).join(" ");
      if (!w) return true;
      const again = this.replay.indexOf(w);
      if (again >= 0) { this.replay.splice(again, 1); return false; }
      if (w.split(" ").length >= REPEAT_MIN_WORDS && this.spoke(w)) return false;
      this.said.push(w);
      return true;
    }).join(" ");
  }

  /** Đúng là một câu đã đọc, hoặc vài câu đã đọc liền nhau. Chỉ trùng một khúc của câu dài hơn thì là câu khác. */
  private spoke(w: string): boolean {
    return this.said.some((_, i) => {
      let run = "";
      for (let j = i; j < this.said.length && run.length < w.length; j++) run = run ? `${run} ${this.said[j]}` : this.said[j]!;
      return run === w;
    });
  }

  private newChunker(): SentenceChunker { return new SentenceChunker(24, 120, FIRST_CHUNK_MIN, this.lang); }

  close(): void { if (this.id) this.done.add(this.id); this.id = null; }
}
