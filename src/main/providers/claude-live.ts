import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { visibleText } from "../../core/actions";
import { clipMiddle, holdsText } from "../../core/prompt-guard";
import type { StreamEvent } from "../../core/provider-types";
import { cleanDetail, NAME } from "./errors";
import { ClaudeStreamParser } from "./parse-claude";
import { killTree } from "./spawn";

/**
 * Tiến trình `claude -p --input-format stream-json --output-format stream-json` SỐNG LÂU cho chế độ nói trực tiếp (Live).
 * Cờ và giao thức kiểm chứng trên claude 2.1.348 (xem NOTES/h-vfast.md):
 *  - mỗi lượt = một dòng NDJSON `{"type":"user","message":{"role":"user","content":"…"}}` ghi vào stdin; CLI tự giữ ngữ cảnh nhiều lượt;
 *  - `{"type":"control_request","request_id":…,"request":{"subtype":"initialize"|"interrupt"|"set_model","model":…}}` — đều không gọi model, không tốn token;
 *  - `interrupt` dừng lượt đang trả lời trong vài ms (nhanh hơn nhiều so với giết tiến trình rồi khởi động lại).
 * Không có "đoán trước": khởi động trước CHỈ dựng tiến trình, không gửi câu hỏi nào. Tiến trình tự tắt khi hết Live (`close`) hoặc rảnh quá hạn.
 * Quyền hạn KHÔNG đổi: danh sách đối số do claude-cli.ts dựng từ claudeArgs (không công cụ, không MCP, không lưu phiên).
 */
export interface LiveSpec {
  /** Khóa cấu hình (system prompt, effort, tra web, đường dẫn…): khác khóa → dựng lại tiến trình. Model đổi được tại chỗ (set_model). */
  key: string;
  exe: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Model muốn dùng cho lượt này ("" = mặc định của CLI). */
  model: string;
}

export interface LiveTurn {
  /** Hội thoại + toàn bộ tin (đã lọc rỗng), tin cuối là câu hỏi của lượt này. */
  convId: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  /** Văn bản gửi khi tiến trình mới/lệch ngữ cảnh (cả lịch sử) và khi đã đồng bộ (chỉ câu hỏi mới). */
  fullText: string;
  deltaText: string;
  signal: AbortSignal;
  timeoutMs: number;
  /** Mốc đo độ trễ (chỉ khi bật AGENT_ISLAND_VOICE_TRACE). */
  trace?: (name: string, extra?: Record<string, unknown>) => void;
}

export interface LiveDeps {
  spawn?: typeof nodeSpawn;
  kill?: (c: ChildProcess) => void;
  /** Rảnh quá hạn này thì tự tắt (mặc định 4 phút). */
  idleMs?: number;
  /** Không có dòng đầu ra nào trong chừng này khi đang trả lời → coi là treo (mặc định 60 s). */
  stallMs?: number;
  /** Chờ lượt vừa bị ngắt kết thúc trước khi gửi lượt mới; quá hạn thì dựng lại tiến trình. */
  drainMs?: number;
  log?: (m: string) => void;
}

interface Active {
  parser: ClaudeStreamParser;
  sawDelta: boolean;
  text: string;
  aborted: boolean;
  settled: boolean;
  onEvents(evs: StreamEvent[]): void;
  onSettled(): void;
  onDeath(info: { code: number | null; stderr: string; spawnError?: string }): void;
  onActivity(): void;
}

interface Proc extends Ledger {
  child: ChildProcess;
  key: string;
  model: string;
  buf: string;
  stderr: string;
  spawnError?: string;
  dead: boolean;
  turn: Active | null;
  /** Lượt vừa bị ngắt, chưa nhận `result`. */
  draining: Promise<void> | null;
  warmedAt: number;
  reqs: Map<string, (r: { ok: boolean; error?: string }) => void>;
  reqN: number;
}

/** Sổ ngữ cảnh của một phiên giữ sống: số tin nó đang chứa, đúng cửa sổ tin đã gửi ở lượt trước và câu trả lời nó đã đưa ra. */
export interface Ledger { convId: string; n: number; win: string[] | null; reply: string }

/**
 * Tin nào còn thiếu trong phiên trước khi gửi câu hỏi mới? [] = đủ; mảng tin = gửi bù kèm câu hỏi; null = lệch, phải gửi lại cả lịch sử.
 * So NỘI DUNG chứ không chỉ số tin: tạo lại câu trả lời bằng nhà cung cấp khác, sửa câu hỏi cũ… giữ nguyên số tin nhưng phiên vẫn nhớ bản cũ.
 *  - câu hỏi đã gửi có ghép ngữ cảnh (giờ, bảng agent) nên chỉ cần CHỨA câu hỏi trong lịch sử; câu trả lời gốc còn khối hành động nên chỉ cần chứa chữ đã hiện;
 *  - cửa sổ bị chặn độ dài thì trượt: vài tin đầu rơi đi, phần còn lại phải khớp đúng thứ tự.
 */
export function behind(p: Ledger, msgs: LiveTurn["messages"]): LiveTurn["messages"] | null {
  const past = msgs.slice(0, -1);
  if (!p.win || !p.win.length) return null;
  const has = [...p.win.map((t) => ({ t, exact: true })), ...(p.reply.trim() ? [{ t: p.reply, exact: false }] : [])];
  has[p.win.length - 1]!.exact = false;
  // Câu trả lời chỉ có khối hành động: lịch sử ghi thẻ bằng lời của app, không trùng chữ mô hình viết.
  const cards = !!p.reply.trim() && !visibleText(p.reply).trim();
  const same = (h: { t: string; exact: boolean }, m: LiveTurn["messages"][number]) => (h.exact ? h.t === m.content : holdsText(h.t, m.content) || (cards && h.t === p.reply && m.role === "assistant"));
  // Cửa sổ chỉ trượt khi đã đầy (độ dài không tăng nữa); giữ ít nhất 3 tin khớp để câu ngắn lặp lại ("tiếp", "ok") không bị nhận nhầm.
  const slides = msgs.length === p.win.length && msgs.length >= 4 ? Math.min(6, has.length - 3) : 0;
  for (let drop = 0; drop <= slides; drop++) {
    const keep = has.slice(drop);
    if (keep.length <= past.length && keep.every((h, i) => same(h, past[i]!))) {
      const rest = past.slice(keep.length);
      // Phiên chưa trả lời câu cuối mà lịch sử đã có câu trả lời (từ nơi khác) → lệch.
      return !p.reply.trim() && rest[0]?.role === "assistant" ? null : rest;
    }
  }
  return null;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class LiveSession {
  private p: Proc | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private closeWhenIdle = false;
  private readonly d: Required<Pick<LiveDeps, "idleMs" | "stallMs" | "drainMs">> & LiveDeps;
  constructor(d: LiveDeps = {}) {
    // Bỏ các khóa undefined (nếu không, `idleMs: undefined` ghi đè mặc định → setTimeout(NaN) = 1 ms).
    const set = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) as LiveDeps;
    this.d = { idleMs: 4 * 60_000, stallMs: 60_000, drainMs: 3000, ...set };
  }

  get alive(): boolean { return !!this.p && !this.p.dead; }
  get busy(): boolean { return !!this.p?.turn && !this.p.turn.settled; }

  /** Dựng tiến trình trước (không gửi gì tới model). Gọi nhiều lần an toàn. `convId` = cuộc trò chuyện sắp nhắn ("" = cuộc mới). */
  warm(spec: LiveSpec, convId = ""): void {
    this.closeWhenIdle = false;
    // Đang trả lời: cấu hình có đổi cũng không được giết tiến trình giữa câu.
    if (this.busy) return;
    // Đang nhớ một cuộc khác thì lượt tới đằng nào cũng phải dựng lại: làm luôn trong lúc người dùng còn gõ.
    this.ensure(spec, !!this.p && this.p.n > 0 && this.p.convId !== convId);
    this.armIdle();
  }

  /** Tắt ngay nếu đang rảnh; đang trả lời dở thì tắt khi xong lượt (không cắt ngang câu trả lời). */
  close(force = false): void {
    if (this.busy && !force) { this.closeWhenIdle = true; return; }
    this.kill();
  }

  private kill(): void {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    const p = this.p;
    this.p = null;
    if (!p) return;
    p.dead = true;
    for (const f of p.reqs.values()) f({ ok: false, error: "closed" });
    p.reqs.clear();
    (this.d.kill ?? killTree)(p.child);
  }

  /** Ghi sổ ngữ cảnh tiến trình đang chứa sau một lượt: số tin + cửa sổ (chỉ khi có câu trả lời; không có thì cửa sổ không trượt đều). */
  private record(p: Proc, o: LiveTurn, reply: string): void {
    const has = !!reply.trim();
    p.convId = o.convId;
    p.n = o.messages.length + (has ? 1 : 0);
    p.win = o.messages.map((m) => m.content);
    p.reply = reply;
  }

  private stillDraining(p: Proc): boolean { return !!p.draining; }

  private armIdle(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.idle = null; if (this.busy) this.armIdle(); else this.kill(); }, this.d.idleMs);
    (this.idle as { unref?: () => void }).unref?.();
  }

  private ensure(spec: LiveSpec, force = false): Proc {
    const cur = this.p;
    // Model "" (CLI tự chọn) sau khi đã chọn tên cụ thể: không có cách bỏ chọn tại chỗ → dựng lại.
    const stale = !cur || cur.dead || cur.key !== spec.key || (!spec.model && !!cur.model);
    if (cur && !stale && !force) return cur;
    if (cur) this.kill();
    const child = (this.d.spawn ?? nodeSpawn)(spec.exe, [...spec.args, ...(spec.model ? ["--model", spec.model] : [])], { cwd: spec.cwd, env: spec.env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const p: Proc = { child, key: spec.key, model: spec.model, convId: "", n: 0, win: null, reply: "", buf: "", stderr: "", dead: false, turn: null, draining: null, warmedAt: Date.now(), reqs: new Map(), reqN: 0 };
    this.p = p;
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (c: string) => this.onData(p, c));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (c: string) => { p.stderr = (p.stderr + c).slice(-8000); });
    child.stdin?.on("error", () => { /* tiến trình đóng stdin: onExit xử lý */ });
    child.on("error", (e) => { p.spawnError = `${(e as NodeJS.ErrnoException).code ?? ""} ${e.message}`.trim(); this.onExit(p, null); });
    child.on("close", (code) => this.onExit(p, code));
    // Khởi tạo phía CLI (nạp cấu hình, hook…) ngay khi chờ người dùng nói; không gọi model.
    this.control(p, { subtype: "initialize" });
    return p;
  }

  private control(p: Proc, request: Record<string, unknown>, wait?: number): Promise<{ ok: boolean; error?: string }> {
    const id = `ai-${++p.reqN}`;
    const res = new Promise<{ ok: boolean; error?: string }>((resolve) => {
      if (!wait) { resolve({ ok: true }); return; }
      const t = setTimeout(() => { p.reqs.delete(id); resolve({ ok: false, error: "timeout" }); }, wait);
      p.reqs.set(id, (r) => { clearTimeout(t); resolve(r); });
    });
    this.write(p, { type: "control_request", request_id: id, request });
    return res;
  }

  private write(p: Proc, o: unknown): void {
    if (p.dead) return;
    try { p.child.stdin?.write(JSON.stringify(o) + "\n", "utf8"); } catch { /* onExit xử lý */ }
  }

  private onData(p: Proc, chunk: string): void {
    p.buf += chunk;
    let i: number;
    while ((i = p.buf.indexOf("\n")) >= 0) {
      const line = p.buf.slice(0, i).replace(/\r$/, "");
      p.buf = p.buf.slice(i + 1);
      if (line.trim()) this.onLine(p, line);
    }
    if (p.buf.length > 4 * 1024 * 1024) p.buf = "";
  }

  private onLine(p: Proc, line: string): void {
    const t = p.turn;
    if (line.startsWith('{"type":"control_response"')) {
      try {
        const j = JSON.parse(line) as { response?: { subtype?: string; request_id?: string; error?: string } };
        const id = j.response?.request_id;
        const f = id ? p.reqs.get(id) : undefined;
        if (id && f) { p.reqs.delete(id); f({ ok: j.response?.subtype === "success", error: j.response?.error }); }
      } catch { /* dòng hỏng */ }
      return;
    }
    if (!t || t.settled) return;
    t.onActivity();
    const evs = t.parser.feed(line);
    if (!evs.length) return;
    for (const e of evs) if (e.t === "delta") { t.sawDelta = true; t.text += e.text; }
    t.onEvents(evs);
    if (evs.some((e) => e.t === "done" || e.t === "error")) { t.settled = true; t.onSettled(); }
  }

  private onExit(p: Proc, code: number | null): void {
    if (p.dead && !p.turn) return;
    p.dead = true;
    if (this.p === p) this.p = null;
    for (const f of p.reqs.values()) f({ ok: false, error: "exit" });
    p.reqs.clear();
    const t = p.turn;
    if (t && !t.settled) { t.settled = true; t.onDeath({ code, stderr: p.stderr, spawnError: p.spawnError }); }
    else if (t) t.onSettled();
  }

  /**
   * Một lượt trả lời. Thứ tự: bảo đảm tiến trình đúng cấu hình + đúng ngữ cảnh → (đổi model tại chỗ) → ghi tin → phát StreamEvent.
   * Hủy (signal) → `interrupt`, phát error "cancelled" ngay. Tiến trình chết/treo → dựng lại và gửi lại MỘT lần nếu chưa có chữ nào.
   */
  async *run(spec: LiveSpec, o: LiveTurn): AsyncGenerator<StreamEvent> {
    yield { t: "start" };
    let retried = false;
    for (;;) {
      if (o.signal.aborted) { yield { t: "error", code: "cancelled", message: "Đã dừng." }; return; }
      this.closeWhenIdle = false;
      const warm = this.alive && this.p!.key === spec.key;
      let p = this.ensure(spec);
      if (p.draining) {
        await Promise.race([p.draining, sleep(this.d.drainMs)]);
        if (this.stillDraining(p)) p = this.ensure(spec, true);
      }
      const len = o.messages.length;
      const gap = p.convId === o.convId && p.n > 0 ? behind(p, o.messages) : null;
      const late = gap?.length ? gap : null;
      const synced = !!gap || (len === 1 && p.n === 0 && p.convId === "");
      if (!synced && p.n > 0) { this.kill(); p = this.ensure(spec, true); }
      const fresh = !synced || p.n === 0 && len > 1;
      if (spec.model && p.model !== spec.model) {
        const r = await this.control(p, { subtype: "set_model", model: spec.model }, 4000);
        if (r.ok) p.model = spec.model;
        else if (r.error !== "timeout") { yield { t: "error", code: "failed", message: `Không đổi được model: ${cleanDetail(r.error ?? "")}` }; return; }
      }

      const queue: StreamEvent[] = [];
      let wake: (() => void) | null = null;
      const kick = () => { wake?.(); };
      const box: { death: { code: number | null; stderr: string; spawnError?: string } | null; timeout: "total" | "stall" | null } = { death: null, timeout: null };
      let firstSeen = false;
      let lastLine = Date.now();
      const turn: Active = {
        parser: new ClaudeStreamParser(), sawDelta: false, text: "", aborted: false, settled: false,
        onEvents: (evs) => {
          if (!firstSeen && !turn.aborted && evs.some((e) => e.t === "delta")) { firstSeen = true; o.trace?.("firstDelta"); }
          if (!turn.aborted) { queue.push(...evs); kick(); }
        },
        onSettled: () => { kick(); },
        onDeath: (info) => { box.death = info; kick(); },
        onActivity: () => { lastLine = Date.now(); },
      };
      let drained!: () => void;
      const drain = new Promise<void>((r) => { drained = r; });
      const origSettled = turn.onSettled;
      turn.onSettled = () => { origSettled(); drained(); };
      const origDeath = turn.onDeath;
      turn.onDeath = (i) => { origDeath(i); drained(); };
      p.turn = turn;
      this.write(p, { type: "user", message: { role: "user", content: fresh ? o.fullText : late ? `(Vừa diễn ra trong cuộc trò chuyện:\n${late.map((m) => `${m.role === "user" ? "Người dùng" : "Trợ lý"}: ${clipMiddle(m.content, 6000)}`).join("\n")})\n\n${o.deltaText}` : o.deltaText } });
      o.trace?.("sent", { warm, fresh });

      const startedAt = Date.now();
      const watch = setInterval(() => {
        if (turn.settled) return;
        const now = Date.now();
        if (now - startedAt > o.timeoutMs) box.timeout = "total";
        else if (now - lastLine > this.d.stallMs) box.timeout = "stall";
        if (box.timeout) kick();
      }, Math.max(20, Math.min(1000, Math.floor(this.d.stallMs / 4))));
      const onAbort = () => { kick(); };
      o.signal.addEventListener("abort", onAbort, { once: true });

      let outcome: "done" | "cancelled" | "timeout" | "died" = "done";
      try {
        for (;;) {
          while (queue.length) {
            const ev = queue.shift()!;
            if (ev.t === "done" || ev.t === "error") {
              // Ghi sổ TRƯỚC khi trả sự kiện cuối: bên nhận thường thoát vòng lặp ngay khi gặp done/error (generator bị return() tại yield).
              if (turn.settled && !box.death) this.record(p, o, turn.text);
              p.turn = null;
              if (this.closeWhenIdle) this.kill(); else this.armIdle();
              outcome = "done";
              yield ev;
              break;
            }
            yield ev;
          }
          if (box.death) { outcome = "died"; break; }
          if (turn.settled && !queue.length) break;
          if (o.signal.aborted) { outcome = "cancelled"; break; }
          if (box.timeout) { outcome = "timeout"; break; }
          await new Promise<void>((r) => { wake = r; });
          wake = null;
        }
      } finally {
        clearInterval(watch);
        o.signal.removeEventListener("abort", onAbort);
        const unfinished = !turn.settled;
        if (unfinished && !box.death && !p.dead) {
          // Generator bị bỏ dở hoặc hủy: ngắt lượt, đợi CLI báo kết thúc rồi mới nhận lượt mới.
          turn.aborted = true;
          this.control(p, { subtype: "interrupt" });
          p.draining = drain.then(() => { if (p.draining) p.draining = null; });
          const guard = setTimeout(() => { if (!turn.settled) { this.d.log?.("[claude-live] ngắt lượt không phản hồi, dựng lại tiến trình"); if (this.p === p) this.kill(); drained(); } }, this.d.drainMs + 500);
          (guard as { unref?: () => void }).unref?.();
          void drain.then(() => { clearTimeout(guard); if (this.closeWhenIdle && this.p === p) this.kill(); });
        }
      }

      if (outcome === "done") return;
      if (outcome === "cancelled") {
        this.record(p, o, turn.text);
        this.armIdle();
        yield { t: "error", code: "cancelled", message: "Đã dừng." };
        return;
      }
      if (outcome === "timeout") {
        this.d.log?.(`[claude-live] ${box.timeout === "stall" ? "treo" : "hết giờ"}, giết tiến trình`);
        if (this.p === p) this.kill();
        yield { t: "error", code: "timeout", message: `Claude Code không trả lời kịp trong ${Math.round((box.timeout === "stall" ? this.d.stallMs : o.timeoutMs) / 1000)} giây.` };
        return;
      }
      // died
      const info = box.death!;
      const missing = !!info.spawnError && /ENOENT|EACCES|not found/i.test(info.spawnError);
      const evs = missing
        ? [{ t: "error", code: "not_installed", message: `Không chạy được ${NAME.claude}: ${cleanDetail(info.spawnError ?? "")}` } as StreamEvent]
        : turn.parser.end({ code: info.code ?? 1, stderr: info.stderr });
      const err = evs.find((e) => e.t === "error");
      const crash = !err || err.code === "failed";
      if (!turn.sawDelta && !retried && crash && !missing) {
        retried = true;
        this.d.log?.(`[claude-live] tiến trình thoát (mã ${info.code}), dựng lại và gửi lại lượt`);
        continue;
      }
      if (this.p === p) this.p = null;
      for (const e of evs) { if (e.t === "error" || e.t === "done") { yield e.t === "done" ? { t: "error", code: "failed", message: `${NAME.claude} dừng giữa chừng.` } : e; return; } }
      yield { t: "error", code: "failed", message: `${NAME.claude} dừng mà không trả lời.` };
      return;
    }
  }
}
