// Phần thuần của trang cài đặt Launcher: kiểm đường dẫn thư mục, thêm/bỏ thư mục, đọc kết quả kiểm phím tắt.
import type { LauncherGroupId, LauncherSettings } from "../../core/m8-types";

/** Khớp giới hạn của mảnh cài đặt `lnc` (settings-fragments/lnc.ts: strList(…, 32, 400)). */
export const MAX_FOLDERS = 32;
export const MAX_FOLDER_CHARS = 400;

export type FolderCheck = { ok: true; path: string } | { ok: false; reason: "invalid" };
/** Đường dẫn Windows tuyệt đối (ổ đĩa hoặc UNC). Bỏ dấu nháy bao ngoài (dán từ Explorer "Copy as path"), bỏ dấu gạch cuối, từ chối `..` và ký tự điều khiển. */
export function checkFolder(input: string): FolderCheck {
  let p = input.trim();
  if (p.length >= 2 && /^["'].*["']$/.test(p)) p = p.slice(1, -1).trim();
  if (!p || p.length > MAX_FOLDER_CHARS) return { ok: false, reason: "invalid" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f<>"|?*]/.test(p)) return { ok: false, reason: "invalid" };
  const drive = /^[A-Za-z]:[\\/]/.test(p), unc = /^\\\\[^\\/]+[\\/][^\\/]+/.test(p);
  if (!drive && !unc) return { ok: false, reason: "invalid" };
  if (p.split(/[\\/]+/).includes("..")) return { ok: false, reason: "invalid" };
  if (drive && /^[A-Za-z]:[\\/]*$/.test(p)) return { ok: false, reason: "invalid" }; // cả ổ đĩa: dùng công tắc "Quét cả ổ đĩa", không thêm qua danh sách
  p = p.replace(/[\\/]+$/, "");
  return { ok: true, path: p };
}

const key = (p: string): string => p.replace(/\//g, "\\").toLowerCase();
export type AddResult = { ok: true; folders: string[]; path: string } | { ok: false; reason: "invalid" | "dup" | "max" };
export function addFolder(folders: readonly string[], input: string): AddResult {
  const c = checkFolder(input);
  if (!c.ok) return c;
  if (folders.some((f) => key(f) === key(c.path))) return { ok: false, reason: "dup" };
  if (folders.length >= MAX_FOLDERS) return { ok: false, reason: "max" };
  return { ok: true, folders: [...folders, c.path], path: c.path };
}
export const removeFolder = (folders: readonly string[], path: string): string[] => folders.filter((f) => f !== path);

export const setSource = (s: LauncherSettings, id: LauncherGroupId, on: boolean): LauncherSettings => ({ ...s, sources: { ...s.sources, [id]: on } });

/** Kết quả `lnc:checkHotkey` chưa có hợp đồng chặt: coi là xung đột khi `false`, hoặc `{ok:false}` / `{available:false}` / `{conflict:true}`. */
export function hotkeyConflict(raw: unknown): boolean {
  if (raw === false) return true;
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Record<string, unknown>;
  return r.ok === false || r.available === false || r.conflict === true;
}
