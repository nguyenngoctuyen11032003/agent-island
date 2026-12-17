/**
 * Module `liveactivity` (MainModule theo modules/host.ts) — cầu nối kho activity → trọng tài/tab Live.
 *  - `start(ctx)`: đọc cài đặt `la`; CHỈ khi `enabled` mới mở cổng và chạy connector. Tắt thì không cổng, không timer, không connector.
 *  - Mỗi lần kho đổi: `ctx.emit` các activity mới/đổi (khóa ổn định `la:<source>:<id>`), `ctx.remove` cái đã mất, `ctx.setData({ activities })`.
 *    Activity `privacy:"private"` vẫn được emit; trường `privacy` nằm trong `data` để renderer che (maskPrivate).
 *  - `reconfigure(cfg)` áp cài đặt mới (đổi cổng → mở lại; tắt → đóng cổng, xóa activity, dừng connector).
 * Mọi thao tác bất đồng bộ được xếp hàng tuần tự để bật/tắt nhanh không để lại cổng mồ côi.
 */
import { toActivity } from "../../core/la-map";
import type { LaSettings } from "../../core/m9-types";
import { DEFAULT_LA_SETTINGS } from "../../core/m9-types";
import type { MainModule, ModuleContext } from "../modules/host";
import { fragmentOf } from "../settings-fragments";
import laFragment from "../settings-fragments/la";
import type { LaServer } from "./server";
import type { LaService } from "./service";
import type { LaSupervisor } from "./supervisor";

export const LA_MODULE_ID = "liveactivity";

export interface LaServerStatus { enabled: boolean; listening: boolean; port?: number; error?: string }
export interface LaModule extends MainModule {
  reconfigure(cfg: LaSettings): Promise<void>;
  serverStatus(): LaServerStatus;
  /** Cài đặt đang áp. */
  config(): LaSettings;
  /** Cổng thật đang nghe (kể cả khi cấu hình port = 0). */
  server(): LaServer | undefined;
}
export interface LaModuleOpts {
  service: LaService;
  supervisor: LaSupervisor;
  createServer(port: number): LaServer;
  log?(msg: string): void;
  /** Gọi khi trạng thái cổng đổi (để đẩy `status`). */
  onStatus?(): void;
}

export function createLaModule(o: LaModuleOpts): LaModule {
  const log = (m: string): void => { try { o.log?.(m); } catch { /* bỏ qua */ } };
  let ctx: ModuleContext | undefined;
  let cfg: LaSettings = DEFAULT_LA_SETTINGS;
  let started = false;
  let server: LaServer | undefined;
  let serverCfgPort: number | undefined;
  let error: string | undefined;
  let unsub: (() => void) | undefined;
  let chain: Promise<void> = Promise.resolve();
  const emitted = new Map<string, number>();

  const publish = (): void => {
    const c = ctx;
    if (!c || !started) return;
    const views = o.service.views();
    const live = new Set<string>();
    for (const v of views) {
      const a = toActivity(v);
      live.add(a.key);
      if (emitted.get(a.key) !== v.updatedAt) { emitted.set(a.key, v.updatedAt); c.emit(a); }
    }
    for (const k of [...emitted.keys()]) if (!live.has(k)) { emitted.delete(k); c.remove(k); }
    c.setData({ activities: views });
  };

  const closeServer = async (): Promise<void> => {
    const s = server;
    server = undefined; serverCfgPort = undefined;
    if (s) { try { await s.close(); } catch { /* đang đóng */ } }
  };
  const openServer = async (port: number): Promise<void> => {
    error = undefined;
    const s = o.createServer(port);
    try {
      await s.listen();
      server = s; serverCfgPort = port;
    } catch (e) {
      error = (e as Error)?.message ?? "Không mở được cổng";
      log(`không mở được cổng: ${error}`);
    }
  };

  const applyNow = async (next: LaSettings): Promise<void> => {
    cfg = next;
    if (!started) return;
    if (!next.enabled) {
      await closeServer();
      error = undefined;
      await o.supervisor.apply(next); // dừng mọi connector (settings.enabled = false)
      o.service.clear();
    } else {
      if (server && serverCfgPort !== next.port) await closeServer();
      if (!server) await openServer(next.port);
      await o.supervisor.apply(next);
    }
    o.onStatus?.();
    publish();
  };
  const enqueue = (next: LaSettings): Promise<void> => {
    const p = chain.then(() => applyNow(next));
    chain = p.catch(() => { /* lỗi đã ghi log; hàng đợi tiếp tục */ });
    return p;
  };

  return {
    id: LA_MODULE_ID,
    requiredPermissions: [],
    async start(c) {
      ctx = c;
      started = true;
      unsub?.();
      unsub = o.service.onChange(publish);
      await enqueue(fragmentOf(c.settings(), laFragment));
    },
    async stop() {
      started = false;
      unsub?.(); unsub = undefined;
      await chain;
      await closeServer();
      await o.supervisor.stopAll();
      o.service.clear();
      emitted.clear();
      error = undefined;
      ctx = undefined;
      o.onStatus?.();
    },
    reconfigure: enqueue,
    serverStatus: () => ({ enabled: cfg.enabled && started, listening: server?.listening() === true, ...(server?.port() !== undefined ? { port: server.port() as number } : {}), ...(error !== undefined ? { error } : {}) }),
    config: () => cfg,
    server: () => server,
  };
}
