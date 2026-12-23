import { IDE_EXES, TERMINAL_EXES } from "./window-pick";

/**
 * Nhớ cửa sổ mà người dùng ĐANG GÕ lúc gửi lệnh cho một phiên: đó gần như chắc chắn là cửa sổ của phiên. Chỉ trong RAM.
 * Đếm số lần thấy thay vì lấy lần cuối: một lệnh tự chạy (lịch, việc nền xong) có thể tới khi người dùng đang ở cửa sổ khác.
 */
export interface SeenWindow { hwnd: number; pid: number }
interface Row extends SeenWindow { n: number; at: number }

const APP_EXES = new Set(["claude.exe", "codex.exe", "chatgpt.exe"]);
const MAX_PER_SESSION = 6;

export class WindowMemory {
  private rows = new Map<string, Row[]>();
  private tick = 0;
  constructor(private max = 200) {}

  observe(sessionId: string, fg: { hwnd: number; pid: number; exe: string } | null | undefined): void {
    if (!fg || !sessionId || !(fg.hwnd > 0) || !(fg.pid > 0)) return;
    const exe = fg.exe.toLowerCase().replace(/(?:\.exe)?$/, ".exe");
    if (!TERMINAL_EXES.has(exe) && !IDE_EXES.has(exe) && !APP_EXES.has(exe)) return;
    const list = this.rows.get(sessionId) ?? [];
    const hit = list.find((r) => r.hwnd === fg.hwnd && r.pid === fg.pid);
    if (hit) { hit.n++; hit.at = ++this.tick; } else list.push({ hwnd: fg.hwnd, pid: fg.pid, n: 1, at: ++this.tick });
    list.sort((a, b) => b.n - a.n || b.at - a.at);
    this.rows.delete(sessionId);
    this.rows.set(sessionId, list.slice(0, MAX_PER_SESSION));
    if (this.rows.size > this.max) this.rows.delete(this.rows.keys().next().value as string);
  }
  /** Cửa sổ của phiên, chắc nhất trước. */
  of(sessionId: string): SeenWindow[] { return (this.rows.get(sessionId) ?? []).map(({ hwnd, pid }) => ({ hwnd, pid })); }
}
