// Tìm chữ trong hộp thư bằng chỉ mục RAM dựng lười (NOTES/inbox-design.md mục 8).
// KHÔNG dùng FTS5 trên nội dung: bảng bóng của FTS5 lưu token bản rõ, phá mã hóa theo cột.

/** Bỏ dấu, đ→d, chữ thường, gộp khoảng trắng (cùng quy tắc với fold() của notif-rules.ts; chép lại để vùng store không phụ thuộc core). */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
}

export interface SearchIndexOptions {
  now?: () => number;
  /** Hủy chỉ mục sau thời gian không dùng (ms). Mặc định 60 000. */
  ttlMs?: number;
}

/**
 * Map<id, chữ đã fold>. Dựng lần đầu khi search() được gọi, bằng loader (store giải mã payload).
 * Khi đã dựng, store gọi upsert/remove để giữ đồng bộ; drop() giải phóng (khóa máy, chia sẻ màn hình, hết hạn).
 */
export class SearchIndex {
  private map: Map<string, string> | null = null;
  private lastUsed = 0;
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(private readonly loader: () => Iterable<[string, string]>, opts: SearchIndexOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.ttlMs = opts.ttlMs ?? 60_000;
  }

  get built(): boolean { return this.map !== null; }
  get size(): number { return this.map?.size ?? 0; }

  build(): void {
    const m = new Map<string, string>();
    for (const [id, text] of this.loader()) if (text) m.set(id, foldText(text));
    this.map = m;
    this.lastUsed = this.now();
  }

  /** Mọi token của truy vấn phải là chuỗi con của chữ item (không dấu). Trả id theo thứ tự bất kỳ. */
  search(query: string): string[] {
    const tokens = foldText(query).split(" ").filter(Boolean);
    if (!tokens.length) return [];
    if (!this.map) this.build();
    this.lastUsed = this.now();
    const out: string[] = [];
    for (const [id, text] of this.map!) if (tokens.every((t) => text.includes(t))) out.push(id);
    return out;
  }

  upsert(id: string, text: string): void {
    if (!this.map) return;
    if (text) this.map.set(id, foldText(text)); else this.map.delete(id);
  }

  remove(ids: Iterable<string>): void {
    if (!this.map) return;
    for (const id of ids) this.map.delete(id);
  }

  /** Gọi định kỳ (lịch idle): hủy chỉ mục khi không dùng quá ttl. */
  maybeExpire(): boolean {
    if (this.map && this.now() - this.lastUsed >= this.ttlMs) { this.map = null; return true; }
    return false;
  }

  drop(): void { this.map = null; }
}
