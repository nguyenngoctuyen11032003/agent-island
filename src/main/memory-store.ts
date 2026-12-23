import { randomUUID } from "node:crypto";
import { cleanMemoryText, MEMORY_MAX_ITEMS, sanitizeMemoryItems, type MemoryItem } from "../core/memory";
import { sanitizeForModel } from "../core/prompt-guard";
import { readJsonSafe, writeJsonAtomic, type FileCodec } from "./safe-fs";
import { dataCodec } from "./secure/data-codec";

export type MemoryResult = { ok: true; item: MemoryItem } | { ok: false; message: string };

/**
 * Kho "ghi nhớ" của trợ lý: tệp JSON MÃ HÓA NGHỈ (cùng dataCodec với lịch sử trò chuyện). Chỉ main ghi; renderer chỉ gọi qua IPC.
 * Không có tự ghi: add() chỉ được gọi từ thẻ xác nhận "hãy nhớ …" hoặc từ Cài đặt. Từ chối nội dung có vẻ là bí mật (mật khẩu/khóa/số thẻ).
 */
export class MemoryStore {
  private items: MemoryItem[] = [];
  private loaded = false;
  constructor(private file: string | null = null, private codec: FileCodec = dataCodec, deferLoad = false) { if (!deferLoad) this.load(); else this.loaded = !file; }

  load(): void {
    if (this.file) {
      const r = readJsonSafe<MemoryItem[]>(this.file, { label: "memory", codec: this.codec, shape: (v) => (Array.isArray(v) ? (v as MemoryItem[]) : undefined) });
      this.items = sanitizeMemoryItems(r.value);
    }
    this.loaded = true;
  }

  private save(): boolean {
    if (!this.file || !this.loaded) return !this.file;
    try { writeJsonAtomic(this.file, this.items, { codec: this.codec }); return true; } catch { return false; /* đĩa lỗi: giữ trong bộ nhớ */ }
  }

  /** Gộp mục cứu được từ tệp từng không mở được khóa (secure/rescue.ts): chỉ thêm mục chưa có. undefined = chưa ghi được hoặc hết chỗ (giữ tệp gốc). */
  mergeRecovered(raw: unknown): number | undefined {
    if (!this.loaded) return undefined;
    const add = sanitizeMemoryItems(raw).filter((m) => !this.items.some((x) => x.id === m.id || x.text.toLowerCase() === m.text.toLowerCase()));
    if (this.items.length + add.length > MEMORY_MAX_ITEMS) return undefined;
    this.items.push(...add);
    return add.length === 0 || this.save() ? add.length : undefined;
  }

  list(): MemoryItem[] { return this.items.map((m) => ({ ...m })); }
  get size(): number { return this.items.length; }

  private check(raw: unknown): { text: string } | { message: string } {
    const text = cleanMemoryText(raw);
    if (!text) return { message: "Nội dung ghi nhớ đang trống." };
    if (sanitizeForModel(text).redactions.length) return { message: "Nội dung có vẻ chứa mật khẩu/khóa/số thẻ; không lưu vào ghi nhớ." };
    return { text };
  }

  add(raw: unknown, now = Date.now()): MemoryResult {
    const c = this.check(raw);
    if ("message" in c) return { ok: false, message: c.message };
    const dup = this.items.find((m) => m.text.toLowerCase() === c.text.toLowerCase());
    if (dup) return { ok: true, item: { ...dup } };
    if (this.items.length >= MEMORY_MAX_ITEMS) return { ok: false, message: `Đã đủ ${MEMORY_MAX_ITEMS} mục ghi nhớ; hãy xóa bớt trong Cài đặt › Trợ lý.` };
    const item: MemoryItem = { id: randomUUID(), text: c.text, ts: now };
    this.items.push(item);
    this.save();
    return { ok: true, item: { ...item } };
  }

  update(id: unknown, raw: unknown): MemoryResult {
    const m = this.items.find((x) => x.id === id);
    if (!m) return { ok: false, message: "Không tìm thấy mục này." };
    const c = this.check(raw);
    if ("message" in c) return { ok: false, message: c.message };
    m.text = c.text;
    this.save();
    return { ok: true, item: { ...m } };
  }

  remove(id: unknown): boolean {
    const n = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length !== n) this.save();
    return this.items.length !== n;
  }

  clear(): void { this.items = []; this.save(); }
  flush(): void { this.save(); }
}
