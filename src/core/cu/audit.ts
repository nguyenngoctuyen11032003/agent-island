/**
 * Nhật ký kiểm toán: một dòng JSON mỗi bản ghi (JSONL), vòng giới hạn. THUẦN (không fs). Bản ghi KHÔNG bao giờ chứa chữ đã gõ nếu
 * hành động nhạy cảm (chỉ độ dài); mọi chuỗi được làm sạch (ký tự điều khiển/bidi) và che bí mật (redact).
 */
import { redact } from "../redact";
import type { CuAuditRecord } from "./types";
import { sanitizeLine } from "./untrusted";

export const AUDIT_MAX_LINES = 2000;
export const AUDIT_MAX_BYTES = 1_000_000;
const DECISIONS: readonly CuAuditRecord["decision"][] = ["auto", "approved", "denied", "approval-timeout", "blocked", "error", "rate-limited", "invalid", "paused", "session"];
const RISKS = ["low", "medium", "high", "blocked"] as const;

/** Làm sạch + che bí mật một bản ghi trước khi ghi. */
export function cleanRecord(r: CuAuditRecord): CuAuditRecord {
  const out: CuAuditRecord = { ...r, summary: sanitizeLine(redact(r.summary), 240) };
  if (r.code !== undefined) out.code = sanitizeLine(r.code, 40);
  return out;
}

export function formatLine(r: CuAuditRecord): string {
  return JSON.stringify(cleanRecord(r));
}

/** Đọc một dòng; không đúng dạng → null (nhật ký hỏng một dòng không làm hỏng cả file). */
export function parseLine(line: string): CuAuditRecord | null {
  if (!line || line.length > 4000) return null;
  let v: unknown;
  try { v = JSON.parse(line); } catch { return null; }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.ts !== "number" || typeof o.sid !== "string" || typeof o.seq !== "number" || typeof o.type !== "string" || typeof o.summary !== "string") return null;
  if (!RISKS.includes(o.risk as never) || !DECISIONS.includes(o.decision as never) || typeof o.ok !== "boolean") return null;
  const rec: CuAuditRecord = {
    ts: o.ts, sid: sanitizeLine(o.sid, 16), seq: o.seq, type: o.type as CuAuditRecord["type"], risk: o.risk as CuAuditRecord["risk"], decision: o.decision as CuAuditRecord["decision"],
    ok: o.ok, summary: sanitizeLine(o.summary, 240), sensitive: o.sensitive === true,
  };
  if (typeof o.textLength === "number" && Number.isFinite(o.textLength)) rec.textLength = o.textLength;
  if (typeof o.code === "string") rec.code = sanitizeLine(o.code, 40);
  return rec;
}

export function parseLines(text: string): CuAuditRecord[] {
  const out: CuAuditRecord[] = [];
  for (const l of text.split("\n")) { const r = parseLine(l.trim()); if (r) out.push(r); }
  return out;
}

/** Số byte UTF-8 (không dùng Buffer: lõi này còn được renderer nạp). */
const utf8Len = (s: string): number => { let n = 0; for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; } return n; };

/** Giữ phần mới nhất trong giới hạn dòng/byte (xoá phần cũ). */
export function trimLines(lines: readonly string[], maxLines = AUDIT_MAX_LINES, maxBytes = AUDIT_MAX_BYTES): string[] {
  let out = lines.length > maxLines ? lines.slice(lines.length - maxLines) : [...lines];
  let bytes = out.reduce((n, l) => n + utf8Len(l) + 1, 0);
  let drop = 0;
  while (bytes > maxBytes && drop < out.length - 1) { bytes -= utf8Len(out[drop]!) + 1; drop++; }
  if (drop) out = out.slice(drop);
  return out;
}
