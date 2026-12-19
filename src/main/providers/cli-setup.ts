import type { ChildProcess, spawn as nodeSpawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { CliSetupEvent, ProviderId, ProviderStatus, SetupPhase, SetupStep } from "../../core/provider-types";
import { cmpVersion, managedExe, TRIPLE, type Resolved } from "./binary";
import { childEnv, type ExecResult } from "./cli-base";
import { cleanDetail, NAME } from "./errors";
import { stripAnsi } from "./spawn";

/**
 * Cài CLI + đăng nhập ngay trong ứng dụng, cho máy chưa có `claude` / `codex` (giống tiện ích VS Code: nó mang theo CLI rồi gọi lệnh đăng nhập chính thức).
 *
 * Nguyên tắc an toàn:
 *  - Ứng dụng KHÔNG tự cài đặt OAuth, KHÔNG đọc/ghi token hay mật khẩu. Đăng nhập = chạy `claude auth login --claudeai` / `codex login`; CLI tự mở trình duyệt,
 *    tự lưu phiên vào thư mục của nó (~/.claude, ~/.codex). Ứng dụng chỉ đọc chữ CLI in ra để hiện liên kết/mã khi trình duyệt không tự mở.
 *  - Tải CLI CHÍNH THỨC, chỉ từ hai máy chủ cố định (downloads.claude.ai, registry.npmjs.org), chỉ https, kiểm mã băm trước khi dùng:
 *      claude: <BASE>/latest → <BASE>/<ver>/manifest.json (sha256) → <BASE>/<ver>/win32-<arch>/claude.exe  (đúng như https://claude.ai/install.ps1, không chạy `claude install`);
 *      codex:  registry.npmjs.org/@openai/codex/win32-<arch> (dist-tag của gói nền tảng) → tarball + dist.integrity (sha512), giải nén bằng tar.exe của Windows.
 *  - Cài vào thư mục riêng của ứng dụng (<dữ liệu>/cli/<tên>/<phiên bản>), không đụng PATH/Registry; ghi vào thư mục tạm rồi đổi tên (không để lại bản dở).
 *  - Mỗi nhà cung cấp chỉ một thao tác tại một thời điểm; hủy được (giết cả cây tiến trình, xóa tệp tạm).
 * Chỉ Windows (ứng dụng này chỉ phát hành cho Windows); nền tảng khác báo "không hỗ trợ cài tự động".
 */

export const CLAUDE_BASE = "https://downloads.claude.ai/claude-code-releases";
export const NPM_REGISTRY = "https://registry.npmjs.org";
const DOWNLOAD_HOSTS: readonly string[] = ["downloads.claude.ai", "registry.npmjs.org"];
/** Chỉ những máy chủ đăng nhập này được hiện/mở liên kết (CLI in ra; không tin chữ lạ). */
export const LOGIN_HOSTS: readonly string[] = ["claude.ai", "claude.com", "platform.claude.com", "console.anthropic.com", "auth.openai.com", "chatgpt.com", "openai.com"];
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const LOGIN_TIMEOUT_MS = 15 * 60_000;

export const platformTag = (arch: string) => `win32-${arch === "arm64" ? "arm64" : "x64"}`;

export interface SetupDeps {
  /** Thư mục gốc chứa bản tự cài (`<root>/<tên>/<phiên bản>`). */
  root: string;
  platform: NodeJS.Platform;
  arch: string;
  fetch(url: string, init?: { signal?: AbortSignal }): Promise<Response>;
  /** Tìm CLI đang dùng được (đường dẫn tùy chỉnh trong Cài đặt → PATH → … → bản tự cài). */
  locate(id: ProviderId): Promise<Resolved | null>;
  /** Giải nén .tgz vào thư mục (đã tồn tại), bỏ một cấp "package/". */
  extract(archive: string, dest: string, signal: AbortSignal): Promise<void>;
  run(exe: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<ExecResult>;
  spawn: typeof nodeSpawn;
  killTree(child: ChildProcess): void;
  openExternal(url: string): void;
  emit(ev: CliSetupEvent): void;
  /** Xóa bộ nhớ đệm dò CLI (vừa cài/đăng nhập). */
  refresh(): void;
  detect(id: ProviderId): Promise<ProviderStatus>;
  log?(m: string): void;
  now?(): number;
}

export interface SetupResult { ok: boolean; message?: string }

/** https + máy chủ nằm trong danh sách cho phép (không cổng/thông tin đăng nhập lạ). */
export function allowedUrl(url: string, hosts: readonly string[]): URL | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    const h = u.hostname.toLowerCase();
    return hosts.some((x) => h === x || h.endsWith(`.${x}`)) ? u : null;
  } catch { return null; }
}

/** Lấy liên kết đăng nhập đầu tiên hợp lệ trong chữ CLI in ra. */
export function findLoginUrl(text: string): string | undefined {
  for (const m of text.matchAll(/https:\/\/[^\s"'<>`\u001b]+/g)) {
    const raw = m[0].replace(/[).,;]+$/, "");
    if (allowedUrl(raw, LOGIN_HOSTS)) return raw.slice(0, 2000);
  }
  return undefined;
}

/** Mã một lần của đăng nhập bằng thiết bị, ví dụ "9W11-L03JX". */
export function findDeviceCode(text: string): string | undefined {
  return /\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/.exec(text)?.[1];
}

export interface Download { url: string; hosts: readonly string[]; dest: string; algo: "sha256" | "sha512"; encoding: "hex" | "base64"; expected: string; expectedBytes?: number }

/** Tải về tệp, vừa ghi vừa băm; sai mã băm/kích thước → xóa tệp và ném lỗi. */
export async function downloadVerified(d: Download, deps: Pick<SetupDeps, "fetch">, signal: AbortSignal, onProgress: (bytes: number, total?: number) => void): Promise<void> {
  if (!allowedUrl(d.url, d.hosts)) throw new Error("Địa chỉ tải không hợp lệ.");
  const res = await deps.fetch(d.url, { signal });
  if (res.url && !allowedUrl(res.url, d.hosts)) throw new Error("Máy chủ tải chuyển hướng sang địa chỉ không được phép.");
  if (!res.ok || !res.body) throw new Error(`Máy chủ trả về HTTP ${res.status}.`);
  const header = Number(res.headers.get("content-length"));
  const total = d.expectedBytes ?? (Number.isFinite(header) && header > 0 ? header : undefined);
  const hash = createHash(d.algo);
  const fh = await open(d.dest, "w");
  let bytes = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (signal.aborted) throw new Error("cancelled");
      hash.update(chunk);
      await fh.write(chunk);
      bytes += chunk.byteLength;
      onProgress(bytes, total);
    }
    if (signal.aborted) throw new Error("cancelled");
  } catch (e) {
    await fh.close().catch(() => undefined);
    rmSync(d.dest, { force: true });
    throw e;
  }
  await fh.close();
  const got = hash.digest(d.encoding);
  if (got !== d.expected || (d.expectedBytes !== undefined && bytes !== d.expectedBytes)) {
    rmSync(d.dest, { force: true });
    throw new Error("Mã kiểm tra (băm) của tệp tải về không khớp — đã hủy, không cài.");
  }
}

interface Active { phase: SetupPhase; ctl: AbortController; child?: ChildProcess; url?: string; cancelled?: boolean }

export class CliSetup {
  private active = new Map<ProviderId, Active>();
  private last = new Map<ProviderId, CliSetupEvent>();

  constructor(private d: SetupDeps) {}

  /** Trạng thái mới nhất của từng nhà cung cấp (cửa sổ Cài đặt mở lại giữa chừng vẫn thấy tiến trình). */
  snapshot(): CliSetupEvent[] { return [...this.last.values()]; }
  busy(id: ProviderId): boolean { return this.active.has(id); }

  private put(id: ProviderId, ev: Omit<CliSetupEvent, "id">) {
    const full: CliSetupEvent = { id, ...ev };
    this.last.set(id, full);
    try { this.d.emit(full); } catch { /* cửa sổ đã đóng */ }
  }

  private begin(id: ProviderId, phase: SetupPhase): Active | null {
    if (this.active.has(id)) return null;
    const a: Active = { phase, ctl: new AbortController() };
    this.active.set(id, a);
    return a;
  }
  private end(id: ProviderId, a: Active) { if (this.active.get(id) === a) this.active.delete(id); }

  /** Cài (nếu chưa có CLI) rồi đăng nhập (nếu chưa đăng nhập): một nút cho người dùng. */
  async setup(id: ProviderId, opts: { device?: boolean } = {}): Promise<SetupResult> {
    if (this.active.has(id)) return { ok: false, message: "Đang có thao tác khác cho " + NAME[id] + "." };
    const bin = await this.d.locate(id);
    if (!bin) {
      const r = await this.install(id);
      if (!r.ok) return r;
    }
    return this.login(id, opts);
  }

  async install(id: ProviderId): Promise<SetupResult> {
    const a = this.begin(id, "install");
    if (!a) return { ok: false, message: "Đang có thao tác khác cho " + NAME[id] + "." };
    const fail = (message: string): SetupResult => {
      const cancelled = a.cancelled || a.ctl.signal.aborted;
      this.put(id, { phase: "install", state: cancelled ? "cancelled" : "error", message: cancelled ? undefined : message });
      return { ok: false, message: cancelled ? "cancelled" : message };
    };
    const tmps: string[] = [];
    try {
      if (this.d.platform !== "win32") return fail("Cài tự động hiện chỉ hỗ trợ Windows. Hãy cài CLI theo hướng dẫn của nhà cung cấp.");
      this.put(id, { phase: "install", state: "running", step: "fetch" });
      const base = join(this.d.root, id);
      mkdirSync(base, { recursive: true });
      const info = id === "claude" ? await this.planClaude(a.ctl.signal) : await this.planCodex(a.ctl.signal);
      const finalDir = join(base, info.version);
      const exe = managedExe(finalDir, id, this.d.arch);
      if (existsSync(exe)) { this.finishInstall(id, base, info.version); return { ok: true }; }

      const tmp = join(base, `.tmp-${info.version}`);
      tmps.push(tmp);
      rmSync(tmp, { recursive: true, force: true });
      mkdirSync(tmp, { recursive: true });
      let lastEmit = 0;
      const progress = (bytes: number, total?: number) => {
        const t = (this.d.now ?? Date.now)();
        if (t - lastEmit < 150 && bytes !== total) return;
        lastEmit = t;
        this.put(id, { phase: "install", state: "running", step: "download", bytes, total, pct: total ? Math.min(99, Math.floor((bytes / total) * 100)) : undefined });
      };
      if (id === "claude") {
        await downloadVerified({ url: info.url, hosts: DOWNLOAD_HOSTS, dest: join(tmp, "claude.exe"), algo: "sha256", encoding: "hex", expected: info.digest, expectedBytes: info.size }, this.d, a.ctl.signal, progress);
        this.put(id, { phase: "install", state: "running", step: "verify", pct: 100 });
      } else {
        const tgz = join(base, `.tmp-${info.version}.tgz`);
        tmps.push(tgz);
        await downloadVerified({ url: info.url, hosts: DOWNLOAD_HOSTS, dest: tgz, algo: "sha512", encoding: "base64", expected: info.digest }, this.d, a.ctl.signal, progress);
        this.put(id, { phase: "install", state: "running", step: "extract", pct: 100 });
        await this.d.extract(tgz, tmp, a.ctl.signal);
        rmSync(tgz, { force: true });
      }
      const tmpExe = managedExe(tmp, id, this.d.arch);
      if (!existsSync(tmpExe)) throw new Error(`Không thấy ${id === "claude" ? "claude.exe" : "codex.exe"} sau khi cài.`);
      // Chạy thử trước khi đổi tên: bản hỏng/bị diệt virus chặn không được công bố là "đã cài".
      this.put(id, { phase: "install", state: "running", step: "check", pct: 100 });
      const probe = await this.d.run(tmpExe, ["--version"], childEnv(null), 30_000);
      if (probe.code !== 0) throw new Error(`Chạy thử không được: ${cleanDetail(probe.out, 160) || "không có thông báo"}. Phần mềm diệt virus có thể đã chặn tệp.`);
      renameSync(tmp, finalDir);
      this.finishInstall(id, base, info.version);
      return { ok: true };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      this.d.log?.(`[setup] cài ${id} lỗi: ${cleanDetail(m, 300)}`);
      return fail(a.ctl.signal.aborted ? "cancelled" : cleanDetail(m, 300));
    } finally {
      for (const t of tmps) { try { rmSync(t, { recursive: true, force: true }); } catch { /* tệp đang bị khóa: lần sau dọn */ } }
      this.end(id, a);
    }
  }

  private finishInstall(id: ProviderId, base: string, keep: string) {
    // Dọn bản cũ (bản đang chạy bị Windows khóa thì bỏ qua, lần sau dọn tiếp).
    try {
      for (const v of readdirSync(base)) if (v !== keep && v.startsWith(".tmp-") === false && VERSION.test(v) && cmpVersion(keep, v) >= 0) { try { rmSync(join(base, v), { recursive: true, force: true }); } catch { /* khóa */ } }
    } catch { /* thư mục biến mất */ }
    this.d.refresh();
    this.put(id, { phase: "install", state: "done", pct: 100 });
  }

  private async getJson(url: string, signal: AbortSignal): Promise<unknown> {
    if (!allowedUrl(url, DOWNLOAD_HOSTS)) throw new Error("Địa chỉ không hợp lệ.");
    const res = await this.d.fetch(url, { signal });
    if (!res.ok) throw new Error(`Máy chủ trả về HTTP ${res.status}.`);
    const text = await res.text();
    if (text.length > 2_000_000) throw new Error("Phản hồi quá lớn.");
    try { return JSON.parse(text); } catch { throw new Error("Phản hồi không phải JSON hợp lệ."); }
  }

  private async planClaude(signal: AbortSignal): Promise<{ version: string; url: string; digest: string; size?: number }> {
    const res = await this.d.fetch(`${CLAUDE_BASE}/latest`, { signal });
    if (!res.ok) throw new Error(`Không lấy được phiên bản mới nhất (HTTP ${res.status}). Dịch vụ tải có thể không dùng được ở khu vực của bạn.`);
    const version = (await res.text()).trim();
    if (!VERSION.test(version)) throw new Error("Máy chủ trả về phiên bản không hợp lệ.");
    const plat = platformTag(this.d.arch);
    const manifest = (await this.getJson(`${CLAUDE_BASE}/${version}/manifest.json`, signal)) as { platforms?: Record<string, { checksum?: unknown; size?: unknown }> };
    const p = manifest.platforms?.[plat];
    const checksum = typeof p?.checksum === "string" ? p.checksum.toLowerCase() : "";
    if (!/^[0-9a-f]{64}$/.test(checksum)) throw new Error(`Không có mã kiểm tra cho ${plat} trong bản ${version}.`);
    const size = typeof p?.size === "number" && p.size > 0 && p.size < 2_000_000_000 ? p.size : undefined;
    return { version, url: `${CLAUDE_BASE}/${version}/${plat}/claude.exe`, digest: checksum, size };
  }

  private async planCodex(signal: AbortSignal): Promise<{ version: string; url: string; digest: string; size?: number }> {
    const plat = platformTag(this.d.arch);
    const meta = (await this.getJson(`${NPM_REGISTRY}/@openai/codex/${plat}`, signal)) as { version?: unknown; dist?: { tarball?: unknown; integrity?: unknown } };
    const version = typeof meta.version === "string" ? meta.version : "";
    const tarball = typeof meta.dist?.tarball === "string" ? meta.dist.tarball : "";
    const integrity = typeof meta.dist?.integrity === "string" ? meta.dist.integrity : "";
    // "0.179.0-win32-x64" → thư mục phiên bản "0.179.0" (bản alpha giữ hậu tố alpha, bỏ phần nền tảng).
    const clean = version.replace(new RegExp(`-${plat}$`), "");
    if (!VERSION.test(clean) || !TRIPLE[this.d.arch === "arm64" ? "arm64" : "x64"]) throw new Error("Máy chủ gói trả về phiên bản không hợp lệ.");
    if (!tarball.startsWith(`${NPM_REGISTRY}/@openai/codex/-/`) || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)) throw new Error("Máy chủ gói trả về thông tin không hợp lệ.");
    return { version: clean, url: tarball, digest: integrity.slice("sha512-".length) };
  }

  // ------------------------------------------------------------------ đăng nhập / đăng xuất

  loginArgs(id: ProviderId, opts: { device?: boolean } = {}): string[] {
    if (id === "claude") return ["auth", "login", "--claudeai"];
    return opts.device ? ["login", "--device-auth"] : ["login"];
  }

  async login(id: ProviderId, opts: { device?: boolean } = {}): Promise<SetupResult> {
    const a = this.begin(id, "login");
    if (!a) return { ok: false, message: "Đang có thao tác khác cho " + NAME[id] + "." };
    const done = (r: SetupResult, ev: Omit<CliSetupEvent, "id">): SetupResult => { this.end(id, a); this.put(id, ev); return r; };
    try {
      const bin = await this.d.locate(id);
      if (!bin) return done({ ok: false, message: "not_installed" }, { phase: "login", state: "error", message: `Chưa có ${NAME[id]} trên máy.` });
      this.put(id, { phase: "login", state: "running", step: "browser" });
      const child = this.d.spawn(bin.exe, [...(bin.prefixArgs ?? []), ...this.loginArgs(id, opts)], { env: childEnv(bin), cwd: this.d.root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      a.child = child;
      let text = "";
      let ev: Omit<CliSetupEvent, "id"> = { phase: "login", state: "running", step: "browser" };
      const onData = (b: Buffer | string) => {
        text = (text + stripAnsi(String(b))).slice(-6000);
        const url = a.url ?? findLoginUrl(text);
        const code = id === "codex" && opts.device ? findDeviceCode(text) : undefined;
        const needCode = id === "claude" && /paste code/i.test(text);
        const next = { phase: "login" as const, state: "running" as const, step: (needCode ? "code" : url || code ? "wait" : "browser") as SetupStep, ...(url ? { url } : {}), ...(code ? { code } : {}), ...(needCode ? { needCode } : {}) };
        if (url) a.url = url;
        if (JSON.stringify(next) !== JSON.stringify(ev)) { ev = next; this.put(id, ev); }
      };
      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);
      child.stdin?.on("error", () => undefined);
      const timer = setTimeout(() => { a.cancelled = false; a.ctl.abort(); }, LOGIN_TIMEOUT_MS);
      const onAbort = () => this.d.killTree(child);
      a.ctl.signal.addEventListener("abort", onAbort, { once: true });
      const exit = await new Promise<{ code: number | null; error?: string }>((res) => {
        child.once("error", (e) => res({ code: null, error: e.message }));
        child.once("close", (code) => res({ code }));
      });
      clearTimeout(timer);
      a.ctl.signal.removeEventListener("abort", onAbort);
      if (a.cancelled) return done({ ok: false, message: "cancelled" }, { phase: "login", state: "cancelled" });
      if (a.ctl.signal.aborted) return done({ ok: false, message: "timeout" }, { phase: "login", state: "error", message: "Hết thời gian chờ đăng nhập (15 phút). Thử lại." });
      if (exit.error) return done({ ok: false, message: exit.error }, { phase: "login", state: "error", message: cleanDetail(exit.error, 200) });
      this.d.refresh();
      if (exit.code === 0) {
        const st = await this.d.detect(id).catch(() => undefined);
        if (st?.loggedIn === false) return done({ ok: false, message: "not_logged_in" }, { phase: "login", state: "error", message: "CLI kết thúc nhưng chưa ghi nhận đăng nhập. Thử lại." });
        return done({ ok: true }, { phase: "login", state: "done" });
      }
      const detail = cleanDetail(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-2).join(" "), 240);
      return done({ ok: false, message: detail || `exit ${exit.code}` }, { phase: "login", state: "error", message: detail || `Đăng nhập không thành công (mã ${exit.code}).` });
    } catch (e) {
      return done({ ok: false, message: (e as Error).message }, { phase: "login", state: "error", message: cleanDetail((e as Error).message, 200) });
    }
  }

  /** Người dùng dán mã xác thực mà trang đăng nhập hiện (Claude: khi trình duyệt không gọi lại được máy này). */
  submitCode(id: ProviderId, code: string): boolean {
    const a = this.active.get(id);
    const c = code.trim();
    if (!a || a.phase !== "login" || !a.child?.stdin?.writable || !/^[A-Za-z0-9_\-#.~+/=%:]{4,1024}$/.test(c)) return false;
    a.child.stdin.write(`${c}\n`);
    return true;
  }

  /** Mở liên kết đăng nhập mà CLI đã in (renderer không gửi URL: chỉ main mở, và chỉ máy chủ đăng nhập hợp lệ). */
  openLoginUrl(id: ProviderId): boolean {
    const url = this.active.get(id)?.url;
    if (!url || !allowedUrl(url, LOGIN_HOSTS)) return false;
    this.d.openExternal(url);
    return true;
  }

  cancel(id: ProviderId): boolean {
    const a = this.active.get(id);
    if (!a) return false;
    a.cancelled = true;
    a.ctl.abort();
    if (a.child) this.d.killTree(a.child);
    return true;
  }

  async logout(id: ProviderId): Promise<SetupResult> {
    const a = this.begin(id, "logout");
    if (!a) return { ok: false, message: "Đang có thao tác khác cho " + NAME[id] + "." };
    try {
      const bin = await this.d.locate(id);
      if (!bin) return { ok: false, message: "not_installed" };
      this.put(id, { phase: "logout", state: "running" });
      const r = await this.d.run(bin.exe, [...(bin.prefixArgs ?? []), ...(id === "claude" ? ["auth", "logout"] : ["logout"])], childEnv(bin), 20_000);
      this.d.refresh();
      if (r.code !== 0) { const m = cleanDetail(r.out, 200) || "Đăng xuất không thành công."; this.put(id, { phase: "logout", state: "error", message: m }); return { ok: false, message: m }; }
      this.put(id, { phase: "logout", state: "done" });
      return { ok: true };
    } finally { this.end(id, a); }
  }
}
