/**
 * Phân loại và an toàn đường dẫn cho "Dữ liệu trên máy bạn": kiểm kê, Xuất dữ liệu, Xóa toàn bộ dữ liệu (Prompt 14.5).
 * THUẦN: không electron, không fs (đường dẫn xử lý bằng chuỗi, không node:path để renderer cũng dùng được). Phần I/O nằm ở src/main/priv/**.
 *
 * Nguyên tắc an toàn:
 *  - DANH SÁCH CHO PHÉP khi xuất: chỉ tệp có luật `export !== "none"` mới có thể ra bản xuất; tệp lạ KHÔNG BAO GIỜ được xuất.
 *  - Bí mật (token, khóa, tệp mã hóa, băm token) luôn `secret: true` và `export: "none"`. Test khóa điều này (tests/priv/catalog.test.ts).
 *  - Xóa: chỉ trong thư mục dữ liệu của app; `isInside`/`hasDotDot` là phép kiểm văn bản, phần `realpath` do lớp I/O làm thêm.
 */
import { redact } from "./redact";
import type { PrivDataItem, PrivDataKind } from "./m10-types";

/** Hành động của một mục khi xóa: delete = sẽ xóa; keep = ở trong thư mục dữ liệu nhưng được GIỮ; elsewhere = nằm ngoài, không đụng. */
export type PrivAction = "delete" | "keep" | "elsewhere";
/** Mở rộng tương thích hợp đồng `PrivDataItem` (thêm trường tùy chọn, không đổi trường cũ). */
export interface PrivDataItemX extends PrivDataItem {
  action?: PrivAction;
  /** Có nằm trong bản xuất không (chỉ dùng cho kiểm kê). */
  exportable?: boolean;
  /** Mục là thư mục (gộp nhiều tệp). */
  dir?: boolean;
  /** Số tệp trong thư mục gộp. */
  files?: number;
  /** Khóa giải thích ngắn (i18n renderer): vì sao giữ / không xuất / ở nơi khác. */
  note?: string;
}

export type ExportMode = "json" | "ndjson" | "settings" | "none";
/** Lý do một tệp KHÔNG vào bản xuất. */
export type SkipReason = "secret" | "encrypted" | "cache" | "technical" | "unknown" | "too-large" | "unreadable" | "elsewhere";

export interface DataRule {
  id: string;
  /** So khớp TÊN tệp/thư mục cấp một trong thư mục dữ liệu. */
  match: RegExp;
  kind: PrivDataKind;
  secret: boolean;
  /** Thư mục: kiểm kê từng tệp bên trong (nếu không thì gộp một dòng). */
  expand?: boolean;
  export: ExportMode;
  /** Lý do không xuất (khi export = none). */
  skip?: SkipReason;
  /** Giữ lại khi xóa (script hook mà ~/.claude, ~/.codex đang trỏ tới). */
  keep?: boolean;
}

const R = (id: string, match: RegExp, kind: PrivDataKind, o: Partial<Omit<DataRule, "id" | "match" | "kind">> & { export: ExportMode }): DataRule => ({ id, match, kind, secret: false, ...o });

/**
 * Sổ danh mục tệp trong thư mục dữ liệu. Thứ tự quan trọng (luật đầu khớp thắng). Khi thêm tệp dữ liệu mới vào app, thêm luật ở đây;
 * tệp chưa có luật vẫn được kiểm kê, XÓA khi "Xóa toàn bộ", nhưng KHÔNG bao giờ xuất.
 */
export const DATA_RULES: readonly DataRule[] = [
  // Dấu "đang thay con trỏ chuột bằng bóng mờ": giữ lại khi xóa dữ liệu để lần mở sau còn biết mà trả con trỏ
  R("symbi-cursor", /^symbi-cursor\.on$/, "other", { export: "none", skip: "technical", keep: true }),
  // ── Bí mật: không xuất ──
  R("hook-token", /^token$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("assistant-secret", /^secrets\.json$/, "secrets", { secret: true, export: "none", skip: "encrypted" }),
  // Tệp còn sót của Live Activity đã gỡ: vẫn phân loại là bí mật để không bao giờ lọt vào bản xuất.
  R("la-secrets", /^la-secrets\.json$/, "secrets", { secret: true, export: "none", skip: "encrypted" }),
  R("la-plugins", /^la-plugins\.json$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("cli-token", /^island-cli\.json$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("calendar-accounts", /^calendar-accounts\.json$/, "calendar", { secret: true, export: "none", skip: "encrypted" }),
  R("calendar-accounts-cache", /^calendar-accounts-cache\.json$/, "calendar", { secret: true, export: "none", skip: "encrypted" }),
  R("calendar-ical-links", /^calendars\.json(?:\.bak|\.corrupt)?$/, "calendar", { secret: true, export: "none", skip: "encrypted" }),
  R("remote-envs", /^remote-envs\.json$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("paired-devices", /^paired-devices\.json$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("vault-key", /^vault\.key(?:\.bak)?(?:\.unreadable-\d+)?$/, "secrets", { secret: true, export: "none", skip: "encrypted" }),
  R("tls-key", /^phone-tls-key\.pem$/, "secrets", { secret: true, export: "none", skip: "secret" }),
  R("clip-store", /^clip\.bin$/, "clipboard", { secret: true, export: "none", skip: "encrypted" }),
  R("inbox", /^inbox$/, "inbox", { secret: true, expand: true, export: "none", skip: "encrypted" }),
  // ── Dữ liệu người dùng đọc được: xuất (sau khi bỏ khóa nhạy cảm và che bí mật trong chuỗi) ──
  R("settings", /^config\.json$/, "settings", { export: "settings" }),
  R("conversations", /^conversations\.json$/, "other", { export: "json" }),
  R("assistant-history", /^assistant-history\.json$/, "other", { export: "json" }),
  R("shelf", /^shelf\.json$/, "shelf", { export: "json" }),
  R("tasks", /^tasks\.json$/, "tasks", { export: "json" }),
  R("reminders", /^reminders\.json$/, "tasks", { export: "json" }),
  R("focus", /^focus\.json$/, "focus", { export: "json" }),
  R("focus-run", /^focus-run\.json$/, "focus", { export: "json" }),
  R("study", /^study\.json$/, "other", { export: "json" }),
  R("game", /^game\.json$/, "other", { export: "json" }),
  R("schedules", /^schedules\.json$/, "other", { export: "json" }),
  R("launcher-usage", /^launcher-usage\.json$/, "other", { export: "json" }),
  R("sessions", /^sessions\.json$/, "other", { export: "json" }),
  R("calendar-dismissed", /^calendar-dismissed\.json$/, "calendar", { export: "json" }),
  R("calendar-extras", /^calendar-extras\.json$/, "calendar", { export: "json" }),
  R("perm-rules", /^(?:perm-)?rules\.json$/, "other", { export: "json" }),
  R("perm-log", /^perm-log$/, "logs", { expand: true, export: "ndjson" }),
  R("phone-log", /^phone-log\.ndjson$/, "logs", { export: "ndjson" }),
  // ── Bộ nhớ đệm / kỹ thuật: có trong kiểm kê và bị xóa, không xuất ──
  R("calendar-cache", /^calendar-cache\.json$/, "calendar", { export: "none", skip: "cache" }),
  R("usage-last", /^usage-last\.json$/, "other", { export: "none", skip: "cache" }), // số % hạn mức Claude lần cuối (chỉ số), để còn hiện sau khi mở lại app
  R("lyrics-cache", /^lyrics$/, "other", { export: "none", skip: "cache" }),
  R("voice-models", /^voice$/, "other", { export: "none", skip: "cache" }),
  R("tts-models", /^tts$/, "other", { export: "none", skip: "cache" }),
  R("logs", /^logs$/, "logs", { export: "none", skip: "technical" }),
  R("spool", /^spool(?:\.old)?\.ndjson$/, "logs", { export: "none", skip: "technical" }),
  R("tls-cert", /^phone-tls-cert\.pem$/, "other", { export: "none", skip: "technical" }),
  R("phone-port", /^phone-port\.txt$/, "other", { export: "none", skip: "technical" }),
  R("assistant-cwd", /^assistant-cwd$/, "other", { export: "none", skip: "technical" }),
  R("codex-test", /^codex-test$/, "other", { export: "none", skip: "technical" }),
  R("scratch", /\.(?:tmp|lock)$/, "other", { export: "none", skip: "technical" }),
  // ── Script mà ~/.claude, ~/.codex đang trỏ tới: giữ lại khi xóa (gỡ hook ở Cài đặt) ──
  R("hook-script", /^(?:[a-z0-9-]*-)?hook\.js$|^hook\.ps1$/, "other", { export: "none", skip: "technical", keep: true }),
  R("helper-script", /\.ps1$/, "other", { export: "none", skip: "technical" }),
];

/** Tệp lạ: đoán bí mật theo tên (thà báo nhầm bí mật còn hơn xuất nhầm). */
const SECRET_NAME_GUESS = /(?:token|secret|passw|credential|private|\.key$|\.pem$|\.pfx$|\.db$|\.sqlite|\.bin$|cookie|keystore)/i;

export interface Classified { rule: DataRule | null; kind: PrivDataKind; secret: boolean; export: ExportMode; skip?: SkipReason; keep: boolean; expand: boolean }

/** Phân loại theo đường dẫn tương đối trong thư mục dữ liệu (dấu / hoặc \). */
export function classifyData(rel: string, isDir = false): Classified {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  const top = parts[0] ?? "";
  const rule = DATA_RULES.find((r) => r.match.test(top)) ?? null;
  if (rule) {
    // Bên trong thư mục `expand`: `inbox/*` đều bí mật (mã hóa); `perm-log/decisions*.ndjson` xuất được, còn lại kỹ thuật.
    if (parts.length > 1) {
      if (rule.id === "inbox") return { rule, kind: "inbox", secret: true, export: "none", skip: "encrypted", keep: false, expand: false };
      if (rule.id === "perm-log") {
        const ok = /^decisions(?:\.\d+)?\.ndjson$/.test(parts[parts.length - 1]!);
        return { rule, kind: "logs", secret: false, export: ok ? "ndjson" : "none", ...(ok ? {} : { skip: "technical" as const }), keep: false, expand: false };
      }
    }
    return { rule, kind: rule.kind, secret: rule.secret, export: rule.export, ...(rule.skip ? { skip: rule.skip } : {}), keep: !!rule.keep, expand: !!rule.expand && isDir };
  }
  const guess = SECRET_NAME_GUESS.test(top);
  return { rule: null, kind: guess ? "secrets" : "other", secret: guess, export: "none", skip: guess ? "secret" : "unknown", keep: false, expand: false };
}

// ───────────────────────── Đường dẫn ─────────────────────────

/** Có đoạn `..` (tấn công leo thư mục). Kiểm trên chuỗi gốc, TRƯỚC khi chuẩn hóa. */
export function hasDotDot(p: string): boolean {
  return p.split(/[\\/]+/).some((s) => s === "..");
}
interface SplitPath { root: string; segs: string[]; win: boolean }
/** Tách đường dẫn TUYỆT ĐỐI (Windows `C:\\..`, UNC `\\\\máy\\chia-sẻ`, hoặc POSIX `/..`) thành gốc + đoạn, đã gỡ `.` và `..`. Tương đối → null. */
function splitPath(p: string): SplitPath | null {
  if (typeof p !== "string" || p === "") return null;
  const n = p.replace(/\\/g, "/");
  let root: string, rest: string, win: boolean;
  const drive = /^([A-Za-z]:)(?:\/|$)/.exec(n);
  if (drive) { root = drive[1]!.toLowerCase(); rest = n.slice(2); win = true; }
  else if (n.startsWith("//")) {
    const m = /^\/\/([^/]+)\/([^/]+)/.exec(n);
    if (!m) return null;
    root = ("//" + m[1] + "/" + m[2]).toLowerCase(); rest = n.slice(m[0].length); win = true;
  } else if (n.startsWith("/")) { root = "/"; rest = n; win = false; }
  else return null;
  const segs: string[] = [];
  for (const seg of rest.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") segs.pop(); else segs.push(seg);
  }
  return { root, segs, win };
}
/** Đường dẫn tuyệt đối (Windows hoặc POSIX). */
export const isAbsolutePath = (p: string): boolean => splitPath(p) !== null;
const joinPath = (...parts: string[]): string => parts.map((x, i) => (i === 0 ? x.replace(/[\\/]+$/, "") : x.replace(/^[\\/]+|[\\/]+$/g, ""))).join("/");
/** `child` nằm trong `root` (hoặc bằng root nếu `orSelf`). So sánh văn bản sau chuẩn hóa; đường dẫn kiểu Windows không phân biệt hoa thường. */
export function isInside(root: string, child: string, orSelf = false): boolean {
  const a = splitPath(root), b = splitPath(child);
  if (!a || !b) return false;
  const ci = a.win || b.win;
  const eq = (x: string, y: string) => (ci ? x.toLowerCase() === y.toLowerCase() : x === y);
  if (!eq(a.root, b.root) || b.segs.length < a.segs.length) return false;
  for (let i = 0; i < a.segs.length; i++) if (!eq(a.segs[i]!, b.segs[i]!)) return false;
  return b.segs.length > a.segs.length || orSelf;
}
export const isRootPath = (p: string): boolean => { const x = splitPath(p); return !!x && x.segs.length === 0; };
export const samePath = (a: string, b: string): boolean => isInside(a, b, true) && isInside(b, a, true);

/** Rút gọn đường dẫn để hiển thị: thư mục nhà → `~`, dấu `/`. Không bao giờ dùng để kiểm tra an toàn. */
export function shortPath(p: string, home: string): string {
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  const ci = /^[A-Za-z]:|^[\\/]{2}/.test(home);
  const pp = norm(p), hh = norm(home);
  if (hh && (ci ? pp.toLowerCase() : pp) === (ci ? hh.toLowerCase() : hh)) return "~";
  if (hh && (ci ? pp.toLowerCase() : pp).startsWith((ci ? hh.toLowerCase() : hh) + "/")) return "~" + pp.slice(hh.length);
  return pp;
}

/** Đường dẫn bên trong thư mục dữ liệu → tên tương đối chuẩn hóa dấu `/`. */
export function relInside(root: string, p: string): string {
  const a = splitPath(root), b = splitPath(p);
  return a && b ? b.segs.slice(a.segs.length).join("/") : "";
}

/**
 * Thư mục dữ liệu có đủ an toàn để XÓA bên trong không? Từ chối: không tuyệt đối, có `..`, gốc ổ đĩa, thư mục nhà, tổ tiên của
 * thư mục nhà, `~/.claude`, `~/.codex` (kể cả khi AGENT_ISLAND_HOME bị đặt sai thành những chỗ đó).
 */
export function dataDirProblem(dataDir: string, home: string, protectedDirs: readonly string[] = []): string | null {
  if (typeof dataDir !== "string" || dataDir === "" || !isAbsolutePath(dataDir)) return "not-absolute";
  if (hasDotDot(dataDir)) return "dotdot";
  if (isRootPath(dataDir)) return "root";
  if (isInside(dataDir, home, true)) return "contains-home"; // = home hoặc tổ tiên của home
  for (const p of [joinPath(home, ".claude"), joinPath(home, ".codex"), ...protectedDirs]) {
    if (isInside(p, dataDir, true) || isInside(dataDir, p, true)) return "protected";
  }
  return null;
}

// ───────────────────────── Lọc dữ liệu khi xuất ─────────────────────────

/** Khóa JSON mang bí mật: bỏ cả giá trị. */
const SECRET_KEY = /(?:token|secret|passw(?:or)?d|passwd|api[_-]?key|private[_-]?key|credential|cookie|bearer|authorization|refresh|salt|hash)/i;
export interface SanitizeStats { redacted: number; dropped: number }

/** Xóa khóa nhạy cảm và che bí mật trong chuỗi (core/redact). Trả về bản sao; `stats` đếm số mục bị đổi. */
export function sanitizeForExport(v: unknown, stats: SanitizeStats = { redacted: 0, dropped: 0 }, depth = 0): unknown {
  if (depth > 40) return null;
  if (typeof v === "string") {
    let r: string;
    try { r = redact(v); } catch { r = ""; }
    if (r !== v) stats.redacted++;
    return r;
  }
  if (Array.isArray(v)) return v.map((x) => sanitizeForExport(x, stats, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") { stats.dropped++; continue; }
      // Chỉ bỏ khi giá trị có thể là bí mật (chuỗi/đối tượng không rỗng); số và cờ (vd. "tokens": 120) giữ nguyên.
      if (SECRET_KEY.test(k) && ((typeof val === "string" && val !== "") || (val !== null && typeof val === "object"))) { stats.dropped++; continue; }
      out[k] = sanitizeForExport(val, stats, depth + 1);
    }
    return out;
  }
  return v;
}

/** Tên thư mục bản xuất: không bao giờ trùng, không có ký tự lạ. */
export function exportDirName(now: number): string {
  const d = new Date(now);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `agent-island-export-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

// ───────────────────────── Nơi khác (không bị xóa) ─────────────────────────
export interface ExternalSnapshot { notesDir?: string; features?: Record<string, unknown> }

/** Những chỗ NGOÀI thư mục dữ liệu mà app đọc/ghi hoặc trỏ tới. "Xóa toàn bộ dữ liệu" không đụng chúng. */
export function externalLocations(s: ExternalSnapshot, home: string, dataDir: string, claudeDir: string, codexDir: string): PrivDataItemX[] {
  const f = (s.features ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const out: PrivDataItemX[] = [];
  const add = (kind: PrivDataKind, p: unknown, note: string) => {
    if (typeof p !== "string" || p.trim() === "" || !isAbsolutePath(p) || hasDotDot(p)) return;
    if (isInside(dataDir, p, true)) return;
    out.push({ kind, path: shortPath(p, home), bytes: 0, secret: false, action: "elsewhere", dir: true, note });
  };
  const notesDir = typeof f.notes?.dir === "string" && f.notes.dir.trim() ? (f.notes.dir as string) : typeof s.notesDir === "string" && s.notesDir.trim() ? s.notesDir : joinPath(home, "Documents", "AgentIsland-Notes");
  add("notes", notesDir, "ext_notes");
  add("notes", f.notes?.exportDir, "ext_notes_export");
  add("other", f.quick?.shotDir, "ext_shots");
  out.push({ kind: "other", path: shortPath(joinPath(claudeDir, "settings.json"), home), bytes: 0, secret: false, action: "elsewhere", note: "ext_claude" });
  out.push({ kind: "other", path: shortPath(joinPath(codexDir, "hooks.json"), home), bytes: 0, secret: false, action: "elsewhere", note: "ext_codex" });
  return out;
}
