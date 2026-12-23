import { readFileSync, rmSync } from "node:fs";
import type { ClipItem } from "../../core/m8-types";
import { decideSource, type Attempt, type AttemptState } from "../../core/safe-json";
import { emitRecovery, writeAtomic } from "../safe-fs";
import type { SecretBox } from "./types";

/** fs tối thiểu cho kho lưu (truyền vào để test bằng bộ nhớ). */
export interface ClipFs {
  /** null nếu chưa có file. */
  read(path: string): Buffer | null;
  /**
   * Ghi nguyên tử: ghi file tạm rồi đổi tên (bản thật còn xoay `<path>.bak`). `existingOk`: file hiện tại còn dùng được không
   * (giải mã thử) — chỉ khi đạt mới được chép thành .bak, để bản hỏng không đè bản sao lưu tốt.
   */
  writeAtomic(path: string, data: Buffer, opts?: { existingOk?: (current: Buffer) => boolean }): void;
  remove(path: string): void;
}

export const nodeClipFs: ClipFs = {
  read(p) {
    try { return readFileSync(p); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  },
  writeAtomic(p, data, opts) {
    writeAtomic(p, data, {
      mode: 0o600,
      existingCheck: opts?.existingOk ? (f) => { try { return opts.existingOk!(readFileSync(f)); } catch { return false; } } : "nonempty",
      backup: { minIntervalMs: 60_000 },
    });
  },
  remove(p) { rmSync(p, { force: true }); rmSync(`${p}.bak`, { force: true }); rmSync(`${p}.tmp`, { force: true }); },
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
 * Chỉ có mục CHỮ: ảnh không bao giờ tới đây (controller lọc trước khi lưu).
 * File hỏng/không giải mã được → bỏ qua, bắt đầu rỗng. Không ghi nội dung ra log (chỉ trả kết quả đúng/sai).
 */
export function createClipPersist(o: { file: string; box?: SecretBox; fs: ClipFs }) {
  const canEncrypt = (): boolean => { try { return !!o.box && o.box.available(); } catch { return false; } };
  /** Giải mã + kiểm hình dạng một file lịch sử → trạng thái cho `decideSource`. */
  const attempt = (path: string): Attempt<ClipItem[]> => {
    let buf: Buffer | null;
    try { buf = o.fs.read(path); } catch { return { state: "unreadable" }; }
    if (!buf) return { state: "missing" };
    if (buf.length === 0) return { state: "empty" };
    let json: unknown;
    try { json = JSON.parse(o.box!.decrypt(buf)); } catch { return { state: "syntax" as AttemptState }; }
    const j = json as { v?: unknown; items?: unknown } | null;
    if (!j || typeof j !== "object" || j.v !== VERSION || !Array.isArray(j.items)) return { state: "shape" };
    return { state: "ok", value: validItems(json) };
  };
  /** Còn giải mã + đúng hình dạng không (cho phép xoay .bak). */
  const decodable = (b: Buffer): boolean => { try { const j = JSON.parse(o.box!.decrypt(b)) as { v?: unknown; items?: unknown } | null; return !!j && j.v === VERSION && Array.isArray(j.items); } catch { return false; } };

  let checked = false;

  return {
    canEncrypt,
    load(): ClipItem[] {
      if (!canEncrypt()) return [];
      try {
        const main = attempt(o.file);
        if (main.state === "ok") return main.value!;
        if (main.state === "missing") return [];
        // Hỏng/không giải mã được: thử bản sao lưu. Không cách ly/ghi đè file chính ở đây (không giải mã được có thể do khóa tạm thời
        // chưa sẵn sàng); lần lưu sau chỉ xoay .bak khi file chính còn giải mã được nên .bak tốt không bị đè.
        const bak = attempt(`${o.file}.bak`);
        const d = decideSource({ main, bak });
        const now = Date.now();
        if (d.restored) {
          emitRecovery({ at: now, file: o.file, label: "clip", kind: "restored", from: "bak", problem: d.problem ?? "syntax" });
          return bak.value ?? [];
        }
        if (d.lost) emitRecovery({ at: now, file: o.file, label: "clip", kind: "lost", problem: d.problem ?? "syntax" });
        return [];
      } catch { return []; }
    },
    /** true nếu đã ghi. Không mã hóa được/lỗi ghi → false (không để lại bản rõ). */
    save(items: readonly ClipItem[]): boolean {
      if (!canEncrypt()) return false;
      try {
        // Tệp hiện có không mở được bằng khóa này (có thể mở được ở hồ sơ khác): chép sang tên riêng trước khi đè, không bao giờ làm mất.
        const cur = checked ? null : o.fs.read(o.file);
        if (cur && cur.length > 0 && !decodable(cur)) o.fs.writeAtomic(`${o.file}.unreadable-${Date.now()}`, cur);
        checked = true;
        o.fs.writeAtomic(o.file, o.box!.encrypt(JSON.stringify({ v: VERSION, items })), { existingOk: decodable });
        return true;
      } catch { return false; }
    },
    remove(): void { try { o.fs.remove(o.file); } catch { /* bỏ qua */ } },
  };
}
export type ClipPersist = ReturnType<typeof createClipPersist>;
