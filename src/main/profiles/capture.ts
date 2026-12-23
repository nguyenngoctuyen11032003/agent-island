import { execFile } from "node:child_process";
import { DEFAULT_PROFILE_SETTINGS, type ScreenShare } from "../../core/profile-types";

/**
 * Phát hiện "đang chụp/chia sẻ màn hình" qua ConsentStore của Windows 11 (chỉ ĐỌC registry, giống cách module Calls đọc mic/camera):
 *   HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\graphicsCaptureProgrammatic
 *   HKCU\...\ConsentStore\graphicsCaptureWithoutBorder
 * mỗi khóa con là một app (gói UWP "Tên_PublisherId" hoặc "NonPackaged\C:#đường#dẫn#app.exe"), có LastUsedTimeStart/Stop (FILETIME, REG_QWORD).
 * App đang chụp khi Start > Stop hoặc Stop = 0.
 * KHÔNG hứa chính xác: Windows chỉ ghi dấu vết cho app dùng Windows.Graphics.Capture đi qua cơ chế consent, không phải mọi cách chia sẻ
 * (vd DXGI Desktop Duplication, GDI BitBlt hay trình duyệt chia sẻ không để lại dấu). Nên kết quả là "yes" (app họp đang chụp),
 * "maybe" (app khác đang chụp) hoặc "no" (không thấy dấu vết, KHÔNG có nghĩa chắc chắn không chia sẻ). Người dùng luôn có nút che thủ công.
 */

const BASE = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore";
export const CAPTURE_KEYS = [`${BASE}\\graphicsCaptureProgrammatic`, `${BASE}\\graphicsCaptureWithoutBorder`] as const;
const EPOCH_DIFF_MS = 11644473600000n; // FILETIME (100 ns từ 1601) → Unix ms

export interface CaptureEntry {
  /** Tên đã chuẩn hóa (chữ thường; gói UWP: bỏ hậu tố "_PublisherId"; NonPackaged: tên exe bỏ ".exe"). */
  app: string;
  /** Thời điểm bắt đầu chụp (epoch ms). */
  since: number;
  /** Khóa con gốc (đã bỏ phần đường dẫn registry), để chẩn đoán. */
  raw: string;
}
export interface CaptureResult { screenShare: ScreenShare; apps: string[] }

/** Tên gói UWP quen thuộc → tên gần với tên tiến trình mà bộ nhận diện dùng ở nơi khác. */
const ALIASES: Record<string, string> = { microsoftteams: "ms-teams", "microsoft.screensketch": "snippingtool" };

/** Khóa con (cuối đường dẫn registry) → tên app chuẩn hóa. */
export function appNameFromKey(leaf: string): string {
  if (leaf.includes("#") || /\.exe$/i.test(leaf)) {
    const base = leaf.replace(/#/g, "\\").split("\\").pop() ?? leaf;
    return base.replace(/\.exe$/i, "").toLowerCase();
  }
  const i = leaf.lastIndexOf("_");
  const pkg = (i > 0 ? leaf.slice(0, i) : leaf).toLowerCase();
  return ALIASES[pkg] ?? pkg;
}

const filetimeToMs = (v: bigint): number => Number(v / 10000n - EPOCH_DIFF_MS);

export interface ParseCaptureOptions {
  now?: number;
  /** Bỏ app có Start quá cũ (khóa kẹt do tiến trình chết đột ngột). Mặc định 12 giờ; 0 = không giới hạn. */
  maxActiveAgeMs?: number;
}

/** Đầu ra `reg query <khóa> /s` → các app đang chụp. */
export function parseCaptureConsent(out: string, o: ParseCaptureOptions = {}): CaptureEntry[] {
  const now = o.now ?? Date.now();
  const maxAge = o.maxActiveAgeMs ?? 12 * 3600_000;
  const res: CaptureEntry[] = [];
  let key = "";
  let start = 0n, stop = 0n;
  const flush = () => {
    if (key && start > 0n && (stop === 0n || start > stop)) {
      const leaf = key.split("\\").pop() ?? "";
      const since = filetimeToMs(start);
      if (leaf && leaf !== "NonPackaged" && (maxAge === 0 || now - since <= maxAge)) res.push({ app: appNameFromKey(leaf), since, raw: leaf });
    }
    start = 0n; stop = 0n;
  };
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^HKEY_/i.test(line)) { flush(); key = line; continue; }
    const m = /^\s+LastUsedTime(Start|Stop)\s+REG_QWORD\s+0x([0-9a-f]+)/i.exec(line);
    if (m) { const v = BigInt("0x" + m[2]!); if (m[1] === "Start") start = v; else stop = v; }
  }
  flush();
  return res;
}

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** App có phải app họp/chia sẻ không: token ≥ 4 ký tự khớp nếu là chuỗi con, ngắn hơn thì phải bằng nhau. */
export function isMeetingApp(app: string, meetingApps: readonly string[]): boolean {
  const n = alnum(app);
  if (!n) return false;
  return meetingApps.some((t) => { const k = alnum(t); return k.length >= 4 ? n.includes(k) : k.length > 0 && n === k; });
}

export interface CaptureDeps {
  /** Đầu ra thô `reg query KEY /s`; mặc định gọi reg.exe. Lỗi hoặc khóa không có → chuỗi rỗng. */
  query?: (key: string) => Promise<string>;
  meetingApps?: readonly string[];
  /** Tên app bỏ qua (chính Agent Island…); so khớp như isMeetingApp. */
  ignore?: readonly string[];
  now?: () => number;
  maxActiveAgeMs?: number;
}

/** Khóa không có → chuỗi rỗng (không ai dùng). Quá giờ (máy đang nghẽn) hoặc không chạy được reg.exe → ném: "không biết", bên gọi giữ kết quả cũ. */
export const realRegQuery = (key: string): Promise<string> => new Promise((res, rej) => {
  execFile("reg.exe", ["query", key, "/s"], { timeout: 4000, windowsHide: true, maxBuffer: 2 << 20 }, (e, out) => (e && (e.killed || typeof e.code === "string") ? rej(e) : res(out ?? "")));
});

export function classifyCapture(entries: readonly CaptureEntry[], meetingApps: readonly string[], ignore: readonly string[] = ["agentisland"]): CaptureResult {
  const apps: string[] = [];
  for (const e of entries) {
    if (isMeetingApp(e.app, ignore)) continue;
    if (!apps.includes(e.app)) apps.push(e.app);
  }
  if (apps.length === 0) return { screenShare: "no", apps };
  return { screenShare: apps.some((a) => isMeetingApp(a, meetingApps)) ? "yes" : "maybe", apps };
}

/** Một lần đọc: hai khóa song song; mọi lỗi → "no". */
export async function readCapture(d: CaptureDeps = {}): Promise<CaptureResult> {
  const query = d.query ?? realRegQuery;
  const now = (d.now ?? Date.now)();
  try {
    const outs = await Promise.all(CAPTURE_KEYS.map((k) => query(k).catch(() => "")));
    const entries = outs.flatMap((o) => parseCaptureConsent(o, { now, maxActiveAgeMs: d.maxActiveAgeMs }));
    return classifyCapture(entries, d.meetingApps ?? DEFAULT_PROFILE_SETTINGS.meetingApps, d.ignore);
  } catch { return { screenShare: "no", apps: [] }; }
}
