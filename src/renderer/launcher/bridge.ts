// Cầu nối giữa Launcher và main. Kênh mới `lnc:*` (hợp đồng M8); lớp tương thích rơi về kênh cũ `launcher:query/run/hide` khi chưa nối.
import type { LauncherResponse, LauncherRunResult } from "../../core/m8-types";
import { legacyToResponse, normalizeResponse } from "./model";

export interface RunOpts { alt: boolean; confirm: boolean }
export interface LncBridge {
  query(q: string, seq: number): Promise<LauncherResponse>;
  run(id: string, opts: RunOpts): Promise<LauncherRunResult>;
  hide(): Promise<void>;
  /** true khi đang dùng kênh cũ (chưa có backend M8). */
  readonly legacy: boolean;
}

/** Phần của `window.island` mà cầu nối cần (tiêm được để test bằng bridge giả). */
export interface IslandLike {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  lnc?: { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T> };
}

const errMsg = (e: unknown): string => String((e as Error)?.message ?? e);
/** Electron báo kênh chưa đăng ký bằng chữ này: tức backend M8 chưa nối, dùng kênh cũ. */
export const isMissingHandler = (e: unknown): boolean => /no handler registered/i.test(errMsg(e));

function normalizeRun(raw: unknown): LauncherRunResult {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ok = r.ok === true;
  return { ok, message: typeof r.message === "string" ? r.message.slice(0, 300) : "", close: typeof r.close === "boolean" ? r.close : ok };
}

export function createLncBridge(island: IslandLike | undefined = typeof window === "undefined" ? undefined : window.island): LncBridge {
  let legacy = !island?.lnc;
  const bridge: LncBridge = {
    get legacy() { return legacy; },
    async query(q, seq) {
      if (!island) throw new Error("island bridge missing");
      if (!legacy) {
        try { return normalizeResponse(await island.lnc!.invoke("query", q, seq), seq); }
        catch (e) { if (!isMissingHandler(e)) throw e; legacy = true; }
      }
      return legacyToResponse(await island.invoke("launcher:query", q), seq);
    },
    async run(id, opts) {
      if (!island) throw new Error("island bridge missing");
      if (!legacy) {
        try { return normalizeRun(await island.lnc!.invoke("run", id, { alt: opts.alt, confirm: opts.confirm })); }
        catch (e) { if (!isMissingHandler(e)) throw e; legacy = true; }
      }
      const n = Number(id);
      const r = await island.invoke<{ ok?: boolean; message?: string }>("launcher:run", Number.isFinite(n) ? n : id, opts.alt);
      const ok = r?.ok !== false;
      return { ok, message: typeof r?.message === "string" ? r.message : "", close: ok };
    },
    async hide() {
      if (!island) return;
      if (!legacy) {
        try { await island.lnc!.invoke("hide"); return; }
        catch (e) { if (!isMissingHandler(e)) throw e; legacy = true; }
      }
      await island.invoke("launcher:hide");
    },
  };
  return bridge;
}
