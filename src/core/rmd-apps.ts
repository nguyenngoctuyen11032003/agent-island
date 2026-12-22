/**
 * Lời nhắc M8: bảng bí danh ứng dụng → tên tiến trình, và so khớp tên tiến trình đang chạy. Thuần.
 * CHỈ dùng tên tiến trình. Không có bất kỳ khái niệm vị trí nào ở đây (Prompt 12.2: nhắc theo ngữ cảnh = ứng dụng).
 */

export interface AppAlias {
  /** Tên tiến trình chính (chữ thường, có .exe); lưu vào Reminder.app. */
  exe: string;
  /** Tên hiển thị. */
  label: string;
  /** Tiến trình khác cùng ứng dụng (khớp bất kỳ tên nào cũng tính là đã mở). */
  also: string[];
  /** Bí danh người dùng hay gõ (đã bỏ dấu, chữ thường). */
  names: string[];
}

export const APP_ALIASES: readonly AppAlias[] = [
  { exe: "code.exe", label: "VS Code", also: [], names: ["vs code", "vscode", "visual studio code", "code", "vs-code"] },
  { exe: "chrome.exe", label: "Chrome", also: [], names: ["chrome", "google chrome", "trinh duyet chrome"] },
  { exe: "msedge.exe", label: "Edge", also: [], names: ["edge", "microsoft edge", "ms edge"] },
  { exe: "firefox.exe", label: "Firefox", also: [], names: ["firefox", "mozilla firefox"] },
  { exe: "brave.exe", label: "Brave", also: [], names: ["brave"] },
  { exe: "excel.exe", label: "Excel", also: [], names: ["excel", "microsoft excel", "ms excel"] },
  { exe: "winword.exe", label: "Word", also: [], names: ["word", "microsoft word", "ms word"] },
  { exe: "powerpnt.exe", label: "PowerPoint", also: [], names: ["powerpoint", "power point", "ppt", "microsoft powerpoint"] },
  { exe: "outlook.exe", label: "Outlook", also: ["olk.exe"], names: ["outlook", "microsoft outlook"] },
  { exe: "ms-teams.exe", label: "Teams", also: ["teams.exe", "msteams.exe"], names: ["teams", "microsoft teams", "ms teams"] },
  { exe: "zoom.exe", label: "Zoom", also: [], names: ["zoom"] },
  { exe: "slack.exe", label: "Slack", also: [], names: ["slack"] },
  { exe: "discord.exe", label: "Discord", also: [], names: ["discord"] },
  { exe: "photoshop.exe", label: "Photoshop", also: [], names: ["photoshop", "adobe photoshop"] },
  { exe: "adobe premiere pro.exe", label: "Premiere", also: [], names: ["premiere", "premiere pro", "adobe premiere", "adobe premiere pro"] },
  { exe: "notion.exe", label: "Notion", also: [], names: ["notion"] },
  { exe: "spotify.exe", label: "Spotify", also: [], names: ["spotify"] },
  { exe: "windowsterminal.exe", label: "Terminal", also: [], names: ["terminal", "windows terminal"] },
  { exe: "powershell.exe", label: "PowerShell", also: ["pwsh.exe"], names: ["powershell", "pwsh"] },
  { exe: "cmd.exe", label: "Command Prompt", also: [], names: ["cmd", "command prompt"] },
  { exe: "notepad.exe", label: "Notepad", also: [], names: ["notepad", "sổ tay"] },
  { exe: "notepad++.exe", label: "Notepad++", also: [], names: ["notepad++", "notepad plus plus", "notepadpp"] },
  { exe: "explorer.exe", label: "File Explorer", also: [], names: ["explorer", "file explorer"] },
  { exe: "obs64.exe", label: "OBS", also: ["obs32.exe"], names: ["obs", "obs studio"] },
  { exe: "figma.exe", label: "Figma", also: [], names: ["figma"] },
  { exe: "postman.exe", label: "Postman", also: [], names: ["postman"] },
  { exe: "steam.exe", label: "Steam", also: [], names: ["steam"] },
  { exe: "telegram.exe", label: "Telegram", also: [], names: ["telegram"] },
  { exe: "zalo.exe", label: "Zalo", also: [], names: ["zalo"] },
  { exe: "onenote.exe", label: "OneNote", also: ["onenoteim.exe"], names: ["onenote", "one note"] },
  { exe: "acrobat.exe", label: "Acrobat", also: ["acrord32.exe"], names: ["acrobat", "adobe acrobat", "pdf reader"] },
  { exe: "claude.exe", label: "Claude", also: [], names: ["claude", "claude desktop"] },
];

/** Bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng. */
export function foldText(s: string): string {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();
}

const EXE_TOKEN = /^[a-z0-9][a-z0-9 _.+()\-]{0,62}\.exe$/;

/** Tên tiến trình chuẩn để so khớp: chữ thường, bỏ đường dẫn, luôn có ".exe". Rỗng nếu không hợp lệ. */
export function normExe(s: string): string {
  let t = String(s ?? "").trim().toLowerCase();
  const slash = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
  if (slash >= 0) t = t.slice(slash + 1);
  t = t.trim();
  if (!t) return "";
  if (!t.endsWith(".exe")) t += ".exe";
  return EXE_TOKEN.test(t) ? t : "";
}

export function isValidExe(s: unknown): s is string {
  return typeof s === "string" && normExe(s) !== "";
}

export type AppResolve =
  | { kind: "alias"; app: AppAlias }
  | { kind: "exe"; exe: string }
  /** Một từ lạ, đoán là tiến trình `<từ>.exe` (độ tin cậy thấp). */
  | { kind: "guess"; exe: string }
  | { kind: "unknown" };

/** Phân giải cụm người dùng gõ ("VS Code", "chrome", "notepad.exe", "Premiere Pro"). */
export function resolveApp(phrase: string): AppResolve {
  const f = foldText(phrase).replace(/^(ung dung|app|phan mem|chuong trinh|the|my|trinh duyet)\s+/, "").replace(/\s+(app|ung dung|nhe|nha|ha|thi|roi|di|len|ra)$/, "").trim();
  if (!f) return { kind: "unknown" };
  for (const a of APP_ALIASES) if (a.names.some((n) => foldText(n) === f)) return { kind: "alias", app: a };
  if (/\.exe$/.test(f)) { const e = normExe(f.replace(/\s+/g, " ")); return e ? { kind: "exe", exe: e } : { kind: "unknown" }; }
  if (/^[a-z0-9][a-z0-9_+\-]{1,40}$/.test(f)) return { kind: "guess", exe: `${f}.exe` };
  return { kind: "unknown" };
}

/** Mọi tên tiến trình tính là "ứng dụng này đã mở" cho giá trị Reminder.app. */
export function exeGroup(app: string): string[] {
  const n = normExe(app);
  if (!n) return [];
  for (const a of APP_ALIASES) if (a.exe === n || a.also.includes(n)) return [a.exe, ...a.also];
  return [n];
}

/** Tập tên tiến trình (đã chuẩn hóa) từ danh sách thô. Bỏ phần tử không phải chuỗi. */
export function runningSet(names: readonly unknown[]): Set<string> {
  const set = new Set<string>();
  for (const n of names) {
    if (typeof n !== "string") continue;
    const e = normExe(n);
    if (e) set.add(e);
  }
  return set;
}

export function isRunning(app: string, running: ReadonlySet<string>): boolean {
  return exeGroup(app).some((e) => running.has(e));
}

export function appLabel(app: string): string {
  const n = normExe(app);
  for (const a of APP_ALIASES) if (a.exe === n || a.also.includes(n)) return a.label;
  return n || app;
}
