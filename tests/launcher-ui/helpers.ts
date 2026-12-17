import type { LauncherGroupId, LauncherResponse, LauncherRow, LauncherRunResult } from "../../src/core/m8-types";
import type { LncBridge, RunOpts } from "../../src/renderer/launcher/bridge";
import type { LncTimers } from "../../src/renderer/launcher/controller";

export const row = (id: string, group: LauncherGroupId, title: string, over: Partial<LauncherRow> = {}): LauncherRow => ({ id, group, title, ...over });
export const resp = (groups: Array<[LauncherGroupId, LauncherRow[]]>, over: Partial<LauncherResponse> = {}): LauncherResponse => ({
  seq: 0, mode: "search", indexing: false, groups: groups.map(([id, rows]) => ({ id, label: "", rows })), ...over,
});

/** Đồng hồ giả: hẹn giờ chỉ chạy khi test gọi `tick`. `pending()` cho biết còn bao nhiêu hẹn giờ (kiểm "không tốn CPU khi rảnh"). */
export function fakeTimers(): LncTimers & { tick(ms: number): void; pending(): number } {
  let now = 0, id = 0;
  const q = new Map<number, { at: number; fn: () => void }>();
  return {
    set(fn, ms) { const h = ++id; q.set(h, { at: now + ms, fn }); return h; },
    clear(h) { q.delete(h as number); },
    pending: () => q.size,
    tick(ms) {
      now += ms;
      for (const [h, t] of [...q]) if (t.at <= now && q.has(h)) { q.delete(h); t.fn(); }
    },
  };
}

export interface Call { q: string; seq: number; resolve(r: LauncherResponse): void; reject(e: unknown): void }
/** Bridge giả: mỗi truy vấn là một lời hứa do test tự giải (để dựng thứ tự về muộn). */
export function fakeBridge(over: { legacy?: boolean; run?: (id: string, o: RunOpts) => Promise<LauncherRunResult> } = {}): LncBridge & { calls: Call[]; runs: Array<{ id: string; opts: RunOpts }>; hides: number } {
  const calls: Call[] = [], runs: Array<{ id: string; opts: RunOpts }> = [];
  const b = {
    calls, runs, hides: 0,
    legacy: over.legacy ?? false,
    query(q: string, seq: number) { return new Promise<LauncherResponse>((resolve, reject) => { calls.push({ q, seq, resolve, reject }); }); },
    run(id: string, opts: RunOpts) { runs.push({ id, opts }); return over.run ? over.run(id, opts) : Promise.resolve({ ok: true, message: "", close: true }); },
    async hide() { b.hides++; },
  };
  return b;
}
export const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
