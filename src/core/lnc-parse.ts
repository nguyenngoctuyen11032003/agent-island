/**
 * Launcher (M8, 12.1): phân tích tiền tố của câu gõ. Thuần: không import electron/node.
 *
 *   `>` lệnh island · `=` tính toán · `t ` thêm việc · `n ` ghi chú · `m ` soạn thư nháp · `c ` tạo sự kiện lịch.
 *
 * Tiền tố chữ cái chỉ có hiệu lực khi là MỘT chữ thường đứng đầu và theo sau ngay là khoảng trắng ("t mua sữa").
 * "tm", "note", "calc", "c" (một mình) hay "T" viết hoa vẫn là tìm kiếm thông thường.
 */
import type { LauncherMode } from "./m8-types";

export interface ParsedQuery {
  mode: LauncherMode;
  /** Câu gõ nguyên bản đã bỏ khoảng trắng đầu. */
  raw: string;
  /** Phần thân sau tiền tố (đã cắt khoảng trắng hai đầu); với mode "search" là cả câu. */
  text: string;
  /** Tiền tố đã nhận ra, rỗng với tìm kiếm thông thường. */
  prefix: "" | ">" | "=" | "t" | "n" | "m" | "c";
}

const LETTER_MODE = { t: "task", n: "note", m: "mail", c: "event" } as const;

export function parseQuery(input: string): ParsedQuery {
  const raw = input.replace(/^\s+/, "");
  if (raw.startsWith(">")) return { mode: "command", raw, text: raw.slice(1).trim(), prefix: ">" };
  if (raw.startsWith("=")) return { mode: "calc", raw, text: raw.slice(1).trim(), prefix: "=" };
  const m = /^([tnmc])\s+([\s\S]*)$/.exec(raw);
  if (m) {
    const p = m[1] as keyof typeof LETTER_MODE;
    return { mode: LETTER_MODE[p], raw, text: m[2]!.trim(), prefix: p };
  }
  return { mode: "search", raw, text: raw.trim(), prefix: "" };
}

/* ───────────────────────────── Thư nháp (m) ───────────────────────────── */

export interface MailDraftFields { to: string; subject: string; body: string }

const EMAIL = /^[^\s@,;|]+@[^\s@,;|]+\.[^\s@,;|]+$/;

/**
 * "m an@x.com | Họp thứ hai | Mai 9h nhé" → to | subject | body (ngăn bằng `|`).
 * "m an@x.com mai 9h họp nhé" → to + body (không tiêu đề). "m họp nhóm" → chỉ nội dung (người nhận để trống: chọn sau).
 * Không bao giờ gửi: chỉ đọc trường.
 */
export function parseMailDraft(text: string): MailDraftFields {
  const t = text.trim();
  if (t.includes("|")) {
    const [a = "", b = "", ...rest] = t.split("|").map((x) => x.trim());
    return { to: a, subject: b, body: rest.join(" | ").trim() };
  }
  const first = /^(\S+)\s*([\s\S]*)$/.exec(t);
  if (first && EMAIL.test(first[1]!)) return { to: first[1]!, subject: "", body: first[2]!.trim() };
  return { to: "", subject: "", body: t };
}

/* ───────────────────────────── Sự kiện (c): xem lnc-event.ts ───────────────────────────── */

export { eventFieldsToRecord, parseEventDraft, type EventDraftFields, type EventParseOptions } from "./lnc-event";

export const mailFieldsToRecord = (f: MailDraftFields): Record<string, string> => ({ to: f.to, subject: f.subject, body: f.body });
