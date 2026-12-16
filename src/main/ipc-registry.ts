import type { IpcMainInvokeEvent } from "electron";
import type { ModuleHost } from "./modules/host";
import type { Settings } from "./settings";

/**
 * Sổ đăng ký IPC theo tính năng (Phase 0). Mỗi agent đăng ký kênh trong file riêng src/main/features/<f>.ts
 * qua `register(ctx)`; index.ts chỉ gọi `registerFeatures(FEATURES, …)` một lần.
 *
 * Bảo đảm: kênh phải nằm trong tiền tố được cấp (features/index.ts, do Phase 0/người tích hợp giữ), đúng định dạng,
 * không trùng kênh đã có. Feature lỗi khi đăng ký → gỡ mọi kênh nó đã đăng ký, ghi lỗi, feature khác vẫn chạy.
 * Tham số IPC luôn là `unknown`: feature tự kiểm tra kiểu/độ dài/whitelist.
 */

/** Phần của ipcMain mà registry dùng (để test bằng đối tượng giả). */
export interface IpcLike {
  handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface FeatureContext {
  readonly id: string;
  settings(): Settings;
  /** Khung module (để đọc trạng thái/dữ liệu module; đăng ký module mới qua modules/index.ts). */
  host: ModuleHost;
  /** Như ipcMain.handle, nhưng kiểm tiền tố + trùng tên. */
  handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void;
  /** Gửi sự kiện main → cửa sổ island (kênh trong tiền tố, renderer nghe bằng window.island.<ns>.on). */
  send(channel: string, data?: unknown): void;
  /** Gửi tới mọi cửa sổ (island, Cài đặt, launcher). */
  broadcast(channel: string, data?: unknown): void;
  log(msg: string): void;
}

export interface FeatureDef {
  id: string;
  /** Tiền tố kênh được cấp, dạng "calendar:". */
  prefixes: readonly string[];
  register(ctx: FeatureContext): void | Promise<void>;
}

export interface RegistryDeps {
  ipc: IpcLike;
  settings(): Settings;
  host: ModuleHost;
  sendIsland(channel: string, data?: unknown): void;
  broadcast(channel: string, data?: unknown): void;
  log(msg: string): void;
}

export type FeatureStatus = { ok: true; channels: string[] } | { ok: false; error: string; channels: string[] };

const CHANNEL = /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9:-]*$/;
const MAX_CHANNEL = 64;

function checkChannel(def: FeatureDef, channel: string) {
  if (typeof channel !== "string" || channel.length > MAX_CHANNEL || !CHANNEL.test(channel)) throw new Error(`[${def.id}] tên kênh không hợp lệ: "${channel}"`);
  if (!def.prefixes.some((p) => channel.startsWith(p))) throw new Error(`[${def.id}] kênh "${channel}" nằm ngoài tiền tố được cấp (${def.prefixes.join(", ")})`);
}

export async function registerFeatures(defs: readonly FeatureDef[], deps: RegistryDeps): Promise<Record<string, FeatureStatus>> {
  const out: Record<string, FeatureStatus> = {};
  for (const def of defs) {
    const channels: string[] = [];
    const ctx: FeatureContext = {
      id: def.id,
      settings: deps.settings,
      host: deps.host,
      handle(channel, fn) {
        checkChannel(def, channel);
        try { deps.ipc.handle(channel, fn); }
        catch (e) { throw new Error(`[${def.id}] kênh "${channel}" đã có handler khác (${(e as Error).message})`); }
        channels.push(channel);
      },
      send(channel, data) { checkChannel(def, channel); deps.sendIsland(channel, data); },
      broadcast(channel, data) { checkChannel(def, channel); deps.broadcast(channel, data); },
      log: (m) => deps.log(`[${def.id}] ${m}`),
    };
    try {
      await def.register(ctx);
      out[def.id] = { ok: true, channels: [...channels] };
    } catch (e) {
      for (const c of channels) { try { deps.ipc.removeHandler(c); } catch { /* bỏ qua */ } }
      const error = (e as Error)?.message ?? String(e);
      deps.log(`[${def.id}] LỖI đăng ký IPC: ${error}`);
      out[def.id] = { ok: false, error, channels: [] };
    }
  }
  return out;
}
