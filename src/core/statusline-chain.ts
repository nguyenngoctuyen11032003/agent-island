/**
 * "Nối" (chain) status line của Claude Code: giới hạn dùng (rate_limits) của Claude chỉ có trong JSON gửi cho status line,
 * mà settings.json chỉ có MỘT statusLine. Nếu bạn đã có status line riêng, ta KHÔNG ghi đè: ta đặt lệnh của Agent Island
 * đứng trước, kèm lệnh gốc của bạn (mã hóa base64url sau cờ --chain). hook.js nhận JSON, gửi số liệu cho island,
 * rồi chạy lệnh gốc với cùng đầu vào và in lại đúng đầu ra của nó. Gỡ ra thì khôi phục NGUYÊN lệnh gốc.
 * THUẦN: chỉ xử lý đối tượng settings, không đọc/ghi tệp.
 */

export const CHAIN_FLAG = "--chain";
/** Lệnh gốc dài hơn mức này không nối (giới hạn độ dài dòng lệnh của cmd.exe là 8191). */
export const MAX_CHAIN_COMMAND = 2000;
const MARK = "agent-island";

export interface StatusLine { type?: string; command?: string; [k: string]: unknown }

export type StatusLineState =
  /** Chưa có status line. */
  | "none"
  /** Của Agent Island, không nối. */
  | "ours"
  /** Của Agent Island, đang nối status line gốc của bạn. */
  | "chained"
  /** Status line riêng của bạn (chưa nối: không có số hạn mức). */
  | "foreign"
  /** Có statusLine nhưng không phải dạng lệnh (không nối được). */
  | "unsupported";

// btoa/atob + TextEncoder có ở cả Node ≥ 16 và trình duyệt (core/ chạy được ở renderer, không dùng Buffer).
export function encodeChain(cmd: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(cmd)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeChain(b64: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,4000}$/.test(b64)) return null;
  try {
    const std = b64.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(std + "=".repeat((4 - (std.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const s = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return s.length > 0 ? s : null;
  } catch { return null; }
}

/** Tách `<lệnh của ta> --chain <b64>` → lệnh gốc đã giải mã (nếu có). `base` là phần lệnh của ta (đã bỏ phần nối). */
export function splitStatusCommand(command: string): { base: string; chain?: string } {
  const m = /^(.*?) --chain ([A-Za-z0-9_-]+)\s*$/.exec(command);
  if (!m) return { base: command };
  const chain = decodeChain(m[2]!);
  return chain === null ? { base: command } : { base: m[1]!, chain };
}

const isCommandLine = (s: StatusLine | undefined): s is StatusLine & { command: string } =>
  !!s && typeof s === "object" && typeof s.command === "string" && s.command.trim() !== "" && (s.type === undefined || s.type === "command");

export const isOurStatusCommand = (command: unknown, mark = MARK): boolean =>
  typeof command === "string" && command.toLowerCase().includes(mark) && command.includes("--status");

export function statusLineState(sl: StatusLine | undefined | null, mark = MARK): StatusLineState {
  if (sl === undefined || sl === null) return "none";
  if (typeof sl !== "object" || Array.isArray(sl)) return "unsupported";
  if (isOurStatusCommand(sl.command, mark)) return splitStatusCommand(sl.command as string).chain !== undefined ? "chained" : "ours";
  return isCommandLine(sl) ? "foreign" : "unsupported";
}

/** Nối: status line riêng của bạn → lệnh của ta + lệnh gốc. Giữ nguyên các trường khác (padding, refreshInterval…). null = không nối được. */
export function chainStatusLine(sl: StatusLine | undefined, ourBase: string, mark = MARK): StatusLine | null {
  if (!isCommandLine(sl) || isOurStatusCommand(sl.command, mark)) return null;
  if (sl.command.length > MAX_CHAIN_COMMAND) return null;
  return { ...sl, type: "command", command: `${ourBase} ${CHAIN_FLAG} ${encodeChain(sl.command)}` };
}

/** Đặt lại phần lệnh của ta (đổi đường dẫn hook.js…) nhưng GIỮ phần nối đang có. */
export function rebaseStatusLine(sl: StatusLine, ourBase: string): StatusLine {
  const { chain } = splitStatusCommand(sl.command ?? "");
  return { ...sl, type: "command", command: chain === undefined ? ourBase : `${ourBase} ${CHAIN_FLAG} ${encodeChain(chain)}` };
}

/** Gỡ: có nối → khôi phục status line gốc (cùng các trường khác); không nối → undefined (xóa statusLine do ta đặt). */
export function unchainStatusLine(sl: StatusLine): StatusLine | undefined {
  const { chain } = splitStatusCommand(sl.command ?? "");
  return chain === undefined ? undefined : { ...sl, command: chain };
}
