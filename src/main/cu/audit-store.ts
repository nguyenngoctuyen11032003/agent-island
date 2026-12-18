/**
 * Kho nhật ký kiểm toán trên đĩa: ~/.agent-island/cu-audit.jsonl (mỗi dòng một bản ghi đã che bí mật; xem core/cu/audit.ts).
 * Vòng giới hạn: vượt ngưỡng thì ghi lại phần mới nhất (tệp tạm + đổi tên). Lỗi đĩa KHÔNG làm hỏng hành động đang chạy (chỉ bỏ ghi, ghi vào log).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AUDIT_MAX_BYTES, AUDIT_MAX_LINES, formatLine, parseLines, trimLines, type CuAuditRecord } from "../../core/cu";
import { DATA_DIR } from "../paths";

export const AUDIT_FILE = join(DATA_DIR, "cu-audit.jsonl");

export interface AuditStore {
  append(rec: CuAuditRecord): void;
  /** Mới nhất trước. */
  list(limit: number): CuAuditRecord[];
  clear(): void;
  file(): string;
}

export function createAuditStore(file: string = AUDIT_FILE, log: (m: string) => void = () => {}): AuditStore {
  let approxLines = -1;
  const count = (): number => {
    if (approxLines >= 0) return approxLines;
    try { approxLines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).length : 0; } catch { approxLines = 0; }
    return approxLines;
  };
  const compact = () => {
    try {
      const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
      const kept = trimLines(lines, AUDIT_MAX_LINES, AUDIT_MAX_BYTES);
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, kept.length ? kept.join("\n") + "\n" : "");
      renameSync(tmp, file);
      approxLines = kept.length;
    } catch (e) { log(`nhật ký cu: không thu gọn được (${(e as Error).message})`); }
  };
  return {
    file: () => file,
    append(rec) {
      try {
        mkdirSync(dirname(file), { recursive: true });
        appendFileSync(file, formatLine(rec) + "\n", { mode: 0o600 });
        approxLines = count() + 1;
        // Thu gọn khi vượt ngưỡng 10% (tránh ghi lại tệp mỗi dòng).
        if (approxLines > AUDIT_MAX_LINES * 1.1 || (approxLines % 100 === 0 && statSync(file).size > AUDIT_MAX_BYTES * 1.1)) compact();
      } catch (e) { log(`nhật ký cu: không ghi được (${(e as Error).message})`); }
    },
    list(limit) {
      try {
        if (!existsSync(file)) return [];
        const all = parseLines(readFileSync(file, "utf8"));
        return all.slice(-Math.max(1, Math.min(AUDIT_MAX_LINES, Math.floor(limit)))).reverse();
      } catch { return []; }
    },
    clear() {
      try { if (existsSync(file)) unlinkSync(file); } catch { try { writeFileSync(file, ""); } catch (e) { log(`nhật ký cu: không xóa được (${(e as Error).message})`); } }
      try { if (existsSync(`${file}.tmp`)) unlinkSync(`${file}.tmp`); } catch { /* không có */ }
      approxLines = 0;
    },
  };
}
