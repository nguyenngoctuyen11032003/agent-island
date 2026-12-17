/**
 * Logic của các kênh `lnc:*` tách khỏi Electron: kiểm chặt tham số `unknown`, kiểm phím tắt. Test bằng đối tượng giả (tests/launcher-v2/channels.test.ts).
 * features/lnc.ts chỉ nối các hàm này vào ipcMain và vào Electron thật.
 */
import { isValidAccelerator, sameAccelerator } from "../../core/hotkey";
import { LAUNCHER_QUERY_MAX_CHARS, type LauncherResponse, type LauncherRunResult } from "../../core/m8-types";
import type { LauncherEngine } from "./engine";

export type HotkeyReason = "invalid" | "duplicate" | "taken";
export interface HotkeyCheck { ok: boolean; reason?: HotkeyReason }

export interface HotkeyEnv {
  /** Phím Launcher đang dùng. */
  own: string;
  /** Các phím tắt khác của app (đã cấu hình). */
  others: readonly string[];
  /** Phím đã được app đăng ký (bất kể cho việc gì). */
  isRegistered(acc: string): boolean;
  /** Thử đăng ký thật: true nếu được (rồi gỡ ngay), false nếu bị ứng dụng khác giữ. */
  tryRegister(acc: string): boolean;
}

export function checkHotkeyWith(acc: unknown, env: HotkeyEnv): HotkeyCheck {
  if (typeof acc !== "string" || !isValidAccelerator(acc)) return { ok: false, reason: "invalid" };
  if (acc === "") return { ok: true }; // tắt phím
  if (env.own && sameAccelerator(env.own, acc)) return { ok: true }; // chính phím Launcher đang dùng
  // Trùng phím khác của app: KHÔNG thử đăng ký (đăng ký rồi gỡ sẽ làm mất phím của chức năng kia).
  if (env.others.some((o) => o && sameAccelerator(o, acc)) || env.isRegistered(acc)) return { ok: false, reason: "duplicate" };
  let free = false;
  try { free = env.tryRegister(acc); } catch { free = false; }
  return free ? { ok: true } : { ok: false, reason: "taken" };
}

export interface ChannelEnv {
  engine: LauncherEngine;
  enabled(): boolean;
  vi(): boolean;
  indexing(): boolean;
  hide(): void;
  resumeIndex(): void;
  status(): unknown;
  reindex(): void;
  clearUsage(): Promise<void>;
  hotkey(acc: unknown): HotkeyCheck;
}

/** Trả các hàm xử lý theo tên kênh (không có tiền tố "lnc:"). Ném lỗi khi tham số sai kiểu. */
export function createChannels(env: ChannelEnv) {
  return {
    async query(q: unknown, seq?: unknown): Promise<LauncherResponse> {
      if (typeof q !== "string") throw new TypeError("lnc:query: câu gõ phải là chuỗi");
      const s = typeof seq === "number" && Number.isSafeInteger(seq) && seq >= 0 ? seq : undefined;
      if (q.length > LAUNCHER_QUERY_MAX_CHARS) return { seq: s ?? 0, mode: "search", groups: [], indexing: env.indexing(), note: env.vi() ? "Câu gõ quá dài." : "Query is too long." };
      if (!env.enabled()) return env.engine.query("", s);
      env.resumeIndex();
      return env.engine.query(q, s);
    },
    async run(id: unknown, opts?: unknown): Promise<LauncherRunResult> {
      if (typeof id !== "string" || id.length === 0 || id.length > 64) throw new TypeError("lnc:run: id không hợp lệ");
      if (opts !== undefined && (opts === null || typeof opts !== "object" || Array.isArray(opts))) throw new TypeError("lnc:run: tùy chọn phải là đối tượng");
      const o = (opts ?? {}) as Record<string, unknown>;
      for (const k of Object.keys(o)) if (k !== "alt" && k !== "confirm") throw new TypeError(`lnc:run: tùy chọn lạ "${k}"`);
      if ((o.alt !== undefined && typeof o.alt !== "boolean") || (o.confirm !== undefined && typeof o.confirm !== "boolean")) throw new TypeError("lnc:run: alt/confirm phải là boolean");
      const r = await env.engine.run(id, { alt: o.alt === true, confirm: o.confirm === true });
      if (r.close) env.hide();
      return r;
    },
    hide(): void { env.hide(); env.engine.reset(); },
    status(): unknown { return env.status(); },
    reindex(): unknown { env.reindex(); return env.status(); },
    async clearUsage(): Promise<{ ok: true }> { await env.clearUsage(); return { ok: true }; },
    checkHotkey(acc: unknown): HotkeyCheck { return env.hotkey(acc); },
  };
}
