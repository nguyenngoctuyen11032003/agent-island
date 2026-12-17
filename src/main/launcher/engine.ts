/**
 * Engine của Launcher M8: câu gõ → LauncherResponse (≤ 8 dòng), và chạy một dòng theo id.
 * KHÔNG import electron: mọi thao tác hệ thống đi qua LauncherDeps (xem types.ts). Test bằng deps giả.
 *
 * - Mỗi nguồn có hạn chót (mặc định 300 ms) và được bọc try/catch: nguồn lỗi/chậm bị bỏ qua êm, không làm hỏng cả câu trả lời.
 * - Hành động (đường dẫn, id lệnh, URL) nằm ở main; renderer chỉ biết id dòng của lần trả lời gần nhất.
 * - Dòng needsConfirm (thư nháp, sự kiện) chỉ chạy khi confirm === true; không có xác nhận thì không gọi hàm thi hành nào.
 */
import { frecencyBoost } from "../../core/lnc-frecency";
import { pickRows, toGroups } from "../../core/lnc-merge";
import { parseQuery } from "../../core/lnc-parse";
import { LAUNCHER_QUERY_MAX_CHARS, type LauncherDraft, type LauncherGroupId, type LauncherMode, type LauncherResponse, type LauncherRunResult } from "../../core/m8-types";
import { defaultProviders } from "./providers";
import type { LauncherDeps, LauncherHit, LauncherProvider, ProviderCtx } from "./types";

export interface EngineOptions {
  providers?: LauncherProvider[];
  /** Hạn chót mỗi nguồn (ms). */
  timeoutMs?: number;
}

export interface LauncherEngine {
  query(q: string, seq?: number): Promise<LauncherResponse>;
  run(id: string, o?: { alt?: boolean; confirm?: boolean }): Promise<LauncherRunResult>;
  /** Launcher vừa mở: làm nóng các nguồn cần đọc đĩa. */
  warm(): void;
  /** Quên các hành động của lần trả lời gần nhất (khi ẩn launcher). */
  reset(): void;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export const cleanQuery = (q: unknown): string => (typeof q === "string" ? q.replace(CONTROL, "").slice(0, LAUNCHER_QUERY_MAX_CHARS) : "");

function withTimeout<T>(v: T | Promise<T>, ms: number): Promise<T | undefined> {
  if (!(v instanceof Promise)) return Promise.resolve(v);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(undefined), ms);
    v.then((x) => { clearTimeout(t); resolve(x); }, () => { clearTimeout(t); resolve(undefined); });
  });
}

interface Cand { group: LauncherGroupId; score: number; hit: LauncherHit }

export function createLauncherEngine(deps: LauncherDeps, opts: EngineOptions = {}): LauncherEngine {
  const providers = opts.providers ?? defaultProviders();
  const timeoutMs = opts.timeoutMs ?? 300;
  let counter = 0;
  let latest = 0;
  let actions = new Map<string, LauncherHit>();

  async function query(raw: string, seqIn?: number): Promise<LauncherResponse> {
    const seq = typeof seqIn === "number" && Number.isSafeInteger(seqIn) && seqIn >= 0 ? seqIn : ++counter;
    const token = ++latest;
    const settings = deps.settings();
    const vi = deps.vi();
    const q = cleanQuery(raw);
    const parsed = parseQuery(q);
    const empty = (note?: string): LauncherResponse => ({ seq, mode: parsed.mode, groups: [], indexing: deps.indexing(), note });
    if (!settings.enabled) { if (token === latest) actions = new Map(); return empty(vi ? "Launcher đang tắt trong Cài đặt." : "Launcher is turned off in Settings."); }
    if (!parsed.text && !(parsed.mode === "command")) { if (token === latest) actions = new Map(); return empty(); }

    const ctx: ProviderCtx = { query: q, text: parsed.text, mode: parsed.mode, vi, now: deps.now(), settings, deps };
    const active = providers.filter((p) => p.modes.includes(parsed.mode) && settings.sources[p.group] !== false);
    const results = await Promise.all(active.map(async (p) => {
      try { return (await withTimeout(p.search(ctx), timeoutMs)) ?? []; }
      catch (e) { deps.log?.(`launcher: nguồn ${p.id} lỗi: ${(e as Error)?.message ?? e}`); return []; }
    }));

    // Gộp, bỏ trùng trong nhóm (giữ điểm cao nhất), cộng điểm theo mức dùng.
    const best = new Map<string, Cand>();
    const cands: Cand[] = [];
    results.forEach((hits, i) => {
      const group = active[i]!.group;
      for (const hit of hits) {
        const boost = settings.frecency && hit.key && deps.frecency ? frecencyBoost(deps.frecency.bonus(hit.key)) : 0;
        const c: Cand = { group, score: hit.score + boost, hit };
        if (hit.dedupe) {
          const k = `${group}|${hit.dedupe}`;
          const prev = best.get(k);
          if (prev) { if (prev.score >= c.score) continue; cands.splice(cands.indexOf(prev), 1); }
          best.set(k, c);
        }
        cands.push(c);
      }
    });

    const picked = pickRows(cands, settings.sources);
    const map = new Map<string, LauncherHit>();
    const groups = toGroups(picked, vi, (c) => {
      const id = `q${seq}-${map.size}`;
      map.set(id, c.hit);
      const h = c.hit;
      return { id, group: c.group, title: h.title, ...(h.sub ? { sub: h.sub } : {}), ...(h.icon ? { icon: h.icon } : {}), ...(h.hint ? { hint: h.hint } : {}), ...(h.altHint ? { altHint: h.altHint } : {}) };
    });
    if (token === latest) actions = map; // câu gõ cũ về muộn không được ghi đè hành động của câu mới

    const draft: LauncherDraft | undefined = picked.find((c) => c.hit.draft)?.hit.draft;
    return { seq, mode: parsed.mode, groups, indexing: deps.indexing(), ...(draft ? { draft } : {}), ...noteFor(parsed.mode, parsed.text, groups.length, deps, vi) };
  }

  async function run(id: string, o: { alt?: boolean; confirm?: boolean } = {}): Promise<LauncherRunResult> {
    const vi = deps.vi();
    const hit = typeof id === "string" ? actions.get(id) : undefined;
    if (!hit) return { ok: false, message: vi ? "Kết quả đã cũ." : "That result is out of date.", close: false };
    if (hit.needsConfirm && o.confirm !== true) return { ok: false, message: vi ? "Cần xác nhận trước khi thực hiện." : "Confirmation required.", close: false };
    try {
      const r = await hit.run({ alt: o.alt === true, confirm: o.confirm === true });
      if (r.ok && hit.key && deps.settings().frecency) deps.frecency?.record(hit.key);
      return { ok: r.ok, message: r.message ?? "", close: r.ok };
    } catch (e) {
      deps.log?.(`launcher: chạy "${hit.title}" lỗi: ${(e as Error)?.message ?? e}`);
      return { ok: false, message: vi ? "Không thực hiện được." : "Could not do that.", close: false };
    }
  }

  return {
    query, run,
    warm() { for (const p of providers) { try { p.warm?.(deps); } catch { /* bỏ qua */ } } },
    reset() { actions = new Map(); latest++; },
  };
}

/** Thông báo ngắn dưới ô nhập. */
function noteFor(mode: LauncherMode, text: string, rows: number, deps: LauncherDeps, vi: boolean): { note?: string } {
  const s = deps.settings();
  const m = (a: string, b: string) => ({ note: vi ? a : b });
  if (mode === "calc" && text && rows === 0) return m("Không hiểu phép tính hoặc đơn vị này.", "Can't read that calculation or unit.");
  if (mode === "task" && text && !deps.addTask) return m("Việc cần làm chưa được kết nối.", "Tasks are not connected.");
  if (mode === "note" && text && !deps.addNote) return m("Ghi chú chưa được kết nối.", "Notes are not connected.");
  if (mode === "search" && deps.indexing() && s.indexFiles) return m("Chỉ mục đang dựng, tệp có thể chưa đủ.", "Index is building; files may be incomplete.");
  return {};
}
