import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseGitHead } from "../../core/git-head";

/**
 * Nhánh git của thư mục làm việc phiên agent (nhãn trên hàng phiên). Đọc NHẸ: chỉ mở `.git/HEAD` (hoặc tệp `.git` kiểu worktree "gitdir: …"),
 * không chạy `git`, không đồng bộ trên tiến trình chính: `peek()` trả ngay từ bộ nhớ và nạp nền, `onChange` báo khi giá trị đổi.
 */
const MAX_UP = 10;

async function headFile(dir: string): Promise<string | undefined> {
  const g = join(dir, ".git");
  let st;
  try { st = await stat(g); } catch { return undefined; }
  if (st.isDirectory()) return join(g, "HEAD");
  if (st.isFile()) {
    const m = /^gitdir:\s*(.+)$/m.exec((await readFile(g, "utf8")).slice(0, 2000));
    if (!m) return undefined;
    const p = m[1]!.trim();
    return join(isAbsolute(p) ? p : resolve(dir, p), "HEAD");
  }
  return undefined;
}

/** Nhánh của repo chứa `cwd` (đi ngược lên tối đa 10 cấp); không phải repo / lỗi → undefined. */
export async function readBranch(cwd: string): Promise<string | undefined> {
  if (!cwd || typeof cwd !== "string") return undefined;
  try {
    let dir = resolve(cwd);
    for (let i = 0; i < MAX_UP; i++) {
      const head = await headFile(dir);
      if (head) return parseGitHead((await readFile(head, "utf8")).slice(0, 300));
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch { /* không đọc được: coi như không biết */ }
  return undefined;
}

export interface BranchCache {
  /** Giá trị đã nhớ (có thể cũ); lần đầu hoặc quá hạn thì kích hoạt nạp nền. */
  peek(cwd: string): string | undefined;
  /** Chờ các lần nạp đang chạy (cho test). */
  idle(): Promise<void>;
  readonly size: number;
}

export function createBranchCache(o: { ttlMs?: number; max?: number; now?: () => number; read?: (cwd: string) => Promise<string | undefined>; onChange(): void } ): BranchCache {
  const ttl = o.ttlMs ?? 15_000, max = o.max ?? 100, now = o.now ?? Date.now, read = o.read ?? readBranch;
  const map = new Map<string, { branch: string | undefined; at: number }>();
  const inflight = new Map<string, Promise<void>>();
  const load = (cwd: string) => {
    if (inflight.has(cwd)) return;
    const p = read(cwd).then((branch) => {
      const prev = map.get(cwd);
      map.delete(cwd);
      map.set(cwd, { branch, at: now() });
      while (map.size > max) map.delete(map.keys().next().value as string);
      if (!prev || prev.branch !== branch) o.onChange();
    }, () => undefined).finally(() => inflight.delete(cwd));
    inflight.set(cwd, p);
  };
  return {
    peek(cwd) {
      if (!cwd) return undefined;
      const e = map.get(cwd);
      if (!e || now() - e.at >= ttl) load(cwd);
      return e?.branch;
    },
    async idle() { while (inflight.size) await Promise.all([...inflight.values()]); },
    get size() { return map.size; },
  };
}
