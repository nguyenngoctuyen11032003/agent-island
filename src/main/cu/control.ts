/**
 * Giữ pha điều khiển máy (core/cu/control.ts) trong main. Ba nguồn đổ vào: trạng thái phiên, việc của trợ lý, việc đang khởi động.
 * Người nghe (đồng bộ): kênh cu:control, giữ island không bị ẩn, bỏ tiêu điểm bàn phím. Không import electron.
 */
import { controlPhase, type CuControlView, type CuStatusView } from "../../core/cu";
import type { AgentRunView } from "../../core/agent-mode";

let cu: CuStatusView | null = null;
let run: AgentRunView | null = null;
let opening = false;
let view: CuControlView = { phase: "idle" };
const listeners = new Set<(v: CuControlView) => void>();

function apply(): void {
  const phase = controlPhase({ cu, run, opening });
  if (phase === view.phase) return;
  view = { phase };
  for (const cb of listeners) { try { cb(view); } catch { /* người nghe lỗi không ảnh hưởng phiên */ } }
}
export const controlView = (): CuControlView => view;
export function onControlChange(cb: (v: CuControlView) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
export function controlCu(s: CuStatusView): void { cu = s; apply(); }
export function controlRun(v: AgentRunView): void { run = v; apply(); }
export function controlOpening(on: boolean): void { opening = on; apply(); }
