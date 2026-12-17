import type { AgentId } from "../core/agent-types";
import type { AgentEvent } from "../core/types";

/**
 * Theo dõi agent ở mức "process" (công cụ KHÔNG có hook chính thức): chỉ biết tiến trình có đang chạy hay không.
 * THUẦN: nhận danh sách tiến trình đã cho (người tích hợp lấy bằng `tasklist /FO CSV /NH` qua `run` cố định) và trả sự kiện;
 * không gọi tasklist, không đọc màn hình, không bắt phím. Không biết agent đang chạy lệnh nào hay chờ bạn duyệt.
 * "Xong" = tiến trình kết thúc (thoát chương trình), KHÔNG phải xong một lượt hỏi đáp.
 */

export interface ProcInfo { pid: number; name: string }
export interface WatchedProc extends ProcInfo { id: AgentId }
export interface ProcessRule { id: AgentId; /** Tên tiến trình (không phân biệt hoa thường). */ names: readonly string[] }

/** Đọc đầu ra `tasklist /FO CSV /NH`: mỗi dòng `"Tên.exe","PID",…`. Dòng hỏng bị bỏ. */
export function parseTasklistCsv(text: string): ProcInfo[] {
  const out: ProcInfo[] = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = /^"([^"]{1,260})","(\d{1,10})"/.exec(line.trim());
    if (m) out.push({ name: m[1]!, pid: Number(m[2]) });
  }
  return out;
}

/** Lọc tiến trình khớp tên theo luật; mỗi (agent, pid) một lần. */
export function matchAgentProcesses(list: readonly ProcInfo[], rules: readonly ProcessRule[]): WatchedProc[] {
  const out: WatchedProc[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    const lower = p.name.toLowerCase();
    for (const r of rules) {
      if (!r.names.some((n) => n.toLowerCase() === lower)) continue;
      const key = `${r.id}:${p.pid}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: r.id, pid: p.pid, name: p.name });
    }
  }
  return out;
}

export interface ProcessChange { kind: "started" | "ended"; proc: WatchedProc }

/** So hai ảnh chụp: `prev` null = lần đầu (mọi tiến trình đang chạy tính là "started"). */
export function diffProcesses(prev: readonly WatchedProc[] | null, next: readonly WatchedProc[]): ProcessChange[] {
  const key = (p: WatchedProc) => `${p.id}:${p.pid}`;
  const was = new Map((prev ?? []).map((p) => [key(p), p]));
  const now = new Map(next.map((p) => [key(p), p]));
  const out: ProcessChange[] = [];
  for (const [k, p] of now) if (!was.has(k)) out.push({ kind: "started", proc: p });
  for (const [k, p] of was) if (!now.has(k)) out.push({ kind: "ended", proc: p });
  return out;
}

export const processSessionId = (p: WatchedProc): string => `proc-${p.id}-${p.pid}`;

/**
 * Sự kiện cho reducer. started → session_start (trạng thái rảnh: không biết đang làm gì);
 * ended → turn_stop (báo "xong") rồi session_end. Không gắn cwd (không đọc được từ danh sách tiến trình).
 */
export function processEvents(changes: readonly ProcessChange[], now: number): AgentEvent[] {
  const out: AgentEvent[] = [];
  for (const c of changes) {
    const base = { sessionId: processSessionId(c.proc), agent: c.proc.id, source: "cli" as const, pid: c.proc.pid, ts: now };
    if (c.kind === "started") out.push({ ...base, type: "session_start", message: "Chỉ theo dõi tiến trình" });
    else {
      out.push({ ...base, type: "turn_stop", message: "Tiến trình đã kết thúc" });
      out.push({ ...base, ts: now + 1, type: "session_end" });
    }
  }
  return out;
}
