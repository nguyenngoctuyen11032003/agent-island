import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ClipItem } from "../../core/m8-types";
import type { SecretBox } from "./types";

/** fs tối thiểu cho kho lưu (truyền vào để test bằng bộ nhớ). */
export interface ClipFs {
  /** null nếu chưa có file. */
  read(path: string): Buffer | null;
  /** Ghi nguyên tử: ghi file tạm rồi đổi tên. */
  writeAtomic(path: string, data: Buffer): void;
  remove(path: string): void;
}

export const nodeClipFs: ClipFs = {
  read(p) {
    try { return readFileSync(p); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  },
  writeAtomic(p, data) {
    mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, data, { mode: 0o600 });
      renameSync(tmp, p);
    } catch (e) {
      try { rmSync(tmp, { force: true }); } catch { /* bỏ qua */ }
      throw e;
    }
  },
  remove(p) { rmSync(p, { force: true }); },
};

const VERSION = 1;
const MAX_ITEMS = 500;
const MAX_TEXT = 20_000;

function validItems(raw: unknown): ClipItem[] {
  const o = raw as { v?: unknown; items?: unknown } | null;
  if (!o || typeof o !== "object" || o.v !== VERSION || !Array.isArray(o.items)) return [];
  const out: ClipItem[] = [];
  const ids = new Set<number>();
  for (const r of o.items.slice(0, MAX_ITEMS)) {
    const i = r as Partial<ClipItem> | null;
    if (!i || typeof i !== "object") continue;
    if (typeof i.text !== "string" || i.text === "" || i.text.length > MAX_TEXT) continue;
    if (typeof i.id !== "number" || !Number.isInteger(i.id) || i.id <= 0 || ids.has(i.id)) continue;
    if (typeof i.ts !== "number" || !Number.isFinite(i.ts)) continue;
    ids.add(i.id);
    out.push({ id: i.id, text: i.text, ts: i.ts, pinned: i.pinned === true, ...(typeof i.app === "string" && i.app ? { app: i.app.slice(0, 80) } : {}) });
  }
  return out;
}

/**
 * Lưu lịch sử ra `clip.bin` ĐÃ MÃ HÓA bằng SecretBox. Không có mã hóa khả dụng → không bao giờ ghi nội dung ra đĩa.
 * File hỏng/không giải mã được → bỏ qua, bắt đầu rỗng. Không ghi nội dung ra log (chỉ trả kết quả đúng/sai).
 */
export function createClipPersist(o: { file: string; box?: SecretBox; fs: ClipFs }) {
  const canEncrypt = (): boolean => { try { return !!o.box && o.box.available(); } catch { return false; } };
  return {
    canEncrypt,
    load(): ClipItem[] {
      if (!canEncrypt()) return [];
      try {
        const buf = o.fs.read(o.file);
        if (!buf || buf.length === 0) return [];
        return validItems(JSON.parse(o.box!.decrypt(buf)));
      } catch { return []; }
    },
    /** true nếu đã ghi. Không mã hóa được/lỗi ghi → false (không để lại bản rõ). */
    save(items: readonly ClipItem[]): boolean {
      if (!canEncrypt()) return false;
      try {
        o.fs.writeAtomic(o.file, o.box!.encrypt(JSON.stringify({ v: VERSION, items })));
        return true;
      } catch { return false; }
    },
    remove(): void { try { o.fs.remove(o.file); } catch { /* bỏ qua */ } },
  };
}
export type ClipPersist = ReturnType<typeof createClipPersist>;
