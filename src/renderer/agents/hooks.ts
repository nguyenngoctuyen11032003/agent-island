// Hook dữ liệu M6-session: tải một lần, nghe sự kiện đẩy "agentx:changed", thăm dò thưa để không lệ thuộc việc main có đẩy hay không.
// Thiếu cầu IPC → trạng thái "error" và dữ liệu rỗng (tab Agent vẫn chạy bình thường, chỉ không có cảnh báo/tóm tắt).
import { useCallback, useEffect, useRef, useState } from "react";
import { agentxApi, EMPTY_STATE, onAgentx, sanitizeState, type AgentxState } from "./client";
import { setVisibleInterval } from "../visible-interval";

export type AgentxStatus = "loading" | "ready" | "error";
export const POLL_MS = 30_000;

export interface AgentxApi {
  status: AgentxStatus;
  state: AgentxState;
  reload(): void;
  dismiss(id: string): Promise<boolean>;
  pin(sessionId: string, on: boolean): Promise<boolean>;
  rename(sessionId: string, name: string): Promise<boolean>;
  hideOld(hours: number): Promise<boolean>;
  /** Hẹn nhắc lại phiên Cần bạn sau `minutes` phút (0 = bỏ hẹn). */
  snooze(sessionId: string, minutes: number): Promise<boolean>;
  setView(patch: { groupByProject?: boolean; onlyNeedsMe?: boolean; sortMode?: "status" | "project" | "recent" }): Promise<boolean>;
}

/** Kết quả IPC → true chỉ khi main trả đúng `true` (hoặc `{ ok: true }`); lỗi/từ chối → false, không ném. */
const okOf = (p: Promise<unknown>): Promise<boolean> => p.then((r) => r === true || (!!r && typeof r === "object" && (r as { ok?: unknown }).ok === true), () => false);

export function useAgentx(enabled = true): AgentxApi {
  const [status, setStatus] = useState<AgentxStatus>("loading");
  const [state, setState] = useState<AgentxState>(EMPTY_STATE);
  const [tick, setTick] = useState(0);
  const pushed = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const apply = (x: unknown) => { const s = sanitizeState(x); if (s && live) { setState(s); setStatus("ready"); } return !!s; };
    const load = () => {
      const before = pushed.current;
      Promise.resolve().then(() => agentxApi.insights()).then((x) => { if (live && pushed.current === before) apply(x); }, () => { if (live) setStatus((s) => (s === "ready" ? s : "error")); });
    };
    const off = onAgentx("changed", (x) => { pushed.current++; apply(x); });
    load();
    const stopPoll = setVisibleInterval(load, POLL_MS);
    return () => { live = false; off(); stopPoll(); };
  }, [enabled, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const dismiss = useCallback(async (id: string) => {
    const ok = await okOf(agentxApi.dismissInsight(id));
    if (ok) setState((s) => ({ ...s, insights: s.insights.filter((i) => i.id !== id) }));
    return ok;
  }, []);
  const pin = useCallback((id: string, on: boolean) => okOf(agentxApi.pin(id, on)), []);
  const rename = useCallback((id: string, name: string) => okOf(agentxApi.rename(id, name)), []);
  const hideOld = useCallback((h: number) => okOf(agentxApi.hideOld(h)), []);
  const setView = useCallback((p: { groupByProject?: boolean; onlyNeedsMe?: boolean; sortMode?: "status" | "project" | "recent" }) => okOf(agentxApi.setView(p)), []);
  const snooze = useCallback((id: string, minutes: number) => okOf(agentxApi.snooze(id, minutes)), []);
  return { status, state, reload, dismiss, pin, rename, hideOld, setView, snooze };
}
