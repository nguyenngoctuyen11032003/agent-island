/**
 * Khớp MỜ tên ứng dụng người dùng NÓI (đã qua nhận dạng, có thể sai) với danh sách ứng dụng THẬT (thuần, không I/O).
 *
 * Vì sao cần: whisper nghe "mở nốt pát" / "open note pad" / "not bad" / "Notebook" thay vì "Notepad"; người nói giọng Việt đọc tên Anh
 * theo kiểu phiên âm ("crôm", "da lô", "éc xeo"). Không thể sửa bằng bảng thay thế cố định — nên so sánh THEO ÂM với tập đóng
 * (danh sách ứng dụng của máy này) và chỉ nhận khi vượt ngưỡng + hơn hẳn ứng viên thứ hai.
 *
 * Cách so: chuẩn hoá về "khoá âm" thô (bỏ dấu, ph→f, c→k, x→s, ch→c, âm cuối vô thanh hoá…) rồi tính khoảng cách chỉnh sửa CÓ TRỌNG SỐ
 * (thay nguyên âm rẻ, thay phụ âm cùng nhóm rẻ, thêm/bớt "e" câm rất rẻ). Không gọi mạng, không đọc đĩa, không chạy gì.
 */
import { APP_ALIASES } from "./rmd-apps";

/** Một ứng dụng có thể mở được (từ bảng dựng sẵn của Windows hoặc chỉ mục lối tắt Start Menu của launcher). */
export interface AppCandidate {
  /** Tên hiển thị gốc (như trong chỉ mục): "Google Chrome", "Notepad". */
  label: string;
  /** "builtin" = bảng cố định của Windows; "index" = lối tắt Start Menu đã chỉ mục. */
  source: "builtin" | "index";
}

/** Bỏ dấu tiếng Việt, chữ thường, chỉ giữ chữ-số-khoảng trắng. */
export function fold(s: string): string {
  return String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/* ---------------------------------------------------------------- khoá âm */

const RULES: Array<[RegExp, string]> = [
  [/^kn/, "n"], [/^wr/, "r"], [/chr/g, "kr"], [/tch/g, "c"], [/ph/g, "f"], [/ck/g, "k"], [/ngh/g, "ng"], [/qu/g, "kw"],
  [/sh/g, "s"], [/ch/g, "c"], [/th/g, "t"], [/kh/g, "k"], [/gh/g, "g"], [/wh/g, "w"], [/tr/g, "c"],
  [/c(?=[eiy])/g, "s"], [/c/g, "k"], [/q/g, "k"], [/(?<=[aeiou])x/g, "ks"], [/x/g, "s"], [/z/g, "s"], [/j/g, "c"], [/y/g, "i"], [/w/g, "u"],
  [/oo/g, "u"], [/ee/g, "i"], [/(.)\1+/g, "$1"],
];
/** Phụ âm cuối từ vựng tiếng Anh bị vô thanh hoá khi người Việt đọc (và khi whisper nghe): d→t, b→p, g→k. */
const DEVOICE: Record<string, string> = { d: "t", b: "p", g: "k" };

/** Khoá âm của MỘT cụm (bỏ khoảng trắng giữa các từ): "nốt pát", "note pad", "Notepad" → gần nhau. */
export function phoneKey(s: string): string {
  const words = fold(s).split(" ").filter(Boolean);
  let out = "";
  for (let w of words) {
    for (const [re, to] of RULES) w = w.replace(re, to);
    w = w.replace(/[bdg]$/, (c) => DEVOICE[c]!);
    out += w;
  }
  return out;
}

const isV = (c: string) => "aeiou".includes(c);
/** Nhóm phụ âm gần âm: thay trong nhóm rẻ hơn thay khác nhóm. */
const GROUP: Record<string, string> = { p: "S", b: "S", t: "S", d: "S", k: "S", g: "S", f: "F", v: "F", s: "F", h: "F", m: "N", n: "N", l: "L", r: "L" };
const PAIR_CLOSE = new Set(["pb", "td", "kg", "fv", "mn", "lr", "sz", "ts", "tk", "pt", "pk"]);

function subCost(a: string, b: string): number {
  if (a === b) return 0;
  const va = isV(a), vb = isV(b);
  if (va && vb) return 0.35;
  if (va !== vb) return (a === "l" && vb) || (b === "l" && va) ? 0.5 : 1; // "-el" ↔ "-eo": người Việt hay nuốt l cuối
  if (PAIR_CLOSE.has(a + b) || PAIR_CLOSE.has(b + a)) return 0.4;
  return GROUP[a] && GROUP[a] === GROUP[b] ? 0.6 : 1;
}
function indelCost(c: string): number {
  if (c === "e") return 0.25;
  if (isV(c)) return 0.4;
  if (c === "h" || c === "n" || c === "g") return 0.6; // đuôi ng/nh dễ rụng
  return 1;
}

/** Khoảng cách chỉnh sửa có trọng số giữa hai khoá âm. */
export function phoneDistance(a: string, b: string): number {
  const n = a.length, m = b.length;
  let prev = new Array<number>(m + 1);
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1]! + indelCost(b[j - 1]!);
  for (let i = 1; i <= n; i++) {
    const cur = new Array<number>(m + 1);
    cur[0] = prev[0]! + indelCost(a[i - 1]!);
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(prev[j]! + indelCost(a[i - 1]!), cur[j - 1]! + indelCost(b[j - 1]!), prev[j - 1]! + subCost(a[i - 1]!, b[j - 1]!));
    }
    prev = cur;
  }
  return prev[m]!;
}

/** Độ giống 0..1 giữa hai cụm theo âm. */
export function phoneSim(a: string, b: string): number {
  const ka = phoneKey(a), kb = phoneKey(b);
  if (!ka || !kb) return 0;
  return Math.max(0, 1 - phoneDistance(ka, kb) / Math.max(ka.length, kb.length));
}

/* ---------------------------------------------------------------- tên gọi khác của một ứng dụng */

/** Bí danh bổ sung (cách người dùng hay gọi) theo tên đã bỏ dấu. Chỉ dùng cho ứng dụng thực sự có trong danh sách. */
const EXTRA: Record<string, string[]> = {
  "notepad": ["note pad", "not pad", "sổ tay", "trình soạn thảo văn bản"],
  "paint": ["ms paint", "mspaint", "microsoft paint", "vẽ"],
  "calculator": ["calc", "máy tính", "máy tính bỏ túi", "may tinh"],
  "file explorer": ["explorer", "windows explorer", "trình quản lý tệp", "quản lý tệp", "quản lý tập tin", "this pc"],
  "snipping tool": ["công cụ cắt", "cắt màn hình", "snip"],
  "visual studio code": ["vs code", "vscode", "v s code", "visual studio", "vi es code"],
  "task manager": ["trình quản lý tác vụ", "quản lý tác vụ", "taskmgr"],
  "command prompt": ["cmd", "dấu nhắc lệnh"],
  "control panel": ["bảng điều khiển"],
  "google chrome": ["chrome", "trình duyệt chrome", "crôm"],
  "microsoft edge": ["edge"],
  "powerpoint": ["power point"],
  "onenote": ["one note"],
  "obs studio": ["obs"],
  "docker desktop": ["docker"],
  "cốc cốc": ["coc coc", "cốc", "cộc cộc"],
  "zalo": ["za lô", "da lô", "zalo"],
};

/**
 * Tên gọi CHUNG ("mở trình duyệt", "mở bảng tính") → ứng dụng thật theo thứ tự ưu tiên. Tập đóng, chỉ khớp ĐÚNG cả cụm, chỉ tiếng Việt;
 * không đích nào là dòng lệnh/shell. CHỈ dùng khi tra đích của một việc đã được hiểu (`generic: true`: hành động `open` của mô hình, `open_app`).
 * Đường tắt nghe-là-mở không dùng: "mở lịch", "mở cài đặt" có thể là của chính Island nên để mô hình hiểu.
 */
const BROWSERS = ["google chrome", "microsoft edge", "coc coc", "firefox", "mozilla firefox", "brave"];
const WRITERS = ["word", "microsoft word", "wps writer", "libreoffice writer", "notepad"];
const GENERIC: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ["trinh duyet", BROWSERS], ["trinh duyet web", BROWSERS],
  ["cai dat", ["settings"]], ["thiet lap", ["settings"]],
  ["may tinh", ["calculator"]],
  ["bang tinh", ["excel", "microsoft excel", "libreoffice calc", "wps spreadsheets"]],
  ["soan thao", WRITERS], ["soan thao van ban", WRITERS],
  ["trinh chieu", ["powerpoint", "microsoft powerpoint", "libreoffice impress", "wps presentation"]],
  ["may anh", ["camera"]],
  ["lich", ["calendar"]],
  ["thu muc tai xuong", ["downloads"]], ["thu muc tai ve", ["downloads"]],
  ["thu muc tai lieu", ["documents"]],
]);
/** Các ứng dụng mà một tên gọi chung có thể trỏ tới (rỗng = không phải tên chung). */
export const genericTargets = (spoken: string): readonly string[] => GENERIC.get(fold(spoken)) ?? GENERIC.get(stripGeneric(spoken)) ?? [];

const BRAND_PREFIX = /^(microsoft|google|windows|adobe|mozilla|apple)\s+/;
const TRAIL_NOISE = /\s+(desktop|studio|classic|app|application|installer|client)$/;

/** Bí danh CHỈ tiếng Việt (có dấu hoặc là từ Việt): bỏ qua khi người dùng đang nói tiếng Anh ("start the meeting" ≠ "máy tính"). */
const VI_ONLY = new Set(["may tinh", "may tinh bo tui", "so tay", "trinh soan thao van ban", "trinh quan ly tep", "quan ly tep", "quan ly tap tin", "cong cu cat", "cat man hinh", "trinh quan ly tac vu", "quan ly tac vu", "dau nhac lenh", "bang dieu khien", "ve", "coc", "cuoc cuoc", "coc coc", "cac cac"]);
export const isViOnlyName = (folded: string): boolean => VI_ONLY.has(folded);

/** Tên suy ra từ chính nhãn (bỏ ngoặc/phiên bản/thương hiệu/đuôi) + tên trong bảng bí danh tiến trình (rmd-apps): cách gọi quen thuộc ("chrome", "vs code"). */
function conventionalNames(label: string): Set<string> {
  const out = new Set<string>();
  const base = fold(label.replace(/\([^)]*\)/g, " ").replace(/\b\d+(?:\.\d+)*\b/g, " ")) || fold(label);
  out.add(fold(label));
  if (base) out.add(base);
  const nb = base.replace(BRAND_PREFIX, "");
  if (nb.length >= 3) out.add(nb);
  const nt = nb.replace(TRAIL_NOISE, "");
  if (nt.length >= 3 && nt !== nb) out.add(nt);
  // Bảng bí danh tiến trình đã có (rmd-apps): tên nào của một mục trùng thì lấy cả mục.
  for (const a of APP_ALIASES) {
    const names = [a.label, ...a.names].map(fold);
    if ([...out].some((v) => names.includes(v))) for (const n of names) if (n.length >= 3) out.add(n);
  }
  return out;
}
/** Cách viết/đọc lại tên (tách từ, phiên âm Việt, tiếng Việt): "note pad", "crôm", "máy tính". Khác tên quen thuộc ở chỗ nên được SỬA thành tên chuẩn. */
function respellings(label: string): Set<string> {
  const conv = conventionalNames(label);
  const out = new Set<string>();
  for (const v of conv) for (const x of EXTRA[v] ?? []) { const f = fold(x); if (!conv.has(f)) out.add(f); }
  return out;
}
/** Tên đã nói (bỏ dấu) là cách viết/đọc lại của `label` (cần sửa) chứ không phải tên quen thuộc (giữ nguyên lời người nói). */
export const isRespelling = (label: string, foldedSpoken: string): boolean => respellings(label).has(foldedSpoken);

/** Mọi cách gọi (đã bỏ dấu) của một ứng dụng: tên gốc, bỏ ngoặc/phiên bản/thương hiệu, bí danh. */
export function nameVariants(label: string): string[] {
  return [...new Set([...conventionalNames(label), ...respellings(label)])].filter((v) => v.length >= 2);
}

/* ---------------------------------------------------------------- khớp */

export interface AppMatch {
  app: AppCandidate;
  /** 0..1 */
  score: number;
  /** Điểm của ứng dụng KHÁC tốt nhất kế tiếp (để xét độ chênh). */
  runnerUp: number;
  /** "high": đủ chắc để sửa chữ/đề xuất mở; "medium": chỉ gợi ý hỏi lại. */
  confidence: "high" | "medium";
  exact: boolean;
}

/** Ngưỡng (đã chỉnh theo bộ đo `scripts/stt-bench`, xem NOTES/i-stt.md). */
export const HIGH = 0.86;
export const MEDIUM = 0.74;
/** Độ chênh tối thiểu so với ứng dụng thứ hai. */
export const MARGIN = 0.07;

interface Indexed { app: AppCandidate; names: Array<{ f: string; key: string; vi: boolean }> }
const indexCache = new WeakMap<readonly AppCandidate[], Indexed[]>();
function indexOf(apps: readonly AppCandidate[]): Indexed[] {
  let ix = indexCache.get(apps);
  if (!ix) {
    ix = apps.map((app) => ({ app, names: nameVariants(app.label).map((f) => ({ f, key: phoneKey(f), vi: isViOnlyName(f) })) }));
    indexCache.set(apps, ix);
  }
  return ix;
}

/** Tách bỏ danh từ chung đứng trước tên: "ứng dụng", "trình duyệt", "app", "the"… */
const GENERIC_HEAD = /^((?:ung dung|phan mem|chuong trinh|trinh duyet|app|application|program|software|the|my|a|cai)\s+)+/;
export function stripGeneric(spoken: string): string {
  const f = fold(spoken);
  const r = f.replace(GENERIC_HEAD, "").trim();
  return r || f;
}

/** Khớp cụm đã nói với danh sách ứng dụng. null nếu không đủ giống. */
export function matchApp(spoken: string, apps: readonly AppCandidate[], opts: { lang?: "vi" | "en"; generic?: boolean } = {}): AppMatch | null {
  const targets = opts.generic && opts.lang !== "en" ? genericTargets(spoken) : [];
  if (targets.length) {
    // Ứng dụng tên đúng như lời nói thì thắng; rồi tới thứ tự ưu tiên của tên chung. Không có ứng dụng nào → khớp như thường.
    for (const t of [fold(spoken), ...targets]) {
      const hit = indexOf(apps).find((x) => x.names.some((n) => n.f === t && !n.vi));
      if (hit) return { app: hit.app, score: 1, runnerUp: 0, confidence: "high", exact: true };
    }
  }
  const f = stripGeneric(spoken);
  if (f.length < 2 || f.length > 40) return null;
  const key = phoneKey(f);
  if (key.length < 2) return null;
  const scored: Array<{ app: AppCandidate; s: number; exact: boolean }> = [];
  for (const { app, names } of indexOf(apps)) {
    let best = 0, exact = false;
    for (const n of names) {
      if (n.vi && opts.lang === "en") continue;
      // Khớp đúng cả tên gốc = 1; khớp đúng bí danh = 0,999 (để "chrome" ưu tiên mục tên "Chrome" hơn "Google Chrome").
      if (n.f === f) { best = n.f === names[0]!.f ? 1 : 0.999; exact = true; if (best === 1) break; continue; }
      // Từ viết tắt/ngắn (≤ 3 ký tự âm) chỉ nhận khi KHỚP ĐÚNG; còn lại so theo âm.
      if (n.key.length <= 3 || key.length <= 3) continue;
      const s = 1 - phoneDistance(key, n.key) / Math.max(key.length, n.key.length);
      // Bí danh thuần Việt ("máy tính", "công cụ cắt") thì bộ nhận dạng viết đúng chữ: gần âm lỏng là câu KHÁC ("bật máy lạnh", "mở công ty").
      if (!n.vi || s >= HIGH) best = Math.max(best, s);
    }
    if (best > 0) scored.push({ app, s: best, exact });
  }
  scored.sort((a, b) => b.s - a.s);
  const top = scored[0];
  if (!top) return null;
  const second = scored.find((x) => x.app.label.toLowerCase() !== top.app.label.toLowerCase());
  const runnerUp = second?.s ?? 0;
  // Hai ứng dụng khác nhau cùng khớp đúng (cùng bí danh): không đoán.
  if (top.exact && top.s < 1 && second?.exact && second.s >= top.s - 0.002) return null;
  if (top.exact) return { app: top.app, score: 1, runnerUp, confidence: "high", exact: true };
  if (top.s < MEDIUM || top.s - runnerUp < MARGIN) return null;
  return { app: top.app, score: top.s, runnerUp, confidence: top.s >= HIGH ? "high" : "medium", exact: false };
}

/* ---------------------------------------------------------------- lọc cho gợi ý/gợi nhớ */

/** Tên lối tắt rác (tài liệu, công cụ phụ, gỡ cài đặt…) không nên đưa vào gợi ý nhận dạng hay làm đích mở bằng giọng nói. */
const NOISY = /\b(uninstall|gỡ cài đặt|documentation|manual|manuals|docs|release notes|faq|readme|installation notes|revision history|example|sample|samples|debuggable|cross tools|native tools|developer (?:command|powershell)|website|reload configuration|what'?s new|có gì mới|trợ giúp|tài liệu|help)\b/i;
export function isUsefulAppName(label: string): boolean {
  const t = label.trim();
  return t.length >= 2 && t.length <= 32 && !NOISY.test(t) && !/\(\d+\)\s*$/.test(t);
}

/** Ứng dụng dùng shell/dòng lệnh/trình sửa hệ thống: giọng nói KHÔNG được mở (người dùng tự mở qua Launcher). */
const SHELL_APP = /\b(command prompt|cmd|powershell|pwsh|terminal|git bash|git cmd|wsl|registry editor|regedit|services|computer management|task scheduler|event viewer|system configuration|disk cleanup|windows terminal|python|idle|node\.?js|sql shell|psql|developer|dòng lệnh)\b/i;
export const isShellLikeApp = (label: string): boolean => SHELL_APP.test(label);

/** Ứng dụng quen thuộc (có trong bảng bí danh) xếp trước khi chọn tên cho gợi ý nhận dạng. */
export function popularityWeight(label: string): number {
  const v = nameVariants(label);
  return APP_ALIASES.some((a) => [a.label, ...a.names].map(fold).some((n) => v.includes(n))) ? 2 : 1;
}
