/**
 * Mở ứng dụng theo TÊN. Chỉ hai nguồn, không bao giờ mở đường dẫn/tệp thực thi do model đưa:
 *  1. bảng cố định vài ứng dụng có sẵn của Windows (tên → tệp hệ thống cố định);
 *  2. lối tắt (.lnk/.url) trong Start Menu đã được chỉ mục khởi chạy (launcherIndex) quét sẵn, mở bằng shell như bấm vào lối tắt.
 */
import { fold } from "../../core/launcher";
import { normalizeAppName } from "../../core/cu";
import { genericTargets, matchApp, type AppCandidate } from "../../core/app-match";
import { searchEntries, type Entry } from "../launcher-index";

export interface BuiltinApp { label: string; exe: string; names: readonly string[]; /** Đối số CỐ ĐỊNH (trang Cài đặt, thư mục của người dùng): không bao giờ lấy từ model. */ args?: readonly string[] }

export const BUILTIN_APPS: readonly BuiltinApp[] = [
  { label: "Notepad", exe: "notepad.exe", names: ["notepad", "trình soạn thảo văn bản"] },
  { label: "Paint", exe: "mspaint.exe", names: ["paint", "mspaint", "ms paint", "microsoft paint"] },
  { label: "Calculator", exe: "calc.exe", names: ["calculator", "calc", "máy tính", "máy tính bỏ túi"] },
  { label: "File Explorer", exe: "explorer.exe", names: ["file explorer", "explorer", "windows explorer", "this pc", "trình quản lý tệp"] },
  { label: "Snipping Tool", exe: "snippingtool.exe", names: ["snipping tool", "snippingtool", "công cụ cắt"] },
  { label: "Settings", exe: "explorer.exe", args: ["ms-settings:"], names: ["settings", "windows settings", "cài đặt"] },
  { label: "Camera", exe: "explorer.exe", args: ["microsoft.windows.camera:"], names: ["camera"] },
  { label: "Downloads", exe: "explorer.exe", args: ["shell:Downloads"], names: ["downloads", "downloads folder"] },
  { label: "Documents", exe: "explorer.exe", args: ["shell:Personal"], names: ["documents", "documents folder"] },
];
const LOOKUP = new Map<string, BuiltinApp>();
for (const b of BUILTIN_APPS) for (const n of b.names) LOOKUP.set(normalizeAppName(n), b);

export type AppMatch = { kind: "builtin"; label: string; exe: string; args?: readonly string[] } | { kind: "shortcut"; label: string; path: string };

/** Từ có trong tên của nhiều ứng dụng: đứng một mình thì không chỉ ra ứng dụng nào ("desktop" từng mở Telegram Desktop). */
const VAGUE = new Set(["desktop", "app", "apps", "ung dung", "phan mem", "chuong trinh", "windows", "microsoft", "google", "office", "studio", "tool", "tools", "pro", "web", "setup", "help"]);
/** Mọi từ của câu hỏi phải là một từ trong tên, hoặc phần đầu (từ 3 chữ) của một từ: "photosh" ra Photoshop, còn "lo" không ra Zalo. */
function namesIt(q: string, folded: string): boolean {
  if (VAGUE.has(q)) return false;
  const words = folded.split(/[^\p{L}\p{N}]+/u);
  return q.split(/\s+/).every((w) => words.some((x) => x === w || (w.length >= 3 && x.startsWith(w))));
}

const builtin = (b: BuiltinApp): AppMatch => ({ kind: "builtin", label: b.label, exe: b.exe, ...(b.args ? { args: b.args } : {}) });
const shortcut = (e: Entry): AppMatch | null => (/\.(lnk|url)$/i.test(e.path) ? { kind: "shortcut", label: e.name, path: e.path } : null); // chỉ lối tắt Start Menu

/** "trình duyệt", "bảng tính"…: cùng bảng tên chung với lúc mở bằng giọng (core/app-match.ts), trên bảng dựng sẵn + lối tắt. */
function genericApp(name: string, entries: readonly Entry[]): AppMatch | null {
  if (!genericTargets(name).length) return null;
  const pool: AppCandidate[] = [...BUILTIN_APPS.map((b) => ({ label: b.label, source: "builtin" as const })), ...entries.map((e) => ({ label: e.name, source: "index" as const }))];
  const m = matchApp(name, pool, { generic: true });
  if (!m?.exact) return null;
  const b = BUILTIN_APPS.find((x) => x.label === m.app.label);
  if (b) return builtin(b);
  const e = entries.find((x) => x.name === m.app.label);
  return e ? shortcut(e) : null;
}

/** Tìm ứng dụng theo tên; null nếu không có. `entries` = launcherIndex.apps. */
export function findApp(name: string, entries: readonly Entry[]): AppMatch | null {
  const b = LOOKUP.get(normalizeAppName(name));
  if (b) return builtin(b);
  const q = fold(name).trim();
  if (q.length < 2) return null;
  // Ưu tiên tên khớp đúng; rồi kết quả đầu của tìm kiếm mà tên thật sự chứa các từ được hỏi. Không đoán từ mẩu chữ.
  const exact = entries.find((e) => e.folded === q);
  // Tên chung đứng trước tìm mờ: "cài đặt" không được thành "Cài đặt Zalo".
  const generic = exact ? null : genericApp(name, entries);
  if (generic) return generic;
  const hit = exact ?? searchEntries(entries, name, { limit: 8 }).find((e) => namesIt(q, e.folded));
  return hit ? shortcut(hit) : null;
}

/** Tiến trình sở hữu cửa sổ của ứng dụng có sẵn khi KHÁC tên tệp mở (Máy tính là ứng dụng Store, cửa sổ do ApplicationFrameHost giữ). */
const WINDOW_EXES: Readonly<Record<string, readonly string[]>> = { "calc.exe": ["calculatorapp.exe"] };
/** Ứng dụng Windows mở qua explorer: cửa sổ KHÔNG thuộc explorer.exe nên phải nhận theo tiến trình riêng/tiêu đề; thư mục thì luôn mở mới. */
const URI_EXES: Readonly<Record<string, readonly string[]>> = { Settings: ["systemsettings.exe"], Camera: ["windowscamera.exe"] };

/** Cửa sổ ĐANG MỞ của ứng dụng (trước → sau), để dùng lại thay vì mở bản thứ hai. Lối tắt không cho biết tiến trình nên so phần cuối tiêu đề ("Tài liệu – Word"). */
export function matchOpenWindow<W extends { t: string; e: string }>(app: AppMatch, wins: readonly W[]): W | null {
  const uri = app.kind === "builtin" && !!app.args;
  if (uri && !URI_EXES[app.label]) return null;
  const names = app.kind === "builtin" ? BUILTIN_APPS.find((b) => b.label === app.label)?.names ?? [] : [app.label];
  const known = new Set(names.map((n) => fold(n).trim()));
  const exes = app.kind === "builtin" ? (uri ? URI_EXES[app.label]! : [app.exe, ...(WINDOW_EXES[app.exe] ?? [])]) : [`${fold(app.label).replace(/\s+/g, "")}.exe`];
  return wins.find((w) => {
    if (/^program manager$/i.test(w.t)) return false; // màn hình nền, không phải cửa sổ Explorer
    if (exes.includes(w.e.toLowerCase())) return true;
    const tail = fold(w.t.split(/ [-–—] /).at(-1) ?? "").trim();
    return known.has(tail) && (app.kind === "shortcut" || w.e.toLowerCase() === "applicationframehost.exe");
  }) ?? null;
}
