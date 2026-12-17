/**
 * Chip tiến độ tải xuống (M5): theo dõi thư mục tải bằng fs.watch + quét nhẹ. KHÔNG import "electron".
 * CHỈ ĐỌC METADATA (liệt kê tên, stat kích thước/thời gian sửa); không bao giờ mở hay đọc nội dung tệp.
 *
 * Nhận diện tệp đang tải: `.crdownload` (Chrome/Edge), `.part` (Firefox), `.opdownload` (Opera) — "mạnh":
 * hiện chip ngay nếu tệp vừa được ghi (≤ 15 s); `.tmp`/`.download` — "yếu": chỉ hiện sau khi THẤY kích thước tăng
 * (thư mục tải có thể chứa `.tmp` không liên quan).
 *
 * Tổng dung lượng: tệp tải dở KHÔNG ghi tổng ở đâu mà ta đọc được bằng metadata (một số trình tải cấp phát trước
 * nên kích thước tệp không phải tổng), nên `totalBytes`/`pct` để TRỐNG, trừ khi người tích hợp cấp `totalHint`.
 * Khi hoàn tất thì tổng = kích thước tệp cuối, pct = 100.
 */
import * as nodeFs from "node:fs";
import { join } from "node:path";
import type { ProgressChip } from "../../core/ent-types";

export const STALL_MS = 20_000;
export const DONE_TTL_MS = 30_000;
export const MAX_CHIPS = 5;
/** Tệp tải dở không nhúc nhích quá lâu (đã bị bỏ dở) thì thôi theo dõi. */
export const STALE_DROP_MS = 30 * 60_000;
const FRESH_MS = 15_000;
const MAX_TRACKED = 50;
const MAX_PARTIALS_PER_SCAN = 100;
const EMA_ALPHA = 0.3;
const MIN_SAMPLE_MS = 200;

const PARTIAL_RE = /\.(crdownload|part|opdownload|tmp|download)$/i;
const STRONG_RE = /\.(crdownload|part|opdownload)$/i;
/** Chrome trên Windows đặt tên tạm "Unconfirmed 123456.crdownload" rồi đổi thẳng sang tên cuối: tên cuối chưa biết. */
const UNKNOWN_BASE_RE = /^Unconfirmed \d+$/i;

export interface DlStat { size: number; mtimeMs: number; isFile(): boolean }
export interface DlFs {
  readdirSync(dir: string): string[];
  statSync(p: string): DlStat;
  watch?(dir: string, onEvent: () => void): { close(): void };
}

export const nodeDlFs: DlFs = {
  readdirSync: (dir) => nodeFs.readdirSync(dir),
  statSync: (p) => nodeFs.statSync(p),
  watch(dir, onEvent) {
    const w = nodeFs.watch(dir, { persistent: false }, () => onEvent());
    w.on("error", () => { /* thư mục bị xóa/đổi tên: quét định kỳ vẫn chạy */ });
    return w;
  },
};

export interface DownloadsDeps {
  dir: string;
  fs?: DlFs;
  now?: () => number;
  /** Gọi khi danh sách chip đổi (chưa giảm nhịp: `createChipsService` lo việc đó). */
  onChange?: (chips: ProgressChip[]) => void;
  /** Tổng dung lượng nếu người tích hợp biết (vd từ trình duyệt). Mặc định: không biết. */
  totalHint?: (name: string) => number | undefined;
  /** Chu kỳ quét khi có tệp đang tải / khi rảnh (ms). */
  activePollMs?: number;
  idlePollMs?: number;
}

interface Tracked {
  id: string;
  partial: string;
  base: string;
  strong: boolean;
  unknownFinal: boolean;
  mtime0: number;
  firstSeen: number;
  bytes: number;
  lastSampleAt: number;
  lastGrowthAt: number;
  rate?: number;
  shown: boolean;
  hidden: boolean;
  doneAt?: number;
  finalName?: string;
}

export interface DownloadsTracker {
  /** Quét ngay một lần (thường do fs.watch/đồng hồ gọi; test gọi trực tiếp). */
  scan(): void;
  list(): ProgressChip[];
  dismiss(id: string): boolean;
  /** Đường dẫn đầy đủ của tệp (hoặc tệp tạm nếu đang tải) để mở thư mục chứa. */
  pathOf(id: string): string | undefined;
  start(): void;
  stop(): void;
}

export function createDownloadsTracker(deps: DownloadsDeps): DownloadsTracker {
  const fs = deps.fs ?? nodeDlFs;
  const now = deps.now ?? Date.now;
  const dir = deps.dir;
  const activeMs = deps.activePollMs ?? 1000;
  const idleMs = deps.idlePollMs ?? 5000;
  const tracked = new Map<string, Tracked>(); // khóa = tên tệp tạm
  let prevNames = new Set<string>();
  let seq = 0;
  let lastSig = "";
  let watcher: { close(): void } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let running = false;

  const baseOf = (partial: string) => partial.replace(PARTIAL_RE, "");

  const toChip = (t: Tracked): ProgressChip => {
    const done = t.doneAt !== undefined;
    const stalled = !done && now() - t.lastGrowthAt >= STALL_MS;
    const name = (done ? t.finalName! : t.base).slice(0, 120);
    const chip: ProgressChip = { id: t.id, kind: "download", name, bytes: t.bytes, state: done ? "done" : stalled ? "stalled" : "active", since: t.firstSeen };
    if (done) { chip.totalBytes = t.bytes; chip.pct = 100; return chip; }
    chip.rate = stalled ? 0 : t.rate !== undefined ? Math.round(t.rate) : undefined;
    if (chip.rate === undefined) delete chip.rate;
    const total = deps.totalHint?.(t.base);
    if (typeof total === "number" && Number.isFinite(total) && total > 0 && total >= t.bytes) {
      chip.totalBytes = total;
      chip.pct = Math.min(100, Math.max(0, Math.round((t.bytes / total) * 100)));
    }
    return chip;
  };

  const list = (): ProgressChip[] => {
    const rank = { active: 0, stalled: 1, done: 2 } as const;
    return [...tracked.values()]
      .filter((t) => t.shown && !t.hidden)
      .map(toChip)
      .sort((a, b) => rank[a.state] - rank[b.state] || b.since - a.since)
      .slice(0, MAX_CHIPS);
  };

  const emit = () => {
    const chips = list();
    const sig = JSON.stringify(chips);
    if (sig === lastSig) return;
    lastSig = sig;
    deps.onChange?.(chips);
  };

  /** Tìm tệp cuối của tệp tạm vừa biến mất; undefined nếu bị hủy/xóa. */
  const resolveFinal = (t: Tracked, names: readonly string[]): { name: string; size: number } | undefined => {
    const okMtime = (m: number) => m >= t.mtime0 - 2000;
    if (t.base && !t.unknownFinal) {
      try {
        const st = fs.statSync(join(dir, t.base));
        if (st.isFile() && okMtime(st.mtimeMs)) return { name: t.base, size: st.size };
      } catch { /* chưa có */ }
    }
    if (t.bytes <= 0) return undefined; // không có gì để đối chiếu: coi như hủy
    let best: { name: string; size: number; mtime: number } | undefined;
    let tried = 0;
    for (const n of names) {
      if (prevNames.has(n) || PARTIAL_RE.test(n)) continue;
      if (++tried > 20) break;
      try {
        const st = fs.statSync(join(dir, n));
        if (st.isFile() && st.size >= t.bytes && okMtime(st.mtimeMs) && (!best || st.mtimeMs > best.mtime)) best = { name: n, size: st.size, mtime: st.mtimeMs };
      } catch { /* bỏ */ }
    }
    return best && { name: best.name, size: best.size };
  };

  const scan = () => {
    const t = now();
    let names: string[];
    try { names = fs.readdirSync(dir); } catch { return; } // lỗi tạm thời: không kết luận gì
    const present = new Map<string, DlStat>();
    let count = 0;
    for (const n of names) {
      if (!PARTIAL_RE.test(n) || !baseOf(n) || n.length > 255) continue;
      if (++count > MAX_PARTIALS_PER_SCAN) break;
      try {
        const st = fs.statSync(join(dir, n));
        if (st.isFile()) present.set(n, st);
      } catch { /* vừa biến mất */ }
    }

    for (const [n, st] of present) {
      let tr = tracked.get(n);
      if (!tr) {
        if (tracked.size >= MAX_TRACKED) continue;
        const base = baseOf(n);
        const strong = STRONG_RE.test(n);
        tr = {
          id: `dl-${t.toString(36)}-${++seq}`, partial: n, base, strong, unknownFinal: UNKNOWN_BASE_RE.test(base),
          mtime0: st.mtimeMs, firstSeen: t, bytes: st.size, lastSampleAt: t,
          lastGrowthAt: Math.min(t, st.mtimeMs), shown: strong && t - st.mtimeMs <= FRESH_MS, hidden: false,
        };
        tracked.set(n, tr);
        continue;
      }
      const dt = t - tr.lastSampleAt;
      if (st.size > tr.bytes) {
        if (dt >= MIN_SAMPLE_MS) {
          const inst = ((st.size - tr.bytes) / dt) * 1000;
          tr.rate = tr.rate === undefined ? inst : EMA_ALPHA * inst + (1 - EMA_ALPHA) * tr.rate;
        }
        tr.bytes = st.size; tr.lastSampleAt = t; tr.lastGrowthAt = t; tr.shown = true;
      } else {
        if (st.size < tr.bytes) tr.bytes = st.size; // tệp bị cắt/ghi lại
        if (dt >= MIN_SAMPLE_MS) { if (tr.rate !== undefined) tr.rate *= 1 - EMA_ALPHA; tr.lastSampleAt = t; }
        if (t - tr.lastGrowthAt >= STALE_DROP_MS) tracked.delete(n);
      }
    }

    for (const [n, tr] of [...tracked]) {
      if (tr.doneAt !== undefined) {
        if (t - tr.doneAt >= DONE_TTL_MS || tr.hidden) tracked.delete(n);
        continue;
      }
      if (present.has(n)) continue;
      // Tệp tạm đã biến mất: đã đổi tên thành tệp cuối (xong) hay bị hủy/xóa?
      if (!tr.shown) { tracked.delete(n); continue; }
      const fin = resolveFinal(tr, names);
      tracked.delete(n);
      if (fin) {
        tr.doneAt = t; tr.finalName = fin.name; tr.bytes = fin.size; tr.rate = undefined;
        tracked.set(`done:${tr.id}`, tr); // đổi khóa: tải mới trùng tên tệp tạm vẫn theo dõi được
      }
    }

    prevNames = new Set(names);
    emit();
  };

  const hasActive = () => [...tracked.values()].some((x) => x.doneAt === undefined && (x.shown || x.strong));

  const schedule = () => {
    if (!running) return;
    timer = setTimeout(() => { try { scan(); } finally { schedule(); } }, hasActive() || tracked.size ? activeMs : idleMs);
    timer.unref?.();
  };

  const tracker: DownloadsTracker = {
    scan,
    list,
    dismiss(id) {
      for (const [n, tr] of tracked) {
        if (tr.id !== id) continue;
        if (tr.doneAt !== undefined) tracked.delete(n); else tr.hidden = true;
        emit();
        return true;
      }
      return false;
    },
    pathOf(id) {
      for (const tr of tracked.values()) if (tr.id === id) return join(dir, tr.doneAt !== undefined ? tr.finalName! : tr.partial);
      return undefined;
    },
    start() {
      if (running) return;
      running = true;
      try {
        watcher = fs.watch?.(dir, () => {
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => { debounce = undefined; scan(); }, 150);
          debounce.unref?.();
        });
      } catch { /* thư mục chưa có: chỉ quét định kỳ */ }
      scan();
      schedule();
    },
    stop() {
      running = false;
      if (timer) clearTimeout(timer);
      if (debounce) clearTimeout(debounce);
      timer = debounce = undefined;
      try { watcher?.close(); } catch { /* đã đóng */ }
      watcher = undefined;
      tracked.clear(); prevNames = new Set();
      emit();
    },
  };
  return tracker;
}
