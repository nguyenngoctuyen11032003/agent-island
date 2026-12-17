import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { SettingsError, writeSettingsAtomic } from "./hooks-config";

/**
 * Thao tác chung trên file cấu hình hook dạng JSON của các agent mới (Gemini, Cursor, Copilot):
 * đọc chịu BOM, JSON hỏng thì báo lỗi (KHÔNG tự sửa), thêm/gỡ CHỈ mục của Agent Island, ghi nguyên tử có sao lưu.
 * Hai dạng:
 *  - "grouped": hooks[Sự kiện] = [ { matcher?, hooks: [ {command…} ] } ]   (Gemini)
 *  - "flat":    hooks[Sự kiện] = [ {command…} ]                              (Cursor, Copilot)
 */

export const MARK = "agent-island";
export class HookConfigError extends SettingsError {}

export type JsonObject = Record<string, unknown>;
export type Shape = "grouped" | "flat";

export interface JsonHookSpec {
  shape: Shape;
  /** Mục này của Agent Island? (nhận diện bằng chuỗi "agent-island" trong lệnh) */
  isOurs(entry: unknown): boolean;
}

const isObj = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);

/** Mục là của mình nếu một trong các trường lệnh chứa "agent-island" (đường dẫn ~/.agent-island/…). */
export function ownsByCommand(fields: readonly string[]): (entry: unknown) => boolean {
  return (e) => isObj(e) && fields.some((f) => typeof e[f] === "string" && (e[f] as string).toLowerCase().includes(MARK));
}

export function readJsonObject(file: string, label: string): { data: JsonObject; raw: string | null } {
  if (!existsSync(file)) return { data: {}, raw: null };
  const raw = readFileSync(file, "utf8");
  if (!raw.trim()) return { data: {}, raw };
  let data: unknown;
  try { data = JSON.parse(raw.replace(/^﻿/, "")); }
  catch (e) { throw new HookConfigError(`${label} không phải JSON hợp lệ (${(e as Error).message}). Không tự sửa; hãy sửa tay rồi thử lại.`); }
  if (!isObj(data)) throw new HookConfigError(`${label} không phải object JSON. Không tự sửa; hãy sửa tay rồi thử lại.`);
  return { data, raw };
}

/** Kiểm cấu trúc trước khi đụng vào: cấu trúc lạ thì báo lỗi. */
function hooksOf(data: JsonObject, label: string): Record<string, unknown[]> {
  if (data.hooks === undefined) return {};
  if (!isObj(data.hooks)) throw new HookConfigError(`"hooks" trong ${label} không phải object. Không tự sửa; hãy sửa tay rồi thử lại.`);
  for (const [ev, list] of Object.entries(data.hooks)) {
    if (!Array.isArray(list)) throw new HookConfigError(`"hooks.${ev}" trong ${label} không phải mảng. Không tự sửa; hãy sửa tay rồi thử lại.`);
  }
  return data.hooks as Record<string, unknown[]>;
}

/** Thuần: gỡ đúng mục của mình; nhóm/sự kiện rỗng do mình thì xóa. Không đổi đầu vào. */
export function removeOurs(data: JsonObject, spec: JsonHookSpec, label = "cấu hình"): JsonObject {
  const src = hooksOf(data, label);
  const hooks: Record<string, unknown[]> = {};
  for (const [ev, list] of Object.entries(src)) {
    const kept: unknown[] = [];
    for (const item of list) {
      if (spec.shape === "flat") { if (!spec.isOurs(item)) kept.push(item); continue; }
      if (!isObj(item) || !Array.isArray(item.hooks)) { kept.push(item); continue; }
      const rest = item.hooks.filter((h) => !spec.isOurs(h));
      if (rest.length === item.hooks.length) kept.push(item);
      else if (rest.length > 0) kept.push({ ...item, hooks: rest });
    }
    if (kept.length > 0) hooks[ev] = kept;
  }
  const out: JsonObject = { ...data };
  if (Object.keys(hooks).length > 0) out.hooks = hooks;
  else delete out.hooks;
  return out;
}

export interface HookToAdd { event: string; entry: JsonObject; /** chỉ "grouped" */ matcher?: string }

/** Thuần: thay mục cũ của mình bằng mục mới, giữ mọi thứ khác. Idempotent. */
export function addOurs(data: JsonObject, spec: JsonHookSpec, add: readonly HookToAdd[], base: JsonObject = {}, label = "cấu hình"): JsonObject {
  const cleaned = removeOurs(data, spec, label);
  const hooks: Record<string, unknown[]> = { ...((cleaned.hooks as Record<string, unknown[]> | undefined) ?? {}) };
  for (const a of add) {
    const item = spec.shape === "flat" ? a.entry : { ...(a.matcher !== undefined ? { matcher: a.matcher } : {}), hooks: [a.entry] };
    hooks[a.event] = [...(hooks[a.event] ?? []), item];
  }
  const missing: JsonObject = {};
  for (const [k, v] of Object.entries(base)) if (cleaned[k] === undefined) missing[k] = v;
  return { ...missing, ...cleaned, hooks };
}

/** Thuần: các sự kiện đang có mục của mình, kèm mục đó. */
export function ourEntries(data: JsonObject, spec: JsonHookSpec, label = "cấu hình"): Array<{ event: string; entry: JsonObject }> {
  const out: Array<{ event: string; entry: JsonObject }> = [];
  for (const [ev, list] of Object.entries(hooksOf(data, label))) {
    for (const item of list) {
      if (spec.shape === "flat") { if (spec.isOurs(item)) out.push({ event: ev, entry: item as JsonObject }); continue; }
      if (isObj(item) && Array.isArray(item.hooks)) for (const h of item.hooks) if (spec.isOurs(h)) out.push({ event: ev, entry: h as JsonObject });
    }
  }
  return out;
}

/** JSON với khóa đã sắp xếp: so sánh không phụ thuộc thứ tự khóa (đổi thứ tự khóa không phải thay đổi thật → không ghi, không sao lưu). */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as JsonObject).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

export interface WriteOutcome { changed: boolean; backup: string | null }

/** Ghi `next` nếu khác `data`. Không đổi gì thì không ghi, không sao lưu. */
export function writeIfChanged(file: string, raw: string | null, data: JsonObject, next: JsonObject): WriteOutcome {
  if (raw !== null && same(data, next)) return { changed: false, backup: null };
  return { changed: true, backup: writeSettingsAtomic(file, raw, next as never) };
}

/**
 * Gỡ mục của mình khỏi file. `deleteWhenEmpty`: nếu sau khi gỡ chỉ còn các khóa trong danh sách (vd "version") thì
 * sao lưu rồi xóa hẳn file thay vì để lại file rỗng.
 */
export function uninstallFromFile(file: string, spec: JsonHookSpec, label: string, deleteWhenEmpty: readonly string[] = []): WriteOutcome {
  const { data, raw } = readJsonObject(file, label);
  if (raw === null || ourEntries(data, spec, label).length === 0) return { changed: false, backup: null };
  const next = removeOurs(data, spec, label);
  if (deleteWhenEmpty.length > 0 && Object.keys(next).every((k) => deleteWhenEmpty.includes(k))) {
    const backup = `${file}.${stamp()}.agent-island.bak`;
    copyFileSync(file, backup);
    rmSync(file, { force: true });
    return { changed: true, backup };
  }
  return { changed: true, backup: writeSettingsAtomic(file, raw, next as never) };
}
