import type { ServerResponse } from "node:http";
import { sanitizeCodexDecision } from "../adapters/codex";
import type { PermissionExtras } from "../core/permission-info";
import { shorten } from "../core/redact";
import type { PermissionView } from "../core/types";

/**
 * Các mối nối nhỏ của người tích hợp (src/main/index.ts), tách ra để kiểm thử được mà không cần Electron.
 */

/** Phần của BrowserWindow cần để gửi an toàn. */
export interface SendTarget {
  isDestroyed(): boolean;
  webContents: { isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void; reload(): void };
}

/** Cửa sổ còn sống (kể cả renderer). Timer chạy sau khi cửa sổ đã đóng không được gọi vào đối tượng đã huỷ. */
export function alive<T extends SendTarget>(w: T | null | undefined): w is T {
  return !!w && !w.isDestroyed() && !w.webContents.isDestroyed();
}

/** webContents.send chỉ khi cửa sổ còn sống; trả true nếu đã gửi. */
export function safeSend(w: SendTarget | null | undefined, channel: string, ...args: unknown[]): boolean {
  if (!alive(w)) return false;
  try { w.webContents.send(channel, ...args); return true; } catch { return false; }
}

/** webContents.reload chỉ khi cửa sổ còn sống. */
export function safeReload(w: SendTarget | null | undefined): boolean {
  if (!alive(w)) return false;
  try { w.webContents.reload(); return true; } catch { return false; }
}

/** Phần của ServerResponse mà PermissionBroker dùng. */
export interface ResLike {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
  on(ev: "close", fn: () => void): unknown;
  /** Trạng thái kết nối của response gốc (nếu có): PermissionBroker dùng để biết hook đã bỏ đi chưa. */
  readonly destroyed?: boolean;
  readonly writableEnded?: boolean;
  readonly socket?: { destroyed?: boolean } | null;
}

/**
 * Bọc kết nối của hook Codex: PermissionBroker viết câu trả lời kiểu Claude Code, ở đây dịch sang đúng schema Codex
 * (codexDecisionOutput qua sanitizeCodexDecision): allow/deny giữ lại, "{}" (hết hạn / để terminal hỏi) → chuỗi rỗng.
 */
export function codexResponse<T extends ResLike>(res: T): T {
  let status = 200;
  const wrap: ResLike = {
    writeHead: (s: number) => { status = s; return wrap; },
    end: (body?: string) => {
      const out = sanitizeCodexDecision(String(body ?? ""));
      res.writeHead(status, out ? { "content-type": "application/json" } : { "content-type": "text/plain" });
      res.end(out);
      return wrap;
    },
    on: (ev: "close", fn: () => void) => { res.on(ev, fn); return wrap; },
    // Getter: trạng thái phải đọc mới mỗi lần (kết nối có thể chết sau khi bọc).
    get destroyed() { return res.destroyed; },
    get writableEnded() { return res.writableEnded; },
    get socket() { return res.socket; },
  };
  return wrap as T;
}

/** Ghi đè phần hiển thị của một yêu cầu quyền bằng thông tin riêng của Codex (codexPermissionExtras). */
export function applyCodexExtras(req: PermissionView, x: PermissionExtras): PermissionView {
  for (const k of ["truncated", "diff", "added", "removed", "questions", "always", "link"] as const) delete req[k];
  Object.assign(req, {
    target: shorten(x.detail, 80),
    detail: x.detail,
    danger: x.danger,
    ...(x.truncated ? { truncated: true } : {}),
    ...(x.diff ? { diff: x.diff } : {}),
    ...(x.added !== undefined ? { added: x.added } : {}),
    ...(x.removed !== undefined ? { removed: x.removed } : {}),
    ...(x.link ? { link: x.link } : {}),
  });
  return req;
}

/** Bộ nhớ đệm nhỏ: originator của rollout Codex không đổi trong suốt phiên, khỏi đọc file mỗi sự kiện. */
export function memoOriginator(read: (path: string | undefined) => string | undefined, max = 100) {
  const cache = new Map<string, string | undefined>();
  return (path: unknown): string | undefined => {
    if (typeof path !== "string" || !path) return undefined;
    if (cache.has(path)) return cache.get(path);
    const v = read(path);
    // Chưa đọc được (file chưa ghi xong dòng đầu): không lưu, lần sau thử lại.
    if (v !== undefined) {
      if (cache.size >= max) cache.delete(cache.keys().next().value as string);
      cache.set(path, v);
    }
    return v;
  };
}

/** argv của lần mở thứ hai chỉ là mảng chuỗi; mọi thứ khác bị bỏ (dữ liệu từ tiến trình khác). */
export function cleanArgv(argv: unknown): string[] {
  return Array.isArray(argv) ? argv.filter((a): a is string => typeof a === "string").slice(0, 64) : [];
}
