import { promises as fsp } from "node:fs";
import { join } from "node:path";
import { ClaudeTokenAggregator, codexLineDelta, DAY_MS, localDayStart, TokenBuckets, type LocalUsage } from "../core/quota-local";

/**
 * Đọc TĂNG DẦN nhật ký cục bộ để ước tính token đã dùng (xem core/quota-local.ts về quyền riêng tư).
 * - Chỉ các tệp .jsonl sửa trong 7 ngày gần nhất, ở đúng vài thư mục đã biết (không quét ổ đĩa, không đệ quy tùy ý).
 * - Mỗi tệp nhớ vị trí đã đọc: chỉ đọc phần mới; dòng cuối chưa đủ (đang ghi dở) để dành lần sau.
 * - Ngân sách byte mỗi lượt + nhường CPU giữa các khối: không chặn giao diện; tệp quá lớn chỉ đọc phần đuôi.
 * - Tệp bị cắt ngắn/ghi lại → tính lại từ đầu (không cộng trùng).
 * Không bao giờ ném lỗi ra ngoài: thiếu thư mục/tệp lỗi chỉ cho ra ít số liệu hơn.
 */

export const SCAN_DAYS = 7;
export const MAX_FILES = 4000;
/** Một dòng dài hơn mức này bị nhảy qua. */
export const MAX_LINE_BYTES = 8 * 1024 * 1024;
const CHUNK = 1024 * 1024;

export interface ScanLimits {
  /** Tổng byte đọc tối đa trong MỘT lượt tick. */
  budgetBytes: number;
  /** Tệp lớn hơn mức này: bỏ phần đầu, chỉ đọc đuôi cỡ này. */
  maxFileBytes: number;
  chunk: number;
}
export const DEFAULT_LIMITS: ScanLimits = { budgetBytes: 24 * 1024 * 1024, maxFileBytes: 192 * 1024 * 1024, chunk: CHUNK };

interface FileState { offset: number; skipToNewline: boolean; /** Bắt đầu đọc từ giữa tệp. */ tail: boolean }

export interface TickResult {
  /** Còn việc dở (hết ngân sách trước khi đọc kịp tới cuối) → nên gọi tick tiếp sớm. */
  more: boolean;
  bytes: number;
  files: number;
}

const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

async function statSafe(f: string) { try { return await fsp.stat(f); } catch { return null; } }
async function readdirSafe(dir: string) { try { return await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; } }

/** Khung đọc tăng dần; lớp con quyết định liệt kê tệp và xử lý dòng. */
abstract class IncrementalScanner {
  private states = new Map<string, FileState>();
  protected scanned = 0;
  protected readonly limits: ScanLimits;
  constructor(limits: Partial<ScanLimits> = {}) { this.limits = { ...DEFAULT_LIMITS, ...limits }; }

  protected abstract list(now: number): Promise<string[]>;
  protected abstract onLine(file: string, line: string, now: number, tail: boolean): void;
  /** Tệp ngắn đi / bị ghi lại: xóa mọi số liệu để đọc lại từ đầu (tránh cộng trùng). */
  protected abstract resetAll(): void;
  protected abstract afterTick(now: number): void;
  protected abstract forget(file: string): void;

  async tick(now: number = Date.now()): Promise<TickResult> {
    const files = await this.list(now);
    let budget = this.limits.budgetBytes;
    let bytes = 0, more = false;
    const alive = new Set(files);
    for (const f of this.states.keys()) if (!alive.has(f)) { this.states.delete(f); this.forget(f); }
    let restart = false;
    for (const f of files) {
      const st = await statSafe(f);
      if (!st || !st.isFile()) continue;
      let s = this.states.get(f);
      if (!s) {
        const start = st.size > this.limits.maxFileBytes ? st.size - this.limits.maxFileBytes : 0;
        s = { offset: start, skipToNewline: start > 0, tail: start > 0 };
        this.states.set(f, s);
      }
      if (st.size < s.offset) { restart = true; break; }
      if (st.size === s.offset) continue;
      if (budget <= 0) { more = true; continue; }
      const r = await this.readFile(f, s, st.size, budget, now);
      budget -= r.used; bytes += r.used;
      if (r.more) more = true;
      await yieldLoop();
    }
    if (restart) {
      // Cách an toàn nhất: bỏ hết, đọc lại từ đầu ở lượt sau (hiếm: chỉ khi tệp nhật ký bị cắt/ghi lại).
      this.states.clear();
      this.resetAll();
      return { more: true, bytes, files: files.length };
    }
    this.afterTick(now);
    this.scanned = files.length;
    return { more, bytes, files: files.length };
  }

  get fileCount(): number { return this.scanned; }

  /** Đọc phần mới của một tệp (tối đa `budget` byte). `more` = còn phần đã có đủ dòng mà chưa đọc (hết ngân sách), khác với dòng cuối đang ghi dở. */
  private async readFile(file: string, s: FileState, size: number, budget: number, now: number): Promise<{ used: number; more: boolean }> {
    let fh: fsp.FileHandle | undefined;
    let used = 0;
    let tailPartial = false;
    try {
      fh = await fsp.open(file, "r");
      while (s.offset < size && used < budget) {
        let want = Math.min(this.limits.chunk, size - s.offset, budget - used);
        let buf = Buffer.allocUnsafe(want);
        let n = (await fh.read(buf, 0, want, s.offset)).bytesRead;
        if (n <= 0) break;
        let cut = buf.lastIndexOf(10, n - 1);
        // Dòng dài hơn một khối: nới dần (tối đa MAX_LINE_BYTES) để bắt trọn một dòng; quá nữa thì nhảy qua.
        while (cut < 0 && s.offset + n < size && n < MAX_LINE_BYTES && used + n < budget) {
          want = Math.min(n * 2, size - s.offset, MAX_LINE_BYTES, budget - used);
          if (want <= n) break;
          buf = Buffer.allocUnsafe(want);
          n = (await fh.read(buf, 0, want, s.offset)).bytesRead;
          cut = buf.lastIndexOf(10, n - 1);
        }
        if (cut < 0) {
          if (s.offset + n >= size) { tailPartial = true; break; } // dòng cuối đang ghi dở: chờ lần sau
          if (n >= MAX_LINE_BYTES) { s.offset += n; s.skipToNewline = true; used += n; continue; } // dòng khổng lồ: nhảy qua
          break; // hết ngân sách giữa chừng một dòng dài: đọc tiếp lần sau
        }
        let text = buf.toString("utf8", 0, cut);
        if (s.skipToNewline) {
          // Đang ở giữa một dòng (bắt đầu từ đuôi tệp lớn hoặc vừa nhảy qua dòng khổng lồ): bỏ tới dấu xuống dòng đầu tiên.
          const nl = text.indexOf("\n");
          text = nl < 0 ? "" : text.slice(nl + 1);
          s.skipToNewline = false;
        }
        for (const line of text.split("\n")) if (line.length > 2) this.onLine(file, line, now, s.tail);
        s.offset += cut + 1;
        used += cut + 1;
        await yieldLoop();
      }
      return { used, more: s.offset < size && !tailPartial };
    } catch { return { used, more: false }; }
    finally { await fh?.close().catch(() => {}); }
  }
}

/* --------------------------------------------------------------------- Claude Code */

/** `projects/<dự án>/<phiên>.jsonl` và `projects/<dự án>/<phiên>/subagents/*.jsonl` (chỉ phiên hoạt động trong 7 ngày). */
export async function claudeLogFiles(claudeDir: string, now: number): Promise<string[]> {
  const since = now - SCAN_DAYS * DAY_MS;
  const root = join(claudeDir, "projects");
  const out: string[] = [];
  for (const proj of (await readdirSafe(root)).slice(0, 1000)) {
    if (!proj.isDirectory()) continue;
    const pdir = join(root, proj.name);
    const entries = await readdirSafe(pdir);
    const activeSessions = new Set<string>();
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith(".jsonl")) continue;
      const f = join(pdir, e.name);
      const st = await statSafe(f);
      if (!st || st.mtimeMs < since) continue;
      out.push(f);
      activeSessions.add(e.name.slice(0, -6));
      if (out.length >= MAX_FILES) return out;
    }
    for (const e of entries) {
      if (!e.isDirectory() || !activeSessions.has(e.name)) continue;
      const sub = join(pdir, e.name, "subagents");
      for (const x of await readdirSafe(sub)) {
        if (!x.isFile() || !x.name.endsWith(".jsonl")) continue;
        const f = join(sub, x.name);
        const st = await statSafe(f);
        if (!st || st.mtimeMs < since) continue;
        out.push(f);
        if (out.length >= MAX_FILES) return out;
      }
    }
  }
  return out;
}

export class ClaudeLocalScanner extends IncrementalScanner {
  private agg = new ClaudeTokenAggregator();
  private cached: LocalUsage = { today: 0, h5: 0, d7: 0, cacheRead7d: 0, last: 0 };
  constructor(private readonly claudeDir: string, limits?: Partial<ScanLimits>) { super(limits); }

  protected list(now: number) { return claudeLogFiles(this.claudeDir, now); }
  protected onLine(_f: string, line: string, now: number) { this.agg.addLine(line, now); }
  protected resetAll() { this.agg.clear(); }
  protected forget() { /* số đã cộng giữ nguyên tới khi quá hạn 8 ngày */ }
  protected afterTick(now: number) { this.agg.prune(now); this.cached = this.agg.buckets.summary(now, localDayStart(now)); }

  /** Số liệu tính lại theo giờ `now` (qua nửa đêm: "hôm nay" tự về 0 mà không cần quét lại). */
  summary(now: number = Date.now(), dayStart: number = localDayStart(now)): LocalUsage { return this.agg.buckets.summary(now, dayStart); }
  get last(): LocalUsage { return this.cached; }
}

/* --------------------------------------------------------------------------- Codex */

const numDirs = async (dir: string): Promise<string[]> =>
  (await readdirSafe(dir)).filter((e) => e.isDirectory() && /^\d+$/.test(e.name)).map((e) => e.name).sort((a, b) => Number(b) - Number(a));

/** `sessions/YYYY/MM/DD/rollout-*.jsonl` của vài ngày gần nhất (ngày tạo thư mục có thể sớm hơn ngày ghi: lọc theo mtime). */
export async function codexLogFiles(codexHome: string, now: number, maxDays = SCAN_DAYS + 2): Promise<string[]> {
  const since = now - SCAN_DAYS * DAY_MS;
  const root = join(codexHome, "sessions");
  const out: string[] = [];
  let days = 0;
  for (const y of await numDirs(root)) for (const m of await numDirs(join(root, y))) for (const d of await numDirs(join(root, y, m))) {
    if (++days > maxDays) return out;
    const dir = join(root, y, m, d);
    for (const e of await readdirSafe(dir)) {
      if (!e.isFile() || !e.name.endsWith(".jsonl")) continue;
      const f = join(dir, e.name);
      const st = await statSafe(f);
      if (!st || st.mtimeMs < since) continue;
      out.push(f);
      if (out.length >= MAX_FILES) return out;
    }
  }
  return out;
}

export class CodexLocalScanner extends IncrementalScanner {
  private buckets = new TokenBuckets();
  private prev = new Map<string, { total: number; tail: boolean }>();
  private cached: LocalUsage = { today: 0, h5: 0, d7: 0, cacheRead7d: 0, last: 0 };
  constructor(private readonly codexHome: string, limits?: Partial<ScanLimits>) { super(limits); }

  protected list(now: number) { return codexLogFiles(this.codexHome, now); }
  protected onLine(file: string, line: string, now: number, tail: boolean) {
    let p = this.prev.get(file);
    if (!p) { p = { total: 0, tail }; this.prev.set(file, p); }
    const d = codexLineDelta(line, p);
    if (d) this.buckets.add(d.at, d.tokens, 0, now);
  }
  protected resetAll() { this.buckets.clear(); this.prev.clear(); }
  protected forget(file: string) { this.prev.delete(file); }
  protected afterTick(now: number) { this.buckets.prune(now); this.cached = this.buckets.summary(now, localDayStart(now)); }

  summary(now: number = Date.now(), dayStart: number = localDayStart(now)): LocalUsage { return this.buckets.summary(now, dayStart); }
  get last(): LocalUsage { return this.cached; }
}
