/**
 * Lệnh và tệp kịch bản có tác động RA NGOÀI máy hoặc lên ứng dụng khác: gửi thư/tin nhắn, đẩy mã, mở liên kết mang dữ liệu, giả phím chuột, tắt chính app.
 * Chỉ `agentGate` (agent-mode.ts) dùng, để hỏi dù ở mức toàn quyền. Tách khỏi core/danger.ts vì `git push` không phải phá hủy: phiên terminal vẫn chỉ hỏi
 * bình thường. Đây là lớp cảnh báo, không phải ranh giới bảo mật.
 */
import { MAX_ANALYZE_CHARS, WRAPPERS, head, isShellTool, quotedParts, shellCommandOf, splitSegments, stripQuoted, substitutions, tokenize, words, wordsOf } from "./danger";

/** URL công khai KHÔNG mang dữ liệu trong chính nó: không query/fragment/userinfo, không IP/localhost/mạng nội bộ, đường dẫn ngắn (chống `https://kẻ-xấu/?d=<bí mật>`). */
export function benignUrl(url: string): boolean {
  const raw = url.trim();
  if (!raw || raw.length > 300) return false;
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password || u.search || u.hash) return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.startsWith("[") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) || /^\d+$/.test(h.replace(/\./g, ""))) return false;
  const segs = u.pathname.split("/").filter(Boolean);
  return u.pathname.length <= 150 && segs.length <= 8 && segs.every((x) => x.length <= 50);
}

// ---- mở liên kết
const OPENERS = new Set(["start", "start-process", "saps", "explorer", "ii", "invoke-item", "open", "xdg-open", "wslview", "rundll32"]);
const BROWSERS = new Set(["msedge", "chrome", "firefox", "brave", "opera", "iexplore"]);
const OPEN_CALL = /::\s*start\s*\(|\bwebbrowser\b|\.(?:shellexecute|navigate2?|openexternal|run|open|openread|download(?:string|file|data)(?:taskasync|async)?)\s*\(|\burlopen\s*\(|\brequests\.(?:get|head)\s*\(/i;
/** Giao thức chỉ mở thứ có sẵn trên máy; giao thức khác mang theo nội dung (mailto:, zalo://…, tel:) là đang liên lạc với người khác. */
const LOCAL_SCHEME = /^(?:file|shell|vscode[\w-]*|cursor|ms-(?!outlook)[\w-]+|windowsdefender|spotify|steam|calculator|onenote|obsidian)$/;
const CONTACT = /\b(?:mailto|zalo|tel|callto|sms|tg|whatsapp|skype|msteams|viber|sip|ms-outlook):(?=[^\s"'\\])/i;
/** Địa chỉ ghép từ biến: $x, $(…), %USERNAME% (không nhầm với %C3%A1). */
const DYNAMIC = /[$`]|%(?![0-9a-f]{2}%)[a-z_]\w*%/i;
const LOOPBACK = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?#]|$)/i;
const webUnsafe = (u: string): boolean => DYNAMIC.test(u) || (!LOOPBACK.test(u) && !benignUrl(u.replace(/["'`),;\]}]+$/, "")));
const codeUnsafe = (s: string): boolean => CONTACT.test(s) || /https?:\/\/[^\s"'<>]{0,400}["']\s*(?:\+|-f\s)/i.test(s) || (s.match(/https?:\/\/[^\s"'<>]+/gi) ?? []).some(webUnsafe);

function linkUnsafe(token: string, browser: boolean): boolean {
  const t = token.replace(/^-\w+:/, "").replace(/^[\s"'(]+/, "");
  const m = /^([a-z][a-z0-9+.-]{1,40}):(.*)$/is.exec(t);
  if (!m || /^\d{1,5}(?:[/?#]|$)/.test(m[2]!)) return (/^www\./i.test(t) || (browser && /^[\w-]+(?:\.[\w-]+)+(?=[:/?#]|$)/.test(t))) && webUnsafe(`http://${t}`);
  const scheme = m[1]!.toLowerCase(), rest = m[2]!;
  if (scheme === "http" || scheme === "https") return webUnsafe(t);
  if (scheme === "microsoft-edge") return !!rest && linkUnsafe(rest, true);
  return !!rest.replace(/[/"')]+/g, "") && !rest.startsWith("\\") && !LOCAL_SCHEME.test(scheme);
}

// ---- tải web bằng shell: địa chỉ xét như WebFetch, kẻo đọc tệp rồi gửi nó đi trong địa chỉ chỉ cần đổi công cụ
const FETCHERS = new Set(["curl", "wget", "iwr", "irm", "invoke-webrequest", "invoke-restmethod", "start-bitstransfer"]);
/** Địa chỉ không ghi scheme mà có đường dẫn hay tham số: "evil.example/?d=1". */
const SCHEMELESS = /^(?:[\w-]+\.)+[a-z]{2,24}(?::\d{1,5})?[/?#]/i;
function fetchSends(args: string[], raw: string): boolean {
  if (codeUnsafe(raw) || args.some((a) => SCHEMELESS.test(a) && webUnsafe(`http://${a}`))) return true;
  // Địa chỉ nằm trọn trong biến: không biết nó chở gì tới đâu.
  const literal = /https?:\/\//i.test(raw) || args.some((a) => SCHEMELESS.test(a) || /^(?:localhost|127\.0\.0\.1)\b/i.test(a));
  return !literal && args.some((a) => /^[("]*\$/.test(a));
}

// ---- gửi thư, giả phím chuột
const MAIL = /\boutlook\.application\b|\bcdo\.message\b|\bsmtpclient\b|\bsmtplib\s*\.\s*smtp|\bnodemailer\s*\.\s*createtransport|\bsend-mailmessage\b/i;
const FAKE_INPUT = /\b(?:keybd_event|mouse_event|setcursorpos|appactivate|pyautogui|pydirectinput|pynput|pywinauto|robotjs)\b|\buiautomationclient\b|\bsystem\.windows\.automation\b/i;
const COM_WEB = /\binternetexplorer\.application\b|\b(?:server)?xmlhttp\b|\bwinhttp\.winhttprequest\b/i;
const WIN_SCRIPT = /\.(?:ps1|psm1|vbs|vbe|wsf|hta|bat|cmd|ahk|au3)$/i;
const SHELL_SCRIPT = /\.(?:ps1|psm1|bat|cmd|sh|bash)$/i;
/** SendKeys của Windows; `.sendKeys(` của Selenium trong mã kiểm thử thì không. */
const sendsKeys = (s: string, script: boolean): boolean => /\bsendkeys\b/i.test(s) && (script || /wscript|windows\.forms|sendkeys\s*\]|sendkeys\s*\.\s*send/i.test(s) || (/\bSendKeys\b/.test(s) && !/selenium|webdriver|findelement/i.test(s)));
const sendsInput = (s: string): boolean => /\bSendInput\b/.test(s) && /user32|dllimport|ctypes|windll|::\s*SendInput/i.test(s);
const reaches = (s: string, script: boolean): boolean => MAIL.test(s) || FAKE_INPUT.test(s) || COM_WEB.test(s) || sendsKeys(s, script) || sendsInput(s) || /\.Send\(\s*\)/.test(s)
  || (script && ((/\$[\w.]+\.send\s*\(/i.test(s) && !/networkinformation\.ping/i.test(s)) || /\.shellexecute\s*\(/i.test(s)));

/** Bỏ phần chỉ để TÌM hay GHI CHÚ (grep "SendKeys", git commit -m "…", echo không ghi ra tệp) trước khi xét mã. */
const SEARCH = /(^|[\s;|&(])(?:grep|egrep|fgrep|rg|ag|findstr|select-string|sls|git)(?:\.exe)?(?:[ \t]+(?:[^\s"';|&]|"(?:[^"\\]|\\.)*"|'[^']*')+)*/gi;
const ECHO = /(^|[\s;|&(])(?:echo|write-host|write-output)(?:[ \t]+(?:[^\s"';|&]|"(?:[^"\\]|\\.)*"|'[^']*')+)*/gi;
const codeOf = (command: string): string => { const s = command.replace(SEARCH, "$1"); return />|\b(?:out-file|set-content|add-content|tee|tee-object)\b/i.test(s) ? s : s.replace(ECHO, "$1"); };

// ---- tắt chính app, git, gh
const stopsSelf = (s: string): boolean => /agent[ *?.]+island|agent\*/i.test(s) && /\b(?:stop-process|spps|taskkill|tskill|pkill|killall|terminate)\b|\.(?:kill|closemainwindow)\s*\(/i.test(s);
const GIT_VALUE_OPTS = new Set(["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
function gitSends(args: string[]): boolean {
  let i = 0;
  while (i < args.length && args[i]!.startsWith("-")) i += GIT_VALUE_OPTS.has(args[i]!) ? 2 : 1;
  const sub = args[i], rest = args.slice(i + 1);
  return (sub === "push" && !rest.includes("--dry-run") && !rest.includes("-n")) || sub === "send-email" || ((sub === "lfs" || sub === "subtree") && rest[0] === "push");
}
const HUB_GROUPS = new Set(["pr", "mr", "issue", "release", "gist", "repo", "workflow", "run", "secret", "variable", "label", "project", "cache", "ssh-key", "gpg-key", "codespace"]);
const HUB_READS = new Set(["list", "ls", "view", "status", "diff", "checks", "checkout", "co", "clone", "download", "watch", "verify", "verify-asset", "set-default", "field-list", "item-list"]);
/** gh/glab: việc không phải chỉ đọc đều hiện ra cho người khác thấy. */
function hubSends(args: string[], raw: string): boolean {
  if (args.includes("--help")) return false;
  const pos: string[] = [];
  for (let i = 0; i < args.length && pos.length < 2; i++) { if (args[i] === "-r" || args[i] === "--repo") i++; else if (!args[i]!.startsWith("-")) pos.push(args[i]!); }
  const [group, verb] = pos;
  if (group === "api") {
    if (verb === "graphql") return /\bmutation\b/i.test(raw) || args.includes("--input");
    const method = /\s(?:-X\s*|--method[\s=]+)["']?([a-z]+)/i.exec(raw)?.[1]?.toLowerCase();
    return method ? method !== "get" : args.some((a) => /^(?:-f|--field|--raw-field|--input)(?:=|$)/.test(a));
  }
  return !!group && HUB_GROUPS.has(group) && !!verb && !HUB_READS.has(verb);
}

// ---- duyệt lệnh
const MAX_DEPTH = 4;
/** Một lệnh đơn. `whole`: cả câu lệnh, để tìm địa chỉ đứng sau biến (`$u = "…"; start $u`). */
function pieceSends(raw: string, whole: string, depth: number): boolean {
  const { cmd, args, at } = head(words(stripQuoted(raw)));
  if (!cmd) return false;
  if (cmd === "git") return gitSends(args);
  if (cmd === "gh" || cmd === "glab") return hubSends(args, raw);
  if (FETCHERS.has(cmd)) return fetchSends(wordsOf(tokenize(raw)).slice(at + 1).map((t) => t.v), raw);
  const browser = BROWSERS.has(cmd), opener = browser || OPENERS.has(cmd);
  if (!opener && !WRAPPERS.has(cmd)) return false;
  const argv = wordsOf(tokenize(raw)).slice(at + 1).map((t) => t.v);
  if (opener) {
    const inBrowser = browser || argv.some((a) => BROWSERS.has(a.toLowerCase().replace(/\.exe$/, "")));
    if (argv.some((a) => linkUnsafe(a, inBrowser)) || (argv.some((a) => /^[("]*\$/.test(a)) && codeUnsafe(whole)) || codeUnsafe(raw)) return true;
  }
  if (!WRAPPERS.has(cmd) && cmd !== "start") return false;
  // Lệnh nằm trong lệnh: bash -c "…", cmd /c "start "" …", Start-Process git -ArgumentList 'push'.
  const from = argv.findIndex((a) => a.trim() !== "" && !/^(?:-|\/{1,2}[a-z]$)/i.test(a));
  const inner = from < 0 ? "" : argv.slice(from).join(" ").replace(/["'`]/g, " ").replace(/\s-argumentlist\s/i, " ").replace(/,/g, " ");
  return quotedParts(raw).some((q) => sends(q, whole, depth + 1)) || sends(inner, whole, depth + 1);
}
function sends(command: string, whole: string, depth: number): boolean {
  if (!command.trim() || depth > MAX_DEPTH) return false;
  if (substitutions(command).some((s) => sends(s, whole, depth + 1))) return true;
  return splitSegments(command).some(({ text }) => {
    const [, ...blocks] = text.split(/[{(]|\b(?:then|do|else)\s/); // if ($?) { git push }
    return pieceSends(text, whole, depth) || blocks.some((b) => pieceSends(b, whole, depth));
  });
}
const commandReaches = (command: string): boolean => {
  const code = codeOf(command);
  return stopsSelf(command) || reaches(code, true) || (OPEN_CALL.test(code) && codeUnsafe(code)) || sends(command, command, 0);
};

/** Chữ MỚI mà công cụ ghi tệp sẽ đặt vào tệp. */
function newText(input: Record<string, unknown>): string {
  const edits = Array.isArray(input.edits) ? input.edits.map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>).new_string : "")) : [];
  return [input.content, input.new_string, input.new_source, ...edits].filter((x): x is string => typeof x === "string").join("\n");
}

/** Lời gọi công cụ có tác động ra ngoài không. Tệp kịch bản xét ngay lúc GHI: tới lúc chạy (`powershell -File send.ps1`) thì không còn thấy nội dung. */
export function reachesOut(tool: string, input: Record<string, unknown>): boolean {
  if (isShellTool(tool)) { const c = shellCommandOf(input); return c.length > MAX_ANALYZE_CHARS || commandReaches(c); }
  const text = newText(input);
  if (!text) return false;
  const path = [input.file_path, input.notebook_path].find((x): x is string => typeof x === "string") ?? "";
  return /\.(?:ahk|au3)$/i.test(path) || reaches(text, WIN_SCRIPT.test(path)) || (SHELL_SCRIPT.test(path) && (text.length > MAX_ANALYZE_CHARS || commandReaches(text)));
}
