import { execFile } from "node:child_process";
import { clipMiddle } from "../../core/prompt-guard";
import type { ProviderId, ProviderStatus, StreamEvent } from "../../core/provider-types";
import { cleanDetail, INSTALL_HINT, NAME } from "./errors";
import { findBinary, type CliName, type Resolved } from "./binary";
import { runLines, type ExitInfo, type SpawnOpts } from "./spawn";

/** Parser dòng → sự kiện, kết thúc bằng end(). */
export interface LineParser {
  feed(line: string): StreamEvent[];
  end(exit: { code: number | null; stderr: string }): StreamEvent[];
}

export interface ExecResult { code: number | null; out: string }

export interface CliDeps {
  find?: typeof findBinary;
  run?: (o: SpawnOpts) => Promise<ExitInfo>;
  /** Chạy lệnh ngắn (version, trạng thái đăng nhập) — không tốn token. */
  exec?: (exe: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number) => Promise<ExecResult>;
  now?: () => number;
  log?: (m: string) => void;
}

export const realExec = (exe: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<ExecResult> =>
  new Promise((res) => {
    execFile(exe, args, { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (e, stdout, stderr) => {
      // execFile: lỗi do mã thoát ≠ 0 có e.code là số; lỗi spawn (ENOENT) / timeout có e.code chuỗi hoặc không có.
      const c = (e as { code?: unknown } | null)?.code;
      const code = !e ? 0 : typeof c === "number" ? c : null;
      res({ code, out: `${stdout ?? ""}\n${stderr ?? ""}`.trim() });
    });
  });

/** Môi trường cho tiến trình con: hook của Agent Island bỏ qua tiến trình có AGENT_ISLAND_INTERNAL=1; tắt màu. */
export const childEnv = (r: Resolved | null): NodeJS.ProcessEnv => ({ ...process.env, ...(r?.env ?? {}), AGENT_ISLAND_INTERNAL: "1", NO_COLOR: "1", FORCE_COLOR: "0" });

const DETECT_TTL = 60_000;

/** detect() có bộ nhớ đệm 60 s (người dùng có thể vừa cài/đăng nhập → refresh() xóa đệm). */
export class Detector {
  private cache: { at: number; key: string; status: ProviderStatus; bin: Resolved | null } | null = null;
  private pending: Promise<{ status: ProviderStatus; bin: Resolved | null }> | null = null;
  /** Tăng mỗi lần refresh(): lượt dò bắt đầu TRƯỚC đó đã cũ, không được ghi vào bộ nhớ đệm. */
  private gen = 0;
  constructor(
    private id: ProviderId,
    private name: CliName,
    private customPath: () => string,
    private loginArgs: string[],
    private parseLogin: (r: ExecResult) => boolean | "unknown",
    private deps: CliDeps,
  ) {}

  refresh() { this.cache = null; this.pending = null; this.gen++; }

  private start(key: string): Promise<{ status: ProviderStatus; bin: Resolved | null }> {
    if (this.pending) return this.pending;
    const gen = this.gen;
    const p = this.probe(key).then((r) => { if (gen === this.gen) this.cache = { ...r, at: (this.deps.now ?? Date.now)(), key }; return r; }).finally(() => { if (this.pending === p) this.pending = null; });
    return (this.pending = p);
  }

  async get(): Promise<{ status: ProviderStatus; bin: Resolved | null }> {
    const now = (this.deps.now ?? Date.now)();
    const key = this.customPath();
    if (this.cache && this.cache.key === key && now - this.cache.at < DETECT_TTL) return this.cache;
    return this.start(key);
  }

  /**
   * Dùng cho lúc GỬI câu hỏi, dựng sẵn và giao việc: kết quả dò còn dùng được thì trả NGAY (kể cả đã quá hạn 60 s) và làm mới ở nền,
   * để không phải chờ thêm hai lần chạy CLI (`--version`, trạng thái đăng nhập) trước mỗi lượt hỏi sau khi đã im lặng một phút.
   * Chỉ tái dùng bản dò "tốt" (đã cài và chưa bị báo chưa đăng nhập): cache xấu luôn dò lại ngay vì người dùng có thể vừa cài/đăng nhập.
   */
  async getFast(): Promise<{ status: ProviderStatus; bin: Resolved | null }> {
    const key = this.customPath();
    const c = this.cache;
    if (c && c.key === key && c.bin && c.status.installed && c.status.loggedIn !== false && (this.deps.now ?? Date.now)() - c.at >= DETECT_TTL) {
      void this.start(key).catch(() => undefined);
      return c;
    }
    return this.get();
  }

  private async probe(custom: string): Promise<{ status: ProviderStatus; bin: Resolved | null }> {
    const bin = await (this.deps.find ?? findBinary)(this.name, custom);
    if (!bin) {
      return { bin, status: { id: this.id, installed: false, loggedIn: false, error: custom ? `Không chạy được đường dẫn đã đặt: ${custom}` : `Chưa tìm thấy ${NAME[this.id]} trên máy. ${INSTALL_HINT[this.id]} Hoặc vào Cài đặt › Trợ lý & Agent › “Cài đặt và đăng nhập” để ứng dụng tự cài và mở trình duyệt đăng nhập.` } };
    }
    const exec = this.deps.exec ?? realExec;
    const env = childEnv(bin);
    const pre = bin.prefixArgs ?? [];
    const [ver, login] = await Promise.all([exec(bin.exe, [...pre, "--version"], env, 8000), exec(bin.exe, [...pre, ...this.loginArgs], env, 10_000)]);
    const version = ver.code === 0 ? cleanDetail(ver.out.split(/\r?\n/).find((l) => /\d+\.\d+/.test(l)) ?? ver.out.split(/\r?\n/)[0], 60) : undefined;
    let loggedIn: boolean | "unknown" = "unknown";
    try { loggedIn = this.parseLogin(login); } catch { loggedIn = "unknown"; }
    return { bin, status: { id: this.id, installed: true, ...(version ? { version } : {}), loggedIn, binaryPath: bin.exe, ...(bin.via === "managed" ? { managed: true } : {}) } };
  }
}

/** Ghép lịch sử thành prompt văn bản (CLI chạy không lưu phiên) — giống định dạng trợ lý đã dùng trước đây. */
export function transcript(messages: Array<{ role: "user" | "assistant"; content: string }>, maxPast = 24, maxMsg = 6000): string {
  const msgs = messages.filter((m) => m.content.trim());
  const last = msgs.at(-1);
  if (!last) return "";
  const past = msgs.slice(0, -1).slice(-maxPast).map((m) => `${m.role === "user" ? "Người dùng" : "Trợ lý"}: ${clipMiddle(m.content, maxMsg)}`).join("\n");
  return past ? `Cuộc trò chuyện trước đó:\n${past}\n\nNgười dùng: ${last.content}` : last.content;
}

export interface StreamCliOpts {
  provider: ProviderId;
  bin: Resolved;
  args: string[];
  cwd: string;
  stdin: string;
  timeoutMs: number;
  signal: AbortSignal;
  parser: LineParser;
  deps: CliDeps;
}

/**
 * Chạy CLI và phát StreamEvent theo thời gian thực. Bảo đảm: "start" trước, đúng MỘT "done"/"error" cuối;
 * hủy → error "cancelled", hết giờ → "timeout", không chạy được → "not_installed"/"failed". Người dùng ngắt vòng lặp sớm → giết tiến trình.
 */
export async function* streamCli(o: StreamCliOpts): AsyncGenerator<StreamEvent> {
  const queue: StreamEvent[] = [];
  let wake: (() => void) | null = null;
  let exited = false;
  const push = (evs: StreamEvent[]) => { if (evs.length) { queue.push(...evs); wake?.(); } };
  const inner = new AbortController();
  const onOuter = () => inner.abort();
  if (o.signal.aborted) inner.abort(); else o.signal.addEventListener("abort", onOuter, { once: true });

  const run = o.deps.run ?? runLines;
  const done = run({
    exe: o.bin.exe, args: [...(o.bin.prefixArgs ?? []), ...o.args], cwd: o.cwd, env: childEnv(o.bin), stdin: o.stdin,
    timeoutMs: o.timeoutMs, signal: inner.signal, onLine: (l) => push(o.parser.feed(l)),
  }).then((exit) => {
    const name = NAME[o.provider];
    if (exit.cancelled) push([{ t: "error", code: "cancelled", message: "Đã dừng." }]);
    else if (exit.timedOut) push([{ t: "error", code: "timeout", message: `${name} không trả lời kịp trong ${Math.round(o.timeoutMs / 1000)} giây.` }]);
    else if (exit.error) {
      const missing = /ENOENT|EACCES|not found/i.test(exit.error);
      push([{ t: "error", code: missing ? "not_installed" : "failed", message: missing ? `Không chạy được ${name}: ${cleanDetail(exit.error)}` : cleanDetail(exit.error), ...(missing ? { hint: INSTALL_HINT[o.provider] } : {}) }]);
    } else if (exit.truncated) push([{ t: "error", code: "failed", message: `${name} trả về quá nhiều dữ liệu, đã dừng.` }]);
    else push(o.parser.end(exit));
    if (exit.stderr) o.deps.log?.(`[${o.provider}] stderr: ${cleanDetail(exit.stderr, 500)}`);
  }).catch((e) => push([{ t: "error", code: "failed", message: cleanDetail((e as Error).message) }]))
    .finally(() => { exited = true; wake?.(); });

  let terminal = false;
  try {
    yield { t: "start" };
    for (;;) {
      while (queue.length) {
        const ev = queue.shift()!;
        if (terminal) continue;
        if (ev.t === "done" || ev.t === "error") terminal = true;
        yield ev;
      }
      if (exited) break;
      await new Promise<void>((r) => { wake = r; });
      wake = null;
    }
    if (!terminal) yield { t: "error", code: "failed", message: `${NAME[o.provider]} dừng mà không trả lời.` };
  } finally {
    o.signal.removeEventListener("abort", onOuter);
    if (!exited) { inner.abort(); await done; }
  }
}
