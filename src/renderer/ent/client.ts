// Client IPC M5-ui: "game" (preload do người tích hợp thêm) và "media" (đã có; kênh M5 cộng thêm).
// Dùng cầu window.island.<ns> trực tiếp (như profiles/client.ts): "game" chưa có trong IslandNsName (global.d.ts, file chung).
// Thiếu cầu → mọi lời gọi reject, giao diện hiện trạng thái lỗi/không khả dụng thay vì vỡ.
import type { GameState, LyricsSourceInfo, MediaSessionBrief, PlayRecord, BreakKind } from "../../core/ent-types";

export type EntNs = "game" | "media";

function bridge(ns: EntNs): IslandNsBridge | undefined {
  return (globalThis as unknown as { window?: { island?: Record<string, IslandNsBridge | undefined> } }).window?.island?.[ns];
}

function proxy<T extends object>(ns: EntNs): T {
  return new Proxy({} as T, {
    // "then" → undefined: client không bị coi là Promise khi await.
    get: (_t, name) => (typeof name === "string" && name !== "then"
      ? (...args: unknown[]) => { const b = bridge(ns); return b ? b.invoke(name, ...args) : Promise.reject(new Error(`${ns} bridge missing`)); }
      : undefined),
  });
}

/** Đăng ký sự kiện đẩy "<ns>:<event>". Thiếu cầu → hàm hủy rỗng. */
export function onEnt<T>(ns: EntNs, event: string, cb: (data: T) => void): () => void {
  const b = bridge(ns);
  return b ? b.on(event, cb as (d: unknown) => void) : () => {};
}

/** Chữ ký khớp GAME_CHANNELS. */
export interface GameApi {
  state(): Promise<GameState>;
  hud(on: boolean): Promise<boolean>;
  snoozeBreak(kind: BreakKind, minutes: number): Promise<boolean>;
  doneBreak(kind: BreakKind): Promise<boolean>;
  history(): Promise<PlayRecord[]>;
  clearHistory(): Promise<boolean>;
}
/** Chữ ký khớp MEDIA_CHANNELS_M5 (qua ns "media"). */
export interface MediaM5Api {
  sessions(): Promise<MediaSessionBrief[]>;
  select(sessionId: string | null): Promise<boolean>;
  lyricsOffset(trackKey: string, ms: number): Promise<boolean>;
  lyricsSources(): Promise<LyricsSourceInfo[]>;
}

export const game = proxy<GameApi>("game");
export const mediaM5 = proxy<MediaM5Api>("media");

/** Lệnh phát/dừng/trước/sau qua kênh cũ media:cmd (lỗi nuốt: nút không bao giờ làm vỡ giao diện). */
export function sendMediaCmd(cmd: "toggle" | "next" | "prev"): void {
  const inv = (globalThis as unknown as { window?: { island?: { invoke?: (c: string, ...a: unknown[]) => Promise<unknown> } } }).window?.island?.invoke;
  if (inv) void Promise.resolve(inv("media:cmd", cmd)).catch(() => undefined);
}

/** Đọc cài đặt tổng (settings:get) để lấy features.ent. Lỗi → null. */
export async function readFeatures(): Promise<Record<string, unknown> | null> {
  const inv = (globalThis as unknown as { window?: { island?: { invoke?: (c: string) => Promise<unknown> } } }).window?.island?.invoke;
  if (!inv) return null;
  try {
    const r = (await inv("settings:get")) as { settings?: { features?: Record<string, unknown> } } | null;
    return r?.settings?.features ?? null;
  } catch { return null; }
}
