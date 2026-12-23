/**
 * RPC dòng JSON tới một PowerShell thường trú (script.ts). Mỗi yêu cầu `{"id":n,"op":"…",…}` nhận đúng một dòng
 * `{"id":n,"ok":true,"data":…}` hoặc `{"id":n,"ok":false,"error":"<mã>"}`. Dòng đầu tiên `{"ready":true}` báo đã biên dịch xong C#.
 *
 * Bảo đảm: không lệnh nào treo quá hạn (timeout → giết worker, lần sau spawn lại vì PowerShell xử lý tuần tự,
 * một lệnh kẹt sẽ chặn mọi lệnh sau); PowerShell chết → mọi lệnh đang chờ bị từ chối ngay; chết liên tục thì
 * tạm ngưng spawn để không đốt CPU.
 *
 * Mỗi lúc chỉ MỘT lệnh nằm ở worker, lệnh sau chờ tới lượt: hạn chót của từng lệnh tính từ lúc nó thật sự chạy. Gửi dồn thì đồng hồ
 * của lệnh ngắn (dò âm thanh, 8 s) chạy trong lúc lệnh dài hợp lệ (bật hotspot, tới 30 s) còn đang làm, và giết oan cả worker.
 */

export interface ProcLike {
  stdin: { write(s: string): boolean };
  kill(): void;
  on(ev: "exit", cb: () => void): void;
}
/** Tạo tiến trình; `onLine` nhận từng dòng stdout (đã cắt khoảng trắng, bỏ dòng rỗng). */
export type Spawner = (onLine: (line: string) => void) => ProcLike;

export class RpcError extends Error {
  constructor(readonly code: string) { super(code); this.name = "RpcError"; }
}

export interface RpcOptions { readyTimeoutMs?: number; defaultTimeoutMs?: number }

interface Pending { resolve(v: unknown): void; reject(e: RpcError): void; timer?: ReturnType<typeof setTimeout>; msg: string; timeoutMs: number }

const CRASH_WINDOW_MS = 60_000;
const CRASH_LIMIT = 3;
const COOLDOWN_MS = 30_000;

export class PsRpc {
  private proc: ProcLike | null = null;
  private ready = false;
  private readyTimer?: ReturnType<typeof setTimeout>;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** Lệnh đã nhận nhưng chưa gửi (worker chưa ready hoặc đang bận lệnh trước). */
  private queued: number[] = [];
  /** Lệnh đang nằm ở worker. */
  private running: number | null = null;
  private crashes: number[] = [];
  private pausedUntil = 0;
  private readonly readyTimeoutMs: number;
  private readonly defaultTimeoutMs: number;

  constructor(private readonly spawner: Spawner, opts: RpcOptions = {}) {
    this.readyTimeoutMs = opts.readyTimeoutMs ?? 20_000;
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? 8_000;
  }

  call(op: string, args: Record<string, unknown> = {}, timeoutMs = this.defaultTimeoutMs): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (Date.now() < this.pausedUntil) return reject(new RpcError("worker-failed"));
      if (!this.proc && !this.start()) return reject(new RpcError("worker-failed"));
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject, msg: JSON.stringify({ id, op, ...args }), timeoutMs });
      this.queued.push(id);
      this.pump();
    });
  }

  stop(): void {
    const p = this.proc;
    this.proc = null;
    this.failAll("worker-failed");
    try { p?.kill(); } catch { /* đã chết */ }
  }

  private start(): boolean {
    this.ready = false;
    let proc: ProcLike;
    try { proc = this.spawner((l) => { if (this.proc === proc) this.onLine(l); }); }
    catch { this.noteCrash(); return false; }
    this.proc = proc;
    proc.on("exit", () => {
      if (this.proc !== proc) return; // đã bị thay / dừng có chủ ý
      this.proc = null;
      this.noteCrash();
      this.failAll("worker-failed");
    });
    this.readyTimer = setTimeout(() => { if (!this.ready && this.proc === proc) this.kill("worker-failed"); }, this.readyTimeoutMs);
    return true;
  }

  private onLine(line: string) {
    let m: unknown;
    try { m = JSON.parse(line); } catch { return; } // cảnh báo / rác của PowerShell
    if (!m || typeof m !== "object") return;
    const r = m as { ready?: unknown; id?: unknown; ok?: unknown; data?: unknown; error?: unknown };
    if (r.ready === true) {
      if (this.ready) return;
      this.ready = true;
      clearTimeout(this.readyTimer);
      this.pump();
      return;
    }
    if (typeof r.id !== "number") return;
    const p = this.pending.get(r.id);
    if (!p) return;
    this.pending.delete(r.id);
    clearTimeout(p.timer);
    if (this.running === r.id) { this.running = null; this.pump(); }
    if (r.ok === true) p.resolve(r.data);
    else p.reject(new RpcError(typeof r.error === "string" && r.error ? r.error.slice(0, 200) : "error"));
  }

  /** Gửi lệnh kế tiếp nếu worker đang rảnh. */
  private pump() {
    if (!this.ready || this.running !== null) return;
    const id = this.queued.shift();
    if (id !== undefined) this.send(id);
  }

  private send(id: number) {
    const p = this.pending.get(id);
    if (!p || !this.proc) return;
    this.running = id;
    p.timer = setTimeout(() => this.kill("timeout"), p.timeoutMs);
    try { this.proc.stdin.write(p.msg + "\n"); }
    catch { this.kill("worker-failed"); }
  }

  /** Giết worker đang kẹt; mọi lệnh đang chờ (xếp sau lệnh kẹt) bị từ chối với `code`. */
  private kill(code: string) {
    const p = this.proc;
    this.proc = null;
    this.failAll(code);
    this.noteCrash();
    try { p?.kill(); } catch { /* đã chết */ }
  }

  private failAll(code: string) {
    clearTimeout(this.readyTimer);
    this.ready = false;
    this.queued = [];
    this.running = null;
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) { clearTimeout(p.timer); p.reject(new RpcError(code)); }
  }

  private noteCrash() {
    const now = Date.now();
    this.crashes = [...this.crashes.filter((t) => now - t < CRASH_WINDOW_MS), now];
    if (this.crashes.length >= CRASH_LIMIT) { this.pausedUntil = now + COOLDOWN_MS; this.crashes = []; }
  }
}
