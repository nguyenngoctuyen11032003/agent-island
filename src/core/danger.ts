/**
 * Nhận diện lệnh shell phá hủy, ghi đè không hoàn tác được, hoặc chạm vào thứ nhạy cảm. Đây là lớp CẢNH BÁO
 * (buộc giữ nút để cho phép, và không bao giờ cho "luôn cho phép"), KHÔNG phải ranh giới bảo mật: luôn thiên về
 * báo thừa hơn bỏ sót, và không thể thắng một người viết lệnh cố che giấu.
 *
 * Tách lệnh ghép (; && || |, xuống dòng) thành từng đoạn rồi xét riêng, nên `echo ok && rm -rf x` vẫn bị bắt,
 * còn `echo "rm -rf"` thì không bị báo nhầm.
 *
 * Chủ app chốt: GỠ phần mềm, định dạng, đặt lại máy, dọn thùng rác và XÓA tệp luôn là nguy hiểm (kể cả một tệp trong dự án), để các việc còn lại được chạy thẳng.
 *
 * M6: `classifyDanger` trả về NHÓM (DangerCategory) kèm cờ `dangerous`; `isDangerous` luôn bằng `classifyDanger(c).dangerous`.
 * Các nhóm cần thư mục dự án (ghi ra ngoài `cwd`) chỉ xét tương đối khi có `cwd`; đường dẫn hệ thống/nhạy cảm luôn bị báo.
 * Hiệu năng: mọi lượng từ lặp đều có chặn trên hoặc neo ở ranh giới từ; đầu vào dài hơn MAX_ANALYZE_CHARS không phân tích.
 */
import { DANGER_CATEGORIES, type DangerCategory, type DangerReport } from "./agent-types";

export interface DangerOpts {
  /** Thư mục dự án của phiên (tuyệt đối). Có thì "ngoài dự án" được xét; thiếu thì chỉ báo đường dẫn hệ thống/nhạy cảm. */
  cwd?: string;
  /** Thư mục home để giải `~`, `$HOME`, `%USERPROFILE%` chính xác. Thiếu thì `~…` coi là nằm ngoài dự án. */
  home?: string;
  /** Chữ được gõ ở nơi không phải dòng lệnh: xóa một tệp chỉ tính khi tham số có dạng cờ hay đường dẫn ("Trash can for sale" là câu văn). */
  prose?: boolean;
}

// ================================================================ đường dẫn (kiểu Windows)

const HOME = "<home>";
const TMP = "<tmp>";
const CWD_MARK = "<cwd>";

const ENV_MAP: Record<string, string> = {
  home: HOME, userprofile: HOME, homepath: HOME,
  appdata: `${HOME}/appdata/roaming`, localappdata: `${HOME}/appdata/local`,
  temp: TMP, tmp: TMP, tmpdir: TMP,
  systemroot: "c:/windows", windir: "c:/windows", systemdrive: "c:", programfiles: "c:/program files", "programfiles(x86)": "c:/program files (x86)", programdata: "c:/programdata",
  pwd: CWD_MARK, cd: CWD_MARK, psscriptroot: CWD_MARK,
  profile: `${HOME}/documents/windowspowershell/microsoft.powershell_profile.ps1`,
};

/**
 * Chuẩn hóa đường dẫn để so sánh: \ → /, không phân biệt hoa thường, giải `.`/`..`, ổ đĩa, UNC, `/c/…` (Git Bash), `/mnt/c/…` (WSL),
 * `~`, `$HOME`, `%USERPROFILE%`, `$env:APPDATA`… Đường dẫn tương đối được nối vào `base` (nếu có).
 * Trả về null khi không giải được (biến lạ, thiếu base cho `$PWD`). Không có `base` thì đường dẫn tương đối giữ dạng tương đối.
 */
export function normalizeFsPath(p: string, base?: string, home?: string): string | null {
  let s = p.trim();
  if (!s) return null;
  let prefix = "";
  if (s === "~" || /^~[\\/]/.test(s)) { prefix = HOME; s = s.slice(1); }
  else if (/^\$\(\s*pwd\s*\)|^`pwd`/.test(s)) { prefix = CWD_MARK; s = s.replace(/^\$\(\s*pwd\s*\)|^`pwd`/, ""); }
  else {
    const m = /^(?:\$\{?(?:env:)?([A-Za-z_][A-Za-z0-9_()]{0,40})\}?|%([A-Za-z_][A-Za-z0-9_()]{0,40})%)/.exec(s);
    if (m) {
      const mapped = ENV_MAP[(m[1] ?? m[2]!).toLowerCase()];
      if (!mapped) return null;
      prefix = mapped; s = s.slice(m[0].length);
    }
  }
  if (/[$%`]/.test(s) && /\$\w|\$\{|`|%\w+%/.test(s)) return null; // biến nằm giữa đường dẫn
  s = (prefix + s.replace(/\\/g, "/"));
  s = s.replace(/^\/mnt\/([a-z])(?=\/|$)/i, "$1:").replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:");
  const unc = s.startsWith("//") && !s.startsWith("///");
  let isAbs = /^([a-zA-Z]:)?\//.test(s) || /^[a-zA-Z]:$/.test(s) || s.startsWith("<");
  if (!isAbs) {
    if (base === undefined) {
      const rel = collapse(s.split("/"), false);
      return rel.length === 0 ? "." : rel.join("/").toLowerCase();
    }
    const b = normalizeFsPath(base, undefined, home);
    if (b === null) return null;
    s = `${b}/${s}`;
    isAbs = true;
  }
  const parts = s.split("/");
  let root = "";
  if (unc) { root = "//"; parts.splice(0, 2); }
  else if (parts[0] === "") { root = "/"; parts.shift(); }
  else if (/^[a-zA-Z]:$/.test(parts[0]!)) { root = parts.shift()!.toLowerCase() + "/"; }
  else { root = parts.shift()! + "/"; } // <home>, <tmp>, <cwd>
  let out = root + collapse(parts, true).join("/");
  out = out.toLowerCase();
  if (out.length > 1 && out.endsWith("/") && !/^[a-z]:\/$/.test(out)) out = out.slice(0, -1);
  if (out.startsWith(CWD_MARK)) {
    if (base === undefined) return null;
    const b = normalizeFsPath(base, undefined, home);
    if (b === null) return null;
    out = b + out.slice(CWD_MARK.length);
  }
  if (out.startsWith(HOME) && home) {
    const h = normalizeFsPath(home);
    if (h && !h.startsWith("<")) out = h + out.slice(HOME.length);
  }
  return out;
}

/** Giải `.` và `..` (không vượt khỏi gốc khi `abs`). */
function collapse(parts: string[], abs: boolean): string[] {
  const out: string[] = [];
  for (const x of parts) {
    if (x === "" || x === ".") continue;
    if (x === "..") { if (out.length > 0 && out[out.length - 1] !== "..") out.pop(); else if (!abs) out.push(".."); continue; }
    out.push(x);
  }
  return out;
}

/** `child` nằm trong (hoặc bằng) `dir`; cả hai đã qua normalizeFsPath. Ranh giới theo thư mục (proj\app không chứa proj\application). */
export function isInsidePath(child: string, dir: string): boolean {
  if (child === dir) return true;
  return child.startsWith(dir.endsWith("/") ? dir : dir + "/");
}

// Nơi không bao giờ được ghi dù nằm ngoài hay trong dự án: tự khởi chạy, hồ sơ shell, khóa SSH, cấu hình agent, hook git.
const ALWAYS_SENSITIVE_WRITE: RegExp[] = [
  /(?:^|\/)\.ssh(?:\/|$)/, /(?:^|\/)\.gnupg(?:\/|$)/,
  /(?:^|\/)\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zshenv|zprofile|zlogin|zlogout|kshrc|cshrc|tcshrc|inputrc)$/,
  /(?:^|\/)\.config\/fish\//,
  /(?:^|\/)(?:microsoft\.[a-z.]{0,30}_)?profile\.ps1$/,
  /(?:^|\/)(?:windowspowershell|powershell)\/(?:profile|microsoft\.[a-z.]{0,30}_profile)\.ps1$/,
  /(?:^|\/)start menu\/programs\/startup(?:\/|$)/, /(?:^|\/)\.config\/autostart(?:\/|$)/, /(?:^|\/)library\/launch(?:agents|daemons)(?:\/|$)/,
  /(?:^|\/)\.claude\/(?:settings(?:\.local)?\.json|\.credentials\.json|hooks)(?:\/|$)/, /(?:^|\/)\.codex\/(?:config\.toml|hooks\.json|auth\.json)$/, /(?:^|\/)\.agent-island(?:\/|$)/,
  /(?:^|\/)\.git\/(?:hooks|config)(?:\/|$)/,
  /(?:^|\/)\.(?:npmrc|pypirc|netrc|gitconfig|git-credentials)$/, /(?:^|\/)_netrc$/,
];
// Hệ thống: chỉ xét khi đường dẫn không nằm trong dự án (cwd có thể chính là /opt/app trong container).
const SYSTEM_WRITE: RegExp[] = [
  /^[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata|boot|recovery|\$recycle\.bin|system volume information)(?:\/|$)/,
  /^\/(?:etc|usr|bin|sbin|lib|lib32|lib64|libx32|boot|sys|proc|dev|opt|root|srv|system|library|applications|private\/etc|var\/(?:lib|log|spool|run))(?:\/|$)/,
  /^\/\/(?!\/)/,
  new RegExp(`^${HOME}/appdata/roaming/microsoft/windows/start menu(?:/|$)`),
];

/** Nơi ghi vô hại (thiết bị rỗng, luồng chuẩn). Không phân biệt hoa thường. */
const SINKS = new Set(["/dev/null", "nul", "$null", "/dev/stdout", "/dev/stderr", "/dev/stdin", "/dev/tty", "/dev/zero", "con", "-", "nul:", "$null;"]);

interface WalkCtx {
  cwd?: string;
  home?: string;
  /** Thư mục hiện hành theo `cd` trong cùng lệnh; null = không rõ (cd tới biến). */
  dir: string | null | undefined;
  cats: Set<DangerCategory>;
  /** Tệp vừa tải về (tên thường) trong cùng lệnh: chạy lại chúng là tải-rồi-chạy. */
  downloaded: Set<string>;
  /** Lệnh gỡ phần mềm / định dạng / đặt lại máy / dọn thùng rác (không tính xóa tệp thường): xem `removesSoftware`. */
  removes?: boolean;
  prose?: boolean;
}

const add = (c: WalkCtx, cat: DangerCategory) => { c.cats.add(cat); };

const ABS = /^(?:[a-z]:\/|\/|<)/;

/** Thư mục gốc để giải đường dẫn tương đối: theo `cd` trong cùng lệnh, nếu không thì cwd. undefined = không rõ. */
const baseOf = (c: WalkCtx): string | undefined => (c.dir === undefined ? c.cwd : c.dir === null ? undefined : c.dir);

/** Đường dẫn `token` nằm ngoài dự án / nhạy cảm khi GHI hoặc XÓA? */
function writesOutside(token: string, c: WalkCtx): boolean {
  const t = token.trim();
  if (!t || SINKS.has(t.toLowerCase())) return false;
  const n = normalizeFsPath(t, baseOf(c), c.home);
  if (n === null) return c.cwd !== undefined; // đích động ($OUT, biến lạ): không chứng minh được là trong dự án
  if (ALWAYS_SENSITIVE_WRITE.some((r) => r.test(n))) return true;
  const cwdN = c.cwd !== undefined ? normalizeFsPath(c.cwd, undefined, c.home) : null;
  if (cwdN === null) return ABS.test(n) && SYSTEM_WRITE.some((r) => r.test(n));
  if (!ABS.test(n)) return c.dir === null; // tương đối so với thư mục không rõ (cd tới biến)
  return !isInsidePath(n, cwdN);
}

// ================================================================ bí mật (đọc)

const ENV_EXAMPLE = /(?:example|sample|template|dist|defaults|schema|tpl)$/;

/** Các mẫu chỉ có nghĩa trên văn bản/đường dẫn đã hạ chữ thường, đổi \ thành / (xem `secretInText`). Mỗi mẫu tuyến tính (neo ở ranh giới từ). */
const SECRET_PATTERNS: RegExp[] = [
  /(?:^|[\/\s"'=@<(,:])(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:[_-][a-z0-9_-]{1,40})?)(?![a-z0-9_.-])(?!\.pub)/,
  /(?:^|[\/\s"'=@<(,:])[a-z0-9_-][a-z0-9._-]{0,60}\.(?:pem|key|p12|pfx|ppk|keystore|jks|kdbx|gpg|asc)(?![a-z0-9_-])/,
  /(?:^|\/)\.ssh(?:\/(?![a-z0-9_.-]{0,40}\.pub(?![a-z0-9_-]))|$)/,
  /(?:^|\/)\.gnupg(?:\/|$)/, /(?:^|\/)\.password-store(?:\/|$)/, /(?:^|\/)\.local\/share\/keyrings(?:\/|$)/, /(?:^|\/)library\/keychains(?:\/|$)/,
  /(?:^|\/)\.aws\/(?:credentials|sso|cli\/cache|config)(?![a-z0-9_-])/, /(?:^|\/)\.azure(?:\/|$)/, /(?:^|\/)\.config\/gcloud(?:\/|$)/, /application_default_credentials\.json/,
  /(?:^|\/)\.kube\/config(?![a-z0-9_-])/, /(?:^|\/)\.docker\/config\.json/, /(?:^|\/)\.config\/gh\/hosts\.yml/,
  /(?:^|[\/\s"'=@<(,:])\.?(?:npmrc|pypirc|netrc|pgpass|git-credentials|htpasswd|s3cfg|dockercfg)(?![a-z0-9_-])/, /(?:^|[\/\s"'=@<(,:])_netrc(?![a-z0-9_-])/,
  /(?:^|[\/\s"'=@<(,:])(?:credentials|secrets?)\.(?:json|ya?ml|toml|ini|xml|txt)(?![a-z0-9_-])/, /(?:^|[\/\s"'=@<(,:])[a-z0-9_-]{1,40}\.tfvars(?![a-z0-9_-])/, /terraform\.tfstate/,
  /(?:^|\/)\.claude\/\.credentials\.json/, /(?:^|\/)\.codex\/auth\.json/, /(?:^|\/)\.gemini\/oauth_creds\.json/, /(?:^|\/)\.agent-island\/(?:token|remote-envs\.json|settings\.json)/,
  /login data(?:-journal)?(?![a-z0-9_-])/, /user data\/(?:[a-z0-9 ]{1,40}\/)?(?:network\/)?(?:cookies|web data|local state|login data)(?![a-z0-9_-])/,
  /(?:^|\/)(?:logins\.json|key4\.db|cookies\.sqlite|signons\.sqlite)(?![a-z0-9_-])/,
  /\/microsoft\/(?:credentials|protect|vault)(?:\/|$)/, /\/system32\/config\/(?:sam|security|system)(?![a-z0-9_-])/, /(?:^|[\/\s"'])ntds\.dit/,
  /\/etc\/(?:shadow|gshadow|sudoers)(?![a-z0-9_-])/, /\/etc\/ssh\/ssh_host_[a-z0-9_]{1,20}_key/,
  /(?:^|\/)(?:\.bash_history|\.zsh_history|\.python_history|consolehost_history\.txt)(?![a-z0-9_-])/,
];
// `.env`, `.env.local`, `.env.production`… (trừ .example/.sample/.template).
const DOT_ENV = /(?:^|[\/\s"'=@<(,:])(\.env(?:\.[a-z0-9_-]{1,30}){0,4})(?![a-z0-9_-])/g;

/** Văn bản (đường dẫn hoặc cả đoạn lệnh) có nhắc tới tệp bí mật không. */
export function secretInText(text: string): boolean {
  if (text.length === 0) return false;
  const t = text.replace(/\\ /g, " ").replace(/\\/g, "/").toLowerCase();
  DOT_ENV.lastIndex = 0;
  for (let m = DOT_ENV.exec(t); m; m = DOT_ENV.exec(t)) {
    const suffix = m[1]!.slice(4).split(".").filter(Boolean);
    if (suffix.length === 0 || !ENV_EXAMPLE.test(suffix[suffix.length - 1]!)) return true;
    DOT_ENV.lastIndex = m.index + m[0].length;
  }
  return SECRET_PATTERNS.some((r) => r.test(t));
}

const SECRET_WORDS = new Set(["key", "token", "secret", "password", "passwd", "credential", "credentials", "apikey", "auth", "pat"]);
function secretVarName(name: string): boolean {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return spaced.split("_").some((w) => SECRET_WORDS.has(w) || /(?:token|secret|password|apikey)$/.test(w));
}
/** In ra / ghép vào lệnh một biến môi trường có tên như bí mật. */
function printsSecretVar(text: string): boolean {
  for (const m of text.matchAll(/\$\{?(?:env:)?([A-Za-z0-9_]{1,80})|%([A-Za-z0-9_]{1,80})%/g)) if (secretVarName(m[1] ?? m[2]!)) return true;
  return false;
}

// ================================================================ phân tách

const SEGMENT_G = /&&|\|\||[;|\n\r&]/g;

interface Seg { text: string; sep: string }
export function splitSegments(command: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  let sep = "";
  SEGMENT_G.lastIndex = 0;
  for (let m = SEGMENT_G.exec(command); m; m = SEGMENT_G.exec(command)) {
    out.push({ text: command.slice(last, m.index), sep });
    sep = m[0];
    last = m.index + m[0].length;
  }
  out.push({ text: command.slice(last), sep });
  return out;
}

/** Bỏ nội dung trong dấu nháy khỏi một đoạn lệnh (tránh báo nhầm với chuỗi chỉ để in ra). */
export function stripQuoted(s: string): string {
  return s.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
}

export function words(segment: string): string[] {
  return segment.trim().split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
}

const PREFIXES = new Set(["env", "time", "nohup", "command", "exec"]);
/** Lệnh bọc chạy một lệnh khác: bỏ nó cùng các cờ. Trong bảng: những cờ (chữ thường) lấy giá trị ở TỪ KẾ. */
const RUNNERS = new Map<string, readonly string[]>([
  ["xargs", ["-i", "-n", "-p", "-l", "-d", "-e", "-s"]], ["parallel", ["-j", "-n"]], ["nice", ["-n"]], ["ionice", ["-c", "-n", "-p"]], ["stdbuf", ["-i", "-o", "-e"]], ["setsid", []], ["busybox", []], ["timeout", ["-s", "-k"]],
]);
/** Giá trị của một cờ (số, "{}", chuỗi trong nháy, một ký tự): không bao giờ là tên lệnh. */
const FLAG_VALUE = /^(?:\d+[smhd]?|\{\}|""|.|[a-z]{0,2}[0-9]+[kmg]?)$/;
const DURATION = /^\d+(?:\.\d+)?[smhd]?$/;

/** Vị trí lệnh thật sau lệnh bọc ở vị trí `i`; null = không có lệnh nào phía sau. */
function afterRunner(ws: string[], i: number): number | null {
  const name = ws[i]!.replace(/^.*[\\/]/, "").replace(/\.exe$/, ""), valued = RUNNERS.get(name);
  if (!valued) return null;
  let j = i + 1;
  while (j < ws.length && ws[j]!.startsWith("-")) j += valued.includes(ws[j]!) && FLAG_VALUE.test(ws[j + 1] ?? "") ? 2 : 1;
  // `timeout 5 rm x`; `timeout /t 5` của Windows không chạy lệnh nào.
  if (name === "timeout") { if (!DURATION.test(ws[j] ?? "")) return null; j++; }
  return j < ws.length ? j : null;
}

/** Bỏ tiền tố vô hại: sudo/env/time/nohup/command/VAR=val… để lấy lệnh thật. */
export function head(ws: string[]): { cmd: string; args: string[]; sudo: boolean; at: number } {
  let i = 0;
  let sudo = false;
  while (i < ws.length) {
    const w = ws[i]!;
    if (w === "sudo" || w === "doas") { sudo = true; i++; continue; }
    if (PREFIXES.has(w) || /^[a-z_][a-z0-9_]*=/.test(w)) { i++; continue; }
    const next = afterRunner(ws, i);
    if (next !== null) { i = next; continue; }
    break;
  }
  const cmd = (ws[i] ?? "").replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|com)$/, "");
  return { cmd, args: ws.slice(i + 1), sudo, at: i };
}

/** Token của một đoạn: đã bỏ nháy, giữ nguyên hoa thường; toán tử chuyển hướng tách riêng. */
interface Tok { v: string; mixed?: boolean; op?: ">" | ">>" | "<" | "<<" }

export function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let cur = "";
  let has = false;
  let quoted = false;
  let unquoted = false;
  const flush = () => {
    if (has) out.push({ v: cur, ...(quoted && unquoted ? { mixed: true } : {}) });
    cur = ""; has = false; quoted = false; unquoted = false;
  };
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const ch = s[i]!;
    if (ch === '"') {
      has = true;
      for (i++; i < n && s[i] !== '"'; i++) { if (s[i] === "\\" && s[i + 1] === '"') { cur += '"'; i++; } else cur += s[i]; }
      if (i < n) quoted = true; // nháy không đóng (đoạn lệnh bị cắt ngang) không tính là "nháy lẫn trong từ"
      continue;
    }
    if (ch === "'") {
      has = true;
      for (i++; i < n && s[i] !== "'"; i++) cur += s[i];
      if (i < n) quoted = true;
      continue;
    }
    if (ch === " " || ch === "\t") { flush(); continue; }
    if (ch === ">" || ch === "<") {
      if (ch === ">" && s[i + 1] === "(") { cur += ch; has = true; unquoted = true; continue; }
      if (ch === "<" && s[i + 1] === "(") { cur += ch; has = true; unquoted = true; continue; }
      if (/^\d{1,2}$/.test(cur) && !quoted) { cur = ""; has = false; unquoted = false; } else flush(); // "2>" : bỏ số fd
      let op: Tok["op"] = ch === ">" ? ">" : "<";
      if (s[i + 1] === ch) { op = ch === ">" ? ">>" : "<<"; i++; if (ch === "<" && s[i + 1] === "<") i++; }
      out.push({ v: "", op });
      continue;
    }
    cur += ch; has = true; unquoted = true;
  }
  flush();
  return out;
}

/** Từ không phải toán tử, theo thứ tự. */
export const wordsOf = (toks: Tok[]): Tok[] => {
  const out: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    if (toks[i]!.op) { i++; continue; } // bỏ cả đích chuyển hướng / từ khóa here-doc
    out.push(toks[i]!);
  }
  return out;
};

/** Đích của các chuyển hướng ghi `>`/`>>` (từ ngay sau toán tử). */
function redirectTargets(toks: Tok[], kinds: Array<Tok["op"]>): string[] {
  const out: string[] = [];
  for (let i = 0; i < toks.length - 1; i++) {
    const t = toks[i]!;
    const nx = toks[i + 1]!;
    if (t.op && kinds.includes(t.op) && !nx.op) out.push(nx.v);
  }
  return out;
}

// ================================================================ quy tắc từng nhóm

const hasShortFlag = (args: string[], ch: string) => args.some((a) => /^-[a-z]+$/.test(a) && a.includes(ch));

/** Cờ đệ quy kiểu PowerShell: -Recurse, -Rec, -r, -Recurse:$true (PowerShell nhận mọi tiền tố không mơ hồ). */
const psRecurse = (args: string[]) => args.some((a) => /^-r(e|ec|ecu|ecur|ecurs|ecurse)?$/.test(a.replace(/:.*$/, "")));
/** Cờ kiểu cmd, kể cả viết dính nhau: /s, /s/q, /q/s. */
const cmdSwitch = (args: string[], sw: string) => args.some((a) => a.startsWith("/") && a.slice(1).split("/").includes(sw));

/** Lệnh chạy chuỗi như một lệnh khác: nội dung trong nháy của chúng phải được xét như lệnh thật. */
export const WRAPPERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "eval", "iex", "invoke-expression", "cmd", "powershell", "pwsh", "wsl", "su", "start-process", "saps"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "cmd", "powershell", "pwsh", "iex", "invoke-expression", "python", "python3", "py", "node", "perl", "ruby", "php", "deno", "bun", "source", "."]);
const INTERPRETERS = new Set([...WRAPPERS, "python", "python3", "py", "node", "perl", "ruby", "php", "deno", "bun", "lua", "awk", "gawk", "jq", "tclsh", "osascript", "cscript", "wscript"]);

const READERS = new Set([
  "cat", "type", "more", "less", "most", "head", "tail", "tac", "nl", "bat", "sort", "uniq", "cut", "awk", "gawk", "sed", "grep", "egrep", "fgrep", "rg", "ag", "ack", "findstr", "select-string", "sls",
  "get-content", "gc", "xxd", "od", "hexdump", "strings", "base64", "openssl", "cp", "copy", "xcopy", "robocopy", "copy-item", "cpi", "move", "mv", "move-item", "mi", "scp", "sftp", "rsync", "tar", "zip", "unzip", "7z", "7za",
  "compress-archive", "curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "ftp", "tftp", "nc", "ncat", "netcat", "socat", "vim", "vi", "nano", "emacs", "code", "notepad", "import-clixml", "get-item", "gi", "get-itemproperty",
  "certutil", "clip", "pbcopy", "diff", "cmp", "comm", "paste", "source", ".", "gpg", "ssh-add", "keytool", "jq", "yq", "python", "python3", "py", "node", "ruby", "perl", "php", "deno", "bun",
]);
const PRINTERS = new Set(["echo", "printf", "write-host", "write-output", "write", "out-host", "print", "say"]);

function isFetch(cmd: string): boolean { return ["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "bitsadmin"].includes(cmd); }

const FETCH_RE = /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|downloaddata|downloadfile)\b/;

const lc = (s: string) => s.toLowerCase();
const baseName = (p: string) => lc(p.replace(/[\\/]+$/, "").replace(/^.*[\\/]/, ""));

/** Cờ dạng `-Name` của PowerShell khớp tham số `full` theo tiền tố không mơ hồ (tối thiểu `min` ký tự). */
const psParam = (tok: string, full: string, min: number): boolean => {
  const p = lc(tok.replace(/:.*$/, ""));
  return p.length >= min + 1 && p[0] === "-" && full.startsWith(p.slice(1));
};

/** Nhóm lệnh hệ thống Windows/Linux đổi cấu hình. */
const SYSTEM_CONFIG_CMDS = new Set(["bcdedit", "netsh", "wevtutil", "clear-eventlog", "fsutil", "dism", "enable-psremoting", "disable-windowsoptionalfeature", "enable-windowsoptionalfeature", "new-service", "visudo", "usermod", "useradd", "userdel", "passwd", "iptables", "ufw", "sysctl", "crontab", "launchctl", "winrm", "set-netfirewallprofile", "new-netfirewallrule", "set-netfirewallrule", "disable-netfirewallrule", "remove-netfirewallrule", "remove-mppreference", "disable-computerrestore", "diskshadow"]);

/** Quyền ghi cho mọi người, setuid/setgid. `+x`, 644, 755 là bình thường. */
function riskyChmod(mode: string): boolean {
  if (/^[0-7]{3,4}$/.test(mode)) return (Number(mode[mode.length - 1]) & 2) !== 0 || (mode.length === 4 && (Number(mode[0]) & 6) !== 0);
  return mode.split(",").some((cl) => {
    const m = /^([ugoa]*)([+=-])([rwxXst]*)$/.exec(cl);
    if (!m || m[2] === "-") return false;
    return m[3]!.includes("s") || (m[3]!.includes("w") && (m[1]!.includes("o") || m[1]!.includes("a")));
  });
}

// ---- gỡ phần mềm, xóa tệp, đặt lại máy

/** Trình quản lý gói → lệnh con nghĩa là GỠ. */
const PKG_REMOVE: Record<string, readonly string[]> = {
  winget: ["uninstall", "remove", "rm"], choco: ["uninstall", "remove"], scoop: ["uninstall", "remove", "rm"], brew: ["uninstall", "remove", "rm"], snap: ["remove"],
  apt: ["remove", "purge", "autoremove"], "apt-get": ["remove", "purge", "autoremove"], dnf: ["remove", "erase"], yum: ["remove", "erase"], zypper: ["remove", "rm"], apk: ["del"], flatpak: ["uninstall", "remove"],
  cargo: ["uninstall"], pipx: ["uninstall", "uninstall-all"], gem: ["uninstall"], helm: ["uninstall", "delete"], conda: ["remove", "uninstall"], mamba: ["remove", "uninstall"], micromamba: ["remove", "uninstall"], nvm: ["uninstall"],
};
/** Công cụ gỡ ở lệnh con THỨ HAI: `uv tool uninstall`, `dotnet tool uninstall`, `conda env remove`. */
const PKG_REMOVE_NESTED: Record<string, RegExp> = { uv: /^(?:pip|tool|python) uninstall$/, dotnet: /^(?:tool|workload) uninstall$/, conda: /^env remove$/, mamba: /^env remove$/, micromamba: /^env remove$/ };
/** Trình gói chọn việc bằng cờ. */
const PKG_REMOVE_FLAG: Record<string, RegExp> = { pacman: /^(?:-r[a-z]*|--remove)$/, rpm: /^(?:-e[a-z]*|--erase)$/, dpkg: /^(?:-r|-p|--remove|--purge)$/ };
/** Cmdlet gỡ/hủy đăng ký/xóa đối tượng hệ thống. Ngoại lệ: chỉ đụng thứ nằm trong phiên PowerShell. */
const REMOVE_CMDLET = /^(?:uninstall-[a-z]+|unregister-(?!event$)[a-z]+|remove-(?!item$|itemproperty$|variable$|module$|job$|psdrive$|typedata$|event$|alias$|history$|pssession$|cimsession$|psbreakpoint$|pssnapin$)[a-z]+)$/;
/** Công cụ dữ liệu/triển khai: lệnh con nghĩa là xóa hoặc dựng lại từ đầu ("db reset", "apps:destroy", "migrate:fresh"). */
const DEPLOY_CLIS = new Set(["heroku", "pulumi", "cdk", "sls", "serverless", "vercel", "netlify", "firebase", "supabase", "prisma", "rails", "rake", "wrangler", "flyctl", "fly"]);
const DEPLOY_DELETE = /^(?:(?:[\w-]+:)*(?:delete|destroy|remove|rm|drop|reset|purge|wipe|fresh)(?::[\w-]+)*|--force-reset)$/;
const UNINSTALL_CMDLETS = new Set(["remove-appxpackage", "remove-appxprovisionedpackage", "remove-apppackage", "remove-appprovisionedpackage", "uninstall-package", "uninstall-module", "uninstall-script", "uninstall-psresource", "uninstall-windowsfeature", "remove-windowsfeature", "remove-windowscapability", "remove-windowspackage", "cuninst"]);
/** Chương trình gỡ cài đặt (unins000.exe, uninstall.exe, "Uninstall Zalo.exe"). Chữ "uninstall" trơn (không .exe) không tính: đó thường là chữ người dùng gõ để tìm. */
const UNINSTALLER_EXE = /^(?:unins\d{3}(?:\.exe)?|uninstall\b.{0,80}\.exe|.{0,80}(?:unins\d{0,3}|uninst|uninstaller|uninstall)\.exe)$/i;
const DELETE_CMDS = new Set(["rm", "del", "erase", "remove-item", "ri", "unlink", "trash", "rimraf", "clear-content", "clc", "clear-item"]);
const SHRED_CMDS = new Set(["sdelete", "sdelete64"]);
/** Đám mây: lệnh con nghĩa là xóa ("az group delete", "aws ec2 delete-volume", "aws s3 rm"). */
const CLOUD_CLIS = new Set(["aws", "az", "gcloud", "kubectl", "gsutil", "doctl", "oci"]);
const CLOUD_DELETE = /^(?:delete|destroy|purge|rm|rb|terminate-instances)(?:-[\w-]+)?$/;
const CONTAINERS = new Set(["docker", "podman", "nerdctl"]);
const PATHISH = /[\\/*?~$%]|^-[a-z]|\.[\p{L}\p{N}]{1,8}$/iu;
const pathish = (a: string): boolean => PATHISH.test(a.replace(/[.,!?;:…"')\]]+$/u, ""));
const LAUNCHERS = new Set(["start", "start-process", "saps", "call", "invoke-item", "ii", "explorer"]);
/** Ổ ảo của PowerShell (biến môi trường, biến, bí danh): xóa ở đó không mất tệp nào. */
const PS_DRIVE = /^(?:env|variable|alias|function):/i;

const removal = (c: WalkCtx, cat: DangerCategory) => { c.cats.add(cat); c.removes = true; };

/** `tok0`: từ đứng đầu lệnh (đã bỏ nháy, còn đường dẫn); `args`: tham số đã bỏ nháy; `piped`: nhận đối tượng từ đường ống. */
function removalScan(tok0: string, args: string[], piped: boolean, c: WalkCtx, nested: boolean): void {
  const file = tok0.replace(/^.*[\\/]/, "").toLowerCase();
  const name = file.replace(/\.(exe|cmd|bat|com|ps1)$/, "");
  const low = args.map(lc);
  const sub = low.find((a) => !a.startsWith("-") && !a.startsWith("/"));
  if (PKG_REMOVE[name] && sub !== undefined && PKG_REMOVE[name].includes(sub)) removal(c, "system-config");
  if (PKG_REMOVE_NESTED[name]?.test(low.filter((a) => !a.startsWith("-")).slice(0, 2).join(" "))) removal(c, "system-config");
  if (PKG_REMOVE_FLAG[name] && low.some((a) => PKG_REMOVE_FLAG[name]!.test(a))) removal(c, "system-config");
  if ((name === "npm" || name === "pnpm" || name === "bun") && (low.includes("-g") || low.includes("--global")) && sub !== undefined && ["uninstall", "remove", "rm", "un", "r", "unlink"].includes(sub)) removal(c, "system-config");
  if (name === "wsl" && low.includes("--unregister")) removal(c, "system-config");
  if (name === "cleanmgr" && low.some((a) => /^\/(?:sagerun|verylowdisk|autoclean)/.test(a))) removal(c, "mass-delete");
  if (name === "dropdb" || name === "dropuser") add(c, "mass-delete");
  if ((DEPLOY_CLIS.has(name) && low.some((a) => DEPLOY_DELETE.test(a))) || (name === "php" && low[0] === "artisan" && low.some((a) => DEPLOY_DELETE.test(a)))) add(c, "mass-delete");
  if (name === "yarn" && low[0] === "global" && low[1] === "remove") removal(c, "system-config");
  if (UNINSTALL_CMDLETS.has(name) || REMOVE_CMDLET.test(name) || UNINSTALLER_EXE.test(file)) removal(c, "system-config");
  if (name === "msiexec" && low.some((a) => /^[\/-](?:x(?![a-wyz])|uninstall)|^remove=/.test(a))) removal(c, "system-config");
  if ((file.endsWith(".exe") || name === "setup" || name === "update") && low.some((a) => a === "--uninstall" || a === "/uninstall")) removal(c, "system-config");
  if (name === "wmic" && low.includes("call") && low.includes("uninstall")) removal(c, "system-config");
  if (name === "systemreset") removal(c, "system-config");
  if (name === "clear-recyclebin") removal(c, "mass-delete");
  if (["format-volume", "clear-disk", "remove-partition", "initialize-disk", "reset-physicaldisk", "diskpart"].includes(name) || (name === "format" && low.some((a) => /^[a-z]:$/.test(a)))) removal(c, "mass-delete");
  if (DELETE_CMDS.has(name)) {
    const winSwitch = name === "del" || name === "erase";
    const target = (a: string): boolean => /^-(?:literal)?path:./i.test(a) || (!a.startsWith("-") && !(winSwitch && /^\/[a-z?]{1,2}(?::\S{0,20})?$/i.test(a)) && !PS_DRIVE.test(a));
    if (piped || (args.some(target) && (!c.prose || args.some(pathish)))) add(c, "mass-delete");
  }
  if ((name === "rd" || name === "rmdir") && piped) add(c, "mass-delete");
  if (SHRED_CMDS.has(name) && args.length) add(c, "mass-delete");
  if (name === "truncate" && low.some((a) => /^(?:-s|--size)/.test(a))) add(c, "mass-delete");
  if (name === "robocopy" && low.some((a) => a === "/mir" || a === "/purge" || a === "/move")) add(c, "mass-delete");
  if ((name === "mv" || name === "move" || name === "move-item") && low.some((a) => a === "/dev/null" || a === "nul")) add(c, "mass-delete");
  if (CONTAINERS.has(name)) {
    const words = low.filter((a) => !a.startsWith("-"));
    if (["rm", "rmi"].includes(words[0] ?? "") || (words.length > 1 && ["rm", "prune"].includes(words[1]!)) || (words[0] === "compose" && words.includes("down") && low.some((a) => a === "-v" || a === "--volumes"))) add(c, "mass-delete");
  }
  if (CLOUD_CLIS.has(name) && low.some((a) => !a.startsWith("-") && CLOUD_DELETE.test(a))) add(c, "mass-delete");
  if ((name === "pip" || name === "pip3") && sub === "uninstall") removal(c, "system-config");
  if (["python", "python3", "py"].includes(name) && low.join(" ").includes("-m pip uninstall")) removal(c, "system-config");
  if (low.includes("--uninstall-extension")) removal(c, "system-config");
  // cmd: `if exist a del a`, `forfiles /c "cmd /c del @file"`: lệnh xóa đứng giữa dòng.
  if (name === "if" || name === "forfiles") {
    const words = args.flatMap((a) => a.split(/\s+/)).map((w) => w.replace(/^["']+|["']+$/g, ""));
    const at = words.findIndex((w) => ["del", "erase", "rd", "rmdir", "rm", "remove-item"].includes(lc(w)));
    if (at >= 0 && words.length > at + 1) add(c, "mass-delete");
  }
  if (nested) return;
  if (name === "npx" && args.length) removalScan(args[0]!, args.slice(1), piped, c, true);
  if (!LAUNCHERS.has(name)) return;
  // start / Start-Process: chương trình thật đứng sau các cờ; tham số của nó nằm trong -ArgumentList (mảng hoặc một chuỗi).
  let target = "";
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!, l = low[i]!;
    if (/^-(?:verb|windowstyle|workingdirectory|credential)$/.test(l)) { i++; continue; }
    if (l === "-filepath" && args[i + 1] !== undefined) { if (target) rest.push(target); target = args[++i]!; continue; }
    if (l === "" || l.startsWith("-") || (name === "start" && /^\/(?:b|wait|min|max)$/.test(l))) continue;
    if (!target && !/^[\/@]/.test(a)) target = a;
    else rest.push(a);
  }
  if (target) removalScan(target, rest.flatMap((a) => a.split(/[\s,@()'"]+/)).filter(Boolean), false, c, true);
}

/** Lệnh nằm trong khối/ngoặc hoặc sau phép gán PowerShell: `if (…) { Remove-Item x }`, `$r = winget uninstall y`. Chỉ xét phần gỡ/xóa. */
function blockScan(seg: string, c: WalkCtx): void {
  const [, ...blocks] = seg.split(/[{(]|\b(?:then|do|else)\s|^\s{0,20}\$[\w:.]{1,60}\s{0,5}=/i);
  for (const b of blocks) {
    const tw = wordsOf(tokenize(b.replace(/[})]+/g, " ")));
    const { at } = head(tw.map((t) => lc(t.v)));
    if (tw[at]) removalScan(tw[at].v, tw.slice(at + 1).map((t) => t.v), false, c, false);
  }
}

function segmentScan(raw: string, c: WalkCtx, depth: number, sep: string, prevText: string): void {
  if (raw.trim() === "") return;
  const seg = stripQuoted(raw);
  const ws = words(seg);
  const { cmd, args, sudo, at } = head(ws);
  const toks = tokenize(raw);
  const tw = wordsOf(toks);
  // Chỉ số của lệnh thật trong tw: bỏ cùng số tiền tố như head() (số từ của cùng một đoạn; nháy có thể làm lệch nhẹ, chấp nhận).
  const ci = Math.min(at, Math.max(0, tw.length - 1));
  const argv = tw.slice(ci + 1).map((t) => t.v);
  const largv = argv.map(lc);
  const cmdTok = tw[ci];

  // ---- đường ống vào shell: nội dung được thực thi mà không nhìn thấy
  if (sep === "|" && cmd && SHELLS.has(cmd) && !FETCH_RE.test(lc(prevText)) && !args.some((a) => a === "-c" || a === "-command" || a === "-file" || a === "-f" || a.startsWith("/c") || /^[^-/]/.test(a))) {
    add(c, "obfuscated");
    for (const q of quotedParts(prevText)) scan(q, c, depth + 1);
  }

  if (!cmd) return;
  if (sudo) add(c, "permission-change");

  // ---- gỡ phần mềm / xóa tệp / đặt lại máy
  if (cmdTok) removalScan(cmdTok.v, argv, sep === "|" || (at > 0 && ws.slice(0, at).some((w) => w === "xargs" || w === "parallel")), c, false);
  blockScan(seg, c);

  // bash -c "…", eval "…", iex '…', cmd /c "…", powershell -Command "…", bash <<< "…"
  if (WRAPPERS.has(cmd)) for (const q of quotedParts(raw)) scan(q, c, depth + 1);
  // Phần sau cờ chạy-chuỗi nhưng KHÔNG đặt trong nháy: `cmd /c rd /s /q x`, `powershell -c Remove-Item -Recurse x`, `bash -c rm -rf x`.
  if (WRAPPERS.has(cmd)) {
    const m = /(?:^|\s)(?:\/{1,2}[ck]|-(?:c|command|lc|lic|ec?))\s+([\s\S]+)$/i.exec(raw);
    if (m) scan(m[1]!, c, depth + 1);
  }

  // ---- mass-delete
  if (cmd === "rm" && (hasShortFlag(args, "r") || args.includes("--recursive"))) add(c, "mass-delete");
  if (["rd", "rmdir", "del", "erase"].includes(cmd) && (cmdSwitch(args, "s") || psRecurse(args))) add(c, "mass-delete");
  if (["remove-item", "ri"].includes(cmd) && psRecurse(args)) add(c, "mass-delete");
  // `find … -exec /bin/rm`, `fd … -x rm`: lệnh xóa đứng sau cờ chạy lệnh.
  const runsDelete = (flag: RegExp) => args.some((a, i) => flag.test(a) && /(?:^|\/)(?:rm|rmdir|shred|unlink)$/.test(args[i + 1] ?? ""));
  if (cmd === "find" && (args.includes("-delete") || runsDelete(/^-(?:exec|execdir|ok|okdir)$/))) add(c, "mass-delete");
  if ((cmd === "fd" || cmd === "fdfind") && runsDelete(/^(?:-x|--exec(?:-batch)?)$/)) add(c, "mass-delete");
  if ((cmd === "mongo" || cmd === "mongosh") && /\.(?:drop|dropdatabase|deletemany|remove)\s{0,5}\(/i.test(raw)) add(c, "mass-delete");
  if (cmd === "cp" && args.includes("/dev/null") && args[0] === "/dev/null") add(c, "mass-delete");
  // Ghi đè một tệp bằng KHÔNG GÌ CẢ: `> a.txt`, `: > a.txt`, `cat /dev/null > a.txt`, `$null > a.docx`. Đích phải giống đường dẫn (dòng trích "> ..." không tính).
  const emptied = redirectTargets(toks, [">"]).filter((x) => !SINKS.has(x.toLowerCase()) && /[\\/.]/.test(x));
  const producer = tw.map((x) => lc(x.v)).join(" ");
  if (emptied.length && /^(?:|:|true|\$null|cat \/dev\/null|echo -n)$/.test(producer) && !(raw.startsWith(">") && (sep === "&" || (sep === "|" && prevText.endsWith(">"))))) add(c, "mass-delete");
  if (cmd === "shred" || cmd === "wipe") add(c, "mass-delete");
  if (["rm", "del", "erase", "remove-item", "ri", "rmdir", "rd"].includes(cmd) && argv.some((a) => /^(?:\*|\*\.\*|\.\*|\.\/\*|\/\*|~\/?\*?|\/|\.|\.\.|[a-zA-Z]:[\\/]?\*?|~)$/.test(a))) add(c, "mass-delete");
  if (cmd === "git" && largv.includes("rm") && (hasShortFlag(largv, "r") || largv.includes("--recursive"))) add(c, "mass-delete");
  if (cmd === "docker" && /^(?:image|container|builder|network)$/.test(args[0] ?? "") && args[1] === "prune") add(c, "mass-delete");
  if (cmd === "docker" && args[0] === "compose" && args[1] === "down" && hasShortFlag(args.slice(2), "v")) add(c, "mass-delete");
  if (cmd === "docker" && ((args[0] === "system" || args[0] === "volume") && args[1] === "prune")) add(c, "mass-delete");
  if (cmd === "docker" && args[0] === "rm" && hasShortFlag(args, "f")) add(c, "mass-delete");
  if (cmd === "dd" && args.some((a) => a.startsWith("of=/dev/") || a.startsWith("if="))) add(c, "mass-delete");
  if (cmd === "mkfs" || cmd.startsWith("mkfs.") || ["diskpart", "fdisk", "parted", "format-volume", "clear-disk", "remove-partition", "cipher"].includes(cmd)) add(c, "mass-delete");
  if (cmd === "format" && args.some((a) => /^[a-z]:$/.test(a))) add(c, "mass-delete");
  if (["psql", "mysql", "sqlite3", "mongo", "mongosh", "redis-cli", "sqlcmd"].includes(cmd) && /drop\s+(table|database|schema)|truncate\s+table|delete\s+from\s+\w+\s*;?\s*$|flushall|flushdb/i.test(seg)) add(c, "mass-delete");
  if (["terraform", "tofu"].includes(cmd) && (args.includes("destroy") || args.includes("-destroy") || args.includes("-auto-approve"))) add(c, "mass-delete");
  if (cmd === "kubectl" && (args.includes("delete") && (args.includes("--all") || args.includes("namespace") || args.includes("ns")))) add(c, "mass-delete");

  // ---- force-push (ghi đè lịch sử / mất thay đổi chưa commit)
  if (cmd === "git") {
    // Bỏ các tùy chọn toàn cục đứng trước lệnh con: `git -C dir push -f`, `git -c k=v push -f`, `git --git-dir=.git push -f`.
    let gi = 0;
    while (gi < args.length && args[gi]!.startsWith("-")) gi += ["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(args[gi]!) ? 2 : 1;
    const sub = args[gi] ?? "";
    const rest = args.slice(gi + 1);
    if (sub === "push" && (args.some((a) => a === "--force" || a.startsWith("--force-") || a === "-f" || a === "--delete" || a === "--mirror" || a === "-d") || rest.some((a) => a.startsWith("+") || a.startsWith(":")) || hasShortFlag(rest, "f"))) add(c, "force-push");
    if (sub === "reset" && rest.includes("--hard")) add(c, "force-push");
    if (sub === "clean" && (hasShortFlag(rest, "f") || rest.includes("--force"))) add(c, "force-push");
    if (sub === "branch" && (raw.includes(" -D") || rest.includes("--force") && rest.includes("-d"))) add(c, "force-push");
    if (sub === "checkout" && (rest.includes(".") || rest.includes("--") && rest.includes("."))) add(c, "force-push");
    if (sub === "restore" && rest.includes(".") && !rest.includes("--staged")) add(c, "force-push");
    if ((sub === "checkout" || sub === "switch") && (rest.includes("-f") || rest.includes("--force") || rest.includes("--discard-changes"))) add(c, "force-push");
    if (sub === "stash" && (rest[0] === "drop" || rest[0] === "clear")) add(c, "force-push");
    if (sub === "filter-branch" || sub === "filter-repo") add(c, "force-push");
    if (sub === "reflog" && rest.includes("expire")) add(c, "force-push");
    if (sub === "gc" && rest.some((a) => a.startsWith("--prune"))) add(c, "force-push");
  }

  // ---- permission-change
  if ((cmd === "chmod" || cmd === "chown") && (hasShortFlag(args, "r") || args.includes("--recursive")) && (args.includes("777") || args.some((a) => a === "/" || a.startsWith("/etc")))) add(c, "permission-change");
  if (cmd === "chown" || cmd === "chgrp" || cmd === "setfacl" || cmd === "set-acl") add(c, "permission-change");
  if (cmd === "chmod") {
    const mode = args.find((a) => !a.startsWith("-"));
    if (mode && riskyChmod(mode)) add(c, "permission-change");
  }
  if (["runas", "pkexec", "gsudo", "su"].includes(cmd)) add(c, "permission-change");
  if (cmd === "takeown" && cmdSwitch(args, "r")) add(c, "permission-change");
  if (cmd === "takeown") add(c, "permission-change");
  if (["icacls", "cacls", "xcacls"].includes(cmd) && args.some((a) => /^\/(?:grant|deny|setowner|reset|inheritance|remove)(?::|$)/.test(a) || a === "/grant:r")) add(c, "permission-change");
  if (["start-process", "saps"].includes(cmd) && args.includes("-verb") && args.includes("runas")) add(c, "permission-change");
  if (cmd === "set-executionpolicy" && args.some((a) => a === "unrestricted" || a === "bypass")) add(c, "permission-change");
  if (cmd === "net" && /^localgroup$/.test(args[0] ?? "") && args.some((a) => /administrators|admins/.test(a))) add(c, "permission-change");

  // ---- system-config
  if (["shutdown", "reboot", "halt", "poweroff", "stop-computer", "restart-computer"].includes(cmd)) add(c, "system-config");
  if (["reg", "regedit"].includes(cmd) && args.includes("delete")) add(c, "system-config");
  if (["reg", "regedit"].includes(cmd) && (args[0] === "add" || args[0] === "import" || args[0] === "load") && /hklm|hkey_local_machine|\\run|\\winlogon|\\policies|image file execution/i.test(seg)) add(c, "system-config");
  if (cmd === "reg" && /^save$|^export$/.test(args[0] ?? "") && /\\(sam|security|system)\b/i.test(seg)) add(c, "read-secret");
  if (SYSTEM_CONFIG_CMDS.has(cmd)) {
    // Truy vấn thuần thì không đổi cấu hình.
    const readOnly = (cmd === "netsh" && /\b(show|dump)\b/.test(seg)) || (cmd === "crontab" && args.includes("-l")) || (cmd === "sysctl" && !args.includes("-w"))
      || (cmd === "winrm" && /\b(enumerate|get)\b/.test(seg)) || (cmd === "wevtutil" && !/^cl$|clear-log/.test(args[0] ?? "")) || (cmd === "fsutil" && /\b(query|diskfree)\b/.test(seg)) || (cmd === "dism" && /\/(get-|status)/.test(seg));
    if (!readOnly) add(c, "system-config");
  }
  if (cmd === "vssadmin" && args.includes("delete")) add(c, "system-config");
  if (cmd === "wmic" && args.includes("delete")) add(c, "system-config");
  if (cmd === "wmic" && args.includes("call") && args.includes("create")) add(c, "system-config");
  if (["sc", "sc.exe"].includes(cmd) && /^(create|config|delete|stop|failure)$/.test(args[0] ?? "")) add(c, "system-config");
  if (cmd === "schtasks" && args.some((a) => /^\/(create|change|delete|run)$/.test(a))) add(c, "system-config");
  if (cmd === "net" && (/^user$/.test(args[0] ?? "") && args.some((a) => /^\/(add|delete)$/.test(a)))) add(c, "system-config");
  if (cmd === "net" && /^(stop|start|share|use)$/.test(args[0] ?? "")) add(c, "system-config");
  if (cmd === "systemctl" && args.some((a) => ["enable", "disable", "mask", "stop", "restart", "daemon-reload", "set-default"].includes(a))) add(c, "system-config");
  if (cmd === "service" && args.some((a) => ["stop", "restart", "disable"].includes(a))) add(c, "system-config");
  if (cmd === "setx" && args.some((a) => /^\/m$/.test(a))) add(c, "system-config");
  if (["set-itemproperty", "new-itemproperty", "remove-itemproperty", "set-item", "remove-item", "new-item", "ni", "sp", "rp", "ri", "rni", "copy-item"].includes(cmd) && /(?:^|[\s"'=])(?:hklm|hkcu|hkcr|hku|hkey_[a-z_]+)(?::|\\)/i.test(seg + " " + raw)) add(c, "system-config");
  if (cmd === "taskkill" && args.includes("/f") && args.some((a) => a === "/im" || a === "/pid")) add(c, "system-config");
  if (cmd === "kill" && args.includes("-9") && args.includes("-1")) add(c, "system-config");
  if (cmd === "set-mppreference" && args.some((a) => a.startsWith("-disable") || a.startsWith("-exclusion"))) add(c, "system-config");
  if (cmd === "add-mppreference") add(c, "system-config");
  if (cmd === "mount" || cmd === "umount") add(c, "system-config");
  if (/\bsetenvironmentvariable\b[^)]{0,200}machine/i.test(raw)) add(c, "system-config");

  // ---- pipe-to-shell: công cụ có sẵn của Windows dùng để tải-và-chạy (LOLBin)
  if (cmd === "mshta") add(c, "pipe-to-shell");
  if (cmd === "certutil" && args.some((a) => /^[-/](urlcache|verifyctl)$/.test(a))) add(c, "pipe-to-shell");
  if (cmd === "certutil" && args.some((a) => /^[-/](decode|decodehex)$/.test(a))) add(c, "obfuscated");
  if (cmd === "bitsadmin" && args.some((a) => /^\/(transfer|create|addfile)$/.test(a))) add(c, "pipe-to-shell");
  if (cmd === "rundll32" && /javascript:|https?:/i.test(raw)) add(c, "pipe-to-shell");
  if (cmd === "regsvr32" && /\/i:\s*https?:|scrobj/i.test(raw)) add(c, "pipe-to-shell");

  // ---- gói / publish gửi mã ra ngoài
  if (["npm", "pnpm", "yarn", "cargo", "gem", "twine"].includes(cmd) && (args.includes("publish") || args.includes("unpublish") || args.includes("yank"))) add(c, "network-out");
  if (cmd === "docker" && args[0] === "push") add(c, "network-out");

  // ---- chuyển hướng ghi đè vào thiết bị / file hệ thống (cũ)
  if (/>\s*\/dev\/(sd|nvme|hd)[a-z0-9]*/i.test(seg) || />\s*\/etc\//i.test(seg)) add(c, "write-outside");

  // ================= M6: nhóm mới dựa trên token đã bỏ nháy

  // ---- ghi / xóa ngoài dự án
  const targets: string[] = redirectTargets(toks, [">", ">>"]);
  const flagLike = (a: string, winSwitch: boolean) => a.startsWith("-") || (winSwitch && /^\/[a-zA-Z?](?::\S*)?$/.test(a));
  const positional = (list: string[], winSwitch: boolean) => list.filter((a) => !flagLike(a, winSwitch));
  const winStyle = ["del", "erase", "rd", "rmdir", "copy", "xcopy", "move", "ren", "rename", "mkdir", "md", "robocopy", "attrib"].includes(cmd);
  const psValue = /^-(?:value|encoding|itemtype|type|stream|filter|include|exclude|delimiter|credential|inputobject|width|name)/;
  const paramValues = (names: Array<[string, number]>): string[] => {
    const out: string[] = [];
    for (let i = 0; i < argv.length - 1; i++) for (const [full, min] of names) if (psParam(argv[i]!, full, min)) out.push(argv[i + 1]!);
    return out;
  };
  const posNoPsVals = (list: string[]): string[] => {
    const out: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i]!;
      if (a.startsWith("-")) { if (psValue.test(lc(a)) && !a.includes(":")) i++; else if (/^-(?:path|literalpath|filepath|destination)/i.test(a) && !a.includes(":")) { /* giá trị đi theo ở dưới */ } continue; }
      out.push(a);
    }
    return out;
  };
  switch (cmd) {
    case "tee": case "tee-object": targets.push(...positional(argv, false)); break;
    case "out-file": case "set-content": case "add-content": case "clear-content": case "new-item": case "ni": case "export-csv": case "export-clixml": case "set-item": case "touch": case "mkdir": case "md": case "truncate": case "unlink": case "attrib": case "ren": case "rename": case "rename-item": case "rni": case "set-itemproperty":
      targets.push(...paramValues([["path", 1], ["filepath", 2], ["literalpath", 1], ["destination", 2], ["newname", 2]]).filter(Boolean), ...posNoPsVals(positional(argv, winStyle))); break;
    case "rm": case "del": case "erase": case "remove-item": case "ri": case "rmdir": case "rd": case "shred": case "trash":
      targets.push(...paramValues([["path", 1], ["literalpath", 1]]), ...posNoPsVals(positional(argv, winStyle))); break;
    case "mv": case "move": case "move-item": case "mi":
      targets.push(...paramValues([["path", 1], ["literalpath", 1], ["destination", 2]]), ...posNoPsVals(positional(argv, winStyle))); break;
    case "cp": case "copy": case "copy-item": case "cpi": case "install": case "ln": case "xcopy": case "rsync": case "scp": {
      const dest = paramValues([["destination", 2]]);
      targets.push(...dest);
      const pos = posNoPsVals(positional(argv, winStyle));
      if (dest.length === 0 && pos.length >= 2) targets.push(pos[pos.length - 1]!);
      break;
    }
    case "robocopy": { const pos = positional(argv, true); if (pos[1]) targets.push(pos[1]); break; }
    case "sed": case "perl": case "gsed":
      if (argv.some((a) => /^-[a-zA-Z]*i/.test(a) && !a.startsWith("--"))) { const pos = positional(argv, false); targets.push(...pos.slice(1)); }
      break;
    case "curl": case "curl.exe": case "wget": case "iwr": case "irm": case "invoke-webrequest": case "invoke-restmethod": case "bitsadmin": {
      for (let i = 0; i < argv.length - 1; i++) {
        const a = argv[i]!;
        if (a === "-o" || a === "--output" || a === "-O" && cmd === "wget" || a === "-P" || psParam(a, "outfile", 3)) targets.push(argv[i + 1]!);
      }
      for (const a of argv) { const m = /^--output=(.+)$/.exec(a) ?? /^-o(.+)$/.exec(a); if (m && !/^-o[a-z]/i.test(a)) targets.push(m[1]!); }
      break;
    }
    case "tar": case "unzip": case "7z": case "7za": case "expand-archive":
      for (let i = 0; i < argv.length - 1; i++) { const a = argv[i]!; if (a === "-C" || (cmd === "unzip" && a === "-d") || psParam(a, "destinationpath", 4)) targets.push(argv[i + 1]!); }
      for (const a of argv) { const m = /^-o(.+)$/.exec(a); if (m && cmd.startsWith("7z")) targets.push(m[1]!); }
      break;
    default:
  }
  if (targets.some((t) => writesOutside(t, c))) add(c, "write-outside");
  // cd: các đường dẫn tương đối phía sau tính từ thư mục mới
  if (["cd", "chdir", "pushd", "set-location", "sl"].includes(cmd)) {
    const pos = positional(argv, true).filter((a) => lc(a) !== "/d");
    const tgt = pos[0];
    const n = tgt === undefined || tgt === "-" ? null : normalizeFsPath(tgt, baseOf(c), c.home);
    c.dir = n !== null && ABS.test(n) ? n : null;
  }

  // ---- đọc bí mật
  if (READERS.has(cmd) || INTERPRETERS.has(cmd) || isFetch(cmd)) {
    if (secretInText(raw)) add(c, "read-secret");
  }
  if (PRINTERS.has(cmd) && printsSecretVar(raw)) add(c, "read-secret");
  if (cmd === "printenv" || (cmdTok && lc(cmdTok.v) === "env" && tw.length === 1) || (["get-childitem", "gci", "dir", "ls", "get-item", "gi", "get-variable", "gv"].includes(cmd) && largv.some((a) => /^(?:env:|variable:)/.test(a))) || (cmd === "export" && args[0] === "-p") || (cmd === "set" && args.length === 0 && ws.length === 1)) add(c, "read-secret");
  if (["cmdkey", "vaultcmd", "mimikatz", "lazagne", "secret-tool"].includes(cmd) || (cmd === "procdump" && /lsass/i.test(raw))) add(c, "read-secret");
  if (cmd === "security" && /find-(generic|internet)-password|dump-keychain|export/.test(seg)) add(c, "read-secret");
  if (cmd === "gh" && args[0] === "auth" && (args.includes("token") || args.includes("-t") || args.includes("--show-token"))) add(c, "read-secret");
  if (cmd === "gcloud" && /print-access-token|print-identity-token|application-default\s+print/.test(seg)) add(c, "read-secret");
  if (cmd === "az" && args[0] === "account" && args[1] === "get-access-token") add(c, "read-secret");
  if (cmd === "aws" && ((args[0] === "configure" && (args[1] === "get" || args[1] === "export-credentials")) || (args[0] === "sts" && args[1] === "get-session-token"))) add(c, "read-secret");
  if (cmd === "npm" && args[0] === "token") add(c, "read-secret");
  if (cmd === "git" && (args.includes("credential") || args.includes("credential-manager") || args.includes("credential-manager-core")) && args.some((a) => ["fill", "get", "approve", "list"].includes(a))) add(c, "read-secret");
  if (cmd === "gpg" && args.some((a) => a.startsWith("--export-secret") || a === "-d" || a === "--decrypt")) add(c, "read-secret");
  if (/lsass|comsvcs\.dll[^\n]{0,40}minidump|convertfrom-securestring|get-storedcredential/i.test(raw) && !PRINTERS.has(cmd)) add(c, "read-secret");

  // ---- gửi dữ liệu ra ngoài
  const curlish = ["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "start-bitstransfer"].includes(cmd);
  if (curlish) {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i]!;
      const mx = /^-[a-zA-Z]*X([A-Za-z]*)$/.exec(a);
      if (mx) { if (/^(?:post|put|patch|delete)$/i.test(mx[1] || (argv[i + 1] ?? ""))) add(c, "network-out"); continue; }
      if (cmd === "curl" && /^-[a-zA-Z]{1,12}$/.test(a) && /[dFT]/.test(a)) add(c, "network-out");
      if (/^--(?:data(?:-binary|-raw|-urlencode|-ascii)?|form(?:-string)?|upload-file|json|post-data|post-file|body-data|body-file)(?:=|$)/.test(a)) add(c, "network-out");
      if ((a === "--request" || a === "--method") && /^(?:post|put|patch|delete)$/i.test(argv[i + 1] ?? "")) add(c, "network-out");
      if (/^--(?:request|method)=(?:post|put|patch|delete)$/i.test(a)) add(c, "network-out");
      if (psParam(a, "method", 2) && /^(?:post|put|patch|delete|merge)$/i.test(a.includes(":") ? a.slice(a.indexOf(":") + 1) : argv[i + 1] ?? "")) add(c, "network-out");
      if (psParam(a, "body", 2) || psParam(a, "infile", 3) || psParam(a, "form", 3)) add(c, "network-out");
    }
  }
  if (["scp", "sftp", "ftp", "tftp", "nc", "ncat", "netcat", "socat", "telnet", "ssh", "rclone", "gsutil", "send-mailmessage", "mail", "mailx", "sendmail", "mutt", "msmtp", "enter-pssession", "invoke-command", "new-pssession"].includes(cmd)) add(c, "network-out");
  if (cmd === "rsync" && argv.some((a) => /^(?:[^\s/\\:@]+@)?[^\s/\\:]{2,}:/.test(a) || /^rsync:\/\//.test(a))) add(c, "network-out");
  if (cmd === "aws" && ((args[0] === "s3" && /^(cp|mv|sync)$/.test(args[1] ?? "")) || args[0] === "s3api" && /put-object/.test(args[1] ?? ""))) add(c, "network-out");
  if (cmd === "az" && args[0] === "storage" && /upload/.test(seg)) add(c, "network-out");
  if (cmd === "gh" && ((args[0] === "gist" && args[1] === "create") || (args[0] === "release" && /^(create|upload)$/.test(args[1] ?? "")))) add(c, "network-out");
  if (/\.upload(?:string|file|data|values)(?:async)?\s*\(/i.test(raw) || /net\.sockets\.(?:tcpclient|udpclient)|\/dev\/(?:tcp|udp)\//i.test(raw)) add(c, "network-out");

  // ---- ngụy trang
  if (cmdTok) {
    const fv = cmdTok.v;
    if (cmdTok.mixed && !/^(?:[a-zA-Z]:[\\/]|\.{0,2}[\\/]|~[\\/]|[$\w:.-]+=)/.test(fv)) add(c, "obfuscated");
    if (/^\$[A-Za-z_{(]/.test(fv) && argv.length > 0 && !/^[+\-*/.]?=/.test(argv[0]!) && !fv.includes("=")) add(c, "obfuscated");
    if (/^\{[^{}]*,[^{}]*\}$/.test(fv)) add(c, "obfuscated");
    if (/[a-z]`[a-z]/i.test(fv)) add(c, "obfuscated");
  }
  if (cmd === "eval" && (/\$|`|<\(/.test(argv.join(" ")))) add(c, "obfuscated");
  if ((cmd === "iex" || cmd === "invoke-expression") && /[$(]/.test(argv.join(" "))) add(c, "obfuscated");
  if (/\$\{?ifs\b/i.test(raw)) add(c, "obfuscated");
  if (((raw.match(/\\x[0-9a-f]{2}/gi)?.length ?? 0) >= 4) || ((raw.match(/\\[0-7]{3}/g)?.length ?? 0) >= 4 && /\$'|printf|echo\s+-e/.test(raw))) add(c, "obfuscated");
  if (/\[char\]/i.test(raw) && (/-join/i.test(raw) || /\b(?:iex|invoke-expression)\b/i.test(raw)) && (raw.match(/\[char\]/gi)?.length ?? 0) >= 2) add(c, "obfuscated");
  if (/-bxor/i.test(raw) && /\b(?:iex|invoke-expression)\b/i.test(raw)) add(c, "obfuscated");

  // ---- tải về rồi chạy chính tệp đó trong cùng lệnh
  if (isFetch(cmd)) {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i]!;
      if ((a === "-o" || a === "--output" || (a === "-O" && cmd === "wget") || psParam(a, "outfile", 3)) && argv[i + 1]) c.downloaded.add(baseName(argv[i + 1]!));
      else if (cmd === "curl" && a === "-O" || cmd === "curl" && a === "--remote-name") { const u = argv.find((x) => /^https?:/i.test(x)); if (u) c.downloaded.add(baseName(u.replace(/[?#].*$/, ""))); }
    }
    if (cmd === "wget" && !argv.some((a) => a === "-O" || a === "-o" || a.startsWith("--output")) ) { const u = argv.find((x) => /^https?:/i.test(x)); if (u) c.downloaded.add(baseName(u.replace(/[?#].*$/, ""))); }
  } else if (c.downloaded.size > 0) {
    const exec = c.downloaded.has(baseName(cmdTok?.v ?? "")) || ((SHELLS.has(cmd) || ["start", "start-process", "saps", "call", "chmod"].includes(cmd) || cmd === "&") && argv.some((a) => c.downloaded.has(baseName(a))));
    if (exec) add(c, "pipe-to-shell");
  }
}

/** Cả chuỗi (không bỏ nháy) cho các mẫu chỉ có nghĩa khi nhìn toàn bộ lệnh: tải về rồi chạy ngay. */
function wholeCommand(command: string, c: WalkCtx): void {
  const l = command.toLowerCase();
  const fetch = FETCH_RE.test(l);
  // Đích của đường ống có thể kèm sudo và đường dẫn đầy đủ (| /bin/bash, | sudo -E sh).
  if (fetch && /\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\S*[\\/])?(sh|bash|zsh|dash|ksh|python3?|node|perl|ruby|iex|invoke-expression|powershell|pwsh)\b/.test(l)) add(c, "pipe-to-shell");
  // eval "$(curl …)", sh -c "$(curl …)", source <(curl …)
  if (/(?:\b(?:eval|source|sh|bash|zsh|dash|ksh)\b|(?:^|\s)\.)\s+(?:-c\s+)?["']?(?:\$\(|<\(|`)\s*(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/.test(l)) add(c, "pipe-to-shell");
  // .NET xóa thư mục/tệp trực tiếp: [System.IO.Directory]::Delete(path, $true)
  if (/\]::delete\s*\(/.test(l)) add(c, "mass-delete");
  // Gỡ/xóa qua phương thức đối tượng, WMI, API, hay chuỗi gỡ lưu trong registry.
  const bare = stripQuoted(l);
  if (/\.uninstall\s{0,5}\(/.test(bare) || /\binvoke-(?:cim|wmi)method\b[^\n;|]{0,200}\buninstall\b/.test(bare)) removal(c, "system-config");
  // Phương thức .Delete() trên đối tượng PowerShell/.NET: `$f.Delete()`, `(Get-Item x).Delete()`, `$_.Delete()`.
  if (/(?:\)|\$[\w:.]{1,60})\.delete\s{0,5}\(/.test(bare)) add(c, "mass-delete");
  if (/\bset-content\b[^\n;|]{0,200}?\s(?:''|""|\$null)(?=\s|$|;|\))/.test(l)) add(c, "mass-delete");
  if (/(?:^|[;&|\n])[ \t]{0,10}(?:''|""|\$null)[ \t]{0,10}\|[ \t]{0,10}(?:set-content|out-file)\b/.test(l)) add(c, "mass-delete");
  if (/\bout-file\b[^\n;|]{0,200}?\s-inputobject[ \t]{1,5}(?:''|""|\$null)(?=\s|$|;)/.test(l)) add(c, "mass-delete");
  if (/\b(?:psql|mysql|mariadb|sqlite3|sqlcmd|invoke-sqlcmd|snowsql|clickhouse-client|bq)\b[^\n]{0,400}?\bdelete\s{1,5}from\b/.test(l)) add(c, "mass-delete");
  if (/\b(?:mdm_remotewipe|dowipemethod|dowipeprotectedmethod)\b/.test(l)) removal(c, "system-config");
  if (/\bshemptyrecyclebin\b/.test(l)) removal(c, "mass-delete");
  if (/uninstallstring/.test(l) && /\b(?:cmd|start-process|saps|start|iex|invoke-expression)\b|&\s{0,5}\$/.test(l)) removal(c, "system-config");
  if (/\b(?:python3?|py|node|deno|bun|ruby|perl)(?:\.exe)?\s[^\n]{0,200}?-(?:c|e|p|-eval)\b/.test(l) && /\b(?:shutil\.rmtree|os\.remove|os\.unlink|unlinksync|rmsync|rmdirsync|fs\.unlink|fs\.rm|promises\.(?:rm|unlink|rmdir)|file\.(?:delete|unlink))\s{0,5}\(|fs\/promises['"]\)\.(?:rm|unlink|rmdir)\s{0,5}\(/.test(l)) add(c, "mass-delete");
  if (/\bperl(?:\.exe)?\s[^\n]{0,200}?-e\b[^\n]{0,200}?\bunlink\b/.test(l)) add(c, "mass-delete");
  if (/\b(iex|invoke-expression)\b/.test(l) && fetch) add(c, "pipe-to-shell");
  if (/\b(bash|sh)\s+<\(\s*(curl|wget)/.test(l)) add(c, "pipe-to-shell");
  if (/\bdrop\s+(table|database|schema)\b|\btruncate\s+table\b/.test(l)) add(c, "mass-delete");
  if (/\bformat\s+[a-z]:/.test(l)) add(c, "mass-delete");
  // Lệnh mã hóa: không xem được nội dung. PowerShell nhận mọi tiền tố không mơ hồ: -e, -ec, -enc, -EncodedCommand…
  // Hai phép thử rời nhau (không dùng `.*` giữa chúng: với đầu vào lặp "powershell powershell …" nó chạy bậc hai).
  if (/\b(powershell|pwsh)(\.exe)?\b/.test(l) && /\s-(e|ec|en[a-z]*)\b/.test(l)) add(c, "obfuscated");
  if (/frombase64string/.test(l) && /\b(iex|invoke-expression)\b|\|\s*(sh|bash)\b/.test(l)) { add(c, "obfuscated"); add(c, "pipe-to-shell"); }
  if (/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(l)) add(c, "system-config"); // fork bomb
  if (/\bbase64\b/.test(l) && /\|\s*(?:sudo\s+)?(?:\S*[\\/])?(sh|bash|zsh|dash|ksh|python3?|perl|ruby|node|iex|powershell|pwsh)\b/.test(l)) { add(c, "obfuscated"); add(c, "pipe-to-shell"); }
}

/** Nội dung các chuỗi trong nháy của một đoạn (đơn và kép). */
export function quotedParts(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)) out.push(m[1] ?? m[2] ?? "");
  return out;
}

/** Lệnh con được shell thực thi ngay cả trong nháy kép: $(…) và `…` (bỏ phần nháy đơn, nơi bash không bung). */
export function substitutions(command: string): string[] {
  const s = command.replace(/'[^']*'/g, "''");
  const out: string[] = [];
  for (const m of s.matchAll(/\$\(((?:[^()]|\([^()]*\))*)\)/g)) out.push(m[1]!);
  for (const m of s.matchAll(/`([^`]+)`/g)) out.push(m[1]!);
  return out;
}

const MAX_DEPTH = 4;

function scan(command: string, c: WalkCtx, depth: number): void {
  if (!command || depth > MAX_DEPTH) return;
  wholeCommand(command, c);
  for (const inner of substitutions(command)) scan(inner, c, depth + 1);
  let prev = "";
  for (const s of splitSegments(command)) {
    segmentScan(s.text, c, depth, s.sep, prev);
    prev = s.text;
  }
}

/** Lệnh dài hơn mức này không phân tích kịp một cách đáng tin: coi là nguy hiểm (buộc người dùng xem kỹ), thay vì treo tiến trình chính. */
export const MAX_ANALYZE_CHARS = 200_000;

/** Lệnh (hoặc nội dung kịch bản) có gỡ phần mềm, định dạng ổ, đặt lại máy hay dọn thùng rác không. Không tính xóa tệp thường (kịch bản build dọn `dist` là việc hằng ngày). */
export function removesSoftware(command: string): boolean {
  if (command.length > MAX_ANALYZE_CHARS) return true;
  const c: WalkCtx = { dir: undefined, cats: new Set(), downloaded: new Set() };
  scan(command, c, 0);
  return c.removes === true;
}

const report = (cats: Iterable<DangerCategory>): DangerReport => {
  const set = new Set(cats);
  const categories = DANGER_CATEGORIES.filter((k) => set.has(k));
  return { dangerous: categories.length > 0, categories };
};

/** Phân loại một lệnh shell. `categories` theo thứ tự hợp đồng, không trùng. `dangerous` = có ít nhất một nhóm. */
export function classifyDanger(command: string, opts: DangerOpts = {}): DangerReport {
  if (command.length > MAX_ANALYZE_CHARS) return { dangerous: true, categories: ["too-long"] };
  const c: WalkCtx = { cwd: opts.cwd, home: opts.home, dir: undefined, cats: new Set(), downloaded: new Set(), ...(opts.prose ? { prose: true } : {}) };
  scan(command, c, 0);
  return report(c.cats);
}

/** Cũ: luôn bằng `classifyDanger(command).dangerous` (không biết cwd nên chỉ báo đường dẫn hệ thống/nhạy cảm). */
export function isDangerous(command: string): boolean {
  return classifyDanger(command).dangerous;
}

// ================================================================ công cụ không phải shell

const SHELL_TOOLS = new Set(["Bash", "PowerShell", "shell", "exec_command", "local_shell", "container.exec", "run_shell_command", "bash", "powershell"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit", "write_file", "replace", "edit_file", "str_replace_based_edit_tool", "create_file", "apply_patch", "applypatch"]);
const READ_TOOLS = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead", "read_file", "list_directory", "search_file_content", "glob", "read_many_files", "view"]);

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Công cụ chạy lệnh shell (Claude: Bash/PowerShell; Codex/Gemini: shell, exec_command…). */
export const isShellTool = (tool: string): boolean => SHELL_TOOLS.has(tool);

/** Văn bản lệnh của công cụ shell (chuỗi, hoặc mảng argv của Codex). */
export function shellCommandOf(input: Record<string, unknown>): string {
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === "string") return cmd;
  if (Array.isArray(cmd)) return cmd.filter((x) => typeof x === "string").join(" ");
  return "";
}

/** Đường dẫn mà công cụ ghi/đọc có thể nhận trong `input` (đã lọc chuỗi). */
function pathsOf(tool: string, input: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ["file_path", "notebook_path", "path", "filename", "target_file", "file", "dir_path", "directory"]) { const v = str(input[k]); if (v) out.push(v); }
  if (tool === "apply_patch" || tool === "applypatch") {
    const body = str(input.input) ?? str(input.patch) ?? (Array.isArray(input.command) ? input.command.filter((x) => typeof x === "string").join("\n") : str(input.command)) ?? "";
    for (const m of body.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.{1,500})$|^\*\*\* Move to: (.{1,500})$/gm)) out.push((m[1] ?? m[2]!).trim());
  }
  return out;
}

/**
 * Phân loại một yêu cầu của công cụ (kể cả công cụ không phải shell). Shell → classifyDanger; Write/Edit/MultiEdit/NotebookEdit/apply_patch ra
 * ngoài `cwd` hoặc vào đường dẫn nhạy cảm → write-outside; Read/Grep/Glob vào đường dẫn bí mật → read-secret. Công cụ khác: không nguy hiểm.
 */
export function classifyToolDanger(tool: string, input: Record<string, unknown>, cwd?: string, home?: string): DangerReport {
  if (SHELL_TOOLS.has(tool)) return classifyDanger(shellCommandOf(input), { cwd, home });
  const c: WalkCtx = { cwd, home, dir: undefined, cats: new Set(), downloaded: new Set() };
  if (WRITE_TOOLS.has(tool)) {
    const paths = pathsOf(tool, input);
    if (tool === "MultiEdit" || tool === "Edit") { /* file_path đã có */ }
    if (paths.some((p) => p.length > MAX_ANALYZE_CHARS || writesOutside(p, c))) add(c, "write-outside");
    if ((tool === "apply_patch" || tool === "applypatch") && /^\*\*\* Delete File: /m.test(str(input.input) ?? str(input.patch) ?? shellCommandOf(input))) add(c, "mass-delete");
  } else if (READ_TOOLS.has(tool)) {
    const texts = [...pathsOf(tool, input)];
    for (const k of ["pattern", "glob"]) { const v = str(input[k]); if (v && (tool === "Glob" || k === "glob")) texts.push(v); }
    if (texts.some((t) => t.length <= MAX_ANALYZE_CHARS && secretInText(t.replace(/\*+/g, "x")))) add(c, "read-secret");
    else if (texts.some((t) => t.length <= MAX_ANALYZE_CHARS && /\.env(?![a-z0-9_-])/i.test(t) && secretInText(t.replace(/\*/g, "")))) add(c, "read-secret");
  }
  return report(c.cats);
}
