/**
 * Hợp đồng nguồn (NOTES/inbox-design.md mục 11, P20): runSourceContract(name, factory) chạy cho MỌI nguồn sau này.
 * Mỗi kiểm tra cũng xuất riêng trong `contractChecks` (ném lỗi khi vi phạm) để test được chính bộ kiểm.
 * Chạy trong Node thuần: nguồn không được import electron ở phần chạy test.
 */
import { describe, expect, it, vi } from "vitest";
import { normalize } from "../../../src/core/inbox-normalize";
import type { RawInboxItem, SourceStatus } from "../../../src/core/inbox-types";
import type { EmitAck, Source, SourceContext } from "../../../src/main/inbox/source";

/** PRNG có hạt giống (mulberry32): lỗi tìm được tái hiện được bằng cùng seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SourceHarness {
  source: Source;
  /** Làm nguồn gặp lỗi (mất mạng, helper chết…) để nó vào backoff. Không có ⇒ bỏ qua các kiểm tra backoff động. */
  induceFailure?: () => void;
  /** Gỡ lỗi đã gây ra. */
  heal?: () => void;
}
export type SourceFactory = () => SourceHarness | Promise<SourceHarness>;

export interface ContractOptions {
  /** Thời gian chờ (đồng hồ thật) sau stop để bắt emit muộn. Mặc định 60 ms. */
  quietMs?: number;
  /** Thời gian đẩy đồng hồ giả để nguồn kịp thử lại vài lần. Mặc định 8 × capMs. */
  advanceMs?: number;
}

export interface FakeContext {
  ctx: SourceContext;
  emits: Array<{ ids: string[]; at: number; afterStop: boolean }>;
  healthReports: Array<{ at: number; status?: SourceStatus; nextRetryAt?: number; afterStop: boolean }>;
  /** Mô phỏng host: hủy signal (trước khi gọi stop). */
  abort(): void;
  /** Mô phỏng host: stop() đã resolve — từ giờ mọi emit/report là vi phạm. */
  markStopped(): void;
  stored: Set<string>;
}

/** Ngữ cảnh giả: emit "lưu" vào Set theo id ổn định (normalize), trả outcome stored/replayed/rejected như store thật. */
export function makeFakeContext(sourceId: string, now: () => number = () => Date.now()): FakeContext {
  const ac = new AbortController();
  let stopped = false;
  const stored = new Set<string>();
  const emits: FakeContext["emits"] = [];
  const healthReports: FakeContext["healthReports"] = [];
  const one = (raw: RawInboxItem): EmitAck => {
    const r = normalize(raw, { now: now() });
    if (!r.ok) return { durable: true, outcome: "rejected" };
    if (stored.has(r.item.id)) return { durable: true, outcome: "replayed", itemId: r.item.id };
    stored.add(r.item.id);
    return { durable: true, outcome: "stored", itemId: r.item.id };
  };
  const ctx: SourceContext = {
    sourceId, now, signal: ac.signal, cursor: undefined,
    async emit(raw) { const a = one(raw); emits.push({ ids: a.itemId ? [a.itemId] : [], at: now(), afterStop: stopped }); return a; },
    async emitBatch(raws) { const acks = raws.map(one); emits.push({ ids: acks.flatMap((a) => (a.itemId ? [a.itemId] : [])), at: now(), afterStop: stopped }); return acks; },
    async markReadAtSource() {},
    reportHealth(h) { healthReports.push({ at: now(), status: h.status, nextRetryAt: h.nextRetryAt, afterStop: stopped }); },
    touchSuccess() {},
    log() {},
  };
  return { ctx, emits, healthReports, stored, abort: () => ac.abort(), markStopped: () => { stopped = true; } };
}

async function stopLikeHost(h: SourceHarness, f: FakeContext) {
  f.abort();
  await h.source.stop("disabled");
  f.markStopped();
}
const fail = (msg: string): never => { throw new Error(`[hợp đồng nguồn] ${msg}`); };
const STATUSES = new Set<SourceStatus>(["starting", "ok", "degraded", "failing", "needs-auth", "disabled"]);

export const contractChecks = {
  /** Khai báo hợp lệ: id/type/channel/reliability, backoff full-jitter, cap ≥ base > 0, resetAfterSuccess. */
  async declaration(factory: SourceFactory) {
    const { source: s } = await factory();
    if (!s.id || !s.type) fail("thiếu id/type");
    if (!["high", "medium", "best-effort"].includes(s.reliability)) fail("reliability lạ");
    const b = s.backoff;
    if (!(b.baseMs > 0 && b.capMs >= b.baseMs && b.jitter === "full" && b.resetAfterSuccess === true)) fail(`backoff không hợp lệ: ${JSON.stringify(b)}`);
    if (!Array.isArray(s.requiredPermissions)) fail("requiredPermissions phải là mảng");
  },

  /** start/stop lũy đẳng; khởi động lại sau stop được. */
  async startStopIdempotent(factory: SourceFactory) {
    const h = await factory();
    const f = makeFakeContext(h.source.id);
    await h.source.start(f.ctx);
    await h.source.start(f.ctx);
    await h.source.stop("disabled");
    await h.source.stop("disabled");
    const g = makeFakeContext(h.source.id);
    await h.source.start(g.ctx);
    await stopLikeHost(h, g);
  },

  /** Không emit/report sau khi stop() resolve (chờ thật quietMs). */
  async noEmitAfterStop(factory: SourceFactory, o: ContractOptions = {}) {
    const h = await factory();
    const f = makeFakeContext(h.source.id);
    await h.source.start(f.ctx);
    await h.source.catchUp({ reason: "startup" });
    await stopLikeHost(h, f);
    await new Promise((r) => setTimeout(r, o.quietMs ?? 60));
    const late = f.emits.filter((e) => e.afterStop).length + f.healthReports.filter((e) => e.afterStop).length;
    if (late) fail(`${late} lần emit/reportHealth sau khi stop() đã resolve`);
  },

  /** catchUp hai lần liên tiếp: cùng kết quả, cùng tập id; lần hai không tạo item mới. */
  async catchUpIdempotent(factory: SourceFactory) {
    const h = await factory();
    const f = makeFakeContext(h.source.id);
    await h.source.start(f.ctx);
    const mark1 = f.emits.length;
    const r1 = await h.source.catchUp({ reason: "manual" });
    const ids1 = new Set(f.emits.slice(mark1).flatMap((e) => e.ids));
    const before = f.stored.size;
    const mark2 = f.emits.length;
    const r2 = await h.source.catchUp({ reason: "manual" });
    const ids2 = new Set(f.emits.slice(mark2).flatMap((e) => e.ids));
    await stopLikeHost(h, f);
    if (r1.fetched !== r2.fetched || r1.complete !== r2.complete || r1.error !== r2.error) fail(`catchUp khác kết quả: ${JSON.stringify(r1)} vs ${JSON.stringify(r2)}`);
    if (ids1.size !== ids2.size || [...ids1].some((x) => !ids2.has(x))) fail("catchUp lần hai phát tập id khác (id không ổn định?)");
    if (f.stored.size !== before) fail(`catchUp lần hai tạo ${f.stored.size - before} item mới`);
  },

  /** health() đồng bộ, rẻ, không phát sự kiện; trạng thái hợp lệ. */
  async healthIsPure(factory: SourceFactory) {
    const h = await factory();
    const f = makeFakeContext(h.source.id);
    await h.source.start(f.ctx);
    const e0 = f.emits.length, r0 = f.healthReports.length;
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) {
      const x = h.source.health() as unknown;
      if (x && typeof (x as { then?: unknown }).then === "function") fail("health() trả Promise (phải đồng bộ)");
      const v = x as ReturnType<Source["health"]>;
      if (!STATUSES.has(v.status) || !(v.consecutiveFailures >= 0)) fail(`health() trả trạng thái lạ: ${JSON.stringify(v)}`);
    }
    const ms = performance.now() - t0;
    await stopLikeHost(h, f);
    if (f.emits.length !== e0 || f.healthReports.length !== r0) fail("health() gây emit/reportHealth");
    if (ms > 200) fail(`health() quá chậm (${ms.toFixed(0)} ms / 1000 lần) — có I/O?`);
  },

  /**
   * Đồng hồ giả: khi lỗi, mỗi nextRetryAt báo lên ∈ [now, now + capMs]; sau khi lành và lỗi lại, lần thử đầu ≤ now + baseMs
   * (đặt lại sau thành công); stop() trong lúc đang backoff hủy mọi timer (không rò handle) và không emit sau đó.
   */
  async backoffAndStop(factory: SourceFactory, o: ContractOptions = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      const h = await factory();
      const b = h.source.backoff;
      const f = makeFakeContext(h.source.id, () => Date.now());
      const baseline = vi.getTimerCount();
      await h.source.start(f.ctx);
      if (h.induceFailure) {
        h.induceFailure();
        await vi.advanceTimersByTimeAsync(o.advanceMs ?? b.capMs * 8);
        const retries = f.healthReports.filter((r) => r.nextRetryAt !== undefined);
        if (retries.length === 0) fail("đang lỗi nhưng không báo nextRetryAt");
        for (const r of retries) if (r.nextRetryAt! < r.at || r.nextRetryAt! > r.at + b.capMs) fail(`nextRetryAt ngoài [now, now+cap]: ${r.nextRetryAt! - r.at} ms`);
        if (h.heal) {
          h.heal();
          await vi.advanceTimersByTimeAsync(b.capMs + 1);
          const mark = f.healthReports.length;
          h.induceFailure();
          await vi.advanceTimersByTimeAsync(b.capMs + 1);
          const first = f.healthReports.slice(mark).find((r) => r.nextRetryAt !== undefined);
          if (!first) fail("lỗi lại sau khi lành nhưng không báo nextRetryAt");
          else if (first.nextRetryAt! - first.at > b.baseMs) fail(`backoff không đặt lại sau thành công: ${first.nextRetryAt! - first.at} ms > base ${b.baseMs}`);
        }
      }
      await stopLikeHost(h, f);
      const leaked = vi.getTimerCount() - baseline;
      if (leaked > 0) fail(`stop() để lại ${leaked} timer`);
      await vi.advanceTimersByTimeAsync(b.capMs * 4);
      if (f.emits.some((e) => e.afterStop) || f.healthReports.some((r) => r.afterStop)) fail("có emit/reportHealth sau stop (timer backoff chưa hủy)");
    } finally {
      vi.useRealTimers();
    }
  },
};

/** Đăng ký bộ test hợp đồng cho một nguồn. */
export function runSourceContract(name: string, factory: SourceFactory, o: ContractOptions = {}): void {
  describe(`hợp đồng nguồn: ${name}`, () => {
    it("khai báo hợp lệ (backoff full-jitter, cap ≥ base)", async () => { await expect(contractChecks.declaration(factory)).resolves.toBeUndefined(); });
    it("start/stop lũy đẳng, khởi động lại được", async () => { await expect(contractChecks.startStopIdempotent(factory)).resolves.toBeUndefined(); });
    it("không emit sau stop", async () => { await expect(contractChecks.noEmitAfterStop(factory, o)).resolves.toBeUndefined(); });
    it("catchUp hai lần liên tiếp cùng kết quả", async () => { await expect(contractChecks.catchUpIdempotent(factory)).resolves.toBeUndefined(); });
    it("health() đồng bộ, không I/O, không phát sự kiện", async () => { await expect(contractChecks.healthIsPure(factory)).resolves.toBeUndefined(); });
    it("backoff trong biên, đặt lại sau thành công; stop giữa backoff hủy timer", async () => { await expect(contractChecks.backoffAndStop(factory, o)).resolves.toBeUndefined(); });
  });
}
