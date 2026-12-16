/**
 * Peeks: island tự hiện ngắn rồi tự thu khi trạng thái máy đổi (sạc, thiết bị âm thanh, Caps/Num Lock, âm lượng).
 * Logic thuần (không I/O, thời gian truyền vào) → test được. Module main (src/main/modules/peeks.ts) đọc trạng thái thật.
 */

export type PeekKind = "power" | "audio" | "lock" | "volume";
export const PEEK_KINDS: readonly PeekKind[] = ["power", "audio", "lock", "volume"];

/** Một lần đọc trạng thái máy. Trường thiếu = không đọc được / không có (vd máy bàn không pin). */
export interface RawState {
  ac?: boolean; batt?: number;
  caps?: boolean; num?: boolean;
  vol?: number; mute?: boolean;
  devId?: string; devName?: string;
}

export type PeekData =
  | { kind: "power"; plugged: boolean; pct?: number }
  | { kind: "audio"; name: string }
  | { kind: "lock"; lock: "caps" | "num"; on: boolean }
  | { kind: "volume"; level: number; muted: boolean };

export interface Peek {
  kind: PeekKind;
  /** Cùng key = cùng "kênh" (cập nhật tại chỗ / gộp). */
  key: string;
  priority: number;
  data: PeekData;
  /** Chữ ký giá trị mới và giá trị trước: quay về giá trị trước khi đang chờ ổn định → hủy (chống chập chờn). */
  sig: string;
  fromSig: string;
}

const PRIORITY: Record<PeekKind, number> = { power: 3, audio: 2, lock: 1, volume: 1 };
/** Thời gian chờ ổn định trước khi hiện: cắm sạc hay chập chờn, Windows liệt kê thiết bị âm thanh nhiều nhịp. */
const SETTLE_MS: Record<PeekKind, number> = { power: 800, audio: 1200, lock: 0, volume: 0 };
/** Peek chờ (vì đang có peek ưu tiên cao hơn) quá lâu thì bỏ: không hiện tin cũ. */
export const STALE_MS = 5000;

const has = <T>(v: T | undefined): v is T => v !== undefined;

export function diffPeeks(prev: RawState | undefined, next: RawState): Peek[] {
  if (!prev) return [];
  const out: Peek[] = [];
  const mk = (kind: PeekKind, key: string, data: PeekData, sig: string, fromSig: string): Peek => ({ kind, key, priority: PRIORITY[kind], data, sig, fromSig });
  if (has(prev.ac) && has(next.ac) && prev.ac !== next.ac) {
    out.push(mk("power", "power", { kind: "power", plugged: next.ac, ...(has(next.batt) ? { pct: next.batt } : {}) }, `ac:${next.ac}`, `ac:${prev.ac}`));
  }
  const devChanged = !!prev.devId && !!next.devId && prev.devId !== next.devId;
  if (devChanged) out.push(mk("audio", "audio", { kind: "audio", name: next.devName || "" }, `dev:${next.devId}`, `dev:${prev.devId}`));
  for (const lock of ["caps", "num"] as const) {
    const a = prev[lock], b = next[lock];
    if (has(a) && has(b) && a !== b) out.push(mk("lock", `lock:${lock}`, { kind: "lock", lock, on: b }, `${lock}:${b}`, `${lock}:${a}`));
  }
  if (!devChanged && has(prev.vol) && has(next.vol) && (Math.round(prev.vol) !== Math.round(next.vol) || !!prev.mute !== !!next.mute)) {
    out.push(mk("volume", "volume", { kind: "volume", level: Math.round(next.vol), muted: !!next.mute }, `vol:${Math.round(next.vol)}:${!!next.mute}`, `vol:${Math.round(prev.vol)}:${!!prev.mute}`));
  }
  return out;
}

export interface PeekConfig {
  enabled: Record<PeekKind, boolean>;
  showMs: number;
  /** Không làm phiền / đang họp: không hiện peek nào. */
  quiet: boolean;
}

export interface Shown { key: string; kind: PeekKind; data: PeekData; until: number }
interface Pending { peek: Peek; readyAt: number; firstAt: number; fromSig: string }

/**
 * Bộ lập lịch peek: một peek tại một thời điểm, cập nhật tại chỗ cho cùng key, ưu tiên cao thay ngay,
 * thấp hơn thì chờ (tối đa STALE_MS), loại chập chờn bị hủy trong lúc chờ ổn định.
 */
export class PeekScheduler {
  private cur: Shown | undefined;
  private curPriority = 0;
  private dirty = false;
  private queue = new Map<string, Pending>();

  push(p: Peek, now: number, cfg: PeekConfig): void {
    if (cfg.quiet || !cfg.enabled[p.kind]) return;
    if (this.cur && this.cur.key === p.key && now < this.cur.until) {
      this.cur = { ...this.cur, data: p.data, until: now + cfg.showMs };
      this.dirty = true;
      return;
    }
    const q = this.queue.get(p.key);
    if (q && p.sig === q.fromSig) { this.queue.delete(p.key); return; }
    this.queue.set(p.key, { peek: p, readyAt: now + SETTLE_MS[p.kind], firstAt: q?.firstAt ?? now, fromSig: q?.fromSig ?? p.fromSig });
  }

  /** Gọi khi có sự kiện hoặc tới nextWake. Trả peek cần hiện (mới/cập nhật) hoặc yêu cầu thu lại. */
  step(now: number, cfg: PeekConfig): { show?: Shown; hide?: true } {
    let changed = this.dirty;
    this.dirty = false;
    let hide = false;
    if (this.cur && now >= this.cur.until) { this.cur = undefined; this.curPriority = 0; hide = true; }
    for (const [k, q] of this.queue) if (now - q.firstAt > STALE_MS && now >= q.readyAt) this.queue.delete(k);
    if (cfg.quiet) this.queue.clear();
    const ready = [...this.queue.values()].filter((q) => now >= q.readyAt && cfg.enabled[q.peek.kind])
      .sort((a, b) => b.peek.priority - a.peek.priority || a.firstAt - b.firstAt)[0];
    if (ready && (!this.cur || ready.peek.priority >= this.curPriority)) {
      this.queue.delete(ready.peek.key);
      this.cur = { key: ready.peek.key, kind: ready.peek.kind, data: ready.peek.data, until: now + cfg.showMs };
      this.curPriority = ready.peek.priority;
      changed = true;
    }
    if (changed && this.cur) return { show: this.cur };
    return hide ? { hide: true } : {};
  }

  current(): Shown | undefined { return this.cur; }
  pending(): number { return this.queue.size; }

  /** Lúc cần gọi step() tiếp (hết giờ hiện / peek chờ đã ổn định). */
  nextWake(now: number): number | undefined {
    const ts = [this.cur?.until, ...[...this.queue.values()].map((q) => Math.max(q.readyAt, now))].filter((x): x is number => x !== undefined);
    return ts.length ? Math.min(...ts) : undefined;
  }

  clear(): void { this.cur = undefined; this.curPriority = 0; this.queue.clear(); this.dirty = false; }
}
