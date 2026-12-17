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
  /**
   * Gọi lại mỗi khi cài đặt được lưu (mới, cũ). So sánh phần của bạn, ví dụ
   * fragmentOf(next, calendar) !== fragmentOf(prev, calendar), rồi áp dụng (đổi chu kỳ tải, bật/tắt…). Trả về hàm hủy.
   */
  onSettings(cb: (next: Settings, prev: Settings) => void): () => void;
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
  /** Đăng ký nghe thay đổi cài đặt (index.ts gọi sau mỗi lần lưu). */
  onSettings(cb: (next: Settings, prev: Settings) => void): () => void;
  /**
   * M10 / 14.6 (phòng thủ nhiều lớp): kiểm nguồn của MỖI lời gọi kênh feature (trang của app, khung chính, cửa sổ của app).
   * `false` => handler không chạy, Promise bị reject. Vắng => không kiểm ở lớp này (lớp `guardIpcMain` quanh ipcMain vẫn kiểm).
   */
  trust?(e: unknown, channel: string): boolean;
}

export interface RegistryOptions {
  /** register() chạy quá thời gian này → feature bị đánh dấu lỗi, không chặn khởi động. Mặc định 5000 ms. */
  timeoutMs?: number;
}

export type FeatureStatus = { ok: true; channels: string[] } | { ok: false; error: string; channels: string[] };

const CHANNEL = /^[a-z][a-z0-9-]*:[a-zA-Z0-9][a-zA-Z0-9:-]*$/;
const MAX_CHANNEL = 64;

function checkChannel(def: FeatureDef, channel: string) {
  if (typeof channel !== "string" || channel.length > MAX_CHANNEL || !CHANNEL.test(channel)) throw new Error(`[${def.id}] tên kênh không hợp lệ: "${channel}"`);
  if (!def.prefixes.some((p) => channel.startsWith(p))) throw new Error(`[${def.id}] kênh "${channel}" nằm ngoài tiền tố được cấp (${def.prefixes.join(", ")})`);
}

/**
 * Đăng ký mọi feature SONG SONG, mỗi feature có hạn chót riêng: một feature chậm/treo không làm chậm feature khác
 * hay việc mở cửa sổ. register() nên đồng bộ; việc chậm (mạng, PowerShell) để chạy nền sau khi đăng ký kênh.
 */
export async function registerFeatures(defs: readonly FeatureDef[], deps: RegistryDeps, opts: RegistryOptions = {}): Promise<Record<string, FeatureStatus>> {
  const timeoutMs = opts.timeoutMs ?? 5000;
  const results = await Promise.all(defs.map((def) => registerOne(def, deps, timeoutMs)));
  return Object.fromEntries(defs.map((d, i) => [d.id, results[i]!]));
}

async function registerOne(def: FeatureDef, deps: RegistryDeps, timeoutMs: number): Promise<FeatureStatus> {
  const channels: string[] = [];
  const unsubs: Array<() => void> = [];
  let dead = false;
  const alive = () => { if (dead) throw new Error(`[${def.id}] đã quá hạn/lỗi khi đăng ký, không nhận thêm kênh`); };
  const ctx: FeatureContext = {
    id: def.id,
    settings: deps.settings,
    host: deps.host,
    handle(channel, fn) {
      alive();
      checkChannel(def, channel);
      // Lỗi trong handler: ghi log kèm id feature (đã có tên kênh), rồi ném tiếp để renderer nhận reject như ipcMain bình thường.
      const wrapped = (e: IpcMainInvokeEvent, ...args: unknown[]) => {
        if (deps.trust && !deps.trust(e, channel)) throw new Error(`[${def.id}] IPC bị từ chối: nguồn không phải trang của app (${channel})`);
        const fail = (err: unknown) => { deps.log(`[${def.id}] lỗi ở ${channel}: ${(err as Error)?.message ?? String(err)}`); throw err; };
        try { const r = fn(e, ...args); return r instanceof Promise ? r.catch(fail) : r; } catch (err) { return fail(err); }
      };
      try { deps.ipc.handle(channel, wrapped); }
      catch (e) { throw new Error(`[${def.id}] kênh "${channel}" đã có handler khác (${(e as Error).message})`); }
      channels.push(channel);
    },
    send(channel, data) { checkChannel(def, channel); deps.sendIsland(channel, data); },
    broadcast(channel, data) { checkChannel(def, channel); deps.broadcast(channel, data); },
    log: (m) => deps.log(`[${def.id}] ${m}`),
    onSettings(cb) {
      alive();
      const off = deps.onSettings((n, p) => { try { cb(n, p); } catch (err) { deps.log(`[${def.id}] lỗi khi áp cài đặt: ${(err as Error)?.message ?? String(err)}`); } });
      unsubs.push(off);
      return off;
    },
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(() => def.register(ctx)),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`register() quá hạn ${timeoutMs} ms (timeout)`)), timeoutMs); }),
    ]);
    return { ok: true, channels: [...channels] };
  } catch (e) {
    dead = true;
    for (const c of channels) { try { deps.ipc.removeHandler(c); } catch { /* bỏ qua */ } }
    for (const off of unsubs) { try { off(); } catch { /* bỏ qua */ } }
    const error = (e as Error)?.message ?? String(e);
    deps.log(`[${def.id}] LỖI đăng ký IPC: ${error}`);
    return { ok: false, error, channels: [] };
  } finally {
    clearTimeout(timer);
  }
}
