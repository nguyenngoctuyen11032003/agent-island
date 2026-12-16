import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { canonicalPayload, checkUrl, decideUpdate, hashMatches, parseManifest, type UpdateManifest, type UrlPolicy } from "../core/update-verify";
import type { MainModule, ModuleContext } from "./modules/host";

/**
 * Tự cập nhật "chỉ khi người dùng đồng ý" (Agent G). Không dùng electron-updater (chỉ đề xuất, xem NOTES/release.md).
 *  - check(): tải latest.json (chỉ https; http chỉ cho 127.0.0.1 khi kiểm thử), kiểm metadata + chữ ký, từ chối hạ cấp.
 *  - download(): chỉ khi người dùng bấm; tải vào thư mục riêng, băm SHA-256 khi tải, sai hash/kích thước → xóa.
 *  - install(): chỉ khi người dùng bấm; băm lại tệp ngay trước khi chạy, mở trình cài CÓ GIAO DIỆN (không /S), rồi thoát.
 * Module nền "updater" (mặc định tắt) = đồng ý kiểm tra định kỳ; nút "Kiểm tra ngay" = đồng ý một lần.
 */

/** Khóa công khai Ed25519 (base64 32 byte) để kiểm chữ ký latest.json. Rỗng = chưa cấu hình: chỉ kiểm SHA-256 qua HTTPS. */
export const UPDATE_PUBLIC_KEY = "";
export const DEFAULT_FEED = "https://github.com/nguyenngoctuyen11032003/agent-island/releases/latest/download/latest.json";

const FEED_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
const MAX_FEED_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;

export type SignatureState = "valid" | "not-configured";
export type ErrorCode = "bad-feed" | "network" | "bad-manifest" | "bad-signature" | "not-available" | "busy" | "size-mismatch" | "hash-mismatch" | "io" | "not-ready" | "launch-failed";

export type UpdateStatus =
  | { state: "idle"; current: string }
  | { state: "checking"; current: string }
  | { state: "up-to-date"; current: string; checkedAt: number; refused?: "downgrade" | "prerelease" | "invalid-current" }
  /** Feed trả 404/410: kho chưa có bản phát hành nào (hoặc repo private). Không phải lỗi: hiện trung tính. */
  | { state: "no-release"; current: string; checkedAt: number }
  | { state: "available"; current: string; checkedAt: number; version: string; notes?: string; releasedAt?: string; size: number; signature: SignatureState }
  | { state: "downloading"; current: string; version: string; received: number; total: number }
  | { state: "ready"; current: string; version: string; signature: SignatureState }
  | { state: "installing"; current: string; version: string }
  | { state: "error"; current: string; code: ErrorCode; message: string; canRetryDownload?: boolean };

export interface UpdaterDeps {
  currentVersion: string;
  feedUrl: string;
  downloadDir: string;
  /** Khóa công khai Ed25519 base64 (32 byte). Có khóa → bắt buộc chữ ký hợp lệ. */
  publicKey?: string;
  allowLoopbackHttp?: boolean;
  allowPrerelease?: () => boolean;
  /** Chạy trình cài có giao diện (main: spawn tách rời, mảng tham số, không shell). */
  launchInstaller(file: string): void | Promise<void>;
  quit(): void;
  onStatus?(s: UpdateStatus): void;
  fetch?: typeof fetch;
  now?: () => number;
}

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

export function verifyManifestSignature(m: UpdateManifest, publicKeyB64: string): boolean {
  try {
    const raw = Buffer.from(publicKeyB64, "base64");
    if (raw.length !== 32 || !m.sig) return false;
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: "der", type: "spki" });
    return verify(null, Buffer.from(canonicalPayload(m), "utf8"), key, Buffer.from(m.sig, "base64"));
  } catch {
    return false;
  }
}

export function sha256File(file: string): Promise<string> {
  return new Promise((ok, fail) => {
    const h = createHash("sha256");
    createReadStream(file).on("data", (c) => h.update(c)).on("error", fail).on("end", () => ok(h.digest("hex")));
  });
}

class UpdateError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly httpStatus?: number) { super(message); }
}

/** 404/410 từ feed = "chưa có bản phát hành" (GitHub trả 404 khi chưa có release hoặc repo private). */
export function isNoReleaseError(e: unknown): boolean {
  return e instanceof UpdateError && (e.httpStatus === 404 || e.httpStatus === 410);
}

export class UpdateService {
  private st: UpdateStatus;
  private manifest: UpdateManifest | null = null;
  private signature: SignatureState = "not-configured";
  private file: string | null = null;
  private busy = false;
  private readonly policy: UrlPolicy;

  constructor(private d: UpdaterDeps) {
    this.st = { state: "idle", current: d.currentVersion };
    this.policy = { allowLoopbackHttp: !!d.allowLoopbackHttp };
  }

  status(): UpdateStatus { return this.st; }

  private set(s: UpdateStatus): UpdateStatus {
    this.st = s;
    try { this.d.onStatus?.(s); } catch { /* người nghe lỗi không ảnh hưởng */ }
    return s;
  }

  private fail(e: unknown, extra: { canRetryDownload?: boolean } = {}): UpdateStatus {
    const code: ErrorCode = e instanceof UpdateError ? e.code : "network";
    const message = ((e as Error)?.message ?? String(e)).slice(0, 300);
    return this.set({ state: "error", current: this.d.currentVersion, code, message, ...extra });
  }

  private now() { return (this.d.now ?? Date.now)(); }

  /** fetch có kiểm từng bước chuyển hướng (không để server dẫn sang http/file/URL lạ). */
  private async get(url: string, signal: AbortSignal): Promise<Response> {
    const f = this.d.fetch ?? fetch;
    let u = url;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      if (!checkUrl(u, this.policy)) throw new UpdateError(i === 0 ? "bad-feed" : "network", `Chuyển hướng tới URL không được phép: ${u.slice(0, 120)}`);
      const res = await f(u, { redirect: "manual", signal });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new UpdateError("network", `Chuyển hướng thiếu location (${res.status})`);
        u = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok) throw new UpdateError("network", `HTTP ${res.status}`, res.status);
      return res;
    }
    throw new UpdateError("network", "Quá nhiều chuyển hướng");
  }

  private availableStatus(m: UpdateManifest): UpdateStatus {
    return { state: "available", current: this.d.currentVersion, checkedAt: this.now(), version: m.version, notes: m.notes, releasedAt: m.releasedAt, size: m.size, signature: this.signature };
  }

  async check(): Promise<UpdateStatus> {
    if (this.busy) return this.st;
    if (!checkUrl(this.d.feedUrl, this.policy)) return this.fail(new UpdateError("bad-feed", "Địa chỉ kiểm tra cập nhật không hợp lệ (cần https)"));
    this.busy = true;
    this.set({ state: "checking", current: this.d.currentVersion });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), FEED_TIMEOUT_MS);
    try {
      const res = await this.get(this.d.feedUrl, ac.signal);
      const text = await res.text();
      if (text.length > MAX_FEED_BYTES) throw new UpdateError("bad-manifest", "latest.json quá lớn");
      let json: unknown;
      try { json = JSON.parse(text); } catch { throw new UpdateError("bad-manifest", "latest.json không phải JSON"); }
      const parsed = parseManifest(json, this.policy);
      if (!parsed.ok) throw new UpdateError("bad-manifest", parsed.error);
      const m = parsed.manifest;
      if (this.d.publicKey) {
        if (!verifyManifestSignature(m, this.d.publicKey)) throw new UpdateError("bad-signature", "Chữ ký bản cập nhật không hợp lệ");
        this.signature = "valid";
      } else this.signature = "not-configured";
      const decision = decideUpdate({ current: this.d.currentVersion, manifest: m, allowPrerelease: this.d.allowPrerelease?.() ?? false });
      if (decision.action === "none") {
        this.manifest = null;
        return this.set({ state: "up-to-date", current: this.d.currentVersion, checkedAt: this.now(), ...(decision.reason !== "same" ? { refused: decision.reason } : {}) });
      }
      this.manifest = m;
      return this.set(this.availableStatus(m));
    } catch (e) {
      this.manifest = null;
      if (!ac.signal.aborted && isNoReleaseError(e)) return this.set({ state: "no-release", current: this.d.currentVersion, checkedAt: this.now() });
      return this.fail(ac.signal.aborted ? new UpdateError("network", "Hết thời gian chờ") : e);
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }
  }

  /** Tải bản đã kiểm (chỉ khi người dùng bấm). Sau lỗi tải có thể gọi lại (manifest được giữ). */
  async download(): Promise<UpdateStatus> {
    const m = this.manifest;
    const retry = this.st.state === "error" && this.st.canRetryDownload;
    if (!m || (this.st.state !== "available" && !retry)) return this.fail(new UpdateError("not-available", "Chưa có bản cập nhật để tải"));
    if (this.busy) return this.st;
    this.busy = true;
    const name = `Agent-Island-Setup-${m.version}.exe`;
    const part = join(this.d.downloadDir, name + ".part");
    const final = join(this.d.downloadDir, name);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      mkdirSync(this.d.downloadDir, { recursive: true });
      this.cleanOld(name);
      this.set({ state: "downloading", current: this.d.currentVersion, version: m.version, received: 0, total: m.size });
      const res = await this.get(m.url, ac.signal);
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 0 && declared !== m.size) throw new UpdateError("size-mismatch", "Kích thước tệp khác manifest");
      if (!res.body) throw new UpdateError("network", "Phản hồi rỗng");
      const h = createHash("sha256");
      const fh = await open(part, "w", 0o600);
      let received = 0, lastEmit = 0;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          received += chunk.length;
          if (received > m.size) throw new UpdateError("size-mismatch", "Tệp lớn hơn kích thước khai báo");
          h.update(chunk);
          await fh.write(chunk);
          const t = this.now();
          if (t - lastEmit > 150) { lastEmit = t; this.set({ state: "downloading", current: this.d.currentVersion, version: m.version, received, total: m.size }); }
        }
      } finally {
        await fh.close();
      }
      if (received !== m.size) throw new UpdateError("size-mismatch", "Tệp tải về thiếu dữ liệu");
      if (!hashMatches(m.sha256, h.digest("hex"))) throw new UpdateError("hash-mismatch", "SHA-256 không khớp: đã xóa tệp tải về");
      rmSync(final, { force: true });
      renameSync(part, final);
      this.file = final;
      return this.set({ state: "ready", current: this.d.currentVersion, version: m.version, signature: this.signature });
    } catch (e) {
      rmSync(part, { force: true });
      return this.fail(ac.signal.aborted ? new UpdateError("network", "Hết thời gian tải") : e, { canRetryDownload: true });
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }
  }

  /** Cài (chỉ khi người dùng bấm): băm lại tệp ngay trước khi chạy để chặn tệp bị tráo sau khi tải. */
  async install(): Promise<UpdateStatus> {
    const m = this.manifest, file = this.file;
    if (this.st.state !== "ready" || !m || !file) return this.fail(new UpdateError("not-ready", "Chưa có bản cập nhật đã kiểm tra"));
    try {
      const actual = await sha256File(file);
      if (!hashMatches(m.sha256, actual)) {
        rmSync(file, { force: true });
        this.file = null;
        throw new UpdateError("hash-mismatch", "Tệp cài đặt đã bị thay đổi sau khi tải: đã xóa");
      }
    } catch (e) {
      return this.fail(e instanceof UpdateError ? e : new UpdateError("io", (e as Error).message), { canRetryDownload: true });
    }
    const s = this.set({ state: "installing", current: this.d.currentVersion, version: m.version });
    try {
      await this.d.launchInstaller(file);
    } catch (e) {
      return this.fail(new UpdateError("launch-failed", (e as Error).message));
    }
    this.d.quit();
    return s;
  }

  /** Ẩn thông báo hiện tại ("Để sau"); không xóa tệp đã tải. */
  dismiss(): UpdateStatus {
    if (this.st.state === "downloading" || this.st.state === "installing" || this.st.state === "checking") return this.st;
    return this.set({ state: "idle", current: this.d.currentVersion });
  }

  /** Xóa trình cài cũ của phiên bản khác (giữ thư mục gọn). */
  private cleanOld(keep: string) {
    try {
      for (const f of readdirSync(this.d.downloadDir)) {
        if (/^Agent-Island-Setup-.+\.exe(\.part)?$/.test(f) && f !== keep) rmSync(join(this.d.downloadDir, f), { force: true });
      }
    } catch { /* bỏ qua */ }
  }
}

/* ----------------------------------------------------------- Người nghe trạng thái */

const listeners = new Set<(s: UpdateStatus) => void>();
export function onStatusChange(fn: (s: UpdateStatus) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function emitStatus(s: UpdateStatus) { for (const l of listeners) { try { l(s); } catch { /* bỏ qua */ } } }

/* ----------------------------------------------------------- Module nền "updater" */

let service: UpdateService | null = null;
let serviceFactory: (() => UpdateService) | null = null;
let intervalHours: (ctx: ModuleContext) => number = () => 24;

/** features/release.ts gọi một lần lúc khởi động (tạo UpdateService với phụ thuộc Electron). */
export function bindUpdater(factory: () => UpdateService, hours: (ctx: ModuleContext) => number) {
  serviceFactory = factory;
  intervalHours = hours;
}
export function getUpdater(): UpdateService | null {
  if (!service && serviceFactory) service = serviceFactory();
  return service;
}

/** Hoạt động hiện trên island khi có bản mới (mức 1: viên thuốc, không tự bung, không làm phiền). */
export function activityFor(s: UpdateStatus) {
  if (s.state === "available") return { key: "update", priority: 1 as const, persistent: true, summary: { icon: "download", text: `Agent Island ${s.version}`, sub: "Settings › Updates", tone: "info" as const } };
  if (s.state === "ready") return { key: "update", priority: 1 as const, persistent: true, summary: { icon: "download", text: `Agent Island ${s.version}`, sub: "Settings › Updates", tone: "done" as const } };
  return null;
}

let timer: NodeJS.Timeout | undefined;
let firstRun: NodeJS.Timeout | undefined;
let unsub: (() => void) | null = null;

/** Lần đầu kiểm sau 30 giây (không làm chậm khởi động), rồi theo chu kỳ trong Cài đặt › Cập nhật. */
export const mainModule: MainModule = {
  id: "updater",
  requiredPermissions: ["network"],
  start(ctx) {
    // Module nền khởi động TRƯỚC khi features/release.ts đăng ký (index.ts): lấy dịch vụ lúc chạy, không lúc start.
    const show = (s: UpdateStatus) => { const a = activityFor(s); if (a) ctx.emit(a); else ctx.remove("update"); };
    unsub = onStatusChange(show);
    const cur = service?.status();
    if (cur) show(cur);
    const run = () => {
      const svc = getUpdater();
      if (!svc) { ctx.log("dịch vụ cập nhật chưa sẵn sàng"); return; }
      const s = svc.status().state;
      if (s === "idle" || s === "up-to-date" || s === "no-release" || s === "error") void svc.check();
    };
    firstRun = setTimeout(run, 30_000);
    timer = setInterval(run, Math.max(1, intervalHours(ctx)) * 3_600_000);
  },
  stop() {
    clearTimeout(firstRun);
    clearInterval(timer);
    firstRun = timer = undefined;
    unsub?.();
    unsub = null;
  },
};
