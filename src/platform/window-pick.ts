/**
 * Chọn đúng cửa sổ terminal/IDE của một phiên (THUẦN: nhận danh sách cửa sổ + chuỗi tiến trình cha, trả cửa sổ chọn hoặc lý do thất bại).
 * Phần gọi Win32 (liệt kê cửa sổ, đưa lên trước) nằm ở windows.ts và chỉ làm việc mỏng; mọi quyết định ở đây để test bằng danh sách giả.
 */

export interface WinInfo {
  hwnd: number;
  pid: number;
  title: string;
  /** Tên file chạy (không đường dẫn, chữ thường), ví dụ "windowsterminal.exe". Thiếu = không rõ. */
  exe?: string;
  minimized?: boolean;
  /** Thứ tự z (0 = trên cùng). Dùng để chọn cửa sổ trên cùng khi không phân biệt được. */
  z: number;
  /** Màn hình chứa cửa sổ (định danh bất kỳ). Chỉ để báo cáo/test: mọi cửa sổ trên mọi màn hình đều được xét như nhau. */
  monitor?: number;
}

/** Mã lý do thất bại (máy đọc): renderer có thể dịch theo mã thay vì dùng `message` tiếng Việt. */
/** "ambiguous" đi cùng ok:true: đã chọn cửa sổ trên cùng trong nhiều cửa sổ giống nhau (lưu ý, không phải lỗi). */
/** "tab-unknown" cũng đi cùng ok:true: đã đưa ĐÚNG cửa sổ lên nhưng không chắc tab nào của phiên (cửa sổ nhiều tab): người dùng chọn tab thủ công. */
export type FocusReason = "closed" | "not-found" | "remote" | "blocked" | "unsupported" | "error" | "ambiguous" | "tab-unknown";

export interface PickInput {
  windows: WinInfo[];
  /** Chuỗi tiến trình: PID của agent, rồi cha, ông… (gần nhất trước). Rỗng nếu không biết. */
  chain: number[];
  /** Tiến trình agent còn sống (undefined = không biết). */
  alive?: boolean;
  pid?: number;
  projectName: string;
  vscode: boolean;
  /** Tên phiên (đặt bởi agent) để phân biệt nhiều cửa sổ cùng dự án. */
  sessionTitle?: string;
  /** Nhãn môi trường từ xa ("WSL: Ubuntu", "ssh: host"): phiên chạy ở máy khác, PID không có nghĩa trên Windows. */
  envLabel?: string;
}

export type PickResult =
  | { ok: true; win: WinInfo; how: "ide-title" | "pid-chain" | "title"; ambiguous: boolean }
  | { ok: false; reason: "closed" | "not-found" | "remote"; message: string };

export const TERMINAL_EXES = new Set([
  "windowsterminal.exe", "wt.exe", "conhost.exe", "openconsole.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "alacritty.exe", "wezterm-gui.exe",
  "wezterm.exe", "kitty.exe", "mintty.exe", "tabby.exe", "hyper.exe", "ghostty.exe", "warp.exe", "rio.exe",
]);
export const IDE_EXES = new Set([
  "code.exe", "code - insiders.exe", "cursor.exe", "windsurf.exe", "vscodium.exe", "codium.exe", "idea64.exe", "pycharm64.exe", "webstorm64.exe",
  "rider64.exe", "clion64.exe", "goland64.exe", "phpstorm64.exe", "rubymine64.exe", "studio64.exe", "devenv.exe", "zed.exe", "sublime_text.exe",
]);
/** Tiến trình cha "bên ngoài" của terminal: đi tới đây nghĩa là cửa sổ terminal đã mất, KHÔNG được đưa cửa sổ của chúng lên thay. */
const SHELL_HOST_EXES = new Set([
  "explorer.exe", "svchost.exe", "services.exe", "wininit.exe", "winlogon.exe", "system", "applicationframehost.exe", "sihost.exe", "taskhostw.exe", "runtimebroker.exe",
]);

const isHost = (w: WinInfo): boolean => !!w.exe && (TERMINAL_EXES.has(w.exe) || IDE_EXES.has(w.exe));
const isIde = (w: WinInfo): boolean => !!w.exe && IDE_EXES.has(w.exe);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tiêu đề chứa `name` như một từ nguyên (không dính vào "proj-ui", "myproj2"); không phân biệt hoa thường. */
export function titleHas(title: string, name: string | undefined): boolean {
  const n = (name ?? "").trim();
  if (n.length < 2 || n === "(không rõ)") return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}_.-])${esc(n)}(?:$|[^\\p{L}\\p{N}_.-])`, "iu").test(title);
}

const hint = (w: WinInfo, i: PickInput): boolean => titleHas(w.title, i.projectName) || titleHas(w.title, i.sessionTitle);
const byZ = (a: WinInfo, b: WinInfo) => a.z - b.z;

/** Trong nhiều cửa sổ ứng viên: ưu tiên cái mang nhãn môi trường, rồi cái trên cùng. */
function best(cands: WinInfo[], i: PickInput): WinInfo {
  const label = i.envLabel?.toLowerCase();
  const labelled = label ? cands.filter((w) => w.title.toLowerCase().includes(label)) : [];
  return [...(labelled.length ? labelled : cands)].sort(byZ)[0]!;
}

export const MESSAGES = {
  closed: "Cửa sổ của phiên này đã đóng (tiến trình agent không còn chạy).",
  notFound: "Không tìm thấy cửa sổ của phiên này. Có thể terminal đã đóng hoặc đang ẩn trong khay.",
  noPid: "Chưa biết cửa sổ nào là của phiên này (hook không báo tiến trình và không có cửa sổ nào mang tên dự án).",
  remote: "Phiên này chạy ở môi trường khác (WSL/SSH/container) nên không tìm được cửa sổ của nó trên máy này. Hãy mở terminal đó thủ công.",
  ambiguous: "Có nhiều cửa sổ cùng loại, đã chọn cửa sổ trên cùng. Nếu chưa đúng, hãy bấm vào đúng cửa sổ.",
  blocked: "Windows chặn đưa cửa sổ lên trên; hãy bấm vào cửa sổ terminal.",
  tabUnknown: "Đã đưa cửa sổ lên, nhưng không chắc tab nào là của phiên này. Hãy chọn tab thủ công (có nút sao chép tên phiên).",
} as const;

export function pickWindow(i: PickInput): PickResult {
  const remote = !!i.envLabel;
  const hosts = i.windows.filter(isHost);

  if (remote) {
    // PID của hook từ xa là PID của máy khác: tuyệt đối không dùng để dò cây tiến trình Windows (sẽ trúng cửa sổ lạ).
    const cands = hosts.filter((w) => hint(w, i));
    const inLabel = cands.filter((w) => w.title.toLowerCase().includes(i.envLabel!.toLowerCase()));
    if (cands.length === 0) return { ok: false, reason: "remote", message: MESSAGES.remote };
    const pool = inLabel.length ? inLabel : cands;
    return { ok: true, win: best(pool, i), how: "ide-title", ambiguous: pool.length > 1 };
  }

  // 1) VS Code và các IDE cùng họ: một tiến trình có nhiều cửa sổ → chọn theo tên dự án trong tiêu đề.
  if (i.vscode) {
    const ides = hosts.filter((w) => isIde(w) && hint(w, i));
    if (ides.length) {
      const owned = ides.filter((w) => i.chain.includes(w.pid));
      const pool = owned.length ? owned : ides;
      return { ok: true, win: best(pool, i), how: "ide-title", ambiguous: pool.length > 1 };
    }
  }

  // 2) Đi ngược chuỗi tiến trình cha: cửa sổ của tổ tiên gần nhất. Dừng ở tiến trình hệ thống/Explorer (cửa sổ terminal đã mất).
  for (const p of i.chain) {
    const ws = i.windows.filter((w) => w.pid === p && !(w.exe && SHELL_HOST_EXES.has(w.exe)));
    if (ws.length === 0) continue;
    const hinted = ws.filter((w) => hint(w, i));
    const pool = hinted.length ? hinted : ws;
    return { ok: true, win: best(pool, i), how: "pid-chain", ambiguous: pool.length > 1 };
  }

  // 3) Dự phòng theo tiêu đề: chỉ trong các ứng dụng terminal/IDE đã biết (không bắt nhầm tab trình duyệt có tên dự án).
  const titled = hosts.filter((w) => hint(w, i));
  if (titled.length) return { ok: true, win: best(titled, i), how: "title", ambiguous: titled.length > 1 };

  if (i.pid !== undefined && i.alive === false) return { ok: false, reason: "closed", message: MESSAGES.closed };
  return { ok: false, reason: "not-found", message: i.pid === undefined && i.chain.length === 0 ? MESSAGES.noPid : MESSAGES.notFound };
}

/** Kết quả liệt kê từ tiến trình PowerShell (một dòng JSON thuần ASCII) → dữ liệu có kiểu; hỏng/không đúng dạng → null. */
export function parseWindowDump(raw: string | null): { alive: boolean | undefined; chain: number[]; windows: WinInfo[] } | null {
  if (!raw) return null;
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const o = j as { alive?: unknown; chain?: unknown; wins?: unknown };
  if (!Array.isArray(o.wins)) return null;
  const windows: WinInfo[] = [];
  for (const w of o.wins as Array<Record<string, unknown>>) {
    if (!w || typeof w.h !== "number" || typeof w.p !== "number" || typeof w.t !== "string" || typeof w.z !== "number") continue;
    windows.push({ hwnd: w.h, pid: w.p, title: w.t, z: w.z, ...(typeof w.e === "string" && w.e ? { exe: w.e } : {}), minimized: w.m === 1, ...(typeof w.d === "number" ? { monitor: w.d } : {}) });
  }
  const chain = Array.isArray(o.chain) ? (o.chain as unknown[]).filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0) : [];
  return { alive: typeof o.alive === "boolean" ? o.alive : undefined, chain, windows };
}

// ---------------------------------------------------------------- chọn tab trong cửa sổ nhiều tab (Windows Terminal, qua UI Automation)

export interface TabInfo { index: number; name: string; selected: boolean }
export interface TabHint { sessionTitle?: string; projectName?: string }
export type TabPick = { index: number; how: "session-title" | "project" };

/**
 * Tab của phiên trong một cửa sổ nhiều tab, chỉ khi CHẮC: đúng MỘT tab mang tên phiên (tên đặt bởi agent), hoặc — khi không có tên phiên
 * khớp — đúng MỘT tab mang tên dự án. Nhiều tab cùng khớp (vd 3 phiên cùng dự án), hoặc không tab nào khớp → null: KHÔNG đoán
 * (chọn nhầm tab tệ hơn không chọn: người dùng gõ nhầm vào phiên khác). Tên < 3 ký tự không đủ làm bằng chứng.
 */
export function pickTab(tabs: readonly TabInfo[], hint: TabHint): TabPick | null {
  const ok = (s: string | undefined): s is string => !!s && s.trim().length >= 3;
  if (ok(hint.sessionTitle)) {
    const m = tabs.filter((t) => titleHas(t.name, hint.sessionTitle));
    if (m.length === 1) return { index: m[0]!.index, how: "session-title" };
    if (m.length > 1) return null;
  }
  if (ok(hint.projectName)) {
    const m = tabs.filter((t) => titleHas(t.name, hint.projectName));
    if (m.length === 1) return { index: m[0]!.index, how: "project" };
  }
  return null;
}

/** Kết quả liệt kê tab từ PowerShell (một dòng JSON thuần ASCII: [{"n":tên,"s":1|0}]) → danh sách có kiểu; hỏng → null. */
export function parseTabDump(raw: string | null): TabInfo[] | null {
  if (!raw) return null;
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(j)) return null;
  const out: TabInfo[] = [];
  (j as Array<Record<string, unknown>>).forEach((t, index) => { if (t && typeof t.n === "string") out.push({ index, name: t.n, selected: t.s === 1 }); });
  return out;
}
