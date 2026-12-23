import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { codexIsolation } from "../../core/agent-mode-codex";
import type { StreamEvent } from "../../core/provider-types";
import { behind, type Ledger, type LiveTurn } from "./claude-live";
import { classifyError, cleanDetail, NAME } from "./errors";
import { killTree } from "./spawn";

/**
 * Trò chuyện với Codex qua MỘT tiến trình `codex app-server` sống giữa các câu (JSON-RPC trên stdio), thay cho `codex exec` khởi động lại mỗi câu.
 * Đo trên codex-cli 0.166.0: `exec` ~7 s mỗi câu; giữ phiên ~2,2 s từ câu thứ hai, và chữ ra dần (exec chỉ trả cả đoạn ở cuối).
 *
 * Quyền hạn như `codex exec` của trợ lý: sandbox read-only không mạng, approvalPolicy "never", không hook/plugin/app/MCP, thread không lưu.
 * Máy chủ trả về quyền khác với yêu cầu → không dùng (ném CodexLiveDown để bên gọi quay về `codex exec`).
 */
export interface CodexLiveSpec {
  exe: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  system: string;
  /** "" = mặc định của Codex. */
  model: string;
  effort: string;
}

/** Phiên giữ sống không dùng được cho lượt này và CHƯA có chữ nào: bên gọi trả lời bằng `codex exec`. `broken` = lỗi khởi động, đừng thử lại ngay. */
export class CodexLiveDown extends Error {
  constructor(message: string, readonly broken: boolean) { super(message); }
}

export interface CodexLiveDeps {
  spawn?: typeof nodeSpawn;
  kill?: (c: ChildProcess) => void;
  idleMs?: number;
  /** Chờ bắt tay + mở thread (mặc định 15 s). */
  openMs?: number;
  /** Chờ lượt vừa ngắt kết thúc hẳn trước khi gửi lượt mới (mặc định 3 s). */
  drainMs?: number;
  log?: (m: string) => void;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

interface Thread extends Ledger {
  id: string;
  system: string;
  model: string;
  effort: string;
  /** Token cộng dồn của thread đã báo cho app. */
  input: number;
  output: number;
}

interface Turn {
  threadId: string;
  id: string;
  text: string;
  /** Phần chữ đã phát theo từng item (bù phần thiếu ở item/completed). */
  items: Map<string, string>;
  aborted: boolean;
  settled: boolean;
  lastError: string;
  total: { input: number; output: number } | null;
  emit(e: StreamEvent): void;
  finished: Promise<void>;
  finish(): void;
}

interface Proc {
  child: ChildProcess;
  key: string;
  dead: boolean;
  buf: string;
  stderr: string;
  spawnError: string;
  waits: Map<number, { ok(r: Rec): void; fail(e: Error): void }>;
  nextId: number;
  /** App tự tắt (hết nói chuyện, thoát): không phải lỗi khởi động. */
  killed: boolean;
  hello: Promise<void>;
  thread: Thread | null;
  opening: { key: string; job: Promise<Thread> } | null;
  turn: Turn | null;
}

const threadKey = (s: CodexLiveSpec) => JSON.stringify([s.system, s.model, s.effort]);

/** Tham số mở thread. Quyền cố định ở đây, không lấy từ cấu hình người dùng. */
export function codexChatThread(s: CodexLiveSpec, config: unknown): Rec {
  const iso = codexIsolation(config, { userConfig: false, userMcp: false });
  return {
    cwd: s.cwd, sandbox: "read-only", approvalPolicy: "never", ephemeral: true, developerInstructions: s.system,
    ...(s.model ? { model: s.model } : {}), ...(Object.keys(iso).length ? { config: iso } : {}),
  };
}

/** Quyền máy chủ BÁO LẠI phải đúng như đã xin. Rỗng = đúng. */
export function openedUnsafe(r: Rec): string {
  const sb = rec(r.sandbox);
  if (sb.type !== "readOnly" || sb.networkAccess === true) return `sandbox ${str(sb.type) || "?"}${sb.networkAccess ? " có mạng" : ""}`;
  return r.approvalPolicy === "never" ? "" : `approvalPolicy ${String(r.approvalPolicy)}`;
}

const TAG: Record<string, string> = { unauthorized: "authentication_failed", usageLimitExceeded: "rate_limit", rateLimitExceeded: "rate_limit" };

export class CodexLive {
  private p: Proc | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private closing = false;
  constructor(private readonly d: CodexLiveDeps = {}) {}

  get alive(): boolean { return !!this.p && !this.p.dead; }
  get busy(): boolean { return this.runs > 0 || (!!this.p?.turn && !this.p.turn.settled); }
  /** Lượt đang chạy, tính cả lúc còn mở thread. */
  private runs = 0;
  private settle(): void { if (this.closing && !this.busy && !this.p?.opening) this.kill(); }

  /** Dựng tiến trình và mở sẵn thread; không gửi gì tới mô hình. Lỗi không văng ra: lượt thật sẽ tự xử lý. `convId` = cuộc trò chuyện sắp nhắn ("" = cuộc mới). */
  async warm(spec: CodexLiveSpec, convId = ""): Promise<void> {
    this.closing = false;
    if (this.busy) return;
    const p = this.ensure(spec);
    this.arm();
    const t = p.thread;
    if (t && (t.n > 0 ? t.convId === convId : this.fits(t, spec))) return;
    try { await this.open(p, spec); } catch (e) { this.d.log?.(`[codex-live] khởi động trước lỗi: ${cleanDetail((e as Error).message)}`); }
  }

  /** Đang trả lời dở thì tắt khi xong lượt (trừ khi ép). */
  close(force = false): void {
    if ((this.busy || this.p?.opening) && !force) { this.closing = true; return; }
    this.kill();
  }

  private kill(): void {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    const p = this.p;
    this.p = null;
    this.closing = false;
    if (!p || p.dead) return;
    p.killed = true;
    (this.d.kill ?? killTree)(p.child);
    this.died(p);
  }

  private arm(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.idle = null; if (this.busy || this.p?.opening) this.arm(); else this.kill(); }, this.d.idleMs ?? 4 * 60_000);
    (this.idle as { unref?: () => void }).unref?.();
  }

  private ensure(s: CodexLiveSpec): Proc {
    const key = JSON.stringify([s.exe, s.args, s.cwd]);
    if (this.p && !this.p.dead && this.p.key === key) return this.p;
    this.kill();
    const child = (this.d.spawn ?? nodeSpawn)(s.exe, s.args, { cwd: s.cwd, env: s.env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const p: Proc = { child, key, dead: false, buf: "", stderr: "", spawnError: "", waits: new Map(), nextId: 0, killed: false, hello: Promise.resolve(), thread: null, opening: null, turn: null };
    this.p = p;
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (c: string) => this.onData(p, c));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (c: string) => { p.stderr = (p.stderr + c).slice(-4000); });
    child.stdin?.on("error", () => { /* died() xử lý */ });
    child.on("error", (e) => { p.spawnError = e.message; this.died(p); });
    child.on("close", () => this.died(p));
    p.hello = (async () => {
      await this.rpc(p, "initialize", { clientInfo: { name: "agent-island", title: "Agent Island", version: "1" }, capabilities: { experimentalApi: false, requestAttestation: false } });
      this.write(p, { method: "initialized" });
    })();
    p.hello.catch(() => undefined);
    return p;
  }

  private died(p: Proc): void {
    if (p.dead) return;
    p.dead = true;
    if (this.p === p) this.p = null;
    const err = new Error(p.spawnError || p.stderr.trim() || "codex app-server đã thoát");
    for (const w of p.waits.values()) w.fail(err);
    p.waits.clear();
    p.turn?.finish();
  }

  private write(p: Proc, o: unknown): void {
    if (p.dead) return;
    try { p.child.stdin?.write(JSON.stringify(o) + "\n", "utf8"); } catch { /* died() xử lý */ }
  }

  private rpc(p: Proc, method: string, params: unknown): Promise<Rec> {
    if (p.dead) return Promise.reject(new Error("codex app-server đã thoát"));
    const id = ++p.nextId;
    return new Promise<Rec>((resolve, reject) => {
      const t = setTimeout(() => { p.waits.delete(id); reject(new Error(`${method}: quá hạn`)); }, this.d.openMs ?? 15_000);
      p.waits.set(id, { ok: (r) => { clearTimeout(t); resolve(r); }, fail: (e) => { clearTimeout(t); reject(e); } });
      this.write(p, { id, method, params });
    });
  }

  private onData(p: Proc, chunk: string): void {
    p.buf += chunk;
    for (let i; (i = p.buf.indexOf("\n")) >= 0;) {
      const line = p.buf.slice(0, i).trim();
      p.buf = p.buf.slice(i + 1);
      if (!line.startsWith("{")) continue;
      let j: Rec;
      try { j = rec(JSON.parse(line)); } catch { continue; }
      this.onMessage(p, j);
    }
    if (p.buf.length > 4 * 1024 * 1024) p.buf = "";
  }

  private onMessage(p: Proc, j: Rec): void {
    const method = str(j.method);
    if (!method) {
      const w = p.waits.get(num(j.id));
      if (!w) return;
      p.waits.delete(num(j.id));
      if (j.error !== undefined) w.fail(new Error(str(rec(j.error).message) || "lỗi app-server")); else w.ok(rec(j.result));
      return;
    }
    if (j.id !== undefined) {
      // approvalPolicy "never" nên không có gì để duyệt; nếu vẫn hỏi thì luôn từ chối.
      this.write(p, /requestApproval$/.test(method) && method !== "item/permissions/requestApproval"
        ? { id: j.id, result: { decision: "decline" } } : { id: j.id, error: { code: -32601, message: "not supported" } });
      return;
    }
    const n = rec(j.params);
    const t = p.turn;
    if (!t || t.settled || str(n.threadId) !== t.threadId) return;
    switch (method) {
      case "turn/started": this.gotId(p, t, str(rec(n.turn).id)); break;
      case "item/agentMessage/delta": this.say(t, str(n.itemId), str(n.delta)); break;
      case "item/reasoning/summaryTextDelta": if (str(n.delta)) t.emit({ t: "thinking", text: str(n.delta) }); break;
      case "item/completed": {
        const it = rec(n.item);
        if (it.type !== "agentMessage") break;
        const had = t.items.get(str(it.id)) ?? "";
        const full = str(it.text);
        if (full.startsWith(had)) this.say(t, str(it.id), full.slice(had.length));
        break;
      }
      case "thread/tokenUsage/updated": {
        const u = rec(rec(n.tokenUsage).total);
        t.total = { input: num(u.inputTokens), output: num(u.outputTokens) };
        break;
      }
      case "error": t.lastError = str(rec(n.error).message) || t.lastError; break;
      case "turn/completed": this.ended(p, t, rec(n.turn)); break;
    }
  }

  private gotId(p: Proc, t: Turn, id: string): void {
    if (!id || t.id) return;
    t.id = id;
    if (t.aborted) this.interrupt(p, t);
  }

  private interrupt(p: Proc, t: Turn): void {
    if (t.id) void this.rpc(p, "turn/interrupt", { threadId: t.threadId, turnId: t.id }).catch(() => undefined);
  }

  private say(t: Turn, item: string, add: string): void {
    if (!add) return;
    const had = t.items.get(item);
    const text = had === undefined && t.text ? `\n\n${add}` : add;
    t.items.set(item, (had ?? "") + add);
    t.text += text;
    t.emit({ t: "delta", text });
  }

  private ended(p: Proc, t: Turn, turn: Rec): void {
    const th = p.thread;
    if (t.total && th) {
      t.emit({ t: "usage", input: Math.max(0, t.total.input - th.input), output: Math.max(0, t.total.output - th.output) });
      th.input = t.total.input; th.output = t.total.output;
    }
    const status = str(turn.status);
    if (status === "completed") t.emit({ t: "done", text: t.text });
    else if (status === "interrupted") t.emit({ t: "error", code: "cancelled", message: "Đã dừng." });
    else {
      const e = rec(turn.error);
      t.emit({ t: "error", ...classifyError("codex", { text: str(e.message) || t.lastError, tag: TAG[str(e.codexErrorInfo)] }) });
    }
    t.finish();
  }

  /** Thread dùng tiếp được với cấu hình này? Model/mức suy nghĩ đổi được theo lượt, nhưng không có cách "bỏ chọn" về mặc định. */
  private fits(t: Thread, s: CodexLiveSpec): boolean {
    return t.system === s.system && !(t.model && !s.model) && !(t.effort && !s.effort);
  }

  private open(p: Proc, s: CodexLiveSpec): Promise<Thread> {
    const key = threadKey(s);
    if (p.opening?.key === key) return p.opening.job;
    const job = (async () => {
      const old = p.thread;
      await p.hello;
      // Đọc lại cấu hình mỗi lần mở thread: MCP/plugin người dùng vừa thêm cũng phải tắt. Không đọc được thì coi như không dùng được.
      const cfg = rec((await this.rpc(p, "config/read", { includeLayers: false, cwd: s.cwd })).config);
      const r = await this.rpc(p, "thread/start", codexChatThread(s, cfg));
      const id = str(rec(r.thread).id);
      const bad = id ? openedUnsafe(r) : "thread/start: thiếu id";
      if (bad) throw new Error(bad);
      if (old) void this.rpc(p, "thread/unsubscribe", { threadId: old.id }).catch(() => undefined);
      // effort chỉ đặt theo lượt (turn/start); thread mới chưa có mức nào.
      return (p.thread = { id, system: s.system, model: s.model, effort: "", convId: "", n: 0, win: null, reply: "", input: 0, output: 0 });
    })();
    const entry = { key, job };
    p.opening = entry;
    const clear = () => { if (p.opening === entry) p.opening = null; this.settle(); };
    job.then(clear, clear);
    return job;
  }

  /** Một lượt trả lời; đúng một done/error ở cuối. Ném CodexLiveDown khi chưa có chữ nào và phiên không dùng được. */
  async *run(spec: CodexLiveSpec, o: LiveTurn): AsyncGenerator<StreamEvent> {
    this.runs++;
    let onStop = () => {};
    const stopped = new Promise<void>((r) => { onStop = () => r(); });
    o.signal.addEventListener("abort", onStop, { once: true });
    try { yield* this.turn(spec, o, stopped); } finally { this.runs--; o.signal.removeEventListener("abort", onStop); this.settle(); }
  }

  private async *turn(spec: CodexLiveSpec, o: LiveTurn, stopped: Promise<void>): AsyncGenerator<StreamEvent> {
    this.closing = false;
    const cancelled: StreamEvent = { t: "error", code: "cancelled", message: "Đã dừng." };
    if (o.signal.aborted) { yield cancelled; return; }
    const warm = this.alive;
    if (this.p?.turn) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([this.p.turn.finished, stopped, new Promise((r) => { timer = setTimeout(r, this.d.drainMs ?? 3000); })]);
      clearTimeout(timer);
      if (o.signal.aborted) { yield cancelled; return; }
      if (this.p?.turn && !this.p.turn.settled) this.kill();
    }
    const p = this.ensure(spec);
    this.arm();
    const msgs = o.messages;
    let th: Thread | null = null;
    let content = o.fullText;
    let fresh = true;
    try {
      // Bấm Dừng lúc còn mở thread thì trả lời ngay; việc mở cứ xong ở nền cho câu sau.
      if (p.opening) await Promise.race([p.opening.job.catch(() => undefined), stopped]);
      if (o.signal.aborted) { yield cancelled; return; }
      const cur = p.thread;
      const same = !!cur && this.fits(cur, spec);
      const gap = same && cur.convId === o.convId && cur.n > 0 ? behind(cur, msgs) : null;
      const late = gap?.length ? gap : null;
      if (cur && gap) {
        th = cur;
        fresh = false;
        content = late ? `(Vừa diễn ra trong cuộc trò chuyện:\n${late.map((m) => `${m.role === "user" ? "Người dùng" : "Trợ lý"}: ${m.content}`).join("\n")})\n\n${o.deltaText}` : o.deltaText;
      } else th = same && cur.n === 0 && !cur.convId ? cur : (await Promise.race([this.open(p, spec), stopped])) ?? null;
    } catch (e) {
      const self = p.killed;
      if (this.p === p) this.kill();
      throw new CodexLiveDown(cleanDetail((e as Error).message), !self);
    }
    if (o.signal.aborted || !th) { yield cancelled; return; }

    const queue: StreamEvent[] = [];
    let wake: (() => void) | null = null;
    const kick = () => { wake?.(); };
    let finish!: () => void;
    const finished = new Promise<void>((r) => { finish = r; });
    const turn: Turn = {
      threadId: th.id, id: "", text: "", items: new Map(), aborted: false, settled: false, lastError: "", total: null, finished,
      emit: (e) => { if (!turn.aborted) { if (e.t === "delta" && turn.text === e.text) o.trace?.("firstDelta"); queue.push(e); kick(); } },
      finish: () => { turn.settled = true; if (p.turn === turn) p.turn = null; finish(); kick(); this.settle(); },
    };
    p.turn = turn;
    // Ghi sổ ngay: thread nhận câu hỏi này kể cả khi lượt bị ngắt.
    th.convId = o.convId; th.n = msgs.length; th.win = msgs.map((m) => m.content); th.reply = "";
    if (spec.model) th.model = spec.model;
    if (spec.effort) th.effort = spec.effort;
    let startError = "";
    this.rpc(p, "turn/start", { threadId: th.id, input: [{ type: "text", text: content, text_elements: [] }], ...(spec.model ? { model: spec.model } : {}), ...(spec.effort ? { effort: spec.effort } : {}) })
      .then((r) => this.gotId(p, turn, str(rec(r.turn).id)), (e: Error) => { if (!turn.settled) { startError = e.message; turn.finish(); } });
    o.trace?.("sent", { warm, fresh });

    let expired = false;
    const timer = setTimeout(() => { expired = true; kick(); }, o.timeoutMs);
    o.signal.addEventListener("abort", kick, { once: true });
    try {
      yield { t: "start" };
      for (;;) {
        while (queue.length) {
          const ev = queue.shift()!;
          if (ev.t === "done" || ev.t === "error") {
            if (turn.text.trim()) { th.n = msgs.length + 1; th.reply = turn.text; }
            yield ev;
            return;
          }
          yield ev;
        }
        if (o.signal.aborted) { yield cancelled; return; }
        if (expired) { this.kill(); yield { t: "error", code: "timeout", message: `${NAME.codex} không trả lời kịp trong ${Math.round(o.timeoutMs / 1000)} giây.` }; return; }
        if (turn.settled) {
          // Kết thúc mà không có sự kiện cuối: tiến trình chết hoặc không nhận lượt.
          const why = cleanDetail(startError || p.spawnError || p.stderr);
          if (this.p === p) this.kill();
          if (!turn.text) throw new CodexLiveDown(why || "codex app-server dừng", false);
          yield { t: "error", code: "failed", message: `${NAME.codex} dừng giữa chừng.` };
          return;
        }
        await new Promise<void>((r) => { wake = r; });
        wake = null;
      }
    } finally {
      clearTimeout(timer);
      o.signal.removeEventListener("abort", kick);
      if (!turn.settled) {
        turn.aborted = true;
        if (turn.text.trim()) { th.n = msgs.length + 1; th.reply = turn.text; }
        this.interrupt(p, turn);
      }
      if (this.p === p) this.arm();
    }
  }
}
