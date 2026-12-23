import type { SettingsSection } from "../core/m7-types";
import type { SkipReason } from "../core/settings-export";
import { st, type SKey } from "./settings-i18n";

/**
 * Lớp mỏng gọi kênh `cfg:*` (do ui-cfg ở main hiện thực): xuất/nhập cấu hình, đặt lại theo mục/toàn bộ.
 * Có thể GIẢ trong test (truyền `CfgTransport`). KHÔNG có đường dẫn tùy ý gửi lên main: xuất do main ghi tệp qua hộp thoại "Lưu",
 * nhập gửi `{ text }` (renderer đọc tệp bằng `<input type=file>`). Bản vá main trả về được áp qua `settings:set`.
 */
export interface CfgTransport { invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> }
export class CfgUnsupported extends Error { constructor() { super("cfg-unsupported"); this.name = "CfgUnsupported"; } }

/** Transport thật: `window.island.cfg` (namespace do người tích hợp đăng ký trong preload). Không có → null. */
export function windowCfgTransport(w: { island?: unknown } = window as unknown as { island?: unknown }): CfgTransport | null {
  const c = (w.island as { cfg?: CfgTransport } | undefined)?.cfg;
  return c && typeof c.invoke === "function" ? c : null;
}

export interface ImportReport { accepted: number; /** Số mục bị bỏ qua (kể cả khi main chỉ trả một con số). */ skippedCount: number; /** Tên/lý do từng mục bị bỏ qua (nếu main cho biết). */ skipped: string[] }
/** Chấp nhận mọi dạng báo cáo hợp lý của main: `accepted` là số hoặc mảng; `skipped` là số, mảng chuỗi hoặc mảng {key|path|name, reason}. */
export function normalizeImportReport(raw: unknown): ImportReport {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  const acc = r.accepted ?? r.applied ?? r.ok;
  const sk = r.skipped ?? r.rejected;
  const names = (Array.isArray(sk) ? sk : []).map((x) => {
    if (typeof x === "string") return x;
    if (x && typeof x === "object") { const o = x as Record<string, unknown>; const k = String(o.key ?? o.path ?? o.name ?? o.id ?? ""); return o.reason ? `${k} (${String(o.reason)})`.trim() : k; }
    return "";
  }).filter(Boolean);
  return { accepted: Array.isArray(acc) ? acc.length : num(acc), skippedCount: Array.isArray(sk) ? sk.length : num(sk), skipped: names };
}

const WHY: Partial<Record<SkipReason, SKey>> = { unknown: "backup.why.unknown", forbidden: "backup.why.forbidden", invalid: "backup.why.invalid", sensitive: "backup.why.sensitive" };
/** Câu báo sau khi nhập: sai tệp / tệp của bản mới hơn thì nói thẳng; còn lại đếm mục và nêu lý do bỏ qua bằng lời (không lộ mã nội bộ). */
export function importMessage(r: ImportReport, lang: "vi" | "en"): string {
  const reason = (x: string) => /\(([a-z-]+)\)$/.exec(x)?.[1] as SkipReason | undefined;
  if (!r.accepted && r.skipped.length === 1) {
    const only = reason(r.skipped[0]!);
    if (only === "bad-format") return st(lang, "backup.importWrong");
    if (only === "unsupported-version") return st(lang, "backup.importNewer");
    if (only === "too-large") return st(lang, "backup.importBig");
  }
  if (!r.skippedCount) return r.accepted ? st(lang, "backup.importDone", { a: r.accepted }) : st(lang, "backup.importNone");
  const list = r.skipped.slice(0, 8).map((x) => { const w = WHY[reason(x) as SkipReason]; return w ? x.replace(/\([a-z-]+\)$/, `(${st(lang, w)})`) : x; });
  return [r.accepted ? st(lang, "backup.importReport", { a: r.accepted, s: r.skippedCount }) : st(lang, "backup.importNone"), list.length ? st(lang, "backup.importSkipped", { list: list.join(", ") + (r.skippedCount > list.length ? "…" : "") }) : ""].filter(Boolean).join(" ");
}

/** Khớp MAX_IMPORT_BYTES của main (core/settings-export.ts). */
export const IMPORT_MAX_BYTES = 256 * 1024;
export type ImportCheck = { ok: true } | { ok: false; reason: "too-big" | "bad-json" };
/** Kiểm sơ bộ trước khi gửi: đủ nhỏ và là JSON object. (main vẫn kiểm lại; đây chỉ để báo lỗi sớm, dễ hiểu.) */
export function checkImportText(text: string): ImportCheck {
  if (text.length > IMPORT_MAX_BYTES) return { ok: false, reason: "too-big" };
  try { const v = JSON.parse(text.replace(/^﻿/, "")); if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, reason: "bad-json" }; } catch { return { ok: false, reason: "bad-json" }; }
  return { ok: true };
}

/** Kết quả xuất: main tự hiện hộp thoại "Lưu" và ghi tệp, renderer chỉ nhận đường dẫn/số mục (hoặc hủy). */
export type ExportOutcome = { status: "saved"; path: string; count: number } | { status: "canceled" };
/** Áp bản vá do main trả qua `settings:set` (đã sanitize + validate từng mảnh ở main). */
export type ApplyPatch = (patch: Record<string, unknown>) => Promise<unknown>;
export const windowApplyPatch: ApplyPatch = async (patch) => {
  const inv = (window as unknown as { island?: { invoke?: (ch: string, ...a: unknown[]) => Promise<unknown> } }).island?.invoke;
  if (!inv) throw new CfgUnsupported();
  return inv("settings:set", patch);
};

export interface CfgApi {
  available(): boolean;
  sections(): Promise<SettingsSection[]>;
  exportConfig(): Promise<ExportOutcome>;
  importJson(text: string): Promise<ImportReport>;
  resetSection(id: string): Promise<{ changed: string[] }>;
  resetAll(): Promise<{ changed: string[] }>;
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const hasKeys = (v: unknown): v is Record<string, unknown> => isObj(v) && Object.keys(v).length > 0;
const errOf = (r: Record<string, unknown>, fallback: string) => (typeof r.error === "string" && r.error ? r.error : fallback);
export function createCfgApi(getTransport: () => CfgTransport | null = () => windowCfgTransport(), applyPatch: ApplyPatch = windowApplyPatch): CfgApi {
  const need = () => { const t = getTransport(); if (!t) throw new CfgUnsupported(); return t; };
  /** Kết quả của resetSection/resetAll: chỉ thành công khi main chấp nhận VÀ bản vá đã được áp. */
  const applyReset = async (raw: unknown) => {
    const r = isObj(raw) ? raw : {};
    if (r.ok !== true) throw new Error(errOf(r, "reset-rejected"));
    if (hasKeys(r.patch)) await applyPatch(r.patch);
    return { changed: Array.isArray(r.changed) ? r.changed.map(String) : [] };
  };
  return {
    available: () => !!getTransport(),
    async sections() {
      const r = await need().invoke<unknown>("sections");
      return Array.isArray(r) ? (r.filter((s) => s && typeof (s as SettingsSection).id === "string") as SettingsSection[]).map((s) => ({ id: s.id, label: String(s.label ?? s.id), keywords: Array.isArray(s.keywords) ? s.keywords.map(String) : [], advanced: s.advanced === true })) : [];
    },
    async exportConfig() {
      const r = await need().invoke<unknown>("export");
      if (!isObj(r)) throw new Error("export-bad-reply");
      if (r.canceled === true) return { status: "canceled" };
      if (r.ok !== true) throw new Error(errOf(r, "export-failed"));
      return { status: "saved", path: String(r.path ?? ""), count: typeof r.count === "number" ? r.count : 0 };
    },
    async importJson(text) {
      const c = checkImportText(text);
      if (!c.ok) throw new Error(c.reason);
      // Main đọc `{ text }`; gửi chuỗi trần sẽ làm main mở hộp thoại chọn tệp.
      const raw = await need().invoke<unknown>("import", { text });
      const r = isObj(raw) ? raw : {};
      if (r.canceled === true) return normalizeImportReport({});
      if (r.ok !== true && typeof r.error === "string") throw new Error(r.error);
      const report = normalizeImportReport(raw);
      if (report.accepted > 0 && hasKeys(r.patch)) await applyPatch(r.patch);
      return report;
    },
    async resetSection(id) { return applyReset(await need().invoke("resetSection", id)); },
    // Main chỉ đặt lại khi nhận đúng `true` (đã xác nhận ở giao diện).
    async resetAll() { return applyReset(await need().invoke("resetAll", true)); },
  };
}
export const cfgApi: CfgApi = createCfgApi();

/** Tên tệp xuất: agent-island-config-YYYYMMDD.json (theo giờ máy). */
export function exportFileName(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `agent-island-config-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
}

export interface DownloadEnv {
  createObjectURL(b: Blob): string;
  revokeObjectURL(u: string): void;
  createAnchor(): { href: string; download: string; click(): void };
}
/** Tải chuỗi về máy bằng Blob + thẻ <a download>: không đường dẫn, không IPC. */
export function downloadText(name: string, text: string, env: DownloadEnv = browserDownloadEnv()): void {
  const url = env.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = env.createAnchor();
  a.href = url; a.download = name; a.click();
  setTimeout(() => env.revokeObjectURL(url), 0);
}
export function browserDownloadEnv(): DownloadEnv {
  return { createObjectURL: (b) => URL.createObjectURL(b), revokeObjectURL: (u) => URL.revokeObjectURL(u), createAnchor: () => document.createElement("a") };
}

// ---------------------------------------------------------------- Luồng "Đặt lại toàn bộ" có hộp thoại xác nhận (reducer thuần)

export type ResetFlow = { phase: "idle" } | { phase: "confirming" } | { phase: "running" } | { phase: "done" } | { phase: "error"; message: string };
export type ResetEvent = { type: "open" } | { type: "cancel" } | { type: "confirm" } | { type: "ok" } | { type: "fail"; message: string };
/** Chỉ `confirm` từ trạng thái `confirming` mới được chạy; mở hộp thoại không tự đặt lại. */
export function resetFlowReducer(s: ResetFlow, e: ResetEvent): ResetFlow {
  switch (e.type) {
    case "open": return s.phase === "running" ? s : { phase: "confirming" };
    case "cancel": return s.phase === "confirming" || s.phase === "error" ? { phase: "idle" } : s;
    case "confirm": return s.phase === "confirming" ? { phase: "running" } : s;
    case "ok": return s.phase === "running" ? { phase: "done" } : s;
    case "fail": return s.phase === "running" ? { phase: "error", message: e.message } : s;
  }
}
/** Chạy luồng: gọi `resetAll` chỉ khi đã qua bước xác nhận. Trả trạng thái cuối. */
export async function runResetAll(state: ResetFlow, api: Pick<CfgApi, "resetAll">): Promise<ResetFlow> {
  let s = resetFlowReducer(state, { type: "confirm" });
  if (s.phase !== "running") return s;
  try { await api.resetAll(); s = resetFlowReducer(s, { type: "ok" }); } catch (e) { s = resetFlowReducer(s, { type: "fail", message: e instanceof CfgUnsupported ? "unsupported" : String((e as Error)?.message ?? e) }); }
  return s;
}

export type CfgErrKind = "unsupported" | "bad-json" | "too-big" | "other";
/** Phân loại lỗi của lớp cfg để chọn câu thông báo; `message` là chi tiết thô (chỉ hiện khi kind = other). */
export function cfgErrKind(e: unknown): { kind: CfgErrKind; message: string } {
  if (e instanceof CfgUnsupported) return { kind: "unsupported", message: "" };
  const message = String((e as Error)?.message ?? e);
  if (message === "bad-json" || message === "too-big") return { kind: message, message };
  // Kênh chưa được đăng ký ở main (người tích hợp chưa nối): Electron báo "No handler registered for 'cfg:…'".
  if (/no handler registered/i.test(message)) return { kind: "unsupported", message };
  return { kind: "other", message };
}
