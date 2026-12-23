/**
 * Phân loại RỦI RO từng hành động. THUẦN. Thiên về báo thừa hơn bỏ sót (như danger.ts), không phải ranh giới bảo mật duy nhất:
 * người gác còn có phiên có hạn, người dùng duyệt, phím dừng khẩn cấp và tạm dừng khi người dùng chạm máy.
 *
 *  low     chụp / phóng to vùng ảnh / vị trí con trỏ / di chuột / cuộn / đợi / liệt kê cửa sổ / wait_for / read_text (chỉ đọc UIA, che bí mật, bỏ ô mật khẩu)
 *  medium  nhấp (kể cả nhấn/nhả nút chuột), kéo, vẽ (draw), gõ chữ thường, phím thường, mở ứng dụng, chuyển cửa sổ, clipboard (đọc/ghi), ui_invoke, ui_set_value
 *  high    gửi/đăng, xóa, trả tiền (theo tên nút hoặc ô soạn tin, xem intent.ts); tổ hợp hệ thống (Win+R, Alt+F4, Ctrl+Shift+Esc, Ctrl+W/Q…), gõ vào ô mật khẩu/UAC/cài đặt bảo mật, vào shell, lệnh phá hủy
 *  blocked không bao giờ chạy (kể cả khi người dùng duyệt): Ctrl+Alt+Del, Win+L, mở tệp thực thi/đường dẫn tuỳ ý, desktop bảo mật
 */
import { classifyDanger } from "../danger";
import { intentOf, type TargetInfo } from "./intent";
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
const COMMAND_RE = [
  /(?:^|[\s;&|(])(?:curl|wget|iwr|irm|powershell|pwsh|mshta|rundll32|regsvr32|wscript|cscript|certutil|bitsadmin|schtasks|netsh|taskkill|msiexec)(?:\.exe)?(?=\s|$)/i,
  /\bcmd(?:\.exe)?\s+\/[ck]\b/i, /\binvoke-[a-z]+\b/i, /\breg\s+(?:add|delete|import)\b/i, /\bnet\s+(?:user|localgroup|use)\b/i,
  /&&|\|\|/, /\|\s*(?:sh|bash|iex|powershell|pwsh|cmd)\b/i, /\s-enc(?:odedcommand)?\s/i, /\$\(/,
];
export const looksLikeLink = (t: string): boolean => LINK_RE.some((re) => re.test(t));
export const looksLikeCommand = (t: string): boolean => COMMAND_RE.some((re) => re.test(t));

const WIN_SAFE_KEYS = new Set(["d", "e", "tab", "up", "down", "left", "right", "m"]);

export function isShellContext(f: FocusInfo | null | undefined): boolean {
  if (!f) return false;
  const exe = (f.processName ?? "").toLowerCase();
  return SHELL_EXES.has(exe) || SHELL_TITLES.test(f.windowTitle ?? "") || RUN_TITLE.test((f.windowTitle ?? "").trim());
}
export const isPasswordField = (f: FocusInfo | null | undefined): boolean => !!f && (f.isPassword === true || PASSWORD_NAME.test(`${f.name ?? ""} ${f.automationId ?? ""}`));
export const isFocusUnknown = (f: FocusInfo | null | undefined): boolean => !!f && f.unknown === true;
export const isUacWindow = (f: FocusInfo | null | undefined): boolean => !!f && (f.secureDesktop === true || UAC_TITLE.test(f.windowTitle ?? "") || (f.processName ?? "").toLowerCase() === "consent.exe");
export const isSecurityWindow = (f: FocusInfo | null | undefined): boolean => !!f && SECURITY_TITLE.test(f.windowTitle ?? "");

/** Tên ứng dụng mà người dùng/model đưa: chuẩn hoá để so khớp bảng. */
export const normalizeAppName = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();
export const appNameHasExecutableShape = (s: string): boolean => EXEC_EXT.test(s) || /[\\/:|<>"*?]/.test(s) || /^\.{1,2}$/.test(s.trim());
export const isShellApp = (s: string): boolean => SHELL_APP_NAMES.has(normalizeAppName(s));

/** Phím tổ hợp → lý do rủi ro (null = thường). */
function keyRisk(keys: readonly string[], f: FocusInfo | null | undefined): { risk: Risk; reason: string } | null {
  const mods = new Set<string>(keys.filter(isModifier));
  const main = keys.find((k) => !isModifier(k)) ?? null;
  const has = (...m: string[]) => m.every((x) => mods.has(x));
  if (has("ctrl", "alt") && main === "delete") return { risk: "blocked", reason: "blocked:secure-attention" };
  if (has("win") && main === "l") return { risk: "blocked", reason: "blocked:lock" };
  if (has("win")) return main !== null && mods.size === 1 && WIN_SAFE_KEYS.has(main) ? null : { risk: "high", reason: "high:hotkey" };
  if (has("alt") && main === "f4") return { risk: "high", reason: "high:data-loss" };
  if (has("ctrl", "shift") && main === "esc") return { risk: "high", reason: "high:hotkey" };
  if (has("ctrl", "alt")) return { risk: "high", reason: "high:hotkey" };
  if (has("ctrl") && !has("shift", "alt") && (main === "w" || main === "q" || main === "f4")) return { risk: "high", reason: "high:data-loss" };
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

/** Lý do nâng rủi ro từ NỘI DUNG chữ sắp đặt vào máy (lệnh nguy hiểm, liên kết, lệnh ghép) — dùng chung cho gõ/clipboard/ô nhập. */
function textContentReasons(t: string): string[] {
  const r: string[] = [];
  if (classifyDanger(t).dangerous) r.push("high:danger-text");
  if (looksLikeLink(t)) r.push("high:link");
  if (looksLikeCommand(t)) r.push("high:command");
  return r;
}

const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2, blocked: 3 };

/**
 * Rủi ro của một hành động theo ô đang nhận phím (`focus`) và điều khiển/cửa sổ dưới điểm nhấp (`target`). `target` chỉ có thể NÂNG mức, không bao giờ hạ:
 * cửa sổ nằm dưới con trỏ có thể khác cửa sổ đang ở trước (nhấp thẳng vào cửa sổ bảo mật phía sau).
 */
export function classifyAction(a: CuAction, focus?: FocusInfo | null, target?: TargetInfo | null): RiskAssessment {
  const base = classifyByFocus(a, focus);
  if (base.risk === "blocked" || a.type === "batch") return base;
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
      reasons.push(...textContentReasons(a.value));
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
      if (isFocusUnknown(f)) return done("high", ["high:focus-unknown"]);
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
      if (classifyDanger(a.text).dangerous) reasons.push("high:danger-text");
      // D-F3: chữ giống liên kết/lệnh luôn nâng lên cao (tiêm lệnh qua chữ gõ, dẫn người dùng tới trang/tệp lạ) — không lọt vào duyệt gộp của lô.
      if (looksLikeLink(a.text)) reasons.push("high:link");
      if (looksLikeCommand(a.text)) reasons.push("high:command");
      return reasons.length ? done("high", reasons, sensitive) : done("medium", ["medium"]);
    }
    case "key": case "hold_key": {
      const combos = a.type === "key" ? [a.keys, ...a.then] : [a.keys];
      let worst: { risk: Risk; reason: string } | null = null;
      for (const c of combos) {
        const k = keyRisk(c, f);
        if (k?.risk === "blocked") return done("blocked", [k.reason]);
        if (k && !worst) worst = k;
      }
      const reasons: string[] = [];
      if (worst) reasons.push(worst.reason);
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
