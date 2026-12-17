/**
 * Định dạng ghi chú Markdown (M8, 12.3). Thuần: không fs, không electron.
 *
 * File ghi chú = front matter YAML đơn giản + thân Markdown, đọc được bằng Obsidian và các ứng dụng khác:
 *   ---
 *   created: 2026-12-17T10:20:30.000Z
 *   tags: [cong-viec, code]
 *   app: Code
 *   voice: true
 *   ---
 *   Thân ghi chú… #thẻ-trong-thân
 *
 * Nguyên tắc "bền với nội dung lạ":
 *  - Ghi chú người dùng tự viết KHÔNG có front matter: giữ nguyên từng byte của thân; tiêu đề lấy từ dòng đầu.
 *  - Khối mở đầu bằng "---" mà không giống YAML (vd. "---\nxin chào\n---") KHÔNG bị coi là front matter.
 *  - Khóa lạ trong front matter được giữ nguyên (cả dòng nối tiếp) khi đọc rồi ghi lại.
 */

export const NOTE_TAG_MAX = 20;
export const NOTE_TAG_MAX_CHARS = 40;
export const NOTE_TITLE_MAX = 80;
const FM_MAX_LINES = 200;

export interface NoteFields {
  /** ms epoch; undefined nếu file không ghi (dùng thời gian file thay thế ở nơi gọi). */
  created?: number;
  tags: string[];
  /** Tên ứng dụng đang dùng lúc ghi (chỉ tên, không tiêu đề cửa sổ). */
  app?: string;
  voice?: boolean;
}
export interface ParsedNote {
  fields: NoteFields;
  body: string;
  hasFrontMatter: boolean;
  /** Dòng của các khóa không nhận ra (nguyên văn), để ghi lại không mất. */
  extra: string[];
}

const BOM = "\ufeff";

// ───────────────────────── Thẻ ─────────────────────────

/** Chuẩn hóa một thẻ: bỏ "#", chữ thường, chỉ giữ chữ/số/_/-/"/"; "" nếu không hợp lệ (rỗng, toàn số, quá dài). */
export function normalizeTag(raw: string): string {
  let t = raw.trim().replace(/^#+/, "").normalize("NFC").toLowerCase();
  t = t.replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_\-/]/gu, "").replace(/^[-/]+|[-/]+$/g, "");
  if (!t || /^\d+$/.test(t) || Array.from(t).length > NOTE_TAG_MAX_CHARS) return "";
  return t;
}

/** Gộp nhiều danh sách thẻ: chuẩn hóa, bỏ trùng, giữ thứ tự, tối đa NOTE_TAG_MAX. */
export function mergeTags(...lists: Array<readonly string[] | undefined>): string[] {
  const out: string[] = [];
  for (const l of lists) for (const raw of l ?? []) {
    const t = normalizeTag(raw);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= NOTE_TAG_MAX) return out;
  }
  return out;
}

/** Bỏ khối code (``` hoặc ~~~) và code trong dấu `…` để không đọc "#" trong code là thẻ. */
function withoutCode(body: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) { const ch = f[1]![0]!; if (fence === null) fence = ch; else if (fence === ch) fence = null; out.push(""); continue; }
    out.push(fence !== null ? "" : line.replace(/`[^`]*`/g, " "));
  }
  return out.join("\n");
}

const TAG_RE = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;
/** Thẻ `#tag` trong thân. Không tính: tiêu đề "# Tiêu đề" (có dấu cách), "#123", "#" trong code, trong URL/liên kết. */
export function extractTags(body: string): string[] {
  const raw: string[] = [];
  for (const m of withoutCode(body).matchAll(TAG_RE)) raw.push(m[1]!);
  return mergeTags(raw);
}

/** Dòng chỉ gồm thẻ (vd "#a #b")? Dùng khi xuất "không thẻ" và khi chọn tiêu đề. */
export function isTagOnlyLine(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && t.split(/\s+/).every((w) => /^#[\p{L}\p{N}_/-]+$/u.test(w) && normalizeTag(w) !== "");
}

// ───────────────────────── Tên ứng dụng ─────────────────────────

/** Tên hiển thị của ứng dụng: bỏ ".exe", ký tự điều khiển, ≤ 60 ký tự. */
export function cleanAppName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/\.exe$/i, "").trim();
  return Array.from(s).slice(0, 60).join("");
}
/** Thẻ tự động từ tên ứng dụng ("Code.exe" → "code"); "" nếu không tạo được thẻ hợp lệ. */
export function appTag(app: string): string { return normalizeTag(cleanAppName(app)); }

// ───────────────────────── Tiêu đề ─────────────────────────

/** Tiêu đề từ dòng có chữ đầu tiên: bỏ "#", "-", ">", "**", dòng rào code và dòng chỉ có thẻ. */
export function titleOf(body: string, fallback = "Ghi chú"): string {
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || /^(`{3,}|~{3,})/.test(t) || /^[-*_=]{3,}$/.test(t) || isTagOnlyLine(t)) continue;
    const s = t.replace(/^(?:#{1,6}\s+|>+\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "").replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
    if (!s) continue;
    const cps = Array.from(s);
    return cps.length > NOTE_TITLE_MAX ? cps.slice(0, NOTE_TITLE_MAX - 1).join("").trimEnd() + "…" : s;
  }
  return fallback;
}

// ───────────────────────── YAML đơn giản ─────────────────────────

function unquote(v: string): string {
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) { try { return String(JSON.parse(s)); } catch { return s.slice(1, -1); } }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s.replace(/\s+#.*$/, "").trim();
}
const YAML_KEYWORD = /^(true|false|null|yes|no|on|off|~|-?\d[\d_.:eE+-]*)$/i;
function yamlScalar(v: string): string {
  if (v !== "" && /^[\p{L}\p{N}_][\p{L}\p{N}_ .\-()+]*$/u.test(v) && !/\s$/.test(v) && !YAML_KEYWORD.test(v)) return v;
  return JSON.stringify(v);
}

const KEY_LINE = /^([A-Za-z_][\w-]*)\s*:(?:\s+(.*)|\s*)$/;

/** Dòng có thể nằm trong front matter YAML đơn giản (khóa, danh sách, dòng thụt, chú thích, dòng trống). */
function looksYaml(line: string): boolean {
  return line.trim() === "" || KEY_LINE.test(line) || /^\s+\S/.test(line) || /^-\s/.test(line) || /^#/.test(line);
}

interface FmSplit { lines: string[]; bodyStart: number }
/** Tìm khối front matter ở đầu văn bản (đã bỏ BOM). null nếu không có hoặc không giống YAML. */
function splitFrontMatter(text: string): FmSplit | null {
  const m = /^---[ \t]*\r?\n/.exec(text);
  if (!m) return null;
  const lines: string[] = [];
  let pos = m[0].length;
  for (let n = 0; n < FM_MAX_LINES; n++) {
    if (pos >= text.length) return null;
    const nl = text.indexOf("\n", pos);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(pos, end).replace(/\r$/, "");
    const next = nl < 0 ? text.length : nl + 1;
    if (/^(---|\.\.\.)[ \t]*$/.test(line)) {
      if (lines.every((l) => l.trim() === "")) return null; // "---\n---": đường kẻ ngang, không phải front matter
      return { lines, bodyStart: next };
    }
    if (!looksYaml(line)) return null;
    lines.push(line);
    pos = next;
  }
  return null;
}

function parseFlowList(v: string): string[] {
  const s = v.trim();
  const inner = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s;
  return inner.split(/[,\s]+/).map((x) => unquote(x)).filter(Boolean);
}

/** Đọc văn bản file ghi chú. Không bao giờ ném lỗi; không có front matter thì thân = nguyên văn bản (trừ BOM). */
export function parseNote(input: string): ParsedNote {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const fm = splitFrontMatter(text);
  if (!fm) return { fields: { tags: [] }, body: text, hasFrontMatter: false, extra: [] };

  const fields: NoteFields = { tags: [] };
  const extra: string[] = [];
  const lines = fm.lines;
  let created: number | undefined;
  let date: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const km = KEY_LINE.exec(line);
    if (!km) { if (line.trim() !== "") extra.push(line); continue; }
    const key = km[1]!.toLowerCase();
    const val = km[2] ?? "";
    // Gom các dòng nối tiếp (thụt vào hoặc "- ") thuộc khóa này.
    const cont: string[] = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]!) || /^-\s/.test(lines[i + 1]!))) cont.push(lines[++i]!);
    if (key === "tags") {
      const items = val.trim() ? parseFlowList(val) : cont.map((c) => unquote(c.replace(/^\s*-\s*/, "")));
      fields.tags = mergeTags(fields.tags, items);
    } else if (key === "created" || key === "date") {
      const t = Date.parse(unquote(val));
      if (Number.isFinite(t)) { if (key === "created") created = t; else date = t; }
      if (key === "date") extra.push(line, ...cont);
    } else if (key === "app") {
      const a = cleanAppName(unquote(val));
      if (a) fields.app = a;
    } else if (key === "voice") {
      const b = unquote(val).toLowerCase();
      if (b === "true" || b === "yes") fields.voice = true;
    } else {
      extra.push(line, ...cont);
    }
  }
  const c = created ?? date;
  if (c !== undefined) fields.created = c;
  return { fields, body: text.slice(fm.bodyStart), hasFrontMatter: true, extra };
}

/** Ghi ra văn bản file. Luôn có front matter. Thân được giữ nguyên, thêm "\n" cuối nếu thiếu. */
export function serializeNote(n: { fields: NoteFields; body: string; extra?: readonly string[] }): string {
  const f = n.fields;
  const head: string[] = ["---"];
  if (f.created !== undefined && Number.isFinite(f.created)) head.push(`created: ${new Date(f.created).toISOString()}`);
  const tags = mergeTags(f.tags);
  if (tags.length) head.push(`tags: [${tags.join(", ")}]`);
  const app = f.app ? cleanAppName(f.app) : "";
  if (app) head.push(`app: ${yamlScalar(app)}`);
  if (f.voice) head.push("voice: true");
  for (const e of n.extra ?? []) head.push(e);
  head.push("---");
  const body = n.body.startsWith(BOM) ? n.body.slice(1) : n.body;
  return head.join("\n") + "\n" + (body.endsWith("\n") || body === "" ? body : body + "\n");
}

/**
 * Dựng văn bản file cho một ghi chú mới từ chữ người dùng gõ. Chữ đã có front matter (dán từ nơi khác) được gộp: giữ khóa lạ,
 * giữ `created` nếu hợp lệ. Thẻ = thẻ trong thân + thẻ truyền vào (vd thẻ ứng dụng).
 */
export function buildNote(text: string, o: { now: number; tags?: readonly string[]; app?: string; voice?: boolean }): { text: string; fields: NoteFields; title: string; body: string } {
  const p = parseNote(text);
  const body = p.body;
  const fields: NoteFields = {
    created: p.fields.created ?? o.now,
    tags: mergeTags(p.fields.tags, o.tags, extractTags(body)),
  };
  const app = o.app ? cleanAppName(o.app) : p.fields.app;
  if (app) fields.app = app;
  if (o.voice || p.fields.voice) fields.voice = true;
  return { text: serializeNote({ fields, body, extra: p.extra }), fields, title: titleOf(body), body };
}

/** Bản "không thẻ" để xuất: bỏ `tags` và `app` trong front matter và các dòng chỉ gồm thẻ; phần còn lại giữ nguyên. File không có front matter: chỉ bỏ dòng chỉ gồm thẻ. */
export function stripTags(text: string): string {
  const p = parseNote(text);
  const lines = p.body.split(/\r?\n/);
  const kept = lines.filter((l) => !isTagOnlyLine(l));
  const body = kept.length === lines.length ? p.body : kept.join("\n");
  if (!p.hasFrontMatter) return kept.length === lines.length ? text : body;
  return serializeNote({ fields: { created: p.fields.created, tags: [], voice: p.fields.voice }, body, extra: p.extra });
}
