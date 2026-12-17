import { describe, expect, it } from "vitest";
import { backoffDelay } from "../../src/core/inbox-health";
import type { RawInboxItem, SourceHealth } from "../../src/core/inbox-types";
import type { BackoffPolicy, CatchUpResult, Source, SourceContext } from "../../src/main/inbox/source";
import { contractChecks, mulberry32, runSourceContract, type SourceFactory } from "./helpers/source-contract";

/** Nguồn mẫu "đúng hợp đồng": hỏi định kỳ, backoff full-jitter khi lỗi, catchUp phát lại cùng backlog (id ổn định). */
class FakePollingSource implements Source {
  readonly id = "fake:poll";
  readonly type = "fake";
  readonly channel = "api" as const;
  readonly reliability = "high" as const;
  readonly requiredPermissions: string[] = [];
  backoff: BackoffPolicy = { baseMs: 100, capMs: 2000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: true };
  failing = false;
  protected ctx?: SourceContext;
  protected timer?: ReturnType<typeof setTimeout>;
  protected running = false;
  protected attempt = 0;
  protected seq = 0;
  protected status: SourceHealth["status"] = "starting";
  constructor(protected rand: () => number = mulberry32(1), protected pollMs = 20) {}

  protected backlog(): RawInboxItem[] {
    return [1, 2, 3].map((i) => ({ sourceId: this.id, channel: this.channel, kind: "message", externalId: `b${i}`, receivedAt: 1_700_000_000_000 + i, senderName: "An", body: `tin ${i}` }));
  }
  async start(ctx: SourceContext): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.ctx = ctx;
    this.schedule(this.pollMs);
  }
  protected schedule(ms: number) { this.timer = setTimeout(() => void this.poll(), ms); }
  protected nextDelay(): number { return backoffDelay(this.attempt - 1, this.backoff, this.rand); }
  protected onSuccess() { this.attempt = 0; }
  protected async poll(): Promise<void> {
    this.timer = undefined;
    const ctx = this.ctx;
    if (!this.running || !ctx) return;
    if (this.failing) {
      this.attempt++;
      const d = this.nextDelay();
      this.status = "degraded";
      ctx.reportHealth({ status: "degraded", reason: "offline", nextRetryAt: ctx.now() + d });
      this.schedule(d);
      return;
    }
    this.onSuccess();
    this.status = "ok";
    ctx.reportHealth({ status: "ok" });
    ctx.touchSuccess();
    this.seq++;
    await ctx.emit({ sourceId: this.id, channel: this.channel, kind: "message", externalId: `live${this.seq}`, receivedAt: ctx.now(), senderName: "Bình", body: `mới ${this.seq}` });
    if (this.running) this.schedule(this.pollMs);
  }
  async stop(): Promise<void> {
    this.running = false;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
  health(): Omit<SourceHealth, "counters" | "sourceId"> {
    return { status: this.status, connectionMode: "giả", reliability: this.reliability, consecutiveFailures: this.attempt };
  }
  async catchUp(): Promise<CatchUpResult> {
    if (!this.running || !this.ctx) return { fetched: 0, complete: false, error: "unknown" };
    const items = this.backlog();
    await this.ctx.emitBatch(items);
    return { fetched: items.length, complete: true };
  }
}

const good: SourceFactory = () => {
  const s = new FakePollingSource();
  return { source: s, induceFailure: () => { s.failing = true; }, heal: () => { s.failing = false; } };
};

runSourceContract("FakePollingSource (mẫu)", good);

describe("bộ kiểm hợp đồng bắt được nguồn sai", () => {
  it("khai báo backoff sai", async () => {
    const f: SourceFactory = () => { const s = new FakePollingSource(); s.backoff = { ...s.backoff, capMs: 10 }; return { source: s }; };
    await expect(contractChecks.declaration(f)).rejects.toThrow(/backoff/);
  });
  it("stop không hủy timer ⇒ rò handle", async () => {
    class Leaky extends FakePollingSource { override async stop() { this.running = false; } }
    const f: SourceFactory = () => { const s = new Leaky(); return { source: s, induceFailure: () => { s.failing = true; } }; };
    await expect(contractChecks.backoffAndStop(f)).rejects.toThrow(/timer/);
  });
  it("vẫn emit sau stop", async () => {
    class Zombie extends FakePollingSource { override async stop() { /* quên dừng */ } }
    await expect(contractChecks.noEmitAfterStop(() => ({ source: new Zombie() }))).rejects.toThrow(/sau khi stop/);
  });
  it("catchUp không lũy đẳng (id thay đổi mỗi lần)", async () => {
    let n = 0;
    class Flaky extends FakePollingSource { protected override backlog() { n++; return super.backlog().map((x) => ({ ...x, externalId: `${x.externalId}-${n}` })); } }
    await expect(contractChecks.catchUpIdempotent(() => ({ source: new Flaky() }))).rejects.toThrow(/catchUp/);
  });
  it("health() bất đồng bộ", async () => {
    class AsyncHealth extends FakePollingSource { override health() { return Promise.resolve(super.health()) as never; } }
    await expect(contractChecks.healthIsPure(() => ({ source: new AsyncHealth() }))).rejects.toThrow(/Promise/);
  });
  it("backoff vượt cap", async () => {
    class Wild extends FakePollingSource { protected override nextDelay() { return this.backoff.capMs * 3; } }
    const f: SourceFactory = () => { const s = new Wild(); return { source: s, induceFailure: () => { s.failing = true; } }; };
    await expect(contractChecks.backoffAndStop(f)).rejects.toThrow(/nextRetryAt ngoài/);
  });
  it("backoff không đặt lại sau thành công", async () => {
    class Sticky extends FakePollingSource { protected override onSuccess() { /* quên đặt lại attempt */ } }
    const f: SourceFactory = () => { const s = new Sticky(() => 0.99); return { source: s, induceFailure: () => { s.failing = true; }, heal: () => { s.failing = false; } }; };
    await expect(contractChecks.backoffAndStop(f)).rejects.toThrow(/đặt lại/);
  });
});
