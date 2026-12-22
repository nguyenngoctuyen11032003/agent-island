// Mặt vẽ của quả cầu: ưu tiên luồng riêng (orb-worker.ts); máy/trình duyệt không hỗ trợ hoặc worker lỗi thì vẽ tại chỗ như cũ.
import { drawOrb, type OrbPalette } from "./orb-draw";
import type { OrbParams } from "../../core/orb-model";
import type { OrbWorkerIn, OrbWorkerOut } from "./orb-worker";

export interface OrbSurface {
  /** Vẽ một khung `size`×`size` logic ở độ phân giải `px`. Luồng vẽ còn bận thì chỉ giữ khung MỚI NHẤT (không dồn hàng đợi). */
  draw(p: OrbParams, pal: OrbPalette, t: number, px: number): void;
  dispose(): void;
}

interface Pool { w: Worker; ready: boolean; dead: boolean; waiting: Set<() => void>; acks: Map<number, () => void> }
let pool: Pool | null | undefined;
let nextId = 1;

function getPool(): Pool | null {
  if (pool !== undefined) return pool;
  try {
    if (typeof Worker !== "function" || typeof HTMLCanvasElement === "undefined" || !("transferControlToOffscreen" in HTMLCanvasElement.prototype)) return (pool = null);
    const w = new Worker(new URL("./orb-worker.ts", import.meta.url), { type: "module" });
    const made: Pool = { w, ready: false, dead: false, waiting: new Set(), acks: new Map() };
    const settle = () => { const f = [...made.waiting]; made.waiting.clear(); f.forEach((x) => x()); };
    w.onmessage = ({ data }: MessageEvent<OrbWorkerOut>) => {
      if (data.type === "ready") { made.ready = true; settle(); } else made.acks.get(data.id)?.();
    };
    w.onerror = () => { made.dead = true; settle(); };
    return (pool = made);
  } catch { return (pool = null); }
}

/** Canvas đã chuyển quyền cho worker thì không lấy lại được: nhớ theo phần tử để gắn lại (React chạy effect hai lần) vẫn dùng tiếp. */
const transferred = new WeakMap<HTMLCanvasElement, { id: number; refs: number }>();

export function createOrbSurface(cv: HTMLCanvasElement, size: number, onReady: () => void): OrbSurface {
  const p = getPool();
  let ctx: CanvasRenderingContext2D | null = null;
  let held: { id: number; refs: number } | null = transferred.get(cv) ?? null;
  let busy = false, gone = false;
  let next: Extract<OrbWorkerIn, { type: "draw" }> | null = null;

  const send = (m: Extract<OrbWorkerIn, { type: "draw" }>) => { busy = true; p!.w.postMessage(m); };
  const listen = (id: number) => p!.acks.set(id, () => { busy = false; if (next && !gone) { const m = next; next = null; send(m); } });
  const local = () => { ctx = cv.getContext("2d", { alpha: true }); };
  const attach = () => {
    if (gone) return;
    if (!p || p.dead) { local(); onReady(); return; }
    try {
      const off = cv.transferControlToOffscreen();
      held = { id: nextId++, refs: 1 };
      transferred.set(cv, held);
      p.w.postMessage({ type: "attach", id: held.id, canvas: off } satisfies OrbWorkerIn, [off]);
      listen(held.id);
    } catch { local(); }
    onReady();
  };

  if (held && p && !p.dead) { held.refs++; listen(held.id); }
  else if (p && !p.ready && !p.dead) p.waiting.add(attach);
  else if (p && !p.dead) queueMicrotask(attach);
  else local();

  return {
    draw(params, pal, t, px) {
      if (held && p) {
        const m = { type: "draw" as const, id: held.id, size, p: params, pal, t, px };
        // Tham số bị tái dùng mỗi khung: khung chờ phải giữ bản sao.
        if (busy) next = { ...m, p: structuredClone(params) }; else send(m);
        return;
      }
      if (!ctx) return; // đang đợi worker sẵn sàng (vài chục ms); onReady sẽ vẽ lại
      if (cv.width !== px) { cv.width = px; cv.height = px; }
      const k = px / size;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      drawOrb(ctx, size, params, pal, t);
    },
    dispose() {
      gone = true; next = null;
      p?.waiting.delete(attach);
      const h = held;
      if (!h || !p) return;
      h.refs--;
      queueMicrotask(() => { if (h.refs <= 0 && transferred.get(cv) === h) { transferred.delete(cv); p.acks.delete(h.id); p.w.postMessage({ type: "drop", id: h.id } satisfies OrbWorkerIn); } });
    },
  };
}
