/**
 * Phân loại RỦI RO từng hành động. THUẦN. Thiên về báo thừa hơn bỏ sót (như danger.ts), không phải ranh giới bảo mật duy nhất:
 * người gác còn có phiên có hạn, người dùng duyệt, phím dừng khẩn cấp và tạm dừng khi người dùng chạm máy.
 *
 *  low     chụp / phóng to vùng ảnh / vị trí con trỏ / di chuột / cuộn / đợi / liệt kê cửa sổ / wait_for / read_text (chỉ đọc UIA, che bí mật, bỏ ô mật khẩu)
 *  medium  nhấp (kể cả nhấn/nhả nút chuột), kéo, vẽ (draw), gõ chữ thường, phím thường (kể cả Win, Win+S; Ctrl+W trong trình duyệt), mở ứng dụng, chuyển cửa sổ, clipboard (đọc/ghi), ui_invoke, ui_set_value
 *  high    gửi/đăng, xóa, gỡ ứng dụng, định dạng, đặt lại máy, trả tiền (theo tên nút hoặc ô soạn tin, xem intent.ts); tổ hợp hệ thống (Win+R, Alt+F4, Ctrl+Shift+Esc, Ctrl+Q; Ctrl+W ngoài trình duyệt…), gõ vào ô mật khẩu/UAC/cài đặt bảo mật, vào shell, lệnh phá hủy
 *  blocked không bao giờ chạy (kể cả khi người dùng duyệt): Ctrl+Alt+Del, Win+L, mở tệp thực thi/đường dẫn tuỳ ý, desktop bảo mật
 */
import { classifyDanger } from "../danger";
import { benignUrl } from "../outward";
import { intentOf, isBrowserExe, isChatApp, isDeleteDialog, removalSurface, type TargetInfo } from "./intent";
import { isModifier } from "./keys";
import type { CuAction, Risk } from "./types";

/** Thông tin về điều đang nhận phím/chuột (helper trả về). Mọi chuỗi KHÔNG tin cậy, chỉ dùng để so khớp. */
export interface FocusInfo {
  /** Cửa sổ đang nhận phím (định danh của Windows). */
  hwnd?: number;
  isPassword?: boolean;
  /** Tên/AutomationId/loại điều khiển của ô đang focus (UI Automation). */
  name?: string;
  automationId?: string;
  controlType?: string;
  windowTitle?: string;
  /** Tên tiến trình thường, vd. "powershell.exe". */
  processName?: string;
  /** Desktop nhận đầu vào không phải desktop thường (UAC/Winlogon). */
  secureDesktop?: boolean;
  /**
   * KHÔNG BIẾT ô nào đang nhận phím (UIA lỗi/quá hạn, không có phần tử focus, helper không trả lời) — khác với "biết và bình thường".
   * Có thể là ô mật khẩu mà ta không thấy ⇒ gõ/phím/nhấp coi là rủi ro CAO (D-F5). Null/undefined = không có thông tin đặc biệt (kiểm thử/giả lập).
   */
  unknown?: boolean;
  /** Chỉ do người gác đặt, chỉ cho thanh địa chỉ: chữ trợ lý đã gõ vào đó mà chưa Enter (địa chỉ gõ rời từng mảnh được xét cả chuỗi). */
  typedBefore?: string;
}

export interface RiskAssessment {
  risk: Risk;
  /** Mã lý do (ổn định; giao diện dịch): medium | high | high:send | high:delete | high:purchase | high:hotkey | high:shell | high:password | high:uac | high:data-loss | high:security | high:danger-text | blocked:* */
  reasons: string[];
  /** Hành động động tới dữ liệu nhạy cảm: KHÔNG ghi chữ đã gõ vào nhật ký, chỉ độ dài. */
  sensitive: boolean;
}

const SHELL_EXES = new Set(["cmd.exe", "powershell.exe", "pwsh.exe", "windowsterminal.exe", "wt.exe", "bash.exe", "wsl.exe", "conhost.exe", "mintty.exe", "powershell_ise.exe", "openconsole.exe", "alacritty.exe", "wezterm-gui.exe"]);
const SHELL_TITLES = /\b(windows powershell|powershell|command prompt|windows terminal|git bash|\bcmd\b|dấu nhắc lệnh|terminal)\b/i;
const RUN_TITLE = /^(run|chạy)$/i;
const UAC_TITLE = /(user account control|kiểm soát tài khoản|windows security|bảo mật windows|credential|thông tin xác thực|đăng nhập windows|windows hello)/i;
const SECURITY_TITLE = /(windows security|bảo mật windows|virus (&|and) threat|bảo vệ khỏi virus|firewall|tường lửa|defender|bitlocker|smartscreen|local security policy|group policy|chính sách bảo mật|device encryption|password manager|trình quản lý mật khẩu|keepass|bitwarden|1password|lastpass)/i;
const PASSWORD_NAME = /(pass(word|code|phrase)?\b|mật khẩu|mat khau|\bpin\b|\botp\b|\bcvv\b|\bcvc\b|security code|mã bảo mật|mã xác minh|verification code|2fa|credit card|card number|số thẻ)/i;

const SHELL_APP_NAMES = new Set([
  "cmd", "command prompt", "powershell", "windows powershell", "pwsh", "terminal", "windows terminal", "wt", "bash", "git bash", "wsl", "python", "node", "nodejs", "run", "chạy",
  "regedit", "registry editor", "mmc", "services", "task scheduler", "computer management", "device manager", "group policy", "gpedit", "secpol", "msconfig", "system configuration", "control panel", "bảng điều khiển",
]);
const EXEC_EXT = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|hta|cpl|dll|reg|lnk|url|jar|py|sh)\b/i;

/** Liên kết/đường dẫn đáng ngờ trong chữ sắp gõ: scheme có `://`, scheme nguy hiểm không cần `//`, UNC, tệp thực thi (D-F3). Chỉ là lớp cảnh báo, thiên về báo thừa. */
const LINK_RE = [
  /\b(?:https?|ftps?|sftp|file|wss?|smb|ssh|git):\/\//i,
  /\b(?:javascript|vbscript|data|ms-[a-z-]+|mailto|search-ms|shell):[^\s]/i,
  /(?:^|[\s"'(])\\\\[\w.$-]+\\/,
  /[a-z]:\\[^\s"']*\.(?:exe|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|msi|msp|scr|hta|cpl|dll|reg|lnk|url|jar)\b/i,
  /\b[\w-]+\.(?:exe|bat|cmd|ps1|msi|msp|scr|hta|vbs|vbe|wsf|lnk|cpl|reg)\b/i,
];
/** Lệnh/đường ống/ghép lệnh trong chữ sắp gõ (ngoài classifyDanger). */
const COMMAND_TOOLS = "curl|wget|iwr|irm|powershell|pwsh|mshta|rundll32|regsvr32|wscript|cscript|certutil|bitsadmin|schtasks|netsh|taskkill|msiexec";
/** Tên công cụ đứng ở bất cứ đâu. */
const TOOL_WORD_RE = new RegExp(`(?:^|[\\s;&|(])(?:${COMMAND_TOOLS})(?:\\.exe)?(?=\\s|$)`, "i");
/** Dạng dòng lệnh thật (đầu dòng, có cờ/đường dẫn/địa chỉ/biến theo sau): dùng cho trình soạn thảo, nơi câu văn nhắc "PowerShell" chỉ là chữ. */
const TOOL_LINE_RE = new RegExp(`(?:^|[;&|(])[ \\t]{0,20}(?:(?:PS [^>\\n]{0,100}|[A-Z]:\\\\[^>\\n]{0,100})?>[ \\t]?|\\$[ \\t])?(?:${COMMAND_TOOLS})(?:\\.exe)?[ \\t]+(?:[-/][\\w?]|["'$]|[^\\s]{0,200}?(?::\\/\\/|\\\\|\\/|\\.[a-z][a-z0-9]{1,4}(?![\\p{L}\\p{N}])))`, "imu");
const COMMAND_RE = [
  /\bcmd(?:\.exe)?\s+\/[ck]\b/i, /\binvoke-[a-z]+\b/i, /\breg\s+(?:add|delete|import)\b/i, /\bnet\s+(?:user|localgroup|use)\b/i,
  /&&|\|\|/, /\|\s*(?:sh|bash|iex|powershell|pwsh|cmd)\b/i, /\s-enc(?:odedcommand)?\s/i, /\$\(/,
];
export const looksLikeLink = (t: string): boolean => LINK_RE.some((re) => re.test(t));
export const looksLikeCommand = (t: string, prose = false): boolean => (prose ? TOOL_LINE_RE : TOOL_WORD_RE).test(t) || COMMAND_RE.some((re) => re.test(t));
/** Trình soạn thảo/ghi chú nhận ra theo tiến trình. */
const PROSE_EXES = /^(?:notepad|notepad\+\+|wordpad|winword|excel|powerpnt|onenote|obsidian|notion|sublime_text)\.exe$/i;
const isProse = (f: FocusInfo | null): boolean => !!f && PROSE_EXES.test(f.processName ?? "");

/** Thanh địa chỉ của trình duyệt: nhận theo tiến trình, loại ô và tên ô (ô web thường không đạt cả ba một cách tình cờ). */
const ADDRESS_NAME = /address (?:and search )?bar|search or (?:enter|type)(?: a)?(?: web)? (?:address|url)|enter address|thanh địa chỉ|nhập địa chỉ/i;
export const isAddressBar = (f: FocusInfo | null): boolean => !!f && isBrowserExe(f.processName) && /edit|combobox/i.test(f.controlType ?? "") && ADDRESS_NAME.test(f.name ?? "");
/** Chữ trông như một địa chỉ web, có hay không có scheme. */
const URLISH = /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,24}(?::\d{1,5})?(?:[/?#]\S*)?)$/i;
/**
 * Đúng MỘT trang chủ công khai, không mang dữ liệu: không đường dẫn/tham số, và tên miền không có nhãn dài hay dãy số (tên miền con cũng chở được dữ liệu).
 * Chữ trên màn hình có thể dụ trợ lý gõ một địa chỉ để gửi dữ liệu ra ngoài, nên chỉ dạng này được chạy thẳng.
 */
function bareOrigin(s: string): boolean {
  if (!URLISH.test(s)) return false;
  const full = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (!benignUrl(full)) return false;
  const u = new URL(full), labels = u.hostname.split(".");
  if (u.pathname !== "/" || u.port || labels.length > 4 || !labels.every((l) => l.length <= 24) || /\d{5}/.test(u.hostname) || u.hostname.split("-").length > 3) return false;
  // Tên miền con lạ cũng chở được dữ liệu ("luong-9000.ke-xau.com"): chỉ nhận tên con quen dùng, trừ các trang lớn mà người ngoài không đọc được yêu cầu.
  const site = labels.length > 2 && labels.at(-1)!.length === 2 && SECOND_LEVEL.test(labels.at(-2)!) ? 3 : 2;
  return BIG_SITES.test(u.hostname) || labels.slice(0, -site).every((l) => COMMON_SUB.test(l));
}
const SECOND_LEVEL = /^(?:com|co|net|org|edu|gov|ac)$/;
const COMMON_SUB = /^(?:www\d?|m|mail|docs|drive|maps|news|translate|calendar|photos|meet|chat|web|shop|blog|help|support|music|tv|app|my|login|accounts|[a-z]{2})$/;
const BIG_SITES = /(?:^|\.)(?:google\.com|google\.com\.vn|youtube\.com|microsoft\.com|live\.com|office\.com|github\.com|apple\.com|amazon\.com|facebook\.com|wikipedia\.org|steampowered\.com)$/;

/** Một dòng trong thanh địa chỉ (không phải trang chủ trơn) có thể mang dữ liệu đi: địa chỉ kèm đường dẫn/tham số, hay một mảnh của địa chỉ như thế. */
function addressCarries(v: string): boolean {
  if (URLISH.test(v) || /^\s*(?:https?:|www\.)/i.test(v)) return true;
  if (/^\s*(?:(?:[\w-]+\.)+[a-z]{2,24}|(?:\d{1,3}\.){3}\d{1,3})(?::\d{1,5})?[/?#]/i.test(v)) return true;
  if (/^[/?#&=.]/.test(v) || /[?&][\w.%-]{1,40}=/.test(v)) return true;
  return !/\s/.test(v) && /[=/]|\.$/.test(v);
}

/** Ô tìm kiếm của Start: gõ tên shell rồi Enter là mở shell, nên tên shell (hoặc phần đầu đủ dài) phải hỏi. */
const START_SEARCH = /^(?:searchhost|searchapp|searchui|startmenuexperiencehost)\.exe$/i;
const opensShellFromStart = (text: string, f: FocusInfo | null): boolean => !!f && START_SEARCH.test(f.processName ?? "") && text.split("\n").map(normalizeAppName).some((l) => SHELL_APP_NAMES.has(l) || (l.length >= 3 && [...SHELL_APP_NAMES].some((n) => n.startsWith(l))));

const WIN_SAFE_KEYS = new Set(["d", "e", "tab", "up", "down", "left", "right", "m"]);

// Tiêu đề của trình duyệt do TRANG WEB đặt ("Terminal (phim) - Wikipedia"): không dùng để đoán shell hay cửa sổ bảo mật, trình duyệt nhận theo tên tiến trình.
export function isShellContext(f: FocusInfo | null | undefined): boolean {
  if (!f) return false;
  const exe = (f.processName ?? "").toLowerCase();
  if (isBrowserExe(exe)) return false;
  return SHELL_EXES.has(exe) || SHELL_TITLES.test(f.windowTitle ?? "") || RUN_TITLE.test((f.windowTitle ?? "").trim());
}
export const isPasswordField = (f: FocusInfo | null | undefined): boolean => !!f && (f.isPassword === true || PASSWORD_NAME.test(`${f.name ?? ""} ${f.automationId ?? ""}`));
export const isFocusUnknown = (f: FocusInfo | null | undefined): boolean => !!f && f.unknown === true;
export const isUacWindow = (f: FocusInfo | null | undefined): boolean => !!f && (f.secureDesktop === true || (!isBrowserExe(f.processName) && UAC_TITLE.test(f.windowTitle ?? "")) || (f.processName ?? "").toLowerCase() === "consent.exe");
/** Trang kho mật khẩu CỦA trình duyệt (tiêu đề bắt đầu đúng như vậy) vẫn là chỗ nhạy cảm. */
const BROWSER_SECRETS_TITLE = /^(?:google password manager|password manager|trình quản lý mật khẩu)/i;
export const isSecurityWindow = (f: FocusInfo | null | undefined): boolean => !!f && (isBrowserExe(f.processName) ? BROWSER_SECRETS_TITLE : SECURITY_TITLE).test(f.windowTitle ?? "");
/** Tiến trình quản trị/bảo mật: không đọc được ô focus ở đó thì một cú nhấp cũng phải hỏi. */
const SECURITY_EXES = new Set(["consent.exe", "sechealthui.exe", "credentialuibroker.exe", "logonui.exe", "mmc.exe"]);
/** Không biết ô nào nhận phím nhưng biết ứng dụng trước, và nó không phải shell/bảo mật. */
const knownPlainApp = (f: FocusInfo): boolean => !!f.processName && !SECURITY_EXES.has(f.processName.toLowerCase()) && !isShellContext(f);

/** Tên ứng dụng mà người dùng/model đưa: chuẩn hoá để so khớp bảng. */
export const normalizeAppName = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();
export const appNameHasExecutableShape = (s: string): boolean => EXEC_EXT.test(s) || /[\\/:|<>"*?]/.test(s) || /^\.{1,2}$/.test(s.trim());
export const isShellApp = (s: string): boolean => SHELL_APP_NAMES.has(normalizeAppName(s));

/** Phím tổ hợp → lý do rủi ro (null = thường). */
function keyRisk(keys: readonly string[], f: FocusInfo | null | undefined, browser: boolean): { risk: Risk; reason: string } | null {
  const mods = new Set<string>(keys.filter(isModifier));
  const main = keys.find((k) => !isModifier(k)) ?? null;
  const has = (...m: string[]) => m.every((x) => mods.has(x));
  if (has("ctrl", "alt") && main === "delete") return { risk: "blocked", reason: "blocked:secure-attention" };
  if (has("win") && main === "l") return { risk: "blocked", reason: "blocked:lock" };
  // Win đơn và Win+S chỉ mở Start/tìm kiếm; gõ gì vào đó và shell nào mở ra đều được xét theo ô focus ở bước sau.
  if (has("win")) return mods.size === 1 && (main === null || main === "s" || WIN_SAFE_KEYS.has(main)) ? null : { risk: "high", reason: "high:hotkey" };
  if (has("alt") && main === "f4") return { risk: "high", reason: "high:data-loss" };
  if (has("ctrl", "shift") && main === "esc") return { risk: "high", reason: "high:hotkey" };
  if (has("ctrl", "alt")) return { risk: "high", reason: "high:hotkey" };
  // Ctrl+W/Ctrl+F4 trong trình duyệt chỉ đóng một thẻ, mở lại được (Ctrl+Shift+T).
  if (has("ctrl") && !has("shift") && !has("alt") && (main === "w" || main === "q" || main === "f4")) return browser && main !== "q" ? null : { risk: "high", reason: "high:data-loss" };
  if (has("ctrl", "shift") && (main === "delete" || main === "w" || main === "q")) return { risk: "high", reason: "high:data-loss" };
  if (has("shift") && main === "delete") return { risk: "high", reason: "high:data-loss" };
  if (main === "enter" && isShellContext(f)) return { risk: "high", reason: "high:shell" };
  return null;
}

/** Chữ mà hành động sẽ ĐẶT vào máy (gõ, ghi clipboard, đặt giá trị ô): để xem trước/che/đếm. null nếu không có. */
export function typedTextOf(a: CuAction): string | null {
  switch (a.type) {
    case "type_text": return a.text;
    case "ui_set_value": return a.value;
    case "clipboard": return a.op === "set" ? a.text : null;
    default: return null;
  }
}

/** Lý do nâng rủi ro từ NỘI DUNG chữ sắp đặt vào máy (lệnh nguy hiểm, liên kết, lệnh ghép) — dùng chung cho gõ/clipboard/ô nhập. `f` chỉ để NỚI ở nơi nhận ra chắc chắn. */
function textContentReasons(t: string, f: FocusInfo | null = null): string[] {
  const r: string[] = [];
  if (opensShellFromStart(t, f)) r.push("high:shell");
  // Ngoài dòng lệnh, câu văn bắt đầu bằng "trash", "del", "ri"… chỉ là chữ: xóa một tệp chỉ tính khi có cờ hay đường dẫn.
  if (classifyDanger(t, { prose: !isShellContext(f) }).dangerous) r.push("high:danger-text");
  if (isAddressBar(f)) {
    const lines = ((f!.typedBefore ?? "") + t).split(/\r?\n/).filter(Boolean);
    if (lines.length && lines.every(bareOrigin)) return r;
    if (lines.some((l) => !bareOrigin(l) && addressCarries(l))) r.push("high:link");
  }
  if (looksLikeLink(t) && !r.includes("high:link")) r.push("high:link");
  if (looksLikeCommand(t, isProse(f))) r.push("high:command");
  return r;
}

const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2, blocked: 3 };

/**
 * Rủi ro của một hành động theo ô đang nhận phím (`focus`) và điều khiển/cửa sổ dưới điểm nhấp (`target`). `target` chỉ có thể NÂNG mức, không bao giờ hạ:
 * cửa sổ nằm dưới con trỏ có thể khác cửa sổ đang ở trước (nhấp thẳng vào cửa sổ bảo mật phía sau).
 */
export function classifyAction(a: CuAction, focus?: FocusInfo | null, target?: TargetInfo | null): RiskAssessment {
  let base = classifyByFocus(a, focus);
  if (base.risk === "blocked" || a.type === "batch") return base;
  // Nhấp khi không biết ô focus, lại không đọc được nút dưới điểm nhấp, ở nơi một cú nhấp có thể gửi hay xóa: vẫn hỏi.
  if (a.type === "click" && base.risk === "medium" && focus?.unknown && !target && (isChatApp(focus.processName ?? "", focus.windowTitle ?? "") || isDeleteDialog(focus.windowTitle ?? "") || removalSurface(focus.processName, focus.windowTitle) !== null)) base = { risk: "high", reasons: ["high:focus-unknown"], sensitive: false };
  const extra: string[] = [];
  if (target && base.risk !== "low") {
    const under: FocusInfo = { windowTitle: target.windowTitle, processName: target.exe };
    if (isUacWindow(under)) extra.push("high:uac"); else if (isSecurityWindow(under)) extra.push("high:security");
  }
  const intent = intentOf(a, focus, target);
  if (intent) extra.unshift(intent);
  if (!extra.length) return base;
  return { risk: "high", reasons: [...new Set([...extra, ...(base.risk === "high" ? base.reasons : [])])], sensitive: base.sensitive };
}

function classifyByFocus(a: CuAction, focus?: FocusInfo | null): RiskAssessment {
  const f = focus ?? null;
  const done = (risk: Risk, reasons: string[], sensitive = false): RiskAssessment => ({ risk, reasons, sensitive });

  switch (a.type) {
    case "screenshot": case "cursor_position": case "zoom": case "move": case "scroll": case "wait": case "list_windows": case "ui_elements": case "wait_for": case "read_text":
      // Desktop bảo mật: ngay cả hành động "thấp" cũng vô nghĩa/không an toàn → người gác dừng phiên (kiểm riêng); ở đây vẫn thấp.
      return done("low", []);
    case "open_app": {
      if (appNameHasExecutableShape(a.name)) return done("blocked", ["blocked:exec"]);
      if (isShellApp(a.name)) return done("high", ["high:shell"]);
      if (/(?:^|\s)(?:uninstall|gỡ cài đặt|gỡ bỏ)(?:\s|$)|^unins\d{0,3}$/i.test(a.name.normalize("NFC"))) return done("high", ["high:delete"]);
      return done("medium", ["medium"]);
    }
    case "focus_window": return done("medium", ["medium"]);
    case "clipboard": {
      // Đọc có thể lộ dữ liệu riêng tư (nội dung đi qua che bí mật); ghi mà chứa lệnh/liên kết thì như gõ chúng.
      if (a.op === "get") return done("medium", ["medium"], true);
      const reasons = textContentReasons(a.text ?? "");
      return reasons.length ? done("high", reasons) : done("medium", ["medium"]);
    }
    case "ui_invoke": {
      if (isUacWindow(f)) return done("high", ["high:uac"]);
      if (isSecurityWindow(f)) return done("high", ["high:security"]);
      if (isFocusUnknown(f)) return done("high", ["high:focus-unknown"]);
      return done("medium", ["medium"]);
    }
    case "ui_set_value": {
      const reasons: string[] = [];
      let sensitive = false;
      if (isUacWindow(f)) { reasons.push("high:uac"); sensitive = true; }
      if (isSecurityWindow(f)) { reasons.push("high:security"); sensitive = true; }
      if (isShellContext(f)) reasons.push("high:shell");
      if (isFocusUnknown(f)) { reasons.push("high:focus-unknown"); sensitive = true; }
      reasons.push(...textContentReasons(a.value, f));
      return reasons.length ? done("high", reasons, sensitive) : done("medium", ["medium"]);
    }
    case "batch": {
      // Người gác chạy và phân loại TỪNG bước ngay trước khi chạy (ô focus có thể đổi giữa chừng); đây chỉ là mức xấu nhất theo ô focus hiện tại, để mô tả/kiểm thử.
      let worst: RiskAssessment = done("low", []);
      for (const st of a.steps) { const r = classifyAction(st, f); if (RISK_RANK[r.risk] > RISK_RANK[worst.risk]) worst = r; if (r.sensitive) worst = { ...worst, sensitive: true }; }
      return worst;
    }
    case "click": case "drag": case "draw": case "mouse_button": {
      if (isUacWindow(f)) return done("high", ["high:uac"]);
      if (isSecurityWindow(f)) return done("high", ["high:security"]);
      // Ứng dụng tự vẽ/chậm UI Automation: một cú nhấp thường ở ứng dụng đã biết thì không cần hỏi; gõ, phím, kéo, giữ nút vẫn hỏi.
      if (f && isFocusUnknown(f) && !(a.type === "click" && knownPlainApp(f))) return done("high", ["high:focus-unknown"]);
      return done("medium", ["medium"]);
    }
    case "type_text": {
      const reasons: string[] = [];
      let sensitive = false;
      if (isPasswordField(f)) { reasons.push("high:password"); sensitive = true; }
      if (isUacWindow(f)) { reasons.push("high:uac"); sensitive = true; }
      if (isSecurityWindow(f)) { reasons.push("high:security"); sensitive = true; }
      if (isShellContext(f)) reasons.push("high:shell");
      if (isFocusUnknown(f)) { reasons.push("high:focus-unknown"); sensitive = true; } // có thể là ô mật khẩu: không ghi/hiện chữ
      // D-F3: chữ giống liên kết/lệnh luôn nâng lên cao (tiêm lệnh qua chữ gõ, dẫn người dùng tới trang/tệp lạ) — không lọt vào duyệt gộp của lô.
      reasons.push(...textContentReasons(a.text, f));
      return reasons.length ? done("high", [...new Set(reasons)], sensitive) : done("medium", ["medium"]);
    }
    case "key": case "hold_key": {
      const combos = a.type === "key" ? [a.keys, ...a.then] : [a.keys];
      let worst: { risk: Risk; reason: string } | null = null;
      let browser = isBrowserExe(f?.processName);
      // Dán vào thanh địa chỉ: không biết clipboard chứa gì, mà dán rồi Enter là gửi nó đi.
      let inBar = isAddressBar(f), pastes = false;
      for (const [i, c] of combos.entries()) {
        if (inBar && ((c.includes("ctrl") && c.includes("v")) || (c.includes("shift") && c.includes("insert")))) pastes = true;
        if (browser && ((c.includes("ctrl") && c.includes("l")) || (c.includes("alt") && c.includes("d")))) inBar = true;
        // Win/Win+S mở ô tìm kiếm: phím đi SAU trong cùng chuỗi sẽ gõ vào đó mà không được xét theo ô mới, nên cả chuỗi phải hỏi.
        const opensSearch = c.includes("win") && c.every((x) => x === "win" || x === "s");
        const k = keyRisk(c, f, browser) ?? (opensSearch && i < combos.length - 1 ? { risk: "high" as const, reason: "high:hotkey" } : null);
        if (k?.risk === "blocked") return done("blocked", [k.reason]);
        if (k && !worst) worst = k;
        // Sau khi chuyển cửa sổ trong cùng chuỗi phím thì không còn biết phím kế đi vào đâu.
        if (c.includes("win") || (c.includes("alt") && (c.includes("tab") || c.includes("esc")))) browser = false;
      }
      const reasons: string[] = [];
      if (worst) reasons.push(worst.reason);
      if (pastes) reasons.push("high:link");
      if (isUacWindow(f)) reasons.push("high:uac");
      else if (isSecurityWindow(f)) reasons.push("high:security");
      if (isPasswordField(f)) reasons.push("high:password");
      if (isFocusUnknown(f)) reasons.push("high:focus-unknown");
      return reasons.length ? done("high", [...new Set(reasons)], isPasswordField(f) || isUacWindow(f)) : done("medium", ["medium"]);
    }
  }
}

/** Quyết định có phải hỏi người dùng không: cao luôn hỏi (cả hai mức), vừa hỏi ở mức ask-medium, thấp không hỏi, blocked không chạy. */
export function needsApproval(risk: Risk, level: "ask-medium" | "ask-high"): "run" | "ask" | "block" {
  if (risk === "blocked") return "block";
  if (risk === "high") return "ask";
  if (risk === "medium") return level === "ask-medium" ? "ask" : "run";
  return "run";
}
