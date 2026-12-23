/**
 * Mở ứng dụng theo TÊN. Chỉ hai nguồn, không bao giờ mở đường dẫn/tệp thực thi do model đưa:
 *  1. bảng cố định vài ứng dụng có sẵn của Windows (tên → tệp hệ thống cố định);
 *  2. lối tắt (.lnk/.url) trong Start Menu đã được chỉ mục khởi chạy (launcherIndex) quét sẵn, mở bằng shell như bấm vào lối tắt.
 */
import { fold } from "../../core/launcher";
import { normalizeAppName } from "../../core/cu";
import { searchEntries, type Entry } from "../launcher-index";

export interface BuiltinApp { label: string; exe: string; names: readonly string[] }

export const BUILTIN_APPS: readonly BuiltinApp[] = [
  { label: "Notepad", exe: "notepad.exe", names: ["notepad", "trình soạn thảo văn bản"] },
  { label: "Paint", exe: "mspaint.exe", names: ["paint", "mspaint", "ms paint", "microsoft paint"] },
  { label: "Calculator", exe: "calc.exe", names: ["calculator", "calc", "máy tính", "máy tính bỏ túi"] },
  { label: "File Explorer", exe: "explorer.exe", names: ["file explorer", "explorer", "windows explorer", "this pc", "trình quản lý tệp"] },
  { label: "Snipping Tool", exe: "snippingtool.exe", names: ["snipping tool", "snippingtool", "công cụ cắt"] },
];
const LOOKUP = new Map<string, BuiltinApp>();
for (const b of BUILTIN_APPS) for (const n of b.names) LOOKUP.set(normalizeAppName(n), b);

export type AppMatch = { kind: "builtin"; label: string; exe: string } | { kind: "shortcut"; label: string; path: string };

/** Tìm ứng dụng theo tên; null nếu không có. `entries` = launcherIndex.apps. */
export function findApp(name: string, entries: readonly Entry[]): AppMatch | null {
  const b = LOOKUP.get(normalizeAppName(name));
  if (b) return { kind: "builtin", label: b.label, exe: b.exe };
  const q = fold(name).trim();
  if (q.length < 2) return null;
  // Ưu tiên tên khớp đúng; rồi kết quả đầu tiên của tìm kiếm mờ (chỉ mục Start Menu).
  const exact = entries.find((e) => e.folded === q);
  const hit = exact ?? searchEntries(entries, name, { limit: 1 })[0];
  if (!hit) return null;
  if (!/\.(lnk|url)$/i.test(hit.path)) return null; // chỉ lối tắt Start Menu
  return { kind: "shortcut", label: hit.name, path: hit.path };
}

/** Tiến trình sở hữu cửa sổ của ứng dụng có sẵn khi KHÁC tên tệp mở (Máy tính là ứng dụng Store, cửa sổ do ApplicationFrameHost giữ). */
const WINDOW_EXES: Readonly<Record<string, readonly string[]>> = { "calc.exe": ["calculatorapp.exe"] };

/** Cửa sổ ĐANG MỞ của ứng dụng (trước → sau), để dùng lại thay vì mở bản thứ hai. Lối tắt không cho biết tiến trình nên so phần cuối tiêu đề ("Tài liệu – Word"). */
export function matchOpenWindow<W extends { t: string; e: string }>(app: AppMatch, wins: readonly W[]): W | null {
  const names = app.kind === "builtin" ? BUILTIN_APPS.find((b) => b.exe === app.exe)?.names ?? [] : [app.label];
  const known = new Set(names.map((n) => fold(n).trim()));
  const exes = app.kind === "builtin" ? [app.exe, ...(WINDOW_EXES[app.exe] ?? [])] : [`${fold(app.label).replace(/\s+/g, "")}.exe`];
  return wins.find((w) => {
    if (/^program manager$/i.test(w.t)) return false; // màn hình nền, không phải cửa sổ Explorer
    if (exes.includes(w.e.toLowerCase())) return true;
    const tail = fold(w.t.split(/ [-–—] /).at(-1) ?? "").trim();
    return known.has(tail) && (app.kind === "shortcut" || w.e.toLowerCase() === "applicationframehost.exe");
  }) ?? null;
}
