// Client IPC "trouble" (kênh = TROUBLE_CHANNELS trong core/trouble-model.ts). Dùng cầu window.island.trouble; thiếu cầu → lời gọi reject (giao diện hiện lỗi + Thử lại).
// Kết quả luôn được kiểm lại dạng (parseResult): dữ liệu lạ không làm vỡ giao diện.
import { GOTO_PAGES, parseResult, type CheckResult, type FixAction, type GotoFix, type MainFix, type TroubleId, isGotoFix } from "../../core/trouble-model";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
type Bridge = { invoke?: Invoke };

export interface TroubleApi {
  run(id: TroubleId): Promise<CheckResult>;
  /** Chạy một hành động sửa: `open-*`/`replace-island` qua main; `goto-*` chuyển trang Cài đặt. Trả true nếu làm được. */
  fix(action: FixAction): Promise<boolean>;
}

function bridge(): Bridge | undefined {
  return (globalThis as unknown as { window?: { island?: { trouble?: Bridge } } }).window?.island?.trouble;
}
function rawInvoke(): Invoke | undefined {
  const i = (globalThis as unknown as { window?: { island?: { invoke?: Invoke } } }).window?.island?.invoke;
  return typeof i === "function" ? i : undefined;
}

export function createTroubleApi(invoke?: Invoke, goto?: (hash: string) => Promise<unknown>): TroubleApi {
  const call: Invoke = invoke ?? ((name, ...a) => { const b = bridge(); return b && typeof b.invoke === "function" ? b.invoke(name, ...a) : Promise.reject(new Error("bridge missing")); });
  const go = goto ?? ((hash: string) => { const r = rawInvoke(); return r ? r("app:settings", hash) : Promise.reject(new Error("bridge missing")); });
  return {
    run: async (id) => {
      const r = parseResult(await call("run", id));
      if (!r || r.id !== id) throw new Error("bad result");
      return r;
    },
    fix: async (action) => {
      if (isGotoFix(action)) { try { await go(GOTO_PAGES[action as GotoFix]); return true; } catch { return false; } }
      try { const r = await call("fix", action as MainFix); return !!r && typeof r === "object" && (r as { ok?: unknown }).ok === true; } catch { return false; }
    },
  };
}
