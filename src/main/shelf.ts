import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute } from "node:path";
import { isLocalPeer, lanAddress, qrSvg } from "./phone";

export const SHARE_LIFETIME_MS = 10 * 60 * 1000;
const MAX_ITEMS = 50;
const MAX_BAD_PER_MINUTE = 30;

import type { ShelfItem } from "../core/types";
export type { ShelfItem };
export interface ShareInfo { url: string; qr: string; expiresAt: number }

const safeStat = (p: string) => { try { return statSync(p); } catch { return null; } };

/** Tên tải về an toàn cho tiêu đề HTTP (bỏ ký tự điều khiển/nháy; thêm dạng RFC 5987 cho tiếng Việt). */
export function dispositionName(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\;]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const human = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

/** Kệ tạm: tham chiếu tệp (không sao chép), chia sẻ cho điện thoại qua mạng nội bộ bằng liên kết 10 phút. */
export class Shelf {
  items: ShelfItem[] = [];
  onChange: () => void = () => {};
  private shares = new Map<string, { itemId: string; expiresAt: number; timer: NodeJS.Timeout }>();
  private server: Server | null = null;
  private port = 0;
  private bad: number[] = [];

  constructor(private file: string | null = null, private address: () => string | null = lanAddress) {
    this.load();
  }

  private load() {
    if (!this.file) return;
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8")) as ShelfItem[];
      this.items = j.filter((i) => i && typeof i.path === "string" && isAbsolute(i.path)).slice(0, MAX_ITEMS).map((i) => ({ ...i, missing: !existsSync(i.path) }));
    } catch { this.items = []; }
  }

  private save() {
    if (!this.file) return;
    try { mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(this.file, JSON.stringify(this.items.map(({ missing: _m, ...i }) => i))); } catch { /* im lặng */ }
  }

  list(): ShelfItem[] {
    for (const i of this.items) i.missing = !existsSync(i.path);
    return this.items;
  }

  get(id: string) { return this.items.find((i) => i.id === id); }

  /** Thêm đường dẫn (tuyệt đối, tồn tại). Trả về các mục mới. Trùng đường dẫn thì bỏ qua. */
  add(paths: string[]): ShelfItem[] {
    const added: ShelfItem[] = [];
    for (const p of paths) {
      if (typeof p !== "string" || !isAbsolute(p) || this.items.some((i) => i.path.toLowerCase() === p.toLowerCase())) continue;
      const st = safeStat(p);
      if (!st || (!st.isFile() && !st.isDirectory())) continue;
      if (this.items.length >= MAX_ITEMS) break;
      const item: ShelfItem = { id: randomUUID(), name: basename(p), path: p, size: st.isFile() ? st.size : 0, dir: st.isDirectory(), addedAt: Date.now() };
      this.items.unshift(item);
      added.push(item);
    }
    if (added.length) { this.save(); this.onChange(); }
    return added;
  }

  remove(id: string) {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.id !== id);
    for (const [t, s] of this.shares) if (s.itemId === id) this.endShare(t);
    if (this.items.length !== before) { this.save(); this.onChange(); }
  }

  clear() {
    this.items = [];
    for (const t of [...this.shares.keys()]) this.endShare(t);
    this.save(); this.onChange();
  }

  /** Số liên kết đang sống. */
  get activeShares() { return this.shares.size; }

  async share(id: string, vi = true): Promise<ShareInfo> {
    const item = this.get(id);
    if (!item) throw new Error(vi ? "Không thấy mục này." : "Item not found.");
    const st = safeStat(item.path);
    if (!st || !st.isFile()) throw new Error(item.dir ? (vi ? "Chưa gửi được thư mục: hãy nén thành .zip trước." : "Folders can’t be sent yet: zip it first.") : (vi ? "Tệp không còn tồn tại." : "The file no longer exists."));
    const ip = this.address();
    if (!ip) throw new Error(vi ? "Không thấy mạng Wi-Fi/LAN nội bộ." : "No local Wi-Fi/LAN network found.");
    await this.ensureServer();
    const token = randomBytes(16).toString("base64url");
    const expiresAt = Date.now() + SHARE_LIFETIME_MS;
    const timer = setTimeout(() => this.endShare(token), SHARE_LIFETIME_MS);
    timer.unref();
    this.shares.set(token, { itemId: id, expiresAt, timer });
    const url = `http://${ip}:${this.port}/s/${token}`;
    return { url, qr: qrSvg(url), expiresAt };
  }

  private endShare(token: string) {
    const s = this.shares.get(token);
    if (!s) return;
    clearTimeout(s.timer);
    this.shares.delete(token);
    if (this.shares.size === 0) this.closeServer();
  }

  stop() {
    for (const t of [...this.shares.keys()]) this.endShare(t);
    this.closeServer();
  }

  /** Hai lần share cùng lúc phải chờ chung một lần mở cổng, không thì server đầu bị rò (nghe 0.0.0.0 mãi). */
  private starting: Promise<void> | null = null;

  private ensureServer(): Promise<void> {
    if (this.server) return Promise.resolve();
    this.starting ??= (async () => {
      const server = createServer((req, res) => this.handle(req, res));
      try {
        await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "0.0.0.0", resolve); });
        this.server = server;
        this.port = (server.address() as { port: number }).port;
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  private closeServer() {
    const s = this.server;
    this.server = null;
    if (s) { s.closeAllConnections?.(); s.close(); }
  }

  private findShare(token: string) {
    const want = Buffer.from(token);
    for (const [t, s] of this.shares) {
      const have = Buffer.from(t);
      if (have.length === want.length && timingSafeEqual(have, want) && s.expiresAt > Date.now()) return s;
    }
    return null;
  }

  private handle(req: IncomingMessage, res: ServerResponse) {
    const send = (code: number, body = "", headers: Record<string, string> = {}) => {
      res.writeHead(code, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...headers });
      res.end(body);
    };
    if (!isLocalPeer(req.socket.remoteAddress)) return send(403);
    const now = Date.now();
    this.bad = this.bad.filter((t) => now - t < 60_000);
    if (this.bad.length >= MAX_BAD_PER_MINUTE) return send(429);
    const m = /^\/s\/([A-Za-z0-9_-]{1,64})(\/download)?$/.exec((req.url ?? "").split("?")[0]!);
    const share = m ? this.findShare(m[1]!) : null;
    const item = share ? this.get(share.itemId) : undefined;
    if (!m || !share || !item) { this.bad.push(now); return send(404); }
    if (req.method !== "GET") return send(405);
    const st = safeStat(item.path);
    if (!st || !st.isFile()) return send(410);
    if (!m[2]) {
      const mins = Math.max(1, Math.ceil((share.expiresAt - now) / 60_000));
      return send(200, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(item.name)}</title><body style="margin:0;background:#111;color:#fff;font:16px system-ui,sans-serif"><main style="max-width:480px;margin:0 auto;padding:32px 20px"><h1 style="font-size:20px;word-break:break-all">${escapeHtml(item.name)}</h1><p style="color:#9a9aa1">${human(st.size)} · ${mins} min</p><a href="${m[0]}/download" style="display:block;text-align:center;padding:14px;border-radius:24px;background:#fff;color:#000;font-weight:600;text-decoration:none">Download</a></main>`, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" });
    }
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(st.size), "content-disposition": dispositionName(item.name), "cache-control": "no-store", "x-content-type-options": "nosniff" });
    const stream = createReadStream(item.path);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  }
}
