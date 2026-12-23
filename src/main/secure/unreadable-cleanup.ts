/**
 * Dọn tệp `*.unreadable-<ts>` (dữ liệu/khóa mã hóa bằng khóa cũ mà khóa Windows hiện tại không mở được). Chúng KHÔNG bị xóa lúc phát sinh (để cứu được
 * khi khóa cũ quay lại), nhưng mỗi lần thư mục userData của Electron bị tạo lại (khóa `os_crypt` trong `Local State` đổi) lại thêm một lô và không bao giờ
 * mất đi → phình mãi. Luật: mỗi "họ" tệp (tên bỏ hậu tố `.unreadable-<ts>`: `conversations.json`, `sessions.json`, `vault.key`, `vault.key.bak`, …) giữ
 * 3 bản MỚI NHẤT; bản cũ hơn chỉ bị xóa khi cũng đã quá 7 ngày. KHÔNG BAO GIỜ xóa hội thoại, ghi nhớ và khóa: `rescue.ts` còn có thể cứu chúng. Không đệ quy, không đụng tệp khác. Không import electron. Không bao giờ ném.
 */
import * as nodeFs from "node:fs";
import { join } from "node:path";

export const UNREADABLE_KEEP = 3;
export const UNREADABLE_MIN_AGE_MS = 7 * 86_400_000;
/** Dữ liệu không dựng lại được + khóa để mở nó: giữ vô thời hạn. */
const KEEP_FOREVER = /^(?:conversations\.json|assistant-memory\.json|vault\.key)(?:\.bak)?$/;
const RE = /^(.+)\.unreadable-(\d{10,})$/;

export interface PruneFsOps {
  readdirSync(dir: string): string[];
  statSync(p: string): { isFile(): boolean };
  unlinkSync(p: string): void;
}
export interface PruneOptions { keep?: number; minAgeMs?: number; now?: () => number; fs?: PruneFsOps }

export function pruneUnreadable(dir: string, o: PruneOptions = {}): { removed: string[] } {
  const removed: string[] = [];
  const ops: PruneFsOps = o.fs ?? nodeFs;
  const keep = Math.max(0, Math.floor(o.keep ?? UNREADABLE_KEEP));
  const minAge = Math.max(0, o.minAgeMs ?? UNREADABLE_MIN_AGE_MS);
  const now = (o.now ?? Date.now)();
  try {
    const families = new Map<string, Array<{ name: string; ts: number }>>();
    for (const name of ops.readdirSync(dir)) {
      const m = RE.exec(name);
      if (!m || KEEP_FOREVER.test(m[1]!)) continue;
      const ts = Number(m[2]);
      if (!Number.isFinite(ts)) continue;
      try { if (!ops.statSync(join(dir, name)).isFile()) continue; } catch { continue; }
      const list = families.get(m[1]!) ?? [];
      list.push({ name, ts });
      families.set(m[1]!, list);
    }
    for (const list of families.values()) {
      list.sort((a, b) => b.ts - a.ts);
      for (const f of list.slice(keep)) {
        if (now - f.ts <= minAge) continue; // còn mới (hoặc mốc ở tương lai): giữ
        try { ops.unlinkSync(join(dir, f.name)); removed.push(f.name); } catch { /* không xóa được: để lần sau */ }
      }
    }
  } catch { /* thư mục không đọc được: bỏ qua */ }
  return { removed };
}
