import { useCallback, useEffect, useState } from "react";
import type { AgentAvailability, AgentModeSettings, AgentRunView } from "../../core/agent-mode";

/** Cầu IPC "work" của chế độ làm việc (main/features/work.ts). Thiếu cầu → lời gọi reject, giao diện coi là không khả dụng (ẩn lối vào). */
export interface WorkStatus { availability: AgentAvailability; run: AgentRunView | null; settings: AgentModeSettings }
export type StartOpts = { cwd: string; level: "ask" | "edits" | "full"; cu: boolean; route: "cli" | "api" };
export type StartOutcome = { ok: true; id: string } | { ok: false; code: string; message?: string };

const bridge = () => (globalThis as unknown as { window?: { island?: { work?: { invoke?: (n: string, ...a: unknown[]) => Promise<unknown>; on?: (e: string, cb: (d: any) => void) => () => void } } } }).window?.island?.work;

export const workApi = {
  status: () => (bridge()?.invoke ? (bridge()!.invoke!("status") as Promise<WorkStatus>) : Promise.reject(new Error("bridge missing"))),
  start: (task: string, o: StartOpts) => bridge()!.invoke!("start", task, o) as Promise<StartOutcome>,
  send: (text: string) => bridge()!.invoke!("send", text) as Promise<{ ok: boolean }>,
  stop: () => bridge()!.invoke!("stop") as Promise<boolean>,
  decide: (permId: number, d: "allow" | "deny") => bridge()!.invoke!("decide", permId, d, {}) as Promise<boolean>,
  pickDir: () => bridge()!.invoke!("pick-dir") as Promise<string | null>,
  on: (cb: (v: AgentRunView) => void) => bridge()?.on?.("state", cb) ?? (() => undefined),
};

/** Trạng thái chế độ làm việc cho giao diện: khả dụng + phiên hiện tại (cập nhật theo sự kiện work:state). */
export function useWork(): { status: WorkStatus | null; run: AgentRunView | null; refresh(): Promise<void>; failed: boolean } {
  const [status, setStatus] = useState<WorkStatus | null>(null);
  const [run, setRun] = useState<AgentRunView | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    try { const s = await workApi.status(); setStatus(s); setRun(s.run); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => {
    let alive = true;
    void workApi.status().then((s) => { if (alive) { setStatus(s); setRun(s.run); } }, () => { if (alive) setFailed(true); });
    const off = workApi.on((v) => { if (alive) setRun(v); });
    return () => { alive = false; off(); };
  }, []);
  return { status, run, refresh, failed };
}
