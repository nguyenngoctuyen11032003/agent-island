// Dò tiếng nói cho một lượt ghi âm: ưu tiên luồng riêng (vad-worker.ts), chưa sẵn sàng hoặc hỏng thì tính tại chỗ như cũ.
import { SileroVad, type VadModel } from "../core/stt-vad";
import type { FrameVad } from "../core/stt-turn";
import type { VadIn, VadOut } from "./vad-worker";

export interface VadWorkerLike { postMessage(m: VadIn): void; onmessage: ((e: MessageEvent<VadOut>) => void) | null; onerror: ((e: never) => void) | null; terminate?(): void }

export interface VadStream {
  /** Bộ dò để đưa cho TurnTracker: chỉ gọi `turn.push(d)` bên trong `run` của đúng khối `d` đó. */
  vad: FrameVad;
  /** Tính xong khối `d` thì gọi `run`, luôn đúng thứ tự đưa vào. Tính tại chỗ thì `run` chạy ngay. */
  push(d: Float32Array, run: () => void): void;
  end(): void;
}

/** Còn khối chờ mà luồng riêng im lặng lâu hơn mức này: coi như hỏng (hạn dài nhất của lượt nói chỉ chạy khi có trả lời). */
const STALL_MS = 2000;

export class VadHost {
  private w: VadWorkerLike | null = null;
  private ready = false;
  private readonly bornAt = performance.now();
  private nextId = 1;
  private live = new Map<number, { probs(p: number[]): void; dead(): void }>();
  constructor(private readonly model: VadModel, bytes: Uint8Array, make: () => VadWorkerLike | null) {
    try {
      const w = make();
      if (!w) return;
      this.w = w;
      w.onmessage = ({ data }) => { if (data.type === "ready") { this.ready = data.ok; if (!data.ok) this.w = null; } else this.live.get(data.id)?.probs(data.p); };
      w.onerror = () => this.fail();
      w.postMessage({ type: "model", bytes });
    } catch { this.w = null; }
  }

  /** Bỏ luồng riêng: mọi lượt đang mở chuyển sang tính tại chỗ. */
  private fail() {
    const w = this.w, l = [...this.live.values()];
    this.w = null; this.ready = false; this.live.clear();
    try { w?.terminate?.(); } catch { /* đã chết */ }
    l.forEach((s) => s.dead());
  }

  /** Đã biết chắc dùng luồng riêng hay tính tại chỗ. Luồng riêng mất vài chục ms để dựng; quá 2 s chưa trả lời thì thôi chờ, tính tại chỗ. */
  get settled(): boolean { return this.ready || !this.w || performance.now() - this.bornAt > 2000; }

  open(): VadStream {
    const w = this.ready ? this.w : null;
    let local: SileroVad | null = w ? null : new SileroVad(this.model);
    if (!w) return { vad: local!, push: (_d, run) => run(), end: () => {} };
    const id = this.nextId++;
    const wait: Array<() => void> = [];
    let probs: number[] = [], ended = false, since = 0; // since: lần trả lời gần nhất, hoặc lúc bắt đầu có khối chờ
    this.live.set(id, {
      probs: (p) => { const run = wait.shift(); if (!run || ended) return; since = performance.now(); probs = p; run(); },
      // Luồng riêng chết giữa lượt: tính nốt phần đang chờ tại chỗ, lượt nói không bị treo.
      dead: () => { local = new SileroVad(this.model); if (!ended) for (const run of wait.splice(0)) run(); },
    });
    return {
      vad: { frame: (f) => (local ? local.frame(f) : probs.shift() ?? 0), reset: () => {} },
      push: (d, run) => {
        if (!local && !ended) { if (!wait.length) since = performance.now(); else if (performance.now() - since > STALL_MS) this.fail(); }
        if (local) { run(); return; }
        wait.push(run); w.postMessage({ type: "push", id, d });
      },
      end: () => { if (ended) return; ended = true; wait.length = 0; this.live.delete(id); if (!local) w.postMessage({ type: "end", id }); },
    };
  }
}

export const makeVadWorker = (): VadWorkerLike | null =>
  typeof Worker === "function" ? (new Worker(new URL("./vad-worker.ts", import.meta.url), { type: "module" }) as unknown as VadWorkerLike) : null;
