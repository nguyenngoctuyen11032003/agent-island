import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./call";
import { bulkTargets, buildEnv, connectPlan, type ConnectEnv, type ConnectPlan } from "./connectItems";
import type { StepCtx } from "./ctx";
import type { ConnectId } from "./model";
import { OnbUnavailableError, type ConnectSnapshot, type MicTestResult } from "./onbApi";

export type ItemCall = { status: "idle" | "loading" | "ok" } | { status: "error"; message: string; fixKey?: string };
/** Cài hook Claude/Codex = đồng ý dùng agent lập trình: bật chức năng Agent nếu đang tắt (cài mới mặc định ẩn). */
async function enableAgents(c: StepCtx): Promise<void> { if (c.view.modules.agents !== true) await c.save({ modules: { agents: true } }); }

const IDLE_CALL: ItemCall = { status: "idle" };

/** Lỗi có kèm khóa cách khắc phục (mỗi mục có một dòng "Cách khắc phục"). */
export class FixableError extends Error {
  constructor(message: string, public readonly fixKey: string) { super(message); this.name = "FixableError"; }
}

export interface ConnectSystem {
  loading: boolean;
  /** Không đọc được trạng thái máy (hiện lỗi + Thử lại). */
  error: string | null;
  env: ConnectEnv;
  plan: ConnectPlan;
  calls: Readonly<Record<ConnectId, ItemCall>>;
  refresh(): Promise<void>;
  /** Bật một mục (một chạm). Trả true nếu thành công. Mục chỉ có đường vào cài đặt thì mở trang đó. */
  enable(id: ConnectId): Promise<boolean>;
  enableAll(): Promise<{ ok: number; total: number }>;
  bulkBusy: boolean;
  bulkResult: { ok: number; total: number } | null;
  micResult: MicTestResult | null;
}

const IDLE_ALL = { autostart: IDLE_CALL, claude: IDLE_CALL, codex: IDLE_CALL, notif: IDLE_CALL, mic: IDLE_CALL, calendar: IDLE_CALL, inbox: IDLE_CALL } as const;

/**
 * Trạng thái + hành động của bước "Kết nối nhanh". Trạng thái đọc THẬT từ hệ thống qua api.connectSnapshot
 * (làm mới sau mỗi lần bật, giữ bản cũ trên màn hình trong lúc đọc để không nhấp nháy). Mỗi mục có trạng thái gọi riêng;
 * lỗi một mục không chặn mục khác và luôn thoát trạng thái "đang bật" (không treo).
 */
export function useConnectSystem(ctx: StepCtx): ConnectSystem {
  const { t, api } = ctx;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const [snap, setSnap] = useState<ConnectSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [calls, setCalls] = useState<Record<ConnectId, ItemCall>>({ ...IDLE_ALL });
  const [micChecked, setMicChecked] = useState(false);
  const [micResult, setMicResult] = useState<MicTestResult | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ ok: number; total: number } | null>(null);
  const alive = useRef(true);
  const busy = useRef(new Set<ConnectId>());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await ctxRef.current.api.connectSnapshot();
      if (!alive.current) return;
      setSnap(s); setError(null);
    } catch (e) {
      if (!alive.current) return;
      setError(errorText(e, ctxRef.current.t("cSnapErr")));
    } finally { if (alive.current) setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const env = buildEnv(snap, { claudeHookInstalled: ctx.view.claudeHookInstalled, notifOn: ctx.view.notifOn, modules: ctx.view.modules, micChecked, agentsOn: ctx.view.modules.agents === true || ctx.state.agents });
  const plan = connectPlan(env, ctx.state.connect);

  const set = (id: ConnectId, c: ItemCall) => { if (alive.current) setCalls((p) => ({ ...p, [id]: c })); };

  const doEnable = async (id: ConnectId): Promise<void> => {
    const c = ctxRef.current;
    const tt = c.t;
    switch (id) {
      case "autostart": {
        await c.save({ autostart: true });
        const s = await c.api.connectSnapshot();
        if (alive.current) setSnap(s);
        const a = s.env?.autostart;
        if (a && !a.on) throw new FixableError(a.blocked ? tt("aBlocked") : tt("aErr"), "aFix");
        break;
      }
      case "claude": await enableAgents(c); await c.api.installClaudeHook().catch((e) => { throw new FixableError(errorText(e, tt("kErr")), "kFix"); }); c.reload(); break;
      case "codex": {
        await enableAgents(c);
        const r = await c.api.installCodexHook().catch((e) => { throw new FixableError(errorText(e, tt("xInstallErr")), "xFix"); });
        if (r.message === "nodeMissing") throw new FixableError(tt("xNodeMissing"), "xFix");
        break;
      }
      case "notif":
        await c.save({ modules: { notifications: true }, features: { notifications: { mirrorConsent: true, mirrorWindows: true } } }).catch((e) => { throw new FixableError(errorText(e, tt("nSaveErr")), "nFix"); });
        break;
      case "mic": {
        const r = await c.api.testMic();
        setMicResult(r);
        if (!r.ok) {
          const k = r.reason === "denied" ? ["mDenied", "mDeniedFix"] : r.reason === "noDevice" ? ["mNoDevice", "mNoDeviceFix"] : r.reason === "busy" ? ["mBusy", "mBusyFix"] : ["mUnknown", "mUnknownFix"];
          throw new FixableError(tt(k[0] as "mDenied"), k[1] as string);
        }
        if (alive.current) setMicChecked(true);
        break;
      }
      case "calendar":
        if (c.view.modules.calendar !== true) await c.save({ modules: { calendar: true } });
        c.openSettings?.("calendar");
        break;
      case "inbox": c.openSettings?.("inbox"); break;
    }
    c.dispatch({ type: "setConnect", id, value: "on" });
  };

  const enable = async (id: ConnectId): Promise<boolean> => {
    if (busy.current.has(id)) return false;
    busy.current.add(id);
    set(id, { status: "loading" });
    try {
      await doEnable(id);
      set(id, { status: "ok" });
      await refresh();
      return true;
    } catch (e) {
      const message = e instanceof OnbUnavailableError ? t("tryUnavailable") : errorText(e, t("cSnapErr"));
      set(id, { status: "error", message, ...(e instanceof FixableError ? { fixKey: e.fixKey } : {}) });
      return false;
    } finally { busy.current.delete(id); }
  };

  const enableAll = async () => {
    if (bulkBusy) return { ok: 0, total: 0 };
    const targets = bulkTargets(plan);
    setBulkBusy(true); setBulkResult(null);
    let ok = 0;
    // Tuần tự: hai mục cùng ghi settings.json/hook không chạy chồng nhau.
    for (const id of targets) if (await enable(id)) ok++;
    const res = { ok, total: targets.length };
    if (alive.current) { setBulkBusy(false); setBulkResult(res); }
    return res;
  };

  return { loading, error, env, plan, calls, refresh, enable, enableAll, bulkBusy, bulkResult, micResult };
}
