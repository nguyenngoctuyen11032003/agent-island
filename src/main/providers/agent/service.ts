import { homedir } from "node:os";
import { isAbsolute, parse, resolve } from "node:path";
import {
  apiRouteAllowed, cleanAgentText, describeTool, pickAgentProvider, toolLabel, toolStepCost,
  type AgentAvailability, type AgentItem, type AgentLevel, type AgentModeSettings, type AgentProvider, type AgentRunState, type AgentRunView, type AgentStopReason, type AgentUsage, type ProviderPick, type ProviderProbe,
} from "../../../core/agent-mode";
import { agentSystemPrompt, chatWorkPrompt, claudeAgentArgs, codexAgentArgs, computerSystemPrompt, MAX_TASK_CHARS, type CuMcp } from "../../../core/agent-mode-args";
import { ClaudeAgentParser, CodexAgentParser, type AgentImage, type AgentWire } from "../../../core/agent-mode-parse";
import type { Resolved } from "../binary";
import { childEnv } from "../cli-base";
import { classifyError } from "../errors";
import { agentUnsafeReasons } from "../safety";
import { askApproval, denyMessage, type ApprovalDeps, type BrokerPort, type Verdict } from "./bridge";
import type { CuLink } from "./cu-link";
import type { AgentProc, AgentProcOpts } from "./process";
import type { DecideOptions, Decision } from "../../../core/permission-info";

/**
 * Dịch vụ "Chế độ làm việc": một phiên chạy tại một thời điểm. KHÔNG tự bắt đầu, KHÔNG tự thử lại khi lỗi, KHÔNG gọi model khi người dùng chưa giao việc.
 * Trần mỗi phiên (thời gian/bước/ảnh) → dừng + báo, không tự tiếp tục. Dọn tiến trình con theo PID khi dừng/thoát app.
 */
export interface ServiceDeps {
  settings(): AgentModeSettings;
  lang(): "vi" | "en";
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
  /** Tìm file chạy của CLI. */
  binary(p: AgentProvider): Promise<Resolved | null>;
  probes(): Promise<{ claude?: ProviderProbe; codex?: ProviderProbe }>;
  spawn(o: AgentProcOpts): AgentProc;
  broker: BrokerPort;
  /** Quy tắc "Luôn cho phép" của island (tuỳ chọn). */
  rule?: ApprovalDeps["rule"];
  cu: CuLink;
  /** Ảnh chụp → data URL thu nhỏ để hiển thị (null nếu không làm được). Ảnh gốc không lưu lại. */
  thumb(img: AgentImage): string | null;
  emit(view: AgentRunView): void;
  existsDir(p: string): boolean;
  home?: string;
  log(m: string): void;
  /** Đường API (khóa Anthropic): chỉ gọi khi người dùng bật + xác nhận. Trả hàm chạy vòng lặp. */
  api?: { key(): Promise<string | undefined>; run(o: ApiRunOpts): Promise<void> };
  /** Ghi PID vào sổ (dọn khi thoát). */
  ledger?: { add(pid: number, exe: string): void; remove(pid: number): void };
  /** Kết quả từng lượt của việc giao từ chat (có convId): quay về đúng cuộc trò chuyện. */
  chatResult?(r: { convId: string; ok: boolean; text: string; provider: AgentProvider | "api"; model?: string }): void;
}

/** Giao tiếp giữa phiên và vòng lặp API. */
export interface ApiRunOpts {
  key: string;
  task: string;
  system: string;
  model: string;
  signal: AbortSignal;
  maxSteps: number;
  maxScreenshots: number;
  maxTokens: number;
  maxCostUsd: number;
  emit(w: AgentWire): void;
  cu: CuLink;
}

export type StartInput = { task: string; cwd: string; level?: AgentLevel; cu?: boolean; route?: "cli" | "api"; provider?: "auto" | AgentProvider;
  /**
   * Việc thao tác máy gọi từ trợ lý chat: không cần bật Chế độ làm việc (cổng là công tắc Điều khiển máy + phiên người dùng đồng ý),
   * mức "ask" (Codex chỉ đọc), không nạp cấu hình/MCP riêng, lời nhắc riêng, trần bước/ảnh cao hơn vì mỗi hành động trả một ảnh.
   */
  computer?: boolean; model?: string;
  /**
   * Việc LÀM THẬT giao từ trợ lý chat (hành động `work`): không cần bật Chế độ làm việc (người dùng ra lệnh trực tiếp), mức quyền do
   * cài đặt trợ lý quyết định, nạp CLAUDE.md/kỹ năng của người dùng như Claude Code, dùng điều khiển máy nếu phiên đã được đồng ý.
   */
  chat?: boolean;
  /** Cuộc trò chuyện đã giao việc (cả `computer` lẫn `work`): kết quả mỗi lượt quay về đó; tin tiếp theo nối tiếp phiên. */
  convId?: string };
const COMPUTER_MIN_STEPS = 200;
const COMPUTER_MIN_SHOTS = 150;
const COMPUTER_EFFORT = "low";
/** Codex ở "low" hay bỏ dở việc nhiều bước (D-P): dùng "medium" cho điều khiển máy. */
const COMPUTER_EFFORT_CODEX = "medium";
export type StartResult = { ok: true; id: string; /** Việc từ chat đang xếp hàng chờ việc trước xong (chạy tuần tự, không bao giờ hai CLI cùng lúc). */ queued?: true } | { ok: false; code: StartFailCode; message?: string };
export type StartFailCode = "cu-declined" | "disabled" | "busy" | "empty-task" | "bad-cwd" | "cwd-broad" | "no-provider" | "unsafe-args" | "spawn-failed" | "api-not-ready" | "invalid";

type NewItem = AgentItem extends infer T ? (T extends AgentItem ? Omit<T, "id"> : never) : never;
/** Số việc từ chat được xếp hàng khi đang có việc khác chạy (một tin có thể giao tối đa 3 khối). */
const MAX_QUEUE = 3;
const MAX_ITEMS = 400;
const MAX_ITEM_TEXT = 8000;
const IDLE_END_MS = 5 * 60_000;
const EMIT_MS = 60;
const TERMINAL: readonly AgentRunState[] = ["done", "error", "stopped"];
export const isTerminal = (s: AgentRunState): boolean => TERMINAL.includes(s);

interface Pending { cancel(): void; permItem: number; toolId?: string }

class Run {
  items: AgentItem[] = [];
  nextId = 1;
  state: AgentRunState = "starting";
  usage = { steps: 0, screenshots: 0, tokens: 0, costUsd: undefined as number | undefined };
  proc?: AgentProc;
  pending = new Map<string, Pending>();
  shotCounted = new Set<string>();
  stopReason?: AgentStopReason;
  error?: AgentRunView["error"];
  summary?: string;
  deadlineTimer: unknown;
  idleTimer: unknown;
  streaming = false;
  toolItems = new Map<string, number>();
  abort = new AbortController();
  ended = false;
  textTurn = "";
  computer = false;
  maxSteps = 0;
  maxScreenshots = 0;
  chat = false;
  convId = "";
  model = "";
  /** Đã báo kết quả của lượt hiện tại về chat chưa. */
  reported = false;
  /** Mốc đầu LƯỢT hiện tại: trần bước/ảnh/thời gian tính từ đây (reset mỗi lượt giao việc nối tiếp), không cộng dồn cả phiên. */
  turn = { steps: 0, shots: 0, at: 0 };
  constructor(public id: string, public provider: AgentProvider | "api", public providerReason: AgentRunView["providerReason"], public level: AgentLevel, public cwd: string, public task: string, public startedAt: number, public deadline: number, public cu: boolean, public notes: string[], public canFollowUp: boolean) {}
}

export class AgentService {
  private run: Run | null = null;
  private emitTimer: unknown = null;
  private seq = 0;
  /** Đã giành quyền khởi động (gán ĐỒNG BỘ ở đầu start(), trước mọi await): `this.run` chỉ được gán sau các await nên không đủ để chặn đua. */
  private starting = false;
  private queue: StartInput[] = [];
  private draining = false;

  constructor(private d: ServiceDeps) {}

  /* ---------------------------------------------------------------- trạng thái */

  /** Khả dụng cho giao diện: chỉ hiện lối vào khi bật VÀ có nhà cung cấp dùng được (không nút giả). */
  async availability(): Promise<AgentAvailability> {
    const s = this.d.settings();
    const probes = await this.d.probes().catch(() => ({}) as { claude?: ProviderProbe; codex?: ProviderProbe });
    const pick = pickAgentProvider(s.provider, probes);
    const hasKey = s.api.enabled && s.api.acknowledged ? !!(await this.d.api?.key().catch(() => undefined)) : false;
    return {
      enabled: s.enabled,
      available: s.enabled && pick.provider !== null,
      pick, ...(probes.claude ? { claude: probes.claude } : {}), ...(probes.codex ? { codex: probes.codex } : {}),
      cu: { available: this.d.cu.available(), active: this.d.cu.active() },
      apiReady: !!this.d.api && apiRouteAllowed(s.api, hasKey),
    };
  }

  view(): AgentRunView | null {
    const r = this.run;
    if (!r) return null;
    const now = this.d.now();
    const s = this.d.settings();
    const usage: AgentUsage = { steps: r.usage.steps - r.turn.steps, screenshots: r.usage.screenshots - r.turn.shots, elapsedMs: Math.max(0, (r.ended ? this.endedAt(r) : now) - (r.turn.at || r.startedAt)), tokens: r.usage.tokens, ...(r.usage.costUsd !== undefined ? { costUsd: r.usage.costUsd } : {}) };
    return {
      id: r.id, state: r.state, provider: r.provider, providerReason: r.providerReason, level: r.level, cwd: r.cwd, task: cleanAgentText(r.task, 400),
      startedAt: r.startedAt, deadline: r.deadline, usage,
      limits: { maxMinutes: s.maxMinutes, maxSteps: r.maxSteps || s.maxSteps, maxScreenshots: r.maxScreenshots || s.maxScreenshots, approvalSec: s.approvalSec },
      items: r.items.slice(), ...(r.stopReason ? { stopReason: r.stopReason } : {}), ...(r.error ? { error: r.error } : {}), ...(r.summary ? { summary: r.summary } : {}),
      cu: r.cu, notes: r.notes.slice(), ...(r.computer ? { computer: true } : {}), ...(r.chat ? { chat: true } : {}),
    };
  }
  private endTimes = new WeakMap<Run, number>();
  private endedAt(r: Run): number { return this.endTimes.get(r) ?? this.d.now(); }

  get busy(): boolean { return !!this.run && !isTerminal(this.run.state); }

  private push() {
    if (this.emitTimer) return;
    this.emitTimer = this.d.setTimeout(() => { this.emitTimer = null; const v = this.view(); if (v) { try { this.d.emit(v); } catch { /* cửa sổ đã đóng */ } } }, EMIT_MS);
  }
  private flush() {
    if (this.emitTimer) { this.d.clearTimeout(this.emitTimer); this.emitTimer = null; }
    const v = this.view();
    if (v) { try { this.d.emit(v); } catch { /* cửa sổ đã đóng */ } }
  }

  private add(r: Run, it: NewItem): AgentItem {
    const item = { ...it, id: r.nextId++ } as AgentItem;
    r.items.push(item);
    if (r.items.length > MAX_ITEMS) r.items.splice(0, r.items.length - MAX_ITEMS);
    r.streaming = false;
    return item;
  }
  private note(r: Run, code: string, text = "") { this.add(r, { k: "note", code, text: cleanAgentText(text, 300) }); }

  /* ---------------------------------------------------------------- bắt đầu */

  /**
   * Bắt đầu một việc. KHÓA gán ngay đầu hàm, trước mọi await: nhiều lệnh start gọi gần như cùng lúc (một tin có thể mang 3 khối work/computer
   * tự chạy) không bao giờ sinh nhiều CLI. Việc từ chat gặp lúc đang bận được XẾP HÀNG (tối đa 3) chạy tuần tự; việc từ khung
   * Chế độ làm việc thì báo "busy" như cũ.
   */
  async start(inp: StartInput): Promise<StartResult> {
    if (this.starting) return this.enqueue(inp);
    this.starting = true;
    try { return await this.startNow(inp); } finally { this.starting = false; this.afterChange(); }
  }

  private enqueue(inp: StartInput): StartResult {
    if (!(inp.chat === true || inp.computer === true) || this.queue.length >= MAX_QUEUE) return { ok: false, code: "busy" };
    this.queue.push(inp);
    this.push();
    return { ok: true, id: "queued", queued: true };
  }

  /** Việc trước đã xong lượt / đã kết thúc → chạy việc xếp hàng kế tiếp (tuần tự). */
  private afterChange() { void this.drain(); }
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length && !this.starting) {
        const cur = this.run;
        // Chỉ chạy khi không còn việc đang làm: phiên đã kết thúc, hoặc chỉ đang chờ tin tiếp mà kết quả đã báo (startNow khép nó lại).
        const idle = !cur || isTerminal(cur.state) || (cur.state === "followup" && cur.reported);
        if (!idle) return;
        const next = this.queue.shift()!;
        this.starting = true;
        let res: StartResult;
        try { res = await this.startNow(next); } catch (e) { res = { ok: false, code: "spawn-failed", message: (e as Error).message }; } finally { this.starting = false; }
        if (!res.ok && next.convId && this.d.chatResult) {
          const vi = this.d.lang() === "vi";
          try { this.d.chatResult({ convId: next.convId.slice(0, 200), ok: false, text: vi ? `Không bắt đầu được việc đã xếp hàng (${res.code}${res.message ? `: ${res.message}` : ""}).` : `Could not start the queued task (${res.code}${res.message ? `: ${res.message}` : ""}).`, provider: "claude" }); } catch { /* chat đã đóng */ }
        }
        if (res.ok) return; // đang chạy việc này; các việc còn lại chờ nó xong
      }
    } finally { this.draining = false; }
  }

  private async startNow(inp: StartInput): Promise<StartResult> {
    const s = this.d.settings();
    const computer = inp.computer === true;
    const chat = !computer && inp.chat === true;
    const convId = typeof inp.convId === "string" ? inp.convId.slice(0, 200) : "";
    if (!computer && !chat && !s.enabled) return { ok: false, code: "disabled" };
    if (computer && !this.d.cu.available()) return { ok: false, code: "disabled" };
    const task = typeof inp.task === "string" ? inp.task.trim().slice(0, MAX_TASK_CHARS) : "";
    if (!task) return { ok: false, code: "empty-task" };
    // Cùng cuộc trò chuyện giao tiếp việc khi phiên trước đang chờ: nối tiếp đúng phiên đó (agent còn nhớ việc đã làm).
    const cur = this.run;
    if (chat && convId && cur && cur.chat && cur.convId === convId && cur.state === "followup" && cur.canFollowUp) {
      const r = this.send(task);
      return r.ok ? { ok: true, id: cur.id } : { ok: false, code: "busy" };
    }
    // Phiên trước đã xong lượt và chỉ đang chờ tin tiếp (kết quả đã báo): việc mới từ chat thì khép phiên đó lại thay vì báo bận.
    if ((chat || computer) && cur && cur.state === "followup" && cur.reported) this.finalize(cur, "done");
    if (this.busy) return { ok: false, code: "busy" };
    const level: AgentLevel = computer ? "ask" : inp.level ?? s.level;
    // Thư mục làm việc: do người dùng chọn (không mặc định ~), tuyệt đối, tồn tại, không phải gốc ổ đĩa / thư mục cá nhân.
    const rawCwd = typeof inp.cwd === "string" ? inp.cwd.trim() : "";
    const cwd = rawCwd && isAbsolute(rawCwd) ? resolve(rawCwd) : "";
    if (!cwd || !this.d.existsDir(cwd)) return { ok: false, code: "bad-cwd" };
    const home = resolve(this.d.home ?? homedir());
    if (parse(cwd).root.toLowerCase() === cwd.toLowerCase() || cwd.toLowerCase() === home.toLowerCase()) return { ok: false, code: "cwd-broad" };

    const route = inp.route ?? "cli";
    if (route === "api" && !computer) return this.startApi(task, cwd, level, s);

    const probes = await this.d.probes().catch(() => ({}) as { claude?: ProviderProbe; codex?: ProviderProbe });
    const pick: ProviderPick = pickAgentProvider(inp.provider ?? s.provider, probes);
    if (!pick.provider) return { ok: false, code: "no-provider" };
    const provider = pick.provider;
    const bin = await this.d.binary(provider);
    if (!bin) return { ok: false, code: "no-provider" };

    // Điều khiển máy: chỉ khi người dùng muốn VÀ chính họ đã bắt đầu/đồng ý phiên điều khiển máy (h-cu hỏi). Không bao giờ tự bắt đầu.
    const notes: string[] = [];
    let cuMcp: CuMcp | null = null;
    if (inp.cu) {
      if (!this.d.cu.active()) { const ok = await this.d.cu.propose(Math.min(s.maxMinutes, 30)); if (!ok) notes.push("cu-declined"); }
      cuMcp = this.d.cu.active() ? this.d.cu.mcp() : null;
      if (inp.cu && !cuMcp && !notes.includes("cu-declined")) notes.push("cu-unavailable");
    } else if (chat && this.d.cu.available() && this.d.cu.active()) {
      // Việc giao từ chat: phiên điều khiển máy người dùng ĐÃ đồng ý thì cho dùng luôn (không tự mở phiên mới).
      cuMcp = this.d.cu.mcp();
    }
    // Việc thao tác máy mà không điều khiển được thì không chạy (không gọi model vô ích).
    if (computer && !cuMcp) return { ok: false, code: "cu-declined" };
    if (computer && this.busy) return { ok: false, code: "busy" };
    if (provider === "codex" && !computer && !chat) notes.push(level === "ask" ? "codex-ask-readonly" : "codex-no-escalation");
    if (pick.reason === "claude-unavailable") notes.push("provider-fallback");

    const base = computer ? computerSystemPrompt(this.d.lang()) : agentSystemPrompt({ lang: this.d.lang(), cwd, cu: !!cuMcp, level, provider });
    const system = chat ? `${base}\n${chatWorkPrompt(this.d.lang(), !!this.d.cu.available(), provider)}` : base;
    const model = computer || chat ? inp.model ?? (chat ? s.model : "") : s.model;
    const effort = computer ? (provider === "codex" ? COMPUTER_EFFORT_CODEX : COMPUTER_EFFORT) : s.effort;
    const userConfig = computer ? false : s.userConfig;
    const args = provider === "claude"
      ? claudeAgentArgs({ level, model, effort, system, userConfig, userMcp: computer ? false : s.userMcp, cu: cuMcp })
      : codexAgentArgs({ level, cwd, model, effort, userConfig, cu: cuMcp });
    const bad = agentUnsafeReasons(provider, args);
    if (bad.length) { this.d.log(`[work] đối số bị từ chối: ${bad.join("; ")}`); return { ok: false, code: "unsafe-args", message: bad[0] }; }

    const now = this.d.now();
    const r = new Run(`w${now.toString(36)}${(++this.seq).toString(36)}`, provider, pick.reason, level, cwd, task, now, now + s.maxMinutes * 60_000, !!cuMcp, notes, provider === "claude");
    r.computer = computer;
    r.chat = chat;
    r.convId = convId;
    r.model = model;
    r.turn.at = now;
    r.maxSteps = computer ? Math.max(s.maxSteps, COMPUTER_MIN_STEPS) : s.maxSteps;
    r.maxScreenshots = computer ? Math.max(s.maxScreenshots, COMPUTER_MIN_SHOTS) : s.maxScreenshots;
    this.run = r;
    this.add(r, { k: "user", text: cleanAgentText(task, MAX_ITEM_TEXT) });
    for (const n of notes) this.note(r, n);
    r.deadlineTimer = this.d.setTimeout(() => this.stop("minutes"), s.maxMinutes * 60_000);

    const env = { ...childEnv(bin), ...(cuMcp?.env ?? {}) };
    const parser = provider === "claude" ? new ClaudeAgentParser() : new CodexAgentParser();
    const exeArgs = [...(bin.prefixArgs ?? []), ...args];
    let proc: AgentProc;
    try {
      proc = this.d.spawn({ exe: bin.exe, args: exeArgs, cwd, env, onLine: (l) => this.onLines(r, parser.feed(l)) });
    } catch (e) {
      this.finishError(r, "failed", (e as Error).message);
      return { ok: false, code: "spawn-failed" };
    }
    r.proc = proc;
    if (proc.pid !== undefined) this.d.ledger?.add(proc.pid, bin.exe);
    r.state = "running";
    if (provider === "claude") proc.writeLine({ type: "user", message: { role: "user", content: task } });
    else { proc.writeText(`<instructions>\n${system}\n</instructions>\n\n${task}`); proc.endInput(); }
    void proc.exited.then((x) => { if (proc.pid !== undefined) this.d.ledger?.remove(proc.pid); this.onExit(r, x, parser); });
    this.flush();
    return { ok: true, id: r.id };
  }

  private async startApi(task: string, cwd: string, level: AgentLevel, s: AgentModeSettings): Promise<StartResult> {
    const key = await this.d.api?.key().catch(() => undefined);
    if (!this.d.api || !key || !apiRouteAllowed(s.api, true)) return { ok: false, code: "api-not-ready" };
    if (!this.d.cu.active()) { const ok = await this.d.cu.propose(Math.min(s.maxMinutes, 30)); if (!ok) return { ok: false, code: "api-not-ready", message: "cu-declined" }; }
    const now = this.d.now();
    const r = new Run(`w${now.toString(36)}${(++this.seq).toString(36)}`, "api", "api", level, cwd, task, now, now + s.maxMinutes * 60_000, true, ["api-billed"], false);
    this.run = r;
    this.add(r, { k: "user", text: cleanAgentText(task, MAX_ITEM_TEXT) });
    this.note(r, "api-billed");
    r.state = "running";
    r.maxSteps = s.maxSteps;
    r.maxScreenshots = s.maxScreenshots;
    r.deadlineTimer = this.d.setTimeout(() => this.stop("minutes"), s.maxMinutes * 60_000);
    const system = agentSystemPrompt({ lang: this.d.lang(), cwd, cu: true, level, provider: "claude" });
    void this.d.api.run({
      key, task, system, model: s.api.model, signal: r.abort.signal, maxSteps: s.maxSteps, maxScreenshots: s.maxScreenshots, maxTokens: s.api.maxTokens, maxCostUsd: s.api.maxCostUsd,
      emit: (w) => this.onLines(r, [w]), cu: this.d.cu,
    }).then(() => { if (!r.ended) { r.state = r.state === "error" ? "error" : "done"; this.finalize(r); } }, (e) => { if (!r.ended) this.finishError(r, "failed", (e as Error).message); });
    this.flush();
    return { ok: true, id: r.id };
  }

  /* ---------------------------------------------------------------- sự kiện từ CLI */

  private onLines(r: Run, ws: AgentWire[]) {
    if (r.ended || this.run !== r) return;
    for (const w of ws) this.onWire(r, w);
    this.push();
  }

  private onWire(r: Run, w: AgentWire) {
    const s = this.d.settings();
    switch (w.w) {
      case "init": return;
      case "warn": this.note(r, w.code); return;
      case "text": {
        if (w.sub) return;
        const clean = w.text.replace(/\u0000/g, "");
        const last = r.items[r.items.length - 1];
        if (w.delta && r.streaming && last?.k === "text") last.text = cleanAgentText(last.text + clean, MAX_ITEM_TEXT);
        else { this.add(r, { k: "text", text: cleanAgentText(clean, MAX_ITEM_TEXT) }); r.streaming = w.delta; }
        r.textTurn = (r.streaming ? r.textTurn : "") + clean;
        return;
      }
      case "tool": {
        r.usage.steps += toolStepCost(w.tool, w.input);
        const isShot = /(^|__)screenshot$/.test(w.tool) || (/(^|__)computer$/.test(w.tool) && w.input.action === "screenshot");
        if (isShot) { r.usage.screenshots++; r.shotCounted.add(w.id); }
        const it = this.add(r, { k: "tool", toolId: w.id, tool: toolLabel(w.tool), summary: describeTool(w.tool, w.input), status: "run" });
        r.toolItems.set(w.id, it.id);
        if (r.usage.steps - r.turn.steps > r.maxSteps) this.stop("steps");
        else if (isShot && r.usage.screenshots - r.turn.shots > r.maxScreenshots) this.stop("screenshots");
        return;
      }
      case "tool_result": {
        const idx = r.toolItems.get(w.id);
        const it = idx === undefined ? undefined : r.items.find((x) => x.id === idx);
        if (it?.k === "tool") {
          if (it.status !== "denied") it.status = w.error ? "err" : "ok";
          it.result = cleanAgentText(w.text, 240) || undefined;
          const img = w.images[0];
          if (img) { const t = this.d.thumb(img); if (t) it.thumb = t; }
        }
        // h-cu: MỌI hành động điều khiển máy đều trả ảnh mới ⇒ tính vào trần số ảnh khi ảnh về (nếu chưa tính ở lúc gọi).
        if (w.images.length > 0 && !r.shotCounted.has(w.id)) {
          r.shotCounted.add(w.id);
          r.usage.screenshots++;
          if (r.usage.screenshots - r.turn.shots > r.maxScreenshots) this.stop("screenshots");
        }
        return;
      }
      case "perm": return this.onPerm(r, w);
      case "perm_cancel": { r.pending.get(w.requestId)?.cancel(); return; }
      case "turn_end": {
        if (w.tokens) r.usage.tokens += w.tokens;
        if (w.costUsd !== undefined) r.usage.costUsd = (r.usage.costUsd ?? 0) + w.costUsd;
        if (!w.ok) {
          const text = w.text || (r.provider === "codex" ? "" : "");
          const c = classifyError(r.provider === "codex" ? "codex" : "claude", { text, tag: w.errorTag, status: w.status });
          this.finishError(r, c.code, c.message, c.hint);
          return;
        }
        // Hết lượt: hạn thời gian của lượt này xong việc (phiên chờ tin tiếp do bộ hẹn nhàn rỗi lo; lượt sau có hạn mới).
        if (r.deadlineTimer) { this.d.clearTimeout(r.deadlineTimer); r.deadlineTimer = undefined; }
        const summary = cleanAgentText(w.text || r.textTurn, 4000);
        r.summary = summary || r.summary;
        r.textTurn = "";
        this.report(r, true, summary || r.summary || "");
        if (r.canFollowUp) {
          r.state = "followup";
          this.clearIdle(r);
          r.idleTimer = this.d.setTimeout(() => { if (r.state === "followup") { r.proc?.endInput(); } }, IDLE_END_MS);
        } else { r.state = "done"; r.proc?.endInput(); }
        this.afterChange(); // trạng thái đã chuyển (followup/done): việc xếp hàng kế tiếp được chạy
        return;
      }
    }
  }

  private onPerm(r: Run, w: Extract<AgentWire, { w: "perm" }>) {
    const s = this.d.settings();
    const summary = describeTool(w.tool, w.input);
    const permItem = this.add(r, { k: "perm", permId: 0, tool: toolLabel(w.tool), summary, danger: false, state: "pending" }) as Extract<AgentItem, { k: "perm" }>;
    const toolIdx = w.toolUseId ? r.toolItems.get(w.toolUseId) : undefined;
    const call = askApproval({
      broker: this.d.broker, rule: this.d.rule, cuActive: () => this.d.cu.active(),
      setTimeout: (fn, ms) => this.d.setTimeout(fn, ms), clearTimeout: (h) => this.d.clearTimeout(h),
      onAsk: (i) => { permItem.permId = i.permId; permItem.danger = i.danger; permItem.expiresAt = i.expiresAt; if (r.state === "running") r.state = "waiting"; this.push(); },
      onSettled: (_id, v) => { permItem.state = v.behavior === "allow" ? "allowed" : v.reason === "timeout" ? "expired" : "denied"; this.push(); },
    }, { sessionId: `work:${r.id}`, level: r.level, cwd: r.cwd, tool: w.tool, input: w.input, timeoutMs: s.approvalSec * 1000, agent: r.provider === "codex" ? "codex" : "claude" });
    r.pending.set(w.requestId, { cancel: call.cancel, permItem: permItem.id, toolId: w.toolUseId });
    void call.verdict.then((v) => {
      r.pending.delete(w.requestId);
      if (v.behavior === "allow" && v.auto) permItem.state = "auto";
      if (v.behavior === "deny" && toolIdx !== undefined) { const t = r.items.find((x) => x.id === toolIdx); if (t?.k === "tool") t.status = "denied"; }
      if (r.state === "waiting" && r.pending.size === 0) r.state = "running";
      if (!r.ended) this.respond(r, w, v);
      this.push();
    });
  }

  private respond(r: Run, w: Extract<AgentWire, { w: "perm" }>, v: Verdict) {
    const response = v.behavior === "allow"
      ? { behavior: "allow", updatedInput: v.updatedInput ?? w.input }
      : { behavior: "deny", message: v.message };
    r.proc?.writeLine({ type: "control_response", response: { subtype: "success", request_id: w.requestId, response } });
  }

  /* ---------------------------------------------------------------- người dùng */

  /** Gửi tin tiếp theo vào phiên đang chờ (chỉ Claude, khi đã xong một lượt). */
  send(text: unknown): { ok: boolean; code?: string } {
    const r = this.run;
    if (!r || r.state !== "followup" || !r.canFollowUp) return { ok: false, code: "not-waiting" };
    const t = typeof text === "string" ? text.trim().slice(0, MAX_TASK_CHARS) : "";
    if (!t) return { ok: false, code: "empty-task" };
    this.clearIdle(r);
    this.add(r, { k: "user", text: cleanAgentText(t, MAX_ITEM_TEXT) });
    r.state = "running";
    r.reported = false;
    this.newTurn(r);
    if (!r.proc?.writeLine({ type: "user", message: { role: "user", content: t } })) { this.finishError(r, "failed", "stdin closed"); return { ok: false, code: "closed" }; }
    this.push();
    return { ok: true };
  }

  /** Lượt mới (tin nối tiếp): trần bước/ảnh/thời gian tính lại từ đây. Trần CỨNG của từng lượt vẫn nguyên (maxSteps/maxMinutes/maxScreenshots). */
  private newTurn(r: Run) {
    const s = this.d.settings();
    const now = this.d.now();
    r.turn = { steps: r.usage.steps, shots: r.usage.screenshots, at: now };
    r.stopReason = undefined;
    r.deadline = now + s.maxMinutes * 60_000;
    if (r.deadlineTimer) this.d.clearTimeout(r.deadlineTimer);
    r.deadlineTimer = this.d.setTimeout(() => this.stop("minutes"), s.maxMinutes * 60_000);
  }

  /** Người dùng trả lời một thẻ duyệt ngay trong khung trợ lý (cùng broker với island). */
  decide(permId: unknown, decision: unknown, opts: unknown): boolean {
    if (typeof permId !== "number" || !Number.isInteger(permId)) return false;
    if (decision !== "allow" && decision !== "deny") return false;
    // Chỉ cho quyết định yêu cầu thuộc phiên đang chạy.
    const r = this.run;
    if (!r || ![...r.items].some((i) => i.k === "perm" && i.permId === permId && i.state === "pending")) return false;
    const o = opts && typeof opts === "object" ? (opts as DecideOptions) : {};
    return this.d.broker.decide(permId, decision as Decision, { picked: o.picked });
  }

  /** Dừng ngay: từ chối mọi duyệt đang chờ, giết cả cây tiến trình theo PID. */
  stop(reason: AgentStopReason = "user"): boolean {
    this.queue = [];
    const r = this.run;
    if (!r || r.ended) return false;
    r.stopReason = reason;
    this.finalize(r, "stopped");
    if (reason !== "user") this.note(r, `stop-${reason}`);
    return true;
  }

  /** Thoát app: dừng phiên (không chờ). */
  dispose() { this.stop("quit"); }

  /* ---------------------------------------------------------------- kết thúc */

  private clearIdle(r: Run) { if (r.idleTimer) { this.d.clearTimeout(r.idleTimer); r.idleTimer = undefined; } }

  private finalize(r: Run, state?: AgentRunState) {
    if (r.ended) return;
    r.ended = true;
    this.endTimes.set(r, this.d.now());
    if (state) r.state = state;
    else if (!isTerminal(r.state)) r.state = "done";
    this.clearIdle(r);
    if (r.deadlineTimer) { this.d.clearTimeout(r.deadlineTimer); r.deadlineTimer = undefined; }
    for (const p of [...r.pending.values()]) { try { p.cancel(); } catch { /* bỏ qua */ } }
    r.pending.clear();
    for (const it of r.items) { if (it.k === "tool" && it.status === "run") it.status = "err"; if (it.k === "perm" && it.state === "pending") it.state = "denied"; }
    // Dừng/lỗi/chạm trần giữa chừng: giữ lời model nói gần nhất làm tóm tắt để giao diện không trống trơn (tiến độ không bị mất).
    if (r.state !== "done" && !r.summary) { const lt = [...r.items].reverse().find((i) => i.k === "text")?.text; if (lt) r.summary = cleanAgentText(lt, 4000); }
    r.abort.abort();
    try { r.proc?.kill(); } catch { /* đã thoát */ }
    this.flush();
    this.afterChange();
    // Lượt đang dở mà phiên kết thúc (lỗi, dừng, chạm trần): vẫn báo về chat để người dùng biết.
    if (!r.reported) {
      if (r.state === "done") this.report(r, true, r.summary ?? "");
      else this.report(r, false, this.stopReport(r));
    }
  }

  /**
   * Báo cáo khi lượt KHÔNG xong trọn (chạm trần, lỗi, dừng): ngoài lý do còn kèm phần đã làm — lời model nói gần nhất + vài bước cuối + số bước/phút —
   * để người dùng không mất tiến độ; chạm trần thì thêm cách làm tiếp ("làm tiếp"; phiên đã đóng nên việc mới nhận lại phần đã làm từ báo cáo này).
   */
  private stopReport(r: Run): string {
    const vi = this.d.lang() === "vi";
    const head = r.error ? `${r.error.message}${r.error.hint ? ` (${r.error.hint})` : ""}` : stopText(r.stopReason, this.d.lang());
    const lastText = [...r.items].reverse().find((i) => i.k === "text")?.text ?? r.summary ?? "";
    const tools = r.items.filter((i): i is Extract<AgentItem, { k: "tool" }> => i.k === "tool").slice(-5).map((i) => cleanAgentText(`${i.tool}: ${i.summary}`, 90));
    const steps = r.usage.steps - r.turn.steps;
    const mins = Math.max(0, Math.round(((this.endTimes.get(r) ?? this.d.now()) - (r.turn.at || r.startedAt)) / 60_000));
    const parts = [head];
    if (lastText.trim()) parts.push(`${vi ? "Đã làm được:" : "Done so far:"} ${cleanAgentText(lastText, 1200)}`);
    if (tools.length) parts.push(`${vi ? "Các bước gần nhất:" : "Latest steps:"} ${tools.join("; ")} (${vi ? `đã chạy ${steps} bước trong ${mins} phút` : `${steps} steps in ${mins} min`}).`);
    const cap = r.stopReason === "steps" || r.stopReason === "minutes" || r.stopReason === "screenshots";
    if (cap && !r.error) parts.push(vi ? "Nhắn \"làm tiếp\" để mình tiếp tục từ chỗ này (lượt mới có giới hạn riêng)." : "Say \"continue\" and I will pick up from here (a new turn gets its own limits).");
    return parts.join("\n");
  }

  /** Gửi kết quả lượt hiện tại về cuộc trò chuyện đã giao việc (mỗi lượt đúng một lần). */
  private report(r: Run, ok: boolean, text: string) {
    if (r.reported || !r.convId || !this.d.chatResult) return;
    r.reported = true;
    try { this.d.chatResult({ convId: r.convId, ok, text: cleanAgentText(text, 4000), provider: r.provider, ...(r.model ? { model: r.model } : {}) }); } catch { /* chat đã đóng */ }
  }

  private finishError(r: Run, code: string, message: string, hint?: string) {
    if (r.ended) return;
    r.error = { code, message: cleanAgentText(message, 300), ...(hint ? { hint: cleanAgentText(hint, 120) } : {}) };
    this.finalize(r, "error");
  }

  private onExit(r: Run, x: { code: number | null; stderr: string; error?: string; truncated: boolean }, parser: ClaudeAgentParser | CodexAgentParser) {
    if (r.ended || this.run !== r) return;
    if (x.truncated) return this.finishError(r, "failed", "output-too-large");
    if (x.error) {
      const missing = /ENOENT|EACCES|not found/i.test(x.error);
      return this.finishError(r, missing ? "not_installed" : "failed", x.error);
    }
    const completed = r.state === "followup" || r.state === "done" || (parser instanceof CodexAgentParser && parser.finished());
    if (completed && r.state !== "error") { r.state = "done"; return this.finalize(r, "done"); }
    const c = classifyError(r.provider === "codex" ? "codex" : "claude", { text: x.stderr || (parser instanceof CodexAgentParser ? parser.lastErrorText() : "") || `exit ${x.code}` });
    this.finishError(r, c.code, c.message, c.hint);
  }
}

/** Lý do dừng nói bằng lời (cho báo cáo về chat). */
function stopText(reason: AgentStopReason | undefined, lang: "vi" | "en"): string {
  const vi: Record<AgentStopReason, string> = {
    user: "Đã dừng theo yêu cầu của bạn.", minutes: "Đã dừng vì chạm giới hạn thời gian của phiên.", steps: "Đã dừng vì chạm giới hạn số bước của phiên.",
    screenshots: "Đã dừng vì chạm giới hạn số ảnh chụp màn hình.", tokens: "Đã dừng vì chạm giới hạn token.", cost: "Đã dừng vì chạm giới hạn chi phí.",
    quit: "Đã dừng vì ứng dụng thoát.", error: "Đã dừng vì gặp lỗi.",
  };
  const en: Record<AgentStopReason, string> = {
    user: "Stopped at your request.", minutes: "Stopped: the session time limit was reached.", steps: "Stopped: the step limit was reached.",
    screenshots: "Stopped: the screenshot limit was reached.", tokens: "Stopped: the token limit was reached.", cost: "Stopped: the cost limit was reached.",
    quit: "Stopped because the app quit.", error: "Stopped because of an error.",
  };
  return (lang === "vi" ? vi : en)[reason ?? "user"];
}

export { denyMessage };
