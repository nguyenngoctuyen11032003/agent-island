import { execFile } from "node:child_process";
import { AGENT_IDS, isAgentId, type AgentId } from "../../core/agent-types";
import type { AgentEvent } from "../../core/types";
import type { AdapterActionResult, AdapterHookState, AdapterStatusEx, AgentAdapter, RunFn, RunResult } from "../../adapters/agent-adapter";
import { maskPaths, resolveAdapterPaths } from "../../adapters/paths";
import { diffProcesses, matchAgentProcesses, parseTasklistCsv, processEvents, type ProcessRule, type WatchedProc } from "../../adapters/process-watch";
import { listAdapters } from "../../adapters/registry";

/**
 * Dịch vụ adapter (M6-adapters): trạng thái, cài/gỡ hook của từng agent cho Cài đặt › Agent. KHÔNG import electron.
 * Mọi đường dẫn tính từ `homeDir` truyền vào; lệnh dò chạy qua `run` truyền vào (lệnh cố định, không chứa dữ liệu người dùng).
 * Người tích hợp nối IPC `adapters:*` (ADAPTERS_CHANNELS) vào: status → status(), install → install(id), uninstall → uninstall(id), refresh → refresh().
 */

export interface AdapterServiceDeps {
  homeDir: string;
  /** Biến môi trường áp ghi đè đã có tài liệu (CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME, AGENT_ISLAND_HOME). Mặc định {} (test). */
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  run: RunFn;
  /** Nhật ký (đã che đường dẫn). Mặc định im lặng. */
  log?: (msg: string) => void;
  now?: () => number;
  /** Thời gian nhớ kết quả dò công cụ (found/version). Mặc định 60 s. */
  ttlMs?: number;
  /** Có cài hook xin quyền khi gọi install(id) không kèm tùy chọn: thường `() => settings.approveFromIsland`. */
  approveFromIsland?: () => boolean;
  hasNode?: () => boolean;
  /** Ghi đè danh sách adapter (test). */
  adapters?: () => readonly AgentAdapter[];
  /** Ghi đè nguồn file hook (test): trả đường dẫn hook/<tên>-hook.js hoặc undefined để tự tìm. */
  hookSource?: (id: AgentId) => string | undefined;
}

export interface AdapterService {
  /** Đủ mọi AgentId trong AGENT_IDS, theo thứ tự AGENT_IDS. found/version có TTL cache; trạng thái hook đọc mới mỗi lần. */
  status(): Promise<AdapterStatusEx[]>;
  install(id: unknown, opts?: { permissions?: boolean }): Promise<AdapterActionResult>;
  uninstall(id: unknown): Promise<AdapterActionResult>;
  /** Bỏ cache dò công cụ rồi dò lại. */
  refresh(): Promise<AdapterStatusEx[]>;
  /**
   * Mức "process": nhận danh sách tiến trình (đầu ra `tasklist /FO CSV /NH` đã chạy qua `run`) và trả sự kiện AgentEvent
   * (bắt đầu/kết thúc tiến trình). `enabled` lọc theo settings.features.agents.adapters. Chỉ Windows; nơi khác trả [].
   */
  pollProcesses(enabled?: (id: AgentId) => boolean): Promise<AgentEvent[]>;
}

export function createAdapterService(deps: AdapterServiceDeps): AdapterService {
  const env = deps.env ?? {};
  const platform = deps.platform ?? process.platform;
  const now = deps.now ?? Date.now;
  const ttl = deps.ttlMs ?? 60_000;
  const paths = resolveAdapterPaths(deps.homeDir, env);
  const all = () => deps.adapters?.() ?? listAdapters();
  const mask = (s: string) => maskPaths(s, deps.homeDir);
  const log = (m: string) => { try { deps.log?.(mask(m)); } catch { /* nhật ký không được làm hỏng dịch vụ */ } };

  const cache = new Map<AgentId, { at: number; found: boolean | null; version: string | null; pending?: Promise<void> }>();

  async function detect(a: AgentAdapter): Promise<{ found: boolean | null; version: string | null; error?: string }> {
    const hit = cache.get(a.id);
    if (hit && !hit.pending && now() - hit.at < ttl) return { found: hit.found, version: hit.version };
    try {
      const r = await a.detect({ run: deps.run, homeDir: deps.homeDir, env });
      cache.set(a.id, { at: now(), found: r.found, version: r.version });
      return r;
    } catch (e) {
      log(`dò ${a.id} lỗi: ${(e as Error).message}`);
      cache.set(a.id, { at: now(), found: null, version: null });
      return { found: null, version: null, error: mask((e as Error).message).slice(0, 200) };
    }
  }

  function hookState(a: AgentAdapter): AdapterHookState {
    if (!a.hooks) return { installed: false, permissions: false };
    try { return a.hooks.state(paths, platform); }
    catch (e) { return { installed: false, permissions: false, error: (e as Error).message }; }
  }

  async function entry(a: AgentAdapter): Promise<AdapterStatusEx> {
    const [d, h] = [await detect(a), hookState(a)];
    const error = h.error ?? d.error;
    return {
      id: a.id, name: a.name, caps: a.caps,
      found: d.found, version: d.version,
      hooksInstalled: h.installed,
      docsUrl: a.docsUrl,
      ...(a.hooks ? { hookState: { permissions: h.permissions, ...(h.outdated ? { outdated: true } : {}), ...(h.powershell ? { powershell: true } : {}) } } : {}),
      ...(error ? { error: mask(error).slice(0, 300) } : {}),
    };
  }

  async function status(): Promise<AdapterStatusEx[]> {
    const byId = new Map(all().map((a) => [a.id, a]));
    const out = await Promise.all(AGENT_IDS.map((id) => {
      const a = byId.get(id);
      // Adapter chưa đăng ký vẫn phải có mặt trong danh sách (đủ mọi AgentId): mức "none".
      return a ? entry(a) : Promise.resolve<AdapterStatusEx>({ id, name: id, caps: { level: "none", permissions: false, usage: false, install: false }, found: null, hooksInstalled: false });
    }));
    return out;
  }

  // Tuần tự hóa cài/gỡ: hai thao tác ghi cùng một file cấu hình không bao giờ chạy chồng.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn, fn); chain = p.catch(() => undefined); return p; };

  async function act(idArg: unknown, kind: "install" | "uninstall", opts?: { permissions?: boolean }): Promise<AdapterActionResult> {
    if (!isAgentId(idArg)) return { ok: false, id: "claude", changed: false, error: "invalid-agent" };
    const id = idArg;
    const a = all().find((x) => x.id === id);
    if (!a || !a.caps.install || !a.hooks) return { ok: false, id, changed: false, error: "unsupported" };
    return exclusive(async () => {
      try {
        const r = kind === "install"
          ? a.hooks!.install({ paths, permissions: opts?.permissions ?? deps.approveFromIsland?.() ?? false, platform, hasNode: deps.hasNode, hookSource: deps.hookSource?.(id) })
          : { ...a.hooks!.uninstall(paths), warning: undefined as string | undefined };
        log(`${kind} ${id}: ${r.changed ? "đã đổi" : "không đổi"}`);
        return { ok: true, id, changed: r.changed, backup: r.backup ? mask(r.backup) : null, ...(r.warning ? { warning: r.warning } : {}), status: await entry(a) };
      } catch (e) {
        const msg = mask((e as Error).message).slice(0, 400);
        log(`${kind} ${id} lỗi: ${msg}`);
        return { ok: false, id, changed: false, error: msg, status: await entry(a) };
      }
    });
  }

  let procPrev: WatchedProc[] | null = null;
  async function pollProcesses(enabled: (id: AgentId) => boolean = () => true): Promise<AgentEvent[]> {
    if (platform !== "win32") return [];
    const rules: ProcessRule[] = all()
      .filter((a) => a.caps.level === "process" && a.processNames?.length && enabled(a.id))
      .map((a) => ({ id: a.id, names: a.processNames! }));
    if (rules.length === 0) { procPrev = null; return []; }
    let r: RunResult;
    try { r = await deps.run("tasklist", ["/FO", "CSV", "/NH"], { timeoutMs: 8000 }); } catch { return []; }
    if (r.error || r.code !== 0) return []; // không biết gì thì không bịa "tiến trình đã kết thúc"
    const next = matchAgentProcesses(parseTasklistCsv(r.stdout), rules);
    const changes = diffProcesses(procPrev, next);
    procPrev = next;
    return processEvents(changes, now());
  }

  return {
    status,
    install: (id, opts) => act(id, "install", opts),
    uninstall: (id) => act(id, "uninstall"),
    refresh: async () => { cache.clear(); return status(); },
    pollProcesses,
  };
}

// ---------------------------------------------------------------- run mặc định (execFile, lệnh cố định)

/** Chỉ những lệnh này được chạy; đối số chỉ gồm ký tự an toàn. Không có đường nào đưa dữ liệu người dùng vào lệnh. */
export const ALLOWED_COMMANDS: readonly string[] = ["claude", "codex", "gemini", "cursor", "cursor-agent", "copilot", "opencode", "aider", "tasklist"];
const SAFE_ARG = /^[A-Za-z0-9._=/-]+$/;

type ExecFileFn = (file: string, args: readonly string[], opts: { timeout: number; windowsHide: boolean; maxBuffer: number; encoding: "utf8" }, cb: (err: (Error & { code?: string | number; killed?: boolean }) | null, stdout: string, stderr: string) => void) => unknown;

/**
 * Dựng `run` thật. Windows: các công cụ npm là shim `.cmd` nên chạy qua `cmd.exe /d /s /c`; trước đó dùng `where` (mã thoát không phụ thuộc
 * ngôn ngữ) để biết lệnh có tồn tại không. Chỉ nhận lệnh trong ALLOWED_COMMANDS + đối số an toàn; còn lại → error "REFUSED".
 */
export function createRun(opts: { platform?: NodeJS.Platform; execFileFn?: ExecFileFn; comspec?: string } = {}): RunFn {
  const platform = opts.platform ?? process.platform;
  const ef: ExecFileFn = opts.execFileFn ?? (execFile as unknown as ExecFileFn);
  const comspec = opts.comspec ?? process.env.ComSpec ?? "cmd.exe";
  const exec = (file: string, args: readonly string[], timeoutMs: number): Promise<RunResult> => new Promise((resolve) => {
    ef(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 256 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      if (!err) return resolve({ code: 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      if (err.code === "ENOENT") return resolve({ code: null, stdout: "", error: "ENOENT" });
      if (err.killed) return resolve({ code: null, stdout: String(stdout ?? ""), error: "TIMEOUT" });
      if (typeof err.code === "number") return resolve({ code: err.code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      resolve({ code: null, stdout: "", error: String(err.code ?? "ERROR") });
    });
  });
  return async (cmd, args, o) => {
    const timeoutMs = Math.min(Math.max(o?.timeoutMs ?? 5000, 500), 15000);
    if (!ALLOWED_COMMANDS.includes(cmd) || !args.every((a) => SAFE_ARG.test(a) || a === "/FO" || a === "/NH")) return { code: null, stdout: "", error: "REFUSED" };
    if (platform !== "win32") return exec(cmd, args, timeoutMs);
    if (cmd === "tasklist") return exec("tasklist.exe", args, timeoutMs);
    const w = await exec("where.exe", [cmd], 3000);
    if (w.error === "ENOENT" || w.code !== 0) return { code: null, stdout: "", error: "ENOENT" };
    return exec(comspec, ["/d", "/s", "/c", [cmd, ...args].join(" ")], timeoutMs);
  };
}
