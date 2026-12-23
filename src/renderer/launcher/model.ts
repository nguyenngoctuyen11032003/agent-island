// Phần THUẦN của Launcher mới (không React, không DOM): chuẩn hóa trả lời, dùng lại dòng cũ, phím, chế độ, chuyển đổi kênh cũ.
import { LAUNCHER_GROUPS, LAUNCHER_MAX_ROWS, type LauncherDraft, type LauncherGroup, type LauncherGroupId, type LauncherMode, type LauncherResponse, type LauncherRow } from "../../core/m8-types";
import { justEndedComposition } from "../i18n/ime";

const GROUP_SET: ReadonlySet<string> = new Set(LAUNCHER_GROUPS);
const MODES: readonly LauncherMode[] = ["search", "command", "calc", "task", "note", "mail", "event"];
const str = (v: unknown, max = 400): string => (typeof v === "string" ? v.slice(0, max) : "");

// ───────────────────────── Chuẩn hóa trả lời ─────────────────────────
function cleanRow(raw: unknown, fallbackGroup: LauncherGroupId): LauncherRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : typeof r.id === "number" ? String(r.id) : "";
  const title = str(r.title, 300);
  if (!id || !title) return null;
  const group = typeof r.group === "string" && GROUP_SET.has(r.group) ? (r.group as LauncherGroupId) : fallbackGroup;
  const row: LauncherRow = { id, group, title };
  const sub = str(r.sub, 400), icon = str(r.icon, 60), hint = str(r.hint, 80), altHint = str(r.altHint, 80);
  if (sub) row.sub = sub;
  if (icon) row.icon = icon;
  if (hint) row.hint = hint;
  if (altHint) row.altHint = altHint;
  return row;
}

function cleanDraft(raw: unknown): LauncherDraft | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  if (d.kind !== "mail" && d.kind !== "event") return undefined;
  const fields: Record<string, string> = {};
  if (d.fields && typeof d.fields === "object") {
    for (const [k, v] of Object.entries(d.fields as Record<string, unknown>).slice(0, 16)) {
      if (typeof v === "string" || typeof v === "number") fields[k.slice(0, 40)] = String(v).slice(0, 2000);
    }
  }
  return { kind: d.kind, fields, needsConfirm: true };
}

/** Làm sạch trả lời từ main: bỏ dòng hỏng, cắt còn tối đa 8 dòng, bỏ nhóm rỗng. Không bao giờ ném lỗi. */
export function normalizeResponse(raw: unknown, fallbackSeq: number): LauncherResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let left = LAUNCHER_MAX_ROWS;
  const groups: LauncherGroup[] = [];
  if (Array.isArray(r.groups)) {
    for (const g of r.groups) {
      if (left <= 0) break;
      if (!g || typeof g !== "object") continue;
      const go = g as Record<string, unknown>;
      const id: LauncherGroupId = typeof go.id === "string" && GROUP_SET.has(go.id) ? (go.id as LauncherGroupId) : "commands";
      const rows: LauncherRow[] = [];
      if (Array.isArray(go.rows)) for (const x of go.rows) { if (rows.length >= left) break; const row = cleanRow(x, id); if (row) rows.push(row); }
      if (!rows.length) continue;
      left -= rows.length;
      groups.push({ id, label: str(go.label, 80), rows });
    }
  }
  const mode = typeof r.mode === "string" && (MODES as readonly string[]).includes(r.mode) ? (r.mode as LauncherMode) : "search";
  const out: LauncherResponse = { seq: typeof r.seq === "number" && Number.isFinite(r.seq) ? r.seq : fallbackSeq, mode, groups, indexing: r.indexing === true };
  const draft = cleanDraft(r.draft);
  if (draft) out.draft = draft;
  const note = str(r.note, 300);
  if (note) out.note = note;
  return out;
}

// ───────────────────────── Dùng lại đối tượng (memo hóa dòng) ─────────────────────────
export const rowEqual = (a: LauncherRow, b: LauncherRow): boolean =>
  a.id === b.id && a.group === b.group && a.title === b.title && a.sub === b.sub && a.icon === b.icon && a.hint === b.hint && a.altHint === b.altHint;

const draftEqual = (a?: LauncherDraft, b?: LauncherDraft): boolean => {
  if (!a || !b) return a === b;
  const ka = Object.keys(a.fields), kb = Object.keys(b.fields);
  return a.kind === b.kind && ka.length === kb.length && ka.every((k) => a.fields[k] === b.fields[k]);
};

/**
 * Cấu trúc chia sẻ: dòng/nhóm/bản nháp giống hệt bản trước thì GIỮ NGUYÊN đối tượng cũ, để React.memo bỏ qua khi gõ mà kết quả không đổi.
 * Trả đúng `prev` nếu cả trả lời không khác gì (trừ `seq`).
 */
export function reuseResponse(prev: LauncherResponse | null, next: LauncherResponse): LauncherResponse {
  if (!prev) return next;
  const byId = new Map<string, LauncherRow>();
  for (const g of prev.groups) for (const r of g.rows) byId.set(`${g.id}\u0000${r.id}`, r);
  let same = prev.groups.length === next.groups.length;
  const groups = next.groups.map((g, gi) => {
    const pg = prev.groups[gi];
    const rows = g.rows.map((r) => { const o = byId.get(`${g.id}\u0000${r.id}`); return o && rowEqual(o, r) ? o : r; });
    if (pg && pg.id === g.id && pg.label === g.label && pg.rows.length === rows.length && pg.rows.every((x, i) => x === rows[i])) return pg;
    same = false;
    return { ...g, rows };
  });
  const draft = draftEqual(prev.draft, next.draft) ? prev.draft : next.draft;
  if (same && prev.mode === next.mode && prev.indexing === next.indexing && prev.note === next.note && draft === prev.draft) return prev;
  const out: LauncherResponse = { seq: next.seq, mode: next.mode, groups: same ? prev.groups : groups, indexing: next.indexing };
  if (draft) out.draft = draft;
  if (next.note) out.note = next.note;
  return out;
}

// ───────────────────────── Dòng phẳng, nhóm ─────────────────────────
export interface Flat { rows: readonly LauncherRow[]; /** Chỉ số dòng đầu của từng nhóm. */ starts: readonly number[] }
const EMPTY_FLAT: Flat = { rows: [], starts: [] };
export function flatten(groups: readonly LauncherGroup[] | undefined): Flat {
  if (!groups?.length) return EMPTY_FLAT;
  const rows: LauncherRow[] = [], starts: number[] = [];
  for (const g of groups) { starts.push(rows.length); rows.push(...g.rows); }
  return { rows, starts };
}
/** Nhóm chứa dòng thứ `index`. */
export function groupIndexOf(starts: readonly number[], index: number): number {
  let gi = 0;
  for (let i = 0; i < starts.length; i++) if (starts[i]! <= index) gi = i;
  return gi;
}
/** Di chuyển vòng quanh (xuống ở cuối thì về đầu, lên ở đầu thì xuống cuối). */
export const wrapIndex = (sel: number, delta: number, count: number): number => (count <= 0 ? 0 : (((sel + delta) % count) + count) % count);
/** Nhảy sang dòng đầu của nhóm kế/trước (vòng quanh). */
export function jumpGroup(starts: readonly number[], sel: number, dir: 1 | -1): number {
  if (starts.length < 2) return sel;
  const gi = groupIndexOf(starts, sel);
  return starts[(((gi + dir) % starts.length) + starts.length) % starts.length]!;
}

// ───────────────────────── Chế độ theo tiền tố ─────────────────────────
export interface PrefixInfo { mode: LauncherMode; /** Chữ gõ sau tiền tố (đã cắt khoảng trắng đầu). */ rest: string; prefix: string }
/** `>` và `=` là tiền tố ngay; `t n m c` chỉ là tiền tố khi theo sau bằng khoảng trắng (để "chrome" vẫn là tìm kiếm). */
export function detectPrefix(q: string): PrefixInfo | null {
  if (!q) return null;
  const c = q[0]!;
  if (c === ">") return { mode: "command", rest: q.slice(1).replace(/^\s+/, ""), prefix: ">" };
  if (c === "=") return { mode: "calc", rest: q.slice(1).replace(/^\s+/, ""), prefix: "=" };
  const m = /^([tnmcTNMC])\s+/.exec(q);
  if (m) {
    const p = m[1]!.toLowerCase();
    return { mode: p === "t" ? "task" : p === "n" ? "note" : p === "m" ? "mail" : "event", rest: q.slice(m[0].length), prefix: p };
  }
  return null;
}
export const MODE_KEY = { command: "modeCommand", calc: "modeCalc", task: "modeTask", note: "modeNote", mail: "modeMail", event: "modeEvent" } as const;
/** Tiền tố điền vào ô khi bấm nút hướng dẫn (chữ cái kèm khoảng trắng). */
export const GUIDE = [
  { prefix: ">", fill: ">", key: "guideCommand" },
  { prefix: "=", fill: "=", key: "guideCalc" },
  { prefix: "t", fill: "t ", key: "guideTask" },
  { prefix: "n", fill: "n ", key: "guideNote" },
  { prefix: "m", fill: "m ", key: "guideMail" },
  { prefix: "c", fill: "c ", key: "guideEvent" },
] as const;

// ───────────────────────── Phím ─────────────────────────
export type LncKeyAction =
  | { type: "none" }
  | { type: "hide" }
  | { type: "clear" }
  | { type: "move"; delta: 1 | -1 }
  | { type: "edge"; to: "first" | "last" }
  | { type: "group"; dir: 1 | -1 }
  | { type: "run"; alt: boolean }
  | { type: "focusConfirm" };
export interface LncKeyCtx { count: number; groupCount: number; hasText: boolean; draft: boolean }
export interface LncKeyEvent { key: string; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; isComposing?: boolean; keyCode?: number }

/**
 * Phím trong ô nhập. Bộ gõ đang ghép chữ (Telex/VNI/CJK): không xử lý gì.
 * Esc: có chữ thì xóa chữ, hết chữ mới đóng. Mũi tên lên/xuống vòng quanh. Enter chạy hành động chính, Ctrl+Enter hành động phụ
 * (Shift+Enter cũng là hành động phụ để giữ thói quen cũ). Tab chuyển nhóm (chỉ khi có từ 2 nhóm trở lên và không ở màn bản nháp, nếu không thì Tab đi như thường).
 * Màn bản nháp: Enter KHÔNG chạy gì, chỉ chuyển focus tới nút Xác nhận; việc gửi/tạo chỉ do nút Xác nhận.
 */
export function lncKey(e: LncKeyEvent, c: LncKeyCtx): LncKeyAction {
  if (e.isComposing || e.keyCode === 229 || justEndedComposition()) return { type: "none" };
  switch (e.key) {
    case "Escape": return c.hasText ? { type: "clear" } : { type: "hide" };
    case "ArrowDown": return c.count ? { type: "move", delta: 1 } : { type: "none" };
    case "ArrowUp": return c.count ? { type: "move", delta: -1 } : { type: "none" };
    case "Home": return e.ctrlKey && c.count ? { type: "edge", to: "first" } : { type: "none" };
    case "End": return e.ctrlKey && c.count ? { type: "edge", to: "last" } : { type: "none" };
    case "Tab": return !c.draft && c.groupCount >= 2 && !e.ctrlKey && !e.altKey && !e.metaKey ? { type: "group", dir: e.shiftKey ? -1 : 1 } : { type: "none" };
    case "Enter":
      if (c.draft) return { type: "focusConfirm" };
      if (!c.count) return { type: "none" };
      return { type: "run", alt: !!(e.ctrlKey || e.shiftKey) };
    default: return { type: "none" };
  }
}

/** Chọn dòng này có hành động phụ không (Ctrl+Enter). Kênh cũ không có `altHint` nhưng hỗ trợ "hiện trong thư mục" cho ứng dụng/tệp. */
export const canAlt = (row: LauncherRow | undefined, legacy: boolean): boolean => !!row && (!!row.altHint || (legacy && (row.group === "files" || row.group === "apps")));

// ───────────────────────── Trạng thái vùng kết quả ─────────────────────────
export type LncView = "draft" | "results" | "error" | "loading" | "none" | "empty" | "pending" | "hint";
/** Chế độ soạn (tiền tố = t n m c): chưa ra dòng nào nghĩa là CHƯA GÕ ĐỦ, phải gợi ý cách gõ chứ không báo "không có kết quả". */
export const HINT_KEY = { calc: "hintCalc", task: "hintTask", note: "hintNote", mail: "hintMail", event: "hintEvent" } as const;
export function viewOf(s: { typed: string; settled: boolean; count: number; error: boolean; slow: boolean; indexing: boolean; draft: boolean; mode?: LauncherMode }): LncView {
  if (s.error) return "error";
  if (s.draft) return "draft";
  if (s.count > 0) return "results";
  if (!s.typed) return "empty";
  if (s.mode && s.mode in HINT_KEY) return "hint";
  if (!s.settled) return s.slow ? "loading" : "pending";
  return s.indexing ? "loading" : "none";
}

// ───────────────────────── Kênh cũ (launcher:query/run) thành LauncherResponse ─────────────────────────
interface LegacyItem { id: number | string; kind: string; title: string; sub?: string; ext?: string }
const LEGACY_GROUP: Record<string, LauncherGroupId> = { app: "apps", file: "files", calc: "calc", timer: "timer", agent: "agent", web: "web" };
const LEGACY_ICON: Record<string, string> = { app: "grid", file: "note", calc: "calc", timer: "timer", agent: "sparkle", web: "link" };

/** Chuyển `{items, indexing}` của kênh cũ thành LauncherResponse đơn giản (mở ứng dụng/tệp/tính toán…). Nhóm theo thứ tự xuất hiện, tối đa 8 dòng. */
export function legacyToResponse(raw: unknown, seq: number): LauncherResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as { items?: unknown; indexing?: unknown };
  const items = Array.isArray(r.items) ? (r.items as LegacyItem[]).slice(0, LAUNCHER_MAX_ROWS) : [];
  const order: LauncherGroupId[] = [];
  const by = new Map<LauncherGroupId, LauncherRow[]>();
  for (const it of items) {
    if (!it || typeof it !== "object" || typeof it.title !== "string" || it.title === "") continue;
    const kind = String(it.kind);
    const group = LEGACY_GROUP[kind] ?? "commands";
    const icon = kind === "file" && typeof it.ext === "string" && it.ext ? `ext:${it.ext}` : LEGACY_ICON[kind] ?? "agent";
    const row: LauncherRow = { id: String(it.id), group, title: it.title, icon };
    if (typeof it.sub === "string" && it.sub) row.sub = it.sub;
    if (!by.has(group)) { by.set(group, []); order.push(group); }
    by.get(group)!.push(row);
  }
  return { seq, mode: "search", groups: order.map((id) => ({ id, label: "", rows: by.get(id)! })), indexing: r.indexing === true };
}

// ───────────────────────── Icon ─────────────────────────
/** Icon có sẵn trong renderer/icons.tsx cho từng nhóm (dự phòng khi dòng không có icon hợp lệ). */
export const GROUP_ICON: Record<LauncherGroupId, string> = {
  apps: "grid", files: "note", commands: "gear", inbox: "inbox", calendar: "calendar", notes: "note", clipboard: "clip", tasks: "tasks",
  calc: "tools", units: "ruler", zones: "clock", web: "link", agent: "agent", timer: "timer", draft: "compose",
};
/** Tên icon có trong renderer/icons.tsx (một test đối chiếu với file đó). Tên lạ từ nguồn ngoài rơi về icon của nhóm. */
export const KNOWN_ICONS: ReadonlySet<string> = new Set(["agent", "check", "tasks", "snooze", "ruler", "music", "mic", "camera", "warn", "focus", "coffee", "timer", "bell", "play", "pause", "system", "chat", "tools", "note", "live", "shelf", "clip", "phone", "gear", "sliders", "pin", "send", "battery", "moon", "sparkle", "trash", "calendar", "speaker", "download", "shield", "grid", "plus", "history", "compose", "keyboard", "palette", "link", "inbox", "clock", "search", "day", "edit", "branch", "eye", "screen", "shot", "info", "needs"]);
/** Icon hiển thị: `ext:.pdf` thành nhãn đuôi tệp; tên không có trong bộ icon thành icon của nhóm. */
export function iconFor(row: Pick<LauncherRow, "icon" | "group">): { kind: "icon"; name: string } | { kind: "ext"; text: string } {
  const ic = row.icon ?? "";
  if (ic.startsWith("ext:")) { const e = ic.slice(4).replace(/^\./, "").slice(0, 4).toUpperCase(); return e ? { kind: "ext", text: e } : { kind: "icon", name: GROUP_ICON[row.group] }; }
  return { kind: "icon", name: ic && KNOWN_ICONS.has(ic) ? ic : GROUP_ICON[row.group] };
}
