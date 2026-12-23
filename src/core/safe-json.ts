/**
 * Lõi thuần cho đọc JSON an toàn (M11, Prompt 15.4): KHÔNG import electron/node:fs; văn bản và kết quả đọc truyền vào.
 *  - `parseJsonText`: phân loại một văn bản JSON — ok / rỗng / cụt / sai cú pháp / sai hình dạng — chịu được BOM,
 *    byte NUL cuối file (NTFS để lại sau khi mất điện) và khoảng trắng.
 *  - `decideSource`: cho kết quả đọc file chính / file tạm / bản sao lưu → quyết định dùng bản nào, có phải "khôi phục"
 *    không, có nên cách ly file chính không.
 *  - `recoveryMessage`: câu thông báo (vi/en) cho người dùng; không bao giờ chứa nội dung file.
 *
 * Luật chọn nguồn (đã chốt, có test):
 *  1. File chính đọc được → dùng nó, không có gì để báo.
 *  2. File chính KHÔNG tồn tại → cài mới / người dùng chủ động xóa để đặt lại: bắt đầu rỗng, KHÔNG sống lại từ .bak.
 *  3. File chính tồn tại nhưng hỏng (rỗng/cụt/sai/sai hình dạng/quá lớn): ưu tiên file tạm hợp lệ (bản ghi dở dang mới nhất,
 *     đã đủ dữ liệu), rồi tới .bak hợp lệ; cách ly file chính, báo "đã khôi phục".
 *  4. File chính hỏng mà không còn bản nào dùng được → bắt đầu rỗng, cách ly file chính, báo "mất" (không im lặng).
 *  5. File chính không đọc được vì bị khóa/quyền (không phải hỏng) → có thể dùng bản sao lưu trong bộ nhớ nhưng KHÔNG cách ly,
 *     KHÔNG ghi đè file chính.
 */

/** `undecryptable`: tệp mang tiền tố mã hóa nghỉ (AIENC1:) nhưng không giải mã được (khác tài khoản Windows, khóa mất, hỏng, hoặc DPAPI không khả dụng). */
export type ParseFailKind = "empty" | "truncated" | "syntax" | "shape" | "too-large" | "unreadable" | "undecryptable";
export type AttemptState = "ok" | "missing" | ParseFailKind;

export type ParseResult<T> =
  | { ok: true; value: T; bom: boolean; nulTrimmed: boolean }
  | { ok: false; kind: "empty" | "truncated" | "syntax" | "shape"; detail?: string };

export const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** Văn bản (đã bỏ BOM, NUL cuối) có phải TIỀN TỐ của một JSON hợp lệ không: chuỗi chưa đóng hoặc ngoặc `{`/`[` chưa đóng. */
export function looksTruncated(text: string): boolean {
  let inStr = false, esc = false, depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === "\"") inStr = false;
      continue;
    }
    if (c === "\"") inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return inStr || depth > 0;
}

/**
 * Phân tích văn bản JSON. `shape` (tùy chọn) nhận giá trị đã parse và trả giá trị đã chuẩn hóa, hoặc `undefined`/ném lỗi nếu sai hình dạng.
 * Không bao giờ ném.
 */
export function parseJsonText<T = unknown>(raw: string, shape?: (v: unknown) => T | undefined): ParseResult<T> {
  const bom = raw.charCodeAt(0) === 0xfeff;
  let text = bom ? raw.slice(1) : raw;
  // NUL cuối file: NTFS có thể cấp đủ dung lượng nhưng chưa ghi nội dung. Cắt NUL cuối rồi xét tiếp.
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 0) end--;
  const nulTrimmed = end !== text.length;
  if (nulTrimmed) text = text.slice(0, end);
  if (text.trim() === "") return { ok: false, kind: "empty" };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, kind: /end of JSON input/i.test(msg) || looksTruncated(text) ? "truncated" : "syntax", detail: msg.slice(0, 160) };
  }
  if (!shape) return { ok: true, value: parsed as T, bom, nulTrimmed };
  try {
    const v = shape(parsed);
    return v === undefined ? { ok: false, kind: "shape" } : { ok: true, value: v, bom, nulTrimmed };
  } catch (e) { return { ok: false, kind: "shape", detail: (e instanceof Error ? e.message : String(e)).slice(0, 160) }; }
}

// ---- chọn nguồn ------------------------------------------------------------------------------------------------------

export type SourceName = "main" | "tmp" | "bak";
export interface Attempt<T = unknown> { state: AttemptState; value?: T }
export interface Attempts<T = unknown> { main: Attempt<T>; tmp?: Attempt<T>; bak?: Attempt<T> }

export interface Decision {
  use: SourceName | "none";
  /** Dữ liệu lấy từ tmp/bak thay cho file chính. */
  restored: boolean;
  /** Không có file nào (cài mới hoặc đã xóa để đặt lại). */
  fresh: boolean;
  /** File chính hỏng và không khôi phục được → bắt đầu rỗng. */
  lost: boolean;
  /** File chính tồn tại, hỏng thật (không phải bị khóa) → nên cách ly bản hỏng. */
  quarantineMain: boolean;
  /** Có thể ghi đè file chính bằng bản đã khôi phục (không nếu file chính chỉ bị khóa). */
  repairMain: boolean;
  /** Lý do file chính không dùng được (nếu có). */
  problem?: ParseFailKind;
}

const BAD: ReadonlySet<AttemptState> = new Set<AttemptState>(["empty", "truncated", "syntax", "shape", "too-large", "undecryptable"]);

export function decideSource(a: Attempts): Decision {
  const m = a.main.state;
  if (m === "ok") return { use: "main", restored: false, fresh: false, lost: false, quarantineMain: false, repairMain: false };
  if (m === "missing") return { use: "none", restored: false, fresh: true, lost: false, quarantineMain: false, repairMain: false };
  const problem = m as ParseFailKind;
  const hard = BAD.has(m); // hỏng thật; "unreadable" chỉ là không đọc được lúc này
  const pick: SourceName | undefined = a.tmp?.state === "ok" ? "tmp" : a.bak?.state === "ok" ? "bak" : undefined;
  if (pick) return { use: pick, restored: true, fresh: false, lost: false, quarantineMain: hard, repairMain: hard, problem };
  return { use: "none", restored: false, fresh: false, lost: hard, quarantineMain: hard, repairMain: false, problem };
}

// ---- thông báo -------------------------------------------------------------------------------------------------------

const PROBLEM_VI: Record<ParseFailKind, string> = { empty: "rỗng", truncated: "bị cắt cụt", syntax: "sai cú pháp", shape: "sai cấu trúc", "too-large": "quá lớn", unreadable: "đang bị khóa", undecryptable: "không giải mã được (khác tài khoản Windows?)" };
const PROBLEM_EN: Record<ParseFailKind, string> = { empty: "empty", truncated: "truncated", syntax: "malformed", shape: "unexpected structure", "too-large": "too large", unreadable: "locked", undecryptable: "undecryptable (different Windows account?)" };

export interface RecoveryLike { kind: "restored" | "lost"; label: string; from?: "tmp" | "bak"; problem: ParseFailKind }

/** Tên thân thiện của dữ liệu theo mã ổn định (`label` của sự kiện là mã, không phải câu đã dịch). Mã lạ → trả nguyên mã. */
const DATA_LABELS: Record<string, readonly [string, string]> = {
  settings: ["Cài đặt", "Settings"], chat: ["Cuộc trò chuyện", "Conversations"], sessions: ["Phiên agent", "Agent sessions"],
  focus: ["Thống kê tập trung", "Focus stats"], "focus-run": ["Hẹn giờ đang chạy", "Running timer"], clip: ["Lịch sử clipboard", "Clipboard history"],
  "perm-rules": ["Quy tắc quyền", "Permission rules"], remind: ["Nhắc việc", "Reminders"], tasks: ["Việc cần làm", "Tasks"], shelf: ["Kệ thả", "Shelf"],
  "calendar-tokens": ["Tài khoản lịch", "Calendar accounts"], "assistant-secrets": ["Khóa API của trợ lý", "Assistant API key"], schedule: ["Lịch hẹn của trợ lý", "Assistant schedule"],
  inbox: ["Hộp thư thông báo", "Notification inbox"], "remote-envs": ["Môi trường từ xa", "Remote environments"],
  calendars: ["Link lịch đã dán", "Calendar links"], "calendar-extras": ["Tùy chỉnh lịch", "Calendar preferences"], "calendar-dismissed": ["Nhắc lịch đã bỏ qua", "Dismissed reminders"], "calendar-cache": ["Bản lưu tạm của lịch", "Calendar cache"],
};
export const dataLabel = (id: string, vi: boolean): string => DATA_LABELS[id]?.[vi ? 0 : 1] ?? id;

/** Dữ liệu tạm, tự dựng lại từ hook/hoạt động kế tiếp (phiên agent đang chạy): mất không đáng làm người dùng hoảng. */
const REBUILDABLE: ReadonlySet<string> = new Set(["sessions"]);
export const isRebuildable = (id: string): boolean => REBUILDABLE.has(id);
/** Bản lưu tạm tải lại được từ máy chủ: hỏng cũng không có gì để người dùng làm, không bật thông báo (trang Sức khỏe vẫn ghi). */
export const isCacheOnly = (id: string): boolean => id === "calendar-cache";
/** Mất dữ liệu vì khóa mã hóa đổi (không phải tệp hỏng): thường do thư mục dữ liệu của app (userData/`Local State`) bị tạo lại hoặc đổi tài khoản Windows. */
export const isKeyChangeLoss = (ev: RecoveryLike): boolean => ev.kind === "lost" && ev.problem === "undecryptable";

/** Câu cho nhóm dữ liệu không mở được vì khóa đổi: nêu nguyên nhân + nói rõ tệp cũ được giữ lại (không dùng chữ "hỏng"). `names` đã là tên thân thiện. */
export function keyChangeMessage(names: readonly string[], vi: boolean): string {
  const list = names.join(", ");
  return vi ? `${list}: không mở được dữ liệu cũ vì khóa mã hóa của Windows/ứng dụng đã đổi (thường do thư mục dữ liệu của app bị tạo lại hoặc đổi tài khoản Windows). Đã bắt đầu lại từ trống; tệp cũ được giữ lại.`
    : `${list}: the old data could not be opened because the Windows/app encryption key changed (usually the app data folder was recreated or the Windows account changed). Started empty; the old file was kept.`;
}

/** Câu cho người dùng. `label` là tên dữ liệu thân thiện (không phải đường dẫn) — không chứa nội dung file. */
export function recoveryMessage(ev: RecoveryLike, vi: boolean): string {
  const label = dataLabel(ev.label, vi);
  if (isKeyChangeLoss(ev)) {
    const base = keyChangeMessage([label], vi);
    return isRebuildable(ev.label) ? base + (vi ? " Dữ liệu này tự dựng lại khi agent chạy." : " This data rebuilds itself as agents run.") : base;
  }
  const why = (vi ? PROBLEM_VI : PROBLEM_EN)[ev.problem];
  if (ev.kind === "restored") {
    const src = ev.from === "tmp" ? (vi ? "bản ghi dở dang gần nhất" : "the latest pending write") : (vi ? "bản sao lưu" : "the backup copy");
    return vi ? `${label}: tệp ${why}, đã khôi phục từ ${src}.` : `${label}: the file was ${why}; restored from ${src}.`;
  }
  return vi ? `${label}: tệp ${why} và không có bản sao lưu dùng được; bắt đầu lại từ trống (bản hỏng được giữ lại để cứu dữ liệu).`
    : `${label}: the file was ${why} and no usable backup exists; starting empty (the damaged file was kept for rescue).`;
}
