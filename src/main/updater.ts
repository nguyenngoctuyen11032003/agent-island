import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { createReadStream, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { resolve, sep } from "node:path";
import type { UpdateKeySet } from "../core/m10-types";
import type { InstallerRef } from "../core/update-rollback";
import { type UpdateErrorCode, type UpdateWarning } from "../core/update-messages";
import { portableReleasePageUrl } from "../core/update-portable";
import { checkReplay, checkSchemeAllowed, checkValidity, commitSeen, EMPTY_SEEN, type KeySlot, type UpdateSeenState } from "../core/update-policy";
import { canonicalPayload, checkUrl, decideUpdate, hashMatches, parseManifest, schemeOf, type UpdateManifest, type UrlPolicy } from "../core/update-verify";
import type { MainModule, ModuleContext } from "./modules/host";

/**
 * Tự cập nhật "chỉ khi người dùng đồng ý" (Agent G). Không dùng electron-updater (chỉ đề xuất, xem NOTES/release.md).
 *  - check(): tải latest.json (chỉ https; http chỉ cho 127.0.0.1 khi kiểm thử), kiểm metadata + chữ ký, từ chối hạ cấp.
 *  - download(): chỉ khi người dùng bấm; tải vào thư mục riêng, băm SHA-256 khi tải, sai hash/kích thước → xóa.
 *  - install(): chỉ khi người dùng bấm; băm lại tệp ngay trước khi chạy, mở trình cài CÓ GIAO DIỆN (không /S), rồi thoát.
 * Module nền "updater" (mặc định tắt) = đồng ý kiểm tra định kỳ; nút "Kiểm tra ngay" = đồng ý một lần.
 */

/**
 * Khóa công khai Ed25519 (base64 32 byte) để kiểm chữ ký latest.json. Rỗng = chưa cấu hình: chỉ kiểm SHA-256 qua HTTPS
 * (UI hiện "Chưa cấu hình khóa ký"). Đã điền mà hỏng = LỖI (bad-key), không bao giờ âm thầm bỏ qua chữ ký.
 * Quy trình đặt khóa: docs/releases/SIGNING.md.
 */
export const UPDATE_PUBLIC_KEY = "";
/**
 * Khóa công khai PHỤ (dự trù để xoay khi nghi lộ khóa chính). Rỗng = chưa có. Chữ ký hợp lệ nếu khớp MỘT trong hai khóa.
 * Khóa riêng của khóa phụ cất OFFLINE (không để trong kho bí mật CI). Quy trình: docs/releases/SIGNING.md.
 */
export const UPDATE_BACKUP_PUBLIC_KEY = "";
/**
 * Lược đồ manifest thấp nhất bản build này chịu nhận (khi có khóa ký). Để 1 trong giai đoạn chuyển tiếp; khi bản phát hành
 * đầu tiên dùng v2 đã ra, ĐẶT 2 để app mới cài không bao giờ nhận manifest v1 (chặn hạ cấp lược đồ ngay từ lần cài đầu).
 */
export const UPDATE_MIN_SCHEME: 1 | 2 = 1;
export const DEFAULT_FEED = "https://github.com/nguyenngoctuyen11032003/agent-island/releases/latest/download/latest.json";

const FEED_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
const MAX_FEED_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;

export type SignatureState = "valid" | "not-configured";
export type ErrorCode = UpdateErrorCode;

export type UpdateStatus =
  | { state: "idle"; current: string }
  | { state: "checking"; current: string }
  | { state: "up-to-date"; current: string; checkedAt: number; refused?: "downgrade" | "prerelease" | "invalid-current" }
  /** Feed trả 404/410: kho chưa có bản phát hành nào (hoặc repo private). Không phải lỗi: hiện trung tính. */
  | { state: "no-release"; current: string; checkedAt: number }
  | { state: "available"; current: string; checkedAt: number; version: string; notes?: string; releasedAt?: string; size: number; signature: SignatureState; scheme?: 1 | 2; warnings?: UpdateWarning[]; /** Đang chạy bản portable: không tải/cài bộ cài, chỉ mở trang Release (openReleasePage). */ portable?: true }
  | { state: "downloading"; current: string; version: string; received: number; total: number }
  | { state: "ready"; current: string; version: string; signature: SignatureState; scheme?: 1 | 2; warnings?: UpdateWarning[] }
  | { state: "installing"; current: string; version: string }
  | { state: "error"; current: string; code: ErrorCode; message: string; canRetryDownload?: boolean };

export interface UpdaterDeps {
  currentVersion: string;
  feedUrl: string;
  downloadDir: string;
  /** Khóa công khai Ed25519 base64 (32 byte). Có khóa (kể cả hỏng) → bắt buộc chữ ký hợp lệ; khóa hỏng → bad-key. */
  publicKey?: string;
  /**
   * Bắt buộc chữ ký. Mặc định = có điền publicKey. `true` mà chưa có khóa → fail-closed (bad-key) thay vì rơi về chỉ-SHA-256.
   * `false` không hạ được yêu cầu khi đã có khóa (khóa đã cấu hình là luôn bắt buộc).
   */
  requireSignature?: boolean;
  /** Khóa công khai PHỤ (base64 32 byte), tùy chọn; có thì phải khác khóa chính và cần khóa chính. */
  backupPublicKey?: string;
  /** Lược đồ manifest thấp nhất chịu nhận khi có khóa ký (mặc định 1). */
  minScheme?: 1 | 2;
  /** Danh sách miền https được phép (feed, url trình cài, mọi chuyển hướng). Vắng = mọi https. */
  allowedHosts?: readonly string[];
  /** Kho "seq/lược đồ đã thấy" (bền, ghi nguyên tử). Vắng = chỉ nhớ trong phiên chạy. */
  seenStore?: SeenStore;
  /** Móc giữ bản cũ + rollback (main nối với RollbackManager). */
  rollback?: RollbackHooks;
  /** Báo trước khi cài: trả false = người dùng hủy. */
  beforeInstall?(info: { from: string; to: string; notes?: string; canRollback: boolean }): boolean | Promise<boolean>;
  allowLoopbackHttp?: boolean;
  allowPrerelease?: () => boolean;
  /**
   * Đang chạy bản portable (zip): vẫn kiểm bản mới nhưng KHÔNG tải/chạy bộ cài NSIS (sẽ cài thêm bản thứ hai cạnh bản portable).
   * Thay vào đó `openReleasePage()` mở trang Release của phiên bản mới qua `openExternal` (chỉ https dựng từ hằng, xem core/update-portable.ts).
   */
  portable?: boolean;
  /** Mở URL bằng trình duyệt hệ thống (main: openExternalSafe, chỉ https). Trả true nếu đã mở. */
  openExternal?(url: string): boolean;
  /** Chạy trình cài có giao diện (main: spawn tách rời, mảng tham số, không shell). */
  launchInstaller(file: string): void | Promise<void>;
  quit(): void;
  onStatus?(s: UpdateStatus): void;
  fetch?: typeof fetch;
  now?: () => number;
}

export interface SeenStore { load(): UpdateSeenState; save(s: UpdateSeenState): void }
export interface RollbackHooks {
  /** Gọi ngay trước khi chạy trình cài: ghi bản ghi "đang cập nhật" + cách quay về `from`. */
  prepareInstall(i: { from: string; to: InstallerRef }): void;
  /** Manifest đã xác thực của chính phiên bản đang chạy (điểm quay về sau này). */
  noteCurrent(ref: InstallerRef): void;
  /** Có biết cách quay về `version` không (để báo trước khi cài). */
  canRollbackTo?(version: string): boolean;
}

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
const STRICT_B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Giải base64 nghiêm ngặt: Buffer.from(…, "base64") bỏ qua ký tự lạ nên phải mã hóa lại và so khớp từng ký tự. */
function strictBase64(s: unknown): Buffer | null {
  if (typeof s !== "string" || !STRICT_B64.test(s)) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

export type PublicKeyResult = { ok: true; key: KeyObject } | { ok: false; error: string };

/** Đọc khóa công khai cấu hình (base64 thô 32 byte). Sai dạng → lỗi tiếng Việt rõ ràng, không bao giờ ném. */
export function parsePublicKey(publicKeyB64: string): PublicKeyResult {
  const raw = strictBase64(publicKeyB64);
  if (!raw) return { ok: false, error: "Khóa công khai cập nhật không phải base64 hợp lệ" };
  if (raw.length !== 32) return { ok: false, error: `Khóa công khai cập nhật phải đúng 32 byte (đang ${raw.length})` };
  try {
    return { ok: true, key: createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: "der", type: "spki" }) };
  } catch {
    return { ok: false, error: "Khóa công khai cập nhật không đọc được" };
  }
}

function verifyWith(m: UpdateManifest, key: KeyObject): boolean {
  try {
    const sig = strictBase64(m.sig);
    if (!sig || sig.length !== 64) return false;
    return verify(null, Buffer.from(canonicalPayload(m), "utf8"), key, sig);
  } catch {
    return false; // gồm cả canonicalPayload ném lỗi (trường có xuống dòng)
  }
}

/** Khóa nào (chính/phụ) khớp chữ ký của manifest; null nếu không khóa nào khớp. Khóa đã thu hồi (`retired`) bị bỏ qua. */
export function matchKeySlot(m: UpdateManifest, keys: string | UpdateKeySet, retired: readonly KeySlot[] = []): KeySlot | null {
  const set: UpdateKeySet = typeof keys === "string" ? { primary: keys } : keys;
  const order: Array<[KeySlot, string | undefined]> = [["primary", set.primary], ["backup", set.backup]];
  for (const [slot, b64] of order) {
    if (!b64 || retired.includes(slot)) continue;
    const k = parsePublicKey(b64);
    if (k.ok && verifyWith(m, k.key)) return slot;
  }
  return null;
}

/** Chữ ký hợp lệ nếu khớp MỘT trong các khóa (chính hoặc phụ). Khóa sai dạng → false, không ném. */
export function verifyManifestSignature(m: UpdateManifest, keys: string | UpdateKeySet): boolean {
  return matchKeySlot(m, keys) !== null;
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
  private warnings: UpdateWarning[] = [];
  private file: string | null = null;
  private busy = false;
  private readonly policy: UrlPolicy;
  private memSeen: UpdateSeenState = EMPTY_SEEN;
  private readonly seenStore: SeenStore;

  constructor(private d: UpdaterDeps) {
    this.st = { state: "idle", current: d.currentVersion };
    this.policy = { allowLoopbackHttp: !!d.allowLoopbackHttp, ...(d.allowedHosts ? { allowedHosts: d.allowedHosts } : {}) };
    this.seenStore = d.seenStore ?? { load: () => this.memSeen, save: (s) => { this.memSeen = s; } };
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

  /** fetch có kiểm từng bước chuyển hướng (không để server dẫn sang http/file/miền ngoài danh sách). */
  private async get(url: string, signal: AbortSignal): Promise<Response> {
    const f = this.d.fetch ?? fetch;
    let u = url;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      if (!checkUrl(u, this.policy)) throw new UpdateError(i === 0 ? "bad-feed" : "network", `Chuyển hướng tới URL không được phép: ${hostOf(u)}`);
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
    return { state: "available", current: this.d.currentVersion, checkedAt: this.now(), version: m.version, notes: m.notes, releasedAt: m.releasedAt, size: m.size, signature: this.signature, scheme: schemeOf(m), ...(this.warnings.length ? { warnings: this.warnings } : {}), ...(this.d.portable ? { portable: true as const } : {}) };
  }
  private readyStatus(m: UpdateManifest): UpdateStatus {
    return { state: "ready", current: this.d.currentVersion, version: m.version, signature: this.signature, scheme: schemeOf(m), ...(this.warnings.length ? { warnings: this.warnings } : {}) };
  }

  /** "required" = có khóa hợp lệ (bắt buộc chữ ký); "none" = chưa cấu hình (chỉ SHA-256); lỗi = khóa hỏng/thiếu dù bắt buộc. */
  private checkKeyConfig(): { mode: "required"; keys: UpdateKeySet } | { mode: "none" } | UpdateError {
    const primary = this.d.publicKey ?? "", backup = this.d.backupPublicKey ?? "";
    if (primary === "" && backup === "") return this.d.requireSignature ? new UpdateError("bad-key", "Bắt buộc chữ ký nhưng khóa công khai cập nhật chưa cấu hình: từ chối mọi bản cập nhật") : { mode: "none" };
    if (primary === "") return new UpdateError("bad-key", "Có khóa công khai phụ nhưng thiếu khóa chính: từ chối mọi bản cập nhật (không bỏ qua kiểm chữ ký)");
    const pk = parsePublicKey(primary);
    if (!pk.ok) return new UpdateError("bad-key", `${pk.error}: từ chối mọi bản cập nhật (không bỏ qua kiểm chữ ký)`);
    if (backup !== "") {
      const bk = parsePublicKey(backup);
      if (!bk.ok) return new UpdateError("bad-key", `Khóa phụ: ${bk.error}: từ chối mọi bản cập nhật (không bỏ qua kiểm chữ ký)`);
      if (backup === primary) return new UpdateError("bad-key", "Khóa phụ trùng khóa chính nên vô dụng khi xoay khóa: từ chối mọi bản cập nhật");
      return { mode: "required", keys: { primary, backup } };
    }
    return { mode: "required", keys: { primary } };
  }

  private loadSeen(): UpdateSeenState {
    try { return this.seenStore.load(); } catch { return EMPTY_SEEN; }
  }

  /** Đọc/ghi trạng thái "đã thấy" lúc xác thực manifest v2; ném UpdateError với mã riêng cho từng lý do từ chối. */
  private applyV2Policy(m: UpdateManifest, slot: KeySlot | null, seen: UpdateSeenState, serverNow: number | null, reinstall: boolean) {
    const now = this.now();
    const v = checkValidity(m, { now, serverNow, maxNow: seen.maxNow });
    if (v) throw new UpdateError(v.code, v.message);
    if (!slot) return; // chưa cấu hình khóa: dữ liệu chưa xác thực, không dùng để đầu độc trạng thái
    const r = checkReplay(seen, slot, m, reinstall);
    if (r) throw new UpdateError(r.code, r.message);
    try { this.seenStore.save(commitSeen(seen, slot, m, now)); }
    catch (e) { throw new UpdateError("io", `Không ghi được trạng thái chống phát lại (${(e as Error).message}): từ chối để không mất bảo vệ`); }
  }

  /**
   * Kiểm tra bản mới. `reinstall` = NGƯỜI DÙNG tự chọn cài lại (bản cùng phiên bản, hoặc manifest đã thấy): bỏ qua kiểm seq,
   * vẫn bắt buộc chữ ký/hạn dùng/chống hạ cấp phiên bản.
   */
  async check(opts: { reinstall?: boolean } = {}): Promise<UpdateStatus> {
    if (this.busy) return this.st;
    if (!checkUrl(this.d.feedUrl, this.policy)) return this.fail(new UpdateError("bad-feed", "Địa chỉ kiểm tra cập nhật không hợp lệ (cần https, đúng miền cho phép)"));
    const keyMode = this.checkKeyConfig();
    if (keyMode instanceof UpdateError) return this.fail(keyMode); // cấu hình khóa hỏng: dừng trước khi chạm mạng
    this.busy = true;
    this.set({ state: "checking", current: this.d.currentVersion });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), FEED_TIMEOUT_MS);
    try {
      const res = await this.get(this.d.feedUrl, ac.signal);
      const dateHdr = Date.parse(res.headers.get("date") ?? "");
      const serverNow = Number.isFinite(dateHdr) ? dateHdr : null;
      const text = await res.text();
      if (text.length > MAX_FEED_BYTES) throw new UpdateError("bad-manifest", "latest.json quá lớn");
      let json: unknown;
      try { json = JSON.parse(text); } catch { throw new UpdateError("bad-manifest", "latest.json không phải JSON"); }
      const parsed = parseManifest(json, this.policy);
      if (!parsed.ok) throw new UpdateError(parsed.kind ?? "bad-manifest", parsed.error);
      const m = parsed.manifest;
      const seen = this.loadSeen();
      const scheme = schemeOf(m);
      let slot: KeySlot | null = null;
      this.warnings = [];
      if (keyMode.mode === "required") {
        slot = matchKeySlot(m, keyMode.keys, seen.retired);
        if (!slot) {
          const retiredHint = seen.retired.includes("primary") && matchKeySlot(m, keyMode.keys) === "primary" ? " (khóa chính đã bị thu hồi sau khi app nhận bản ký bằng khóa phụ)" : "";
          throw new UpdateError("bad-signature", `Chữ ký bản cập nhật không hợp lệ${retiredHint}`);
        }
        this.signature = "valid";
        const sf = checkSchemeAllowed(seen, scheme, Math.max(this.d.minScheme ?? 1, 1) as 1 | 2);
        if (sf) throw new UpdateError(sf.code, sf.message);
        if (scheme === 1) this.warnings = ["legacy-scheme"];
      } else this.signature = "not-configured";
      if (scheme === 2) this.applyV2Policy(m, slot, seen, serverNow, !!opts.reinstall);

      const decision = decideUpdate({ current: this.d.currentVersion, manifest: m, allowPrerelease: this.d.allowPrerelease?.() ?? false });
      if (decision.action === "none" && decision.reason === "same") {
        // Manifest xác thực của CHÍNH bản đang chạy = điểm quay về nếu bản sau lỗi.
        try { this.d.rollback?.noteCurrent({ version: m.version, sha256: m.sha256, size: m.size, url: m.url }); } catch { /* không chặn việc kiểm tra */ }
      }
      if (decision.action === "none" && !(opts.reinstall && decision.reason === "same")) {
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

  /**
   * Tải `url` về `dir/name` (qua .part), băm SHA-256 khi tải, kiểm kích thước. Lỗi → xóa .part và ném UpdateError.
   * Dùng chung cho tải bản mới và tải lại trình cài bản trước (rollback).
   */
  private async fetchVerified(o: { url: string; size: number; sha256: string; dir: string; name: string; signal: AbortSignal; progress?: (received: number) => void }): Promise<string> {
    const part = join(o.dir, o.name + ".part");
    const final = join(o.dir, o.name);
    try {
      mkdirSync(o.dir, { recursive: true });
      const res = await this.get(o.url, o.signal);
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 0 && declared !== o.size) throw new UpdateError("size-mismatch", "Kích thước tệp khác manifest");
      if (!res.body) throw new UpdateError("network", "Phản hồi rỗng");
      const h = createHash("sha256");
      const fh = await open(part, "w", 0o600);
      let received = 0;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          received += chunk.length;
          if (received > o.size) throw new UpdateError("size-mismatch", "Tệp lớn hơn kích thước khai báo");
          h.update(chunk);
          await fh.write(chunk);
          o.progress?.(received);
        }
      } finally {
        await fh.close();
      }
      if (received !== o.size) throw new UpdateError("size-mismatch", "Tệp tải về thiếu dữ liệu");
      if (!hashMatches(o.sha256, h.digest("hex"))) throw new UpdateError("hash-mismatch", "SHA-256 không khớp: đã xóa tệp tải về");
      rmSync(final, { force: true });
      renameSync(part, final);
      return final;
    } catch (e) {
      rmSync(part, { force: true });
      throw e;
    }
  }

  /** Tải bản đã kiểm (chỉ khi người dùng bấm). Sau lỗi tải có thể gọi lại (manifest được giữ). */
  async download(): Promise<UpdateStatus> {
    if (this.d.portable) return this.fail(new UpdateError("portable", "Bản portable không tải bộ cài"));
    const m = this.manifest;
    const retry = this.st.state === "error" && this.st.canRetryDownload;
    if (!m || (this.st.state !== "available" && !retry)) return this.fail(new UpdateError("not-available", "Chưa có bản cập nhật để tải"));
    if (this.busy) return this.st;
    this.busy = true;
    const name = `Agent-Island-Setup-${m.version}.exe`;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      mkdirSync(this.d.downloadDir, { recursive: true });
      this.cleanOld(name);
      this.set({ state: "downloading", current: this.d.currentVersion, version: m.version, received: 0, total: m.size });
      let lastEmit = 0;
      this.file = await this.fetchVerified({
        url: m.url, size: m.size, sha256: m.sha256, dir: this.d.downloadDir, name, signal: ac.signal,
        progress: (received) => {
          const t = this.now();
          if (t - lastEmit > 150) { lastEmit = t; this.set({ state: "downloading", current: this.d.currentVersion, version: m.version, received, total: m.size }); }
        },
      });
      return this.set(this.readyStatus(m));
    } catch (e) {
      return this.fail(ac.signal.aborted ? new UpdateError("network", "Hết thời gian tải") : e, { canRetryDownload: true });
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }
  }

  /** Cài (chỉ khi người dùng bấm): báo trước, băm lại tệp ngay trước khi chạy để chặn tệp bị tráo sau khi tải. */
  async install(): Promise<UpdateStatus> {
    if (this.d.portable) return this.fail(new UpdateError("portable", "Bản portable không chạy bộ cài"));
    const m = this.manifest, file = this.file;
    if (this.st.state !== "ready" || !m || !file) return this.fail(new UpdateError("not-ready", "Chưa có bản cập nhật đã kiểm tra"));
    if (this.busy) return this.st;
    // Giữ cờ bận suốt hộp thoại xác nhận + băm lại tệp (vài giây với bộ cài lớn): bấm "Cài đặt" hai lần liền không được chạy trình cài hai lần.
    this.busy = true;
    try {
      if (this.d.beforeInstall) {
        let ok = false;
        try { ok = !!(await this.d.beforeInstall({ from: this.d.currentVersion, to: m.version, notes: m.notes, canRollback: !!this.d.rollback?.canRollbackTo?.(this.d.currentVersion) })); } catch { ok = false; }
        if (!ok) return this.set(this.readyStatus(m)); // người dùng hủy: giữ nguyên "đã tải, sẵn sàng", không cài gì
      }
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
      try { this.d.rollback?.prepareInstall({ from: this.d.currentVersion, to: { version: m.version, sha256: m.sha256, size: m.size, url: m.url } }); } catch { /* không có bản ghi rollback: vẫn cài, nhưng main đã ghi log */ }
      const s = this.set({ state: "installing", current: this.d.currentVersion, version: m.version });
      try {
        await this.d.launchInstaller(file);
      } catch (e) {
        return this.fail(new UpdateError("launch-failed", (e as Error).message));
      }
      this.d.quit();
      return s;
    } finally {
      this.busy = false;
    }
  }

  /**
   * Quay về bản trước (CHỈ gọi sau khi người dùng đồng ý): dùng trình cài đã giữ (nằm trong <downloadDir>/keep, băm khớp) hoặc
   * tải lại từ URL của manifest đã xác thực (đúng miền cho phép, kiểm SHA-256 + kích thước), rồi mở trình cài CÓ GIAO DIỆN.
   * Đây là hạ cấp phiên bản có chủ đích nên không áp quy tắc "từ chối hạ cấp" của check().
   */
  async rollbackTo(ref: InstallerRef): Promise<UpdateStatus> {
    if (this.d.portable) return this.fail(new UpdateError("portable", "Bản portable không chạy bộ cài"));
    if (this.busy) return this.st;
    this.busy = true;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      let file: string | null = null;
      if (ref.file) {
        const keep = resolve(this.d.downloadDir, "keep") + sep;
        const f = resolve(ref.file);
        if (f.startsWith(keep) && /^Agent-Island-Setup-.+\.exe$/.test(f.slice(keep.length))) {
          try { if (hashMatches(ref.sha256, await sha256File(f))) file = f; } catch { /* mất tệp: thử tải lại */ }
        }
      }
      if (!file) {
        if (!ref.url || !checkUrl(ref.url, this.policy)) throw new UpdateError("rollback-unavailable", "Không có trình cài bản trước hợp lệ để quay về (hãy tải thủ công từ trang Release)");
        this.set({ state: "downloading", current: this.d.currentVersion, version: ref.version, received: 0, total: ref.size });
        file = await this.fetchVerified({ url: ref.url, size: ref.size, sha256: ref.sha256, dir: join(this.d.downloadDir, "rollback"), name: `Agent-Island-Setup-${ref.version.replace(/[^0-9A-Za-z.+-]/g, "_")}.exe`, signal: ac.signal });
      }
      this.set({ state: "installing", current: this.d.currentVersion, version: ref.version });
      try { await this.d.launchInstaller(file); } catch (e) { throw new UpdateError("launch-failed", (e as Error).message); }
      this.d.quit();
      return this.st;
    } catch (e) {
      return this.fail(ac.signal.aborted ? new UpdateError("network", "Hết thời gian tải bản trước") : e);
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }
  }

  /**
   * Bản portable, đang có bản mới: mở trang Release của đúng phiên bản (chỉ khi người dùng bấm). URL dựng từ feed cố định + số
   * phiên bản đã qua kiểm semver; không tải gì, không đụng tệp đang chạy. Giữ nguyên trạng thái "available" khi mở được.
   */
  openReleasePage(): UpdateStatus {
    const m = this.manifest;
    if (!this.d.portable || this.st.state !== "available" || !m) return this.fail(new UpdateError("not-available", "Chưa có bản cập nhật để mở"));
    const url = portableReleasePageUrl(this.d.feedUrl, m.version);
    if (!url) return this.fail(new UpdateError("bad-feed", "Không dựng được địa chỉ trang Release (cần feed GitHub https)"));
    let opened = false;
    try { opened = !!this.d.openExternal?.(url); } catch { opened = false; }
    return opened ? this.st : this.fail(new UpdateError("open-failed", "Không mở được trình duyệt"));
  }

  /** Ẩn thông báo hiện tại ("Để sau"); không xóa tệp đã tải, không cài gì. */
  dismiss(): UpdateStatus {
    if (this.st.state === "downloading" || this.st.state === "installing" || this.st.state === "checking") return this.st;
    return this.set({ state: "idle", current: this.d.currentVersion });
  }

  /** Xóa trình cài cũ của phiên bản khác (giữ thư mục gọn). Thư mục con `keep/` (bản trước để quay về) KHÔNG bị đụng. */
  private cleanOld(keep: string) {
    try {
      for (const f of readdirSync(this.d.downloadDir)) {
        if (/^Agent-Island-Setup-.+\.exe(\.part)?$/.test(f) && f !== keep) rmSync(join(this.d.downloadDir, f), { force: true });
      }
    } catch { /* bỏ qua */ }
  }
}

function hostOf(u: string): string {
  try { return new URL(u).host; } catch { return "(không đọc được)"; }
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
  if (s.state === "available") return { key: "update", priority: 1 as const, persistent: true, summary: { icon: "download", text: `Agent Island ${s.version}`, sub: "Settings › About › Updates", tone: "info" as const } };
  if (s.state === "ready") return { key: "update", priority: 1 as const, persistent: true, summary: { icon: "download", text: `Agent Island ${s.version}`, sub: "Settings › About › Updates", tone: "done" as const } };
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
    let last = Date.now();
    firstRun = setTimeout(run, 30_000);
    // Xét mỗi giờ theo chu kỳ HIỆN TẠI: đổi trong Cài đặt là có hiệu lực, không cần khởi động lại.
    timer = setInterval(() => { if (Date.now() - last >= Math.max(1, intervalHours(ctx)) * 3_600_000) { last = Date.now(); run(); } }, 3_600_000);
  },
  stop() {
    clearTimeout(firstRun);
    clearInterval(timer);
    firstRun = timer = undefined;
    unsub?.();
    unsub = null;
  },
};
