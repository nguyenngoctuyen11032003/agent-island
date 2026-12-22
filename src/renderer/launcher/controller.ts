// Bộ điều khiển Launcher: kho trạng thái thuần (không React). Hook useLauncher chỉ bọc kho này bằng useSyncExternalStore.
//  - Mỗi lúc chỉ MỘT truy vấn bay; gõ nhanh thì giữ câu mới nhất và gửi khi truy vấn đang bay về (không dội IPC mỗi phím).
//  - Bỏ trả lời cũ theo seq (và theo "đời" sau reset).
//  - Không có timer chạy khi rảnh: chỉ có hẹn giờ "chậm" (khung xương) khi đang chờ và hẹn thử lại khi chỉ mục còn đang dựng.
import { LAUNCHER_QUERY_MAX_CHARS, type LauncherResponse } from "../../core/m8-types";
import type { LncBridge } from "./bridge";
import { canAlt, flatten, jumpGroup, normalizeResponse, reuseResponse, wrapIndex, type Flat } from "./model";

export interface LncState {
  q: string;
  res: LauncherResponse | null;
  /** Câu gõ đã sinh ra `res` (null nếu chưa có trả lời). */
  resQ: string | null;
  flat: Flat;
  sel: number;
  error: string | null;
  /** Chờ quá lâu: hiện khung xương. */
  slow: boolean;
  /** Thông báo sau khi chạy (lỗi hoặc kết quả ngắn). */
  msg: string;
  msgOk: boolean;
  running: boolean;
}

export interface LncTimers { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
export interface LncControllerOpts {
  bridge: LncBridge;
  timers?: LncTimers;
  slowMs?: number;
  /** Chỉ mục còn đang dựng: hỏi lại sau chừng này ms để kết quả tệp hiện ra khi xong. */
  retryIndexingMs?: number;
  runFailText?: string;
}
const REAL_TIMERS: LncTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export interface LncController {
  getState(): LncState;
  subscribe(fn: () => void): () => void;
  /** Gửi truy vấn đầu tiên (ô rỗng) khi cửa sổ mở. */
  start(): void;
  /** Cửa sổ vừa được mở lại: xóa mọi thứ, hỏi lại ô rỗng, bỏ trả lời đang bay. */
  reset(): void;
  /** `composing`: đang soạn bằng bộ gõ (IME) thì chỉ cập nhật ô nhập, KHÔNG truy vấn; chốt bằng `commit()` khi compositionend. */
  setQuery(q: string, composing?: boolean): void;
  /** Chốt chữ vừa soạn xong (compositionend): truy vấn theo câu hiện tại. */
  commit(): void;
  select(i: number): void;
  move(delta: 1 | -1): void;
  edge(to: "first" | "last"): void;
  group(dir: 1 | -1): void;
  /** Chạy dòng đang chọn (hoặc dòng `index`). `confirm` chỉ dùng cho bản nháp. */
  run(opts?: { index?: number; alt?: boolean; confirm?: boolean }): Promise<void>;
  /** Bản nháp: chạy qua id của dòng nhóm "draft" (hoặc dòng đầu, hoặc "draft") với confirm = true. */
  confirmDraft(): Promise<void>;
  retry(): void;
  hide(): Promise<void>;
  dispose(): void;
}

export const INITIAL_STATE: LncState = { q: "", res: null, resQ: null, flat: { rows: [], starts: [] }, sel: 0, error: null, slow: false, msg: "", msgOk: true, running: false };

export function createLauncherController(o: LncControllerOpts): LncController {
  const { bridge } = o;
  const timers = o.timers ?? REAL_TIMERS;
  const slowMs = o.slowMs ?? 180, retryMs = o.retryIndexingMs ?? 1500;
  let state: LncState = INITIAL_STATE;
  const subs = new Set<() => void>();
  let seqCounter = 0, lastApplied = -1, epoch = 0;
  /** seq của truy vấn đang bay (0 = không có). Reset đổi "đời" nên trả lời cũ về muộn không đụng được vào truy vấn mới. */
  let inflightSeq = 0, pending: string | null = null, disposed = false;
  /** Enter bấm khi kết quả của câu đang gõ chưa về: chạy ngay khi về (không chạy nhầm dòng của câu cũ). */
  let pendingRun: { alt: boolean } | null = null;
  let slowTimer: unknown, retryTimer: unknown;

  const set = (patch: Partial<LncState>): void => { state = { ...state, ...patch }; for (const f of [...subs]) f(); };
  const clearSlow = (): void => { if (slowTimer !== undefined) { timers.clear(slowTimer); slowTimer = undefined; } };
  const clearRetry = (): void => { if (retryTimer !== undefined) { timers.clear(retryTimer); retryTimer = undefined; } };

  function pump(): void {
    if (disposed || inflightSeq !== 0 || pending === null) return;
    const q = pending; pending = null;
    const mySeq = ++seqCounter, myEpoch = epoch;
    inflightSeq = mySeq;
    clearSlow();
    slowTimer = timers.set(() => { slowTimer = undefined; if (inflightSeq === mySeq && myEpoch === epoch && !state.slow) set({ slow: true }); }, slowMs);
    bridge.query(q, mySeq).then(
      (raw) => finish(q, mySeq, myEpoch, normalizeResponse(raw, mySeq), null),
      (e: unknown) => finish(q, mySeq, myEpoch, null, String((e as Error)?.message ?? e)),
    );
  }

  function finish(q: string, mySeq: number, myEpoch: number, res: LauncherResponse | null, error: string | null): void {
    if (disposed || myEpoch !== epoch) return; // đời cũ (đã reset) hoặc đã đóng: bỏ
    if (inflightSeq === mySeq) inflightSeq = 0;
    clearSlow();
    if (res === null || res.seq >= lastApplied) {
      if (res) lastApplied = res.seq;
      apply(q, res, error);
    }
    pump();
  }

  function apply(q: string, res: LauncherResponse | null, error: string | null): void {
    clearRetry();
    if (!res) { set({ error: error ?? "error", slow: false, resQ: q }); return; }
    const merged = reuseResponse(state.res, res);
    const flat = merged === state.res ? state.flat : flatten(merged.groups);
    // Cùng câu gõ (hỏi lại vì chỉ mục) thì giữ dòng đang chọn theo id; câu mới thì về dòng đầu.
    let sel = 0;
    if (state.resQ === q && state.res) { const id = state.flat.rows[state.sel]?.id; const k = id ? flat.rows.findIndex((r) => r.id === id) : -1; sel = k >= 0 ? k : Math.min(state.sel, Math.max(0, flat.rows.length - 1)); }
    set({ res: merged, resQ: q, flat, sel, error: null, slow: false });
    if (pendingRun && state.q === q) { const p = pendingRun; pendingRun = null; void c.run({ alt: p.alt }); return; }
    if (merged.indexing && q.trim()) {
      retryTimer = timers.set(() => { retryTimer = undefined; if (!disposed && state.q === q && inflightSeq === 0) { pending = q; pump(); } }, retryMs);
    }
  }

  /** Chạy một dòng; xong thì hiện thông báo và đóng nếu main yêu cầu. */
  async function exec(id: string, alt: boolean, confirm: boolean): Promise<void> {
    set({ running: true, msg: "" });
    const myEpoch = epoch;
    try {
      const r = await bridge.run(id, { alt, confirm });
      if (disposed || myEpoch !== epoch) return;
      set({ running: false, msg: r.message, msgOk: r.ok });
      if (r.close) await c.hide();
    } catch (e) {
      if (disposed || myEpoch !== epoch) return;
      set({ running: false, msg: String((e as Error)?.message ?? e) || o.runFailText || "", msgOk: false });
    }
  }

  const ask = (q: string): void => { clearRetry(); pending = q; pump(); };

  const c: LncController = {
    getState: () => state,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    start() { disposed = false; ask(state.q); },
    reset() {
      epoch++; pending = null; pendingRun = null; inflightSeq = 0; lastApplied = -1; clearSlow(); clearRetry();
      state = { ...INITIAL_STATE }; for (const f of [...subs]) f();
      ask("");
    },
    setQuery(q, composing = false) {
      const text = q.slice(0, LAUNCHER_QUERY_MAX_CHARS);
      if (text === state.q) return;
      pendingRun = null;
      set({ q: text, msg: "", error: null });
      if (!composing) ask(text);
    },
    commit() { if (!disposed) ask(state.q); },
    select(i) { if (i !== state.sel && i >= 0 && i < state.flat.rows.length) set({ sel: i }); },
    move(delta) { const n = state.flat.rows.length; if (n) set({ sel: wrapIndex(state.sel, delta, n) }); },
    edge(to) { const n = state.flat.rows.length; if (n) set({ sel: to === "first" ? 0 : n - 1 }); },
    group(dir) { const k = jumpGroup(state.flat.starts, state.sel, dir); if (k !== state.sel) set({ sel: k }); },
    async run(opts = {}) {
      if (state.running) return;
      const index = opts.index ?? state.sel;
      const row = state.flat.rows[index];
      const alt = !!opts.alt, confirm = !!opts.confirm;
      const settled = state.resQ === state.q;
      if (!row) {
        // Chưa có dòng nào vì câu vừa gõ chưa về: nhớ Enter, chạy khi về.
        if (!settled && !confirm && state.q.trim() && opts.index === undefined) pendingRun = { alt };
        return;
      }
      // Bấm chuột vào dòng của câu cũ khi câu mới chưa về: bỏ qua.
      if (!settled && opts.index !== undefined) return;
      if (alt && !canAlt(row, bridge.legacy)) return;
      // Dòng của nhóm "draft" chỉ chạy được kèm xác nhận, và chỉ khi bản nháp đang hiện đúng là của câu đang gõ.
      if (row.group === "draft" && !confirm) return;
      if (confirm && !settled) return;
      if (!settled) { pendingRun = { alt }; return; }
      await exec(row.id, alt, confirm);
    },
    async confirmDraft() {
      if (!state.res?.draft || state.resQ !== state.q || state.running) return;
      const row = state.flat.rows.find((r) => r.group === "draft") ?? state.flat.rows[0];
      // Backend không gửi dòng nào kèm bản nháp: chạy theo id quy ước "draft".
      await exec(row?.id ?? "draft", false, true);
    },
    retry() { set({ error: null }); ask(state.q); },
    async hide() { try { await bridge.hide(); } catch { /* cửa sổ đang đóng: bỏ qua */ } },
    dispose() { disposed = true; epoch++; clearSlow(); clearRetry(); subs.clear(); },
  };
  return c;
}
