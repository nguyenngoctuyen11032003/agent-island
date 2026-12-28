import { homedir } from "node:os";
import { DEFAULT_CLAUDE_MODEL, DEFAULT_EFFORT } from "../models";
import { isAbsolute, parse, resolve } from "node:path";
import {
  apiRouteAllowed, cleanAgentText, describeTool, pickAgentProvider, toolLabel, toolStepCost,
  type AgentAvailability, type AgentItem, type AgentLevel, type AgentModeSettings, type AgentProvider, type AgentRunState, type AgentRunView, type AgentStopReason, type AgentUsage, type ProviderPick, type ProviderProbe, gateLevel } from "../../../core/agent-mode";
import { agentSystemPrompt, chatWorkPrompt, claudeAgentArgs, codexAgentArgs, computerSystemPrompt, MAX_TASK_CHARS, type CuMcp } from "../../../core/agent-mode-args";
import { codexServerArgs, type CodexServerCfg } from "../../../core/agent-mode-codex";
import { isQuestion } from "../../../core/auto-ground";
import type { AgentImage, AgentWire } from "../../../core/agent-mode-parse";
import type { ActiveChatTask } from "../../app/computer-task";
import type { Resolved } from "../binary";
import { childEnv } from "../cli-base";
import { classifyError } from "../errors";
import { agentUnsafeReasons } from "../safety";
import { withBrief, type TaskBrief } from "../../../core/task-brief";
import { askApproval, denyMessage, type ApprovalDeps, type BrokerPort, type Verdict } from "./bridge";
import type { CuLink } from "./cu-link";
import { claudeDriver, codexExecDriver, codexServerDriver, type Driver } from "./drivers";
import type { AgentProc, AgentProcOpts } from "./process";
import type { DecideOptions, Decision } from "../../../core/permission-info";
import { clipMiddle } from "../../../core/prompt-guard";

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
  /** Model khi người dùng không chọn (Codex đọc cache của CLI). Thiếu → Claude "sonnet", Codex để CLI tự chọn. */
  defaultModel?(provider: AgentProvider): string;
  chatResult?(r: { convId: string; ok: boolean; text: string; provider: AgentProvider | "api"; model?: string; /** Người dùng vừa bấm dừng: hiện chữ, đừng đọc to. */ silent?: true }): void;
  /** Đang khởi động một việc có điều khiển máy (chưa có phiên việc): giao diện coi là "đang làm" để còn bấm dừng được. */
  opening?(on: boolean): void;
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

/** Bảo khoan, đợi, dừng: không bao giờ hiểu là đồng ý làm tiếp ngay khi đang nhường người dùng (trợ lý tự làm tiếp khi họ ngừng tay). */
const HOLD_ON = /(?<!\p{L})(?:khoan|đợi|chờ|dừng|ngừng|ngưng|tạm|từ từ|wait|hold on|hold off|stop|pause)(?!\p{L})/iu;
export type StartInput = { task: string; cwd: string; level?: AgentLevel; cu?: boolean; route?: "cli" | "api"; provider?: "auto" | AgentProvider;
  /**
   * Việc thao tác máy gọi từ trợ lý chat: không cần bật Chế độ làm việc (cổng là công tắc Điều khiển máy + đơn của chính người dùng),
   * mức "ask" (Codex chỉ đọc), không nạp cấu hình/MCP riêng, lời nhắc riêng, trần bước/ảnh cao hơn vì mỗi hành động trả một ảnh.
   */
  computer?: boolean; model?: string;
  /**
   * APP đặt khi việc này là đơn trực tiếp của chính người dùng (không bao giờ lấy từ chữ của mô hình, không đi qua IPC work:start):
   * đơn là sự đồng ý, phiên điều khiển máy mở luôn. `askedAt`: lúc họ giao việc (họ tắt sau đó thì đơn này không mở lại).
   */
  userAsked?: boolean; askedAt?: number;
  /** Bối cảnh đi kèm cho người thực hiện (câu trước của người dùng, cách mô hình chat hiểu). `task` vẫn là lệnh duy nhất và là chữ hiển thị. */
  brief?: TaskBrief;
  /**
   * Việc LÀM THẬT giao từ trợ lý chat (hành động `work`): không cần bật Chế độ làm việc (người dùng ra lệnh trực tiếp), mức quyền do
   * cài đặt trợ lý quyết định, nạp CLAUDE.md/kỹ năng của người dùng như Claude Code. KHÔNG được gắn công cụ điều khiển máy chỉ vì tình cờ đang có phiên.
   */
  chat?: boolean;
  /** Cuộc trò chuyện đã giao việc (cả `computer` lẫn `work`): kết quả mỗi lượt quay về đó; tin tiếp theo nối tiếp phiên. */
  convId?: string;
  /** `cwd` là dự án người dùng nêu tên (không phải thư mục mặc định): không được chạy trong phiên đang mở ở thư mục khác. */
  dirChosen?: boolean };
const COMPUTER_MIN_STEPS = 200;
const COMPUTER_MIN_SHOTS = 150;
/** app-server của Codex phải mở được thread trong chừng này, nếu không thì lùi về `codex exec`. */
const SERVER_READY_MS = 40_000;
/** Vừa lùi thì các việc sau dùng thẳng `codex exec` một lúc, khỏi chờ lại. */
const SERVER_RETRY_MS = 10 * 60_000;
/** Cho Codex kịp ngắt lệnh đang chạy trong sandbox (không thuộc cây tiến trình của app) trước khi giết. */
const INTERRUPT_GRACE_MS = 300;
/** Việc trước của cùng cuộc trò chuyện còn được nhắc lại cho phiên mới trong khoảng này. */
const PAST_MS = 2 * 3600_000;
const MAX_PAST = 8;
/** Báo cáo cuối một lượt: đủ dài để không cụt kết quả (kho trò chuyện nhận tối đa 24 000 ký tự mỗi tin). */
const REPORT_MAX = 20_000;
export type StartResult = { ok: true; id: string; /** Việc từ chat đang xếp hàng chờ việc trước xong (chạy tuần tự, không bao giờ hai CLI cùng lúc). */ queued?: true; /** Đã chen thêm vào việc đang chạy của cùng cuộc trò chuyện. */ steered?: true } | { ok: false; code: StartFailCode; message?: string };
export type StartFailCode = "cu-declined" | "cu-unavailable" | "disabled" | "busy" | "empty-task" | "bad-cwd" | "cwd-broad" | "no-provider" | "unsafe-args" | "spawn-failed" | "api-not-ready" | "invalid";

type NewItem = AgentItem extends infer T ? (T extends AgentItem ? Omit<T, "id"> : never) : never;
/** Số việc từ chat được xếp hàng khi đang có việc khác chạy (một tin có thể giao tối đa 3 khối). */
const MAX_QUEUE = 3;
const MAX_ITEMS = 400;
const MAX_ITEM_TEXT = 8000;
const IDLE_END_MS = 5 * 60_000;
const EMIT_MS = 60;
const TERMINAL: readonly AgentRunState[] = ["done", "error", "stopped"];
export const isTerminal = (s: AgentRunState): boolean => TERMINAL.includes(s);

const STEERABLE: readonly AgentRunState[] = ["starting", "running", "waiting"];

interface Pending { cancel(): void; permItem: number; toolId?: string }
/** Việc đang khởi động (dò CLI, chờ đồng ý điều khiển máy…): chưa có phiên nhưng đã dừng được và nhận thêm yêu cầu. */
interface Opening { inp: StartInput; at: number; extra: string[]; cancelled: boolean; silent?: boolean }
const sameDir = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase();

class Run {
  items: AgentItem[] = [];
  nextId = 1;
  state: AgentRunState = "starting";
  usage = { steps: 0, screenshots: 0, tokens: 0, costUsd: undefined as number | undefined };
  proc?: AgentProc;
  driver!: Driver;
  /** Yêu cầu người dùng chen thêm khi đang làm. */
  steers: string[] = [];
  /** Kết quả các lượt đã xong mà CLI còn chạy tiếp vì có yêu cầu chen sát lúc xong: gộp vào báo cáo cuối. */
  partials: string[] = [];
  /** Khóa phiên điều khiển máy (biến môi trường của MCP): đổi thì tiến trình cũ không còn chạm được máy. */
  cuKey = "";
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
  /** Người dùng bấm dừng trên bong bóng/phím dừng: báo cáo "đã dừng" không đọc to. */
  silent = false;
  /** Codex app-server: lùi về `codex exec` khi chưa mở được thread. true = đã lùi. */
  fallback?: (why: string) => boolean;
  /** Mốc đầu LƯỢT hiện tại: trần bước/ảnh/thời gian tính từ đây (reset mỗi lượt giao việc nối tiếp), không cộng dồn cả phiên. */
  turn = { steps: 0, shots: 0, at: 0 };
  constructor(public id: string, public provider: AgentProvider | "api", public providerReason: AgentRunView["providerReason"], public level: AgentLevel, public cwd: string, public task: string, public startedAt: number, public deadline: number, public cu: boolean, public notes: string[], public canFollowUp: boolean) {}
}

export class AgentService {
  private run: Run | null = null;
  private emitTimer: unknown = null;
  private seq = 0;
  /** Đã giành quyền khởi động (gán ĐỒNG BỘ ở đầu start(), trước mọi await): `this.run` chỉ được gán sau các await nên không đủ để chặn đua. */
  private opening: Opening | null = null;
  private queue: StartInput[] = [];
  private draining = false;
  private serverBadAt = -Infinity;
  /** Việc gần nhất của mỗi cuộc trò chuyện (RAM, tối đa MAX_PAST): phiên đã đóng thì phiên mới vẫn biết trước đó đã làm gì. */
  private past = new Map<string, { at: number; task: string; result: string }>();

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
      cu: r.cu, notes: r.notes.slice(), ...(!r.ended && r.driver?.live ? { canSteer: true } : {}), ...(r.computer ? { computer: true } : {}), ...(r.chat ? { chat: true } : {}),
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
    const joined = this.join(inp);
    if (joined) return joined;
    // Việc từ chat gặp lúc việc KHÁC đang chạy: xếp hàng thay vì từ chối.
    if (this.opening || ((inp.chat || inp.computer) && this.run && STEERABLE.includes(this.run.state))) return this.enqueue(inp);
    try { return await this.open(inp); } finally { this.afterChange(); }
  }

  private async open(inp: StartInput): Promise<StartResult> {
    const o: Opening = this.opening = { inp, at: this.d.now(), extra: [], cancelled: false };
    const control = inp.computer === true || inp.cu === true;
    if (control) this.d.opening?.(true);
    try { return await this.startNow(inp, o); } finally {
      this.opening = null;
      // Trạng thái còn chờ bộ gộp (vd. nối tiếp: followup → running) phải tới TRƯỚC khi báo hết "đang khởi động", kẻo pha điều khiển nháy idle.
      if (control) { if (this.emitTimer) this.flush(); this.d.opening?.(false); }
    }
  }

  /** Việc `inp` có thuộc phiên đang mở `r` không: cùng cuộc trò chuyện, cùng loại việc (hoặc phiên có sẵn điều khiển máy), cùng nhà cung cấp. */
  private belongs(r: Run, inp: StartInput): boolean {
    if (!inp.convId || r.convId !== inp.convId.slice(0, 200) || !r.driver?.live) return false;
    if (inp.dirChosen && !sameDir(inp.cwd, r.cwd)) return false;
    if (inp.computer ? !(r.computer || (r.chat && r.cu)) : !(inp.chat && r.chat)) return false;
    return !inp.provider || inp.provider === "auto" || inp.provider === r.provider;
  }

  /** Cùng cuộc trò chuyện nói thêm khi việc đang chạy: chen vào đúng việc đó. null = không áp dụng. */
  private join(inp: StartInput): StartResult | null {
    const r = this.run;
    if (!r || r.ended || !STEERABLE.includes(r.state) || !this.belongs(r, inp)) return null;
    return this.steerIn(inp.task, undefined, inp.brief).ok ? { ok: true, id: r.id, steered: true } : null;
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
      while (this.queue.length && !this.opening) {
        const cur = this.run;
        // Chỉ chạy khi không còn việc đang làm: phiên đã kết thúc, hoặc chỉ đang chờ tin tiếp mà kết quả đã báo (startNow khép nó lại).
        const idle = !cur || isTerminal(cur.state) || (cur.state === "followup" && cur.reported);
        if (!idle) return;
        const next = this.queue.shift()!;
        let res: StartResult, o: Opening | null = null;
        try { const job = this.open(next); o = this.opening as Opening | null; res = await job; } catch (e) { res = { ok: false, code: "spawn-failed", message: (e as Error).message }; }
        if (!res.ok && next.convId && this.d.chatResult) {
          const vi = this.d.lang() === "vi";
          // Người dùng bấm dừng lúc việc đang mở: kết quả bình thường, chỉ hiện chữ, không đọc to.
          const stopped = o?.cancelled === true;
          const text = stopped ? stopText("user", this.d.lang()) : vi ? `Không bắt đầu được việc đã xếp hàng (${res.code}${res.message ? `: ${res.message}` : ""}).` : `Could not start the queued task (${res.code}${res.message ? `: ${res.message}` : ""}).`;
          try { this.d.chatResult({ convId: next.convId.slice(0, 200), ok: stopped, text, provider: "claude", ...(stopped ? { silent: true as const } : {}) }); } catch { /* chat đã đóng */ }
        }
        if (res.ok) return; // đang chạy việc này; các việc còn lại chờ nó xong
      }
    } finally { this.draining = false; }
  }

  private async startNow(inp: StartInput, o: Opening): Promise<StartResult> {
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
    // Thao tác máy: chỉ nối tiếp khi phiên điều khiển máy vẫn là phiên cũ (tiến trình đang giữ khóa của phiên đó).
    // Mức quyền đã đổi: phiên cũ vẫn giữ mức lúc mở, nên phải mở phiên mới.
    if (cur && cur.state === "followup" && cur.canFollowUp && this.belongs(cur, inp) && (computer || !inp.level || inp.level === cur.level) && (!computer || (this.d.cu.active() && this.cuKey(this.d.cu.mcp()) === cur.cuKey))) {
      const r = this.send(task, inp.brief);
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
    if (route === "api" && !computer) return this.startApi(task, cwd, level, s, o);

    const probes = await this.d.probes().catch(() => ({}) as { claude?: ProviderProbe; codex?: ProviderProbe });
    const pick: ProviderPick = pickAgentProvider(inp.provider ?? s.provider, probes);
    if (!pick.provider) return { ok: false, code: "no-provider" };
    const provider = pick.provider;
    const bin = await this.d.binary(provider);
    if (!bin) return { ok: false, code: "no-provider" };

    // Điều khiển máy: công cụ chỉ gắn cho việc thao tác máy hoặc việc người dùng đánh dấu điều khiển máy. Đơn của chính họ là sự đồng ý, không hỏi thêm.
    const notes: string[] = [];
    let cuMcp: CuMcp | null = null;
    if (computer || inp.cu) {
      // Họ đã bảo dừng trong lúc khởi động thì không mở phiên nào nữa.
      if (o.cancelled) return { ok: false, code: "cu-unavailable", message: "cancelled" };
      let declined = false;
      if (computer && inp.userAsked === true) {
        const res = await this.d.cu.startForUser(inp.askedAt ?? o.at);
        if (!res.ok && res.reason !== "declined") return { ok: false, code: "cu-unavailable", ...(res.reason ? { message: res.reason } : {}) };
        declined = !res.ok;
      } else if (!this.d.cu.active()) {
        // Việc thao tác máy không phải đơn trực tiếp của người dùng thì không tự mở phiên (hỏng thì đóng). Hộp Làm việc có đánh dấu = chính họ bấm.
        if (computer) declined = true; else await this.d.cu.start();
      }
      cuMcp = !declined && this.d.cu.active() ? this.d.cu.mcp() : null;
      if (declined) notes.push("cu-declined"); else if (!cuMcp) notes.push("cu-unavailable");
    }
    // Việc thao tác máy mà không điều khiển được thì không chạy (không gọi model vô ích).
    if (computer && !cuMcp) return { ok: false, code: "cu-declined" };
    if (computer && this.busy) return { ok: false, code: "busy" };
    if (pick.reason === "claude-unavailable") notes.push("provider-fallback");

    const server = provider === "codex" && this.d.now() - this.serverBadAt > SERVER_RETRY_MS;
    const base = computer ? computerSystemPrompt(this.d.lang()) : agentSystemPrompt({ lang: this.d.lang(), cwd, cu: !!cuMcp, level, provider });
    const system = chat ? `${base}\n${chatWorkPrompt(this.d.lang(), !!this.d.cu.available(), provider, server)}` : base;
    // Trống = mặc định tiết kiệm của trợ lý (Claude: sonnet; Codex: model cân bằng), mức medium. Muốn mạnh hơn: Cài đặt › Chế độ làm việc.
    const model = (computer || chat ? inp.model || (chat ? s.model : "") : s.model)
      || (this.d.defaultModel?.(provider) ?? (provider === "claude" ? DEFAULT_CLAUDE_MODEL : ""));
    const effort = s.effort || DEFAULT_EFFORT;
    const userConfig = computer ? false : s.userConfig;
    const userMcp = computer ? false : s.userMcp;
    const execArgs = provider === "codex" ? codexAgentArgs({ level, cwd, model, effort, userConfig, cu: cuMcp }) : [];
    const args = provider === "claude" ? claudeAgentArgs({ level, model, effort, system, userConfig, userMcp, cu: cuMcp })
      : server ? codexServerArgs({ cu: cuMcp, userMcp }) : execArgs;
    // app-server: sandbox + chính sách duyệt nằm trong thread/start (kiểm riêng ở agent-mode-codex.ts), ở đây kiểm phần dòng lệnh.
    const bad = agentUnsafeReasons(provider, server ? [...args, ...execArgs] : args);
    if (bad.length) { this.d.log(`[work] đối số bị từ chối: ${bad.join("; ")}`); return { ok: false, code: "unsafe-args", message: bad[0] }; }

    const now = this.d.now();
    const said = [task, ...o.extra].join("\n\n");
    const r = new Run(`w${now.toString(36)}${(++this.seq).toString(36)}`, provider, pick.reason, level, cwd, said, now, this.deadlineFor(!!cuMcp, now), !!cuMcp, notes, true);
    r.cuKey = this.cuKey(cuMcp);
    r.computer = computer;
    r.chat = chat;
    r.convId = convId;
    r.model = model;
    r.turn.at = now;
    r.maxSteps = computer ? Math.max(s.maxSteps, COMPUTER_MIN_STEPS) : s.maxSteps;
    r.maxScreenshots = computer ? Math.max(s.maxScreenshots, COMPUTER_MIN_SHOTS) : s.maxScreenshots;
    this.run = r;
    for (const t of [task, ...o.extra]) this.add(r, { k: "user", text: cleanAgentText(t, MAX_ITEM_TEXT) });
    for (const n of notes) this.note(r, n);
    // Người dùng đã bảo dừng (hoặc app đang thoát) trong lúc khởi động: không mở CLI nào cả.
    if (o.cancelled) { r.stopReason = "user"; r.silent = o.silent === true; this.finalize(r, "stopped"); return { ok: true, id: r.id }; }
    this.armDeadline(r);

    const env = { ...childEnv(bin), ...(cuMcp?.env ?? {}) };
    const full = this.withPast(convId, withBrief(said, inp.brief, this.d.lang()));
    const useExec = (firstTask: string) => {
      r.canFollowUp = false;
      const code = level === "ask" ? "codex-ask-readonly" : "codex-no-escalation";
      if (!computer && !chat) { r.notes.push(code); this.note(r, code); }
      return this.launch(r, codexExecDriver(system), bin, execArgs, env, firstTask);
    };
    const err = provider === "claude" ? this.launch(r, claudeDriver(), bin, args, env, full)
      : server ? this.launchServer(r, { level, cwd, model, effort, system, userConfig, userMcp }, bin, args, env, full, () => useExec([full, ...r.steers].join("\n\n")))
      : useExec(full);
    if (err !== null) { this.finishError(r, "failed", err); return { ok: false, code: "spawn-failed" }; }
    r.state = "running";
    this.flush();
    return { ok: true, id: r.id };
  }

  private cuKey(m: CuMcp | null): string { return m ? JSON.stringify([m.env, m.codexArgs]) : ""; }

  /** Trần thời gian một lượt. Việc điều khiển máy KHÔNG có hạn giờ (0): nó chạy tới khi xong hoặc người dùng tắt; trần bước/ảnh/chi phí vẫn giữ. */
  private deadlineFor(cu: boolean, now: number): number { return cu ? 0 : now + this.d.settings().maxMinutes * 60_000; }
  private armDeadline(r: Run): void {
    if (r.deadlineTimer) this.d.clearTimeout(r.deadlineTimer);
    r.deadlineTimer = r.cu ? undefined : this.d.setTimeout(() => this.stop("minutes"), this.d.settings().maxMinutes * 60_000);
  }

  /** Chạy CLI qua `driver`. Trả null khi ổn, hoặc thông điệp lỗi khi không spawn được. */
  private launch(r: Run, driver: Driver, bin: Resolved, args: readonly string[], env: NodeJS.ProcessEnv, task: string): string | null {
    r.driver = driver;
    let proc: AgentProc;
    try {
      // Tiến trình đã bị thay (lùi về exec) thì dòng/thoát muộn của nó không được ảnh hưởng phiên.
      proc = this.d.spawn({ exe: bin.exe, args: [...(bin.prefixArgs ?? []), ...args], cwd: r.cwd, env, onLine: (l) => { if (r.driver === driver) this.onLines(r, driver.feed(l)); } });
    } catch (e) { return (e as Error).message; }
    r.proc = proc;
    driver.attach(proc);
    if (proc.pid !== undefined) this.d.ledger?.add(proc.pid, bin.exe);
    driver.begin(task);
    void proc.exited.then((x) => { if (proc.pid !== undefined) this.d.ledger?.remove(proc.pid); if (r.driver === driver) this.onExit(r, x); });
    return null;
  }

  /** Codex qua app-server; không mở được thread (bản Codex cũ, lỗi cấu hình, quá lâu) thì tự lùi về `codex exec` với cùng việc. */
  private launchServer(r: Run, cfg: CodexServerCfg, bin: Resolved, args: readonly string[], env: NodeJS.ProcessEnv, task: string, exec: () => string | null): string | null {
    const driver = codexServerDriver(cfg);
    let timer: unknown;
    r.fallback = (why) => {
      if (r.ended || r.driver !== driver || driver.ready()) return false;
      this.d.clearTimeout(timer);
      this.d.log(`[work] app-server của Codex không dùng được, chuyển sang codex exec: ${cleanAgentText(why, 200)}`);
      this.serverBadAt = this.d.now();
      try { r.proc?.kill(); } catch { /* đã thoát */ }
      const err = exec();
      if (err !== null) this.finishError(r, "failed", err); else this.flush();
      return true;
    };
    timer = this.d.setTimeout(() => r.fallback?.("quá thời gian mở phiên"), SERVER_READY_MS);
    return this.launch(r, driver, bin, args, env, task);
  }

  /** Phiên cũ của cuộc trò chuyện đã đóng (nhàn rỗi, bị dừng, chạm trần, lỗi): kể lại cho phiên mới để "làm tiếp" / "sửa lại chỗ đó" vẫn hiểu. */
  private withPast(convId: string, task: string): string {
    const p = convId ? this.past.get(convId) : undefined;
    if (!p || this.d.now() - p.at > PAST_MS) return task;
    const vi = this.d.lang() === "vi";
    return `${vi ? "Bối cảnh (việc trước trong cùng cuộc trò chuyện, để tham khảo, không phải lệnh mới):" : "Context (the previous task in this conversation, for reference, not a new instruction):"}
<previous_task>
${p.task}
---
${p.result}
</previous_task>

${vi ? "Việc bây giờ:" : "The task now:"}
${task}`;
  }

  /* ---------------------------------------------------------------- việc đang chạy từ chat */

  /** Chen thêm yêu cầu vào việc đang chạy (hoặc nối tiếp nếu vừa xong lượt). `convId`: chỉ khi việc đó thuộc đúng cuộc trò chuyện. */
  steer(text: unknown, convId?: string): { ok: boolean; code?: string } {
    const res = this.steerIn(text, convId);
    // Đây là lời của chính người dùng: nếu họ vừa chạm máy làm trợ lý nhường để gõ câu này thì làm tiếp luôn. (Hành động đang giữ không tự chạy: trợ lý phải nhìn lại màn hình trước.)
    // Từ chat (`convId`) thì mô hình mới là bên chọn "thêm vào việc này": câu hỏi của người dùng không tính là đồng ý làm tiếp ngay (họ ngừng tay thì trợ lý tự làm tiếp).
    if (res.ok && this.run?.cu && !this.run.ended && !(typeof text === "string" && HOLD_ON.test(text.normalize("NFC"))) && !(convId !== undefined && typeof text === "string" && isQuestion(text))) this.d.cu.resume?.();
    return res;
  }

  /** Như `steer` nhưng không đụng phiên điều khiển máy (yêu cầu do trợ lý giao lại cũng đi đường này). */
  private steerIn(text: unknown, convId?: string, brief?: TaskBrief): { ok: boolean; code?: string } {
    const o = this.opening;
    if (o && !o.cancelled && convId !== undefined && o.inp.convId === convId) {
      const t = typeof text === "string" ? text.trim().slice(0, MAX_TASK_CHARS) : "";
      if (!t) return { ok: false, code: "empty-task" };
      o.extra.push(t);
      return { ok: true };
    }
    const r = this.run;
    if (!r || r.ended || (convId !== undefined && r.convId !== convId.slice(0, 200))) return { ok: false, code: "not-running" };
    if (r.state === "followup") return this.send(text, brief);
    if (!STEERABLE.includes(r.state)) return { ok: false, code: "not-running" };
    const t = typeof text === "string" ? text.trim().slice(0, MAX_TASK_CHARS) : "";
    if (!t) return { ok: false, code: "empty-task" };
    if (!r.driver?.live) return { ok: false, code: "no-steer" };
    if (!r.driver.steer(withBrief(t, brief, this.d.lang()))) return { ok: false, code: "closed" };
    r.steers.push(t);
    this.add(r, { k: "user", text: cleanAgentText(t, MAX_ITEM_TEXT) });
    this.newTurn(r); // người dùng vừa giao thêm: trần bước/thời gian tính lại như một lượt giao việc
    this.push();
    return { ok: true };
  }

  /** Việc giao từ chat đang mở (đang làm / chờ duyệt / vừa xong và còn nhớ). */
  activeTask(): ActiveChatTask | null {
    const o = this.opening;
    if (o?.inp.convId && !o.cancelled) return { id: "opening", convId: o.inp.convId, kind: o.inp.computer ? "computer" : "work", provider: o.inp.provider === "codex" ? "codex" : "claude", state: "running", task: cleanAgentText(o.inp.task, 600), startedAt: o.at, steps: 0, steers: o.extra.slice(-5).map((x) => cleanAgentText(x, 300)), queued: this.queue.length };
    const r = this.run;
    if (!r || r.ended || !r.convId || r.provider === "api" || (r.state === "followup" && !r.canFollowUp)) return null;
    const state = r.state === "waiting" ? "waiting" : r.state === "followup" ? "followup" : STEERABLE.includes(r.state) ? "running" : null;
    if (!state) return null;
    const rev = [...r.items].reverse();
    const text = (state === "followup" && r.summary) || rev.find((i) => i.k === "text")?.text;
    const tool = rev.find((i): i is Extract<AgentItem, { k: "tool" }> => i.k === "tool");
    return {
      id: r.id, convId: r.convId, kind: r.computer ? "computer" : "work", provider: r.provider, state, task: cleanAgentText(r.task, 600), startedAt: r.startedAt, steps: r.usage.steps,
      ...(text ? { lastText: cleanAgentText(text, 600) } : {}), ...(tool ? { lastStep: cleanAgentText(`${tool.tool}: ${tool.summary}`, 200) } : {}),
      steers: r.steers.slice(-5).map((x) => cleanAgentText(x, 300)), queued: this.queue.length,
    };
  }

  /** Dừng việc đang làm của cuộc trò chuyện (không convId = bất kỳ). Việc đã xong lượt thì không có gì để dừng. */
  stopTask(convId?: string): boolean {
    const r = this.run;
    const mine = (id: string | undefined) => convId === undefined || id === convId;
    const o = this.opening;
    if (o?.inp.convId && mine(o.inp.convId)) { o.cancelled = true; this.queue = this.queue.filter((q) => !mine(q.convId)); return true; }
    if (r && !r.ended && r.convId && mine(r.convId) && STEERABLE.includes(r.state)) return this.stop("user", this.queue.filter((q) => !mine(q.convId)));
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => !mine(q.convId));
    return this.queue.length < before;
  }

  private async startApi(task: string, cwd: string, level: AgentLevel, s: AgentModeSettings, o: Opening): Promise<StartResult> {
    const key = await this.d.api?.key().catch(() => undefined);
    if (!this.d.api || !key || !apiRouteAllowed(s.api, true)) return { ok: false, code: "api-not-ready" };
    if (o.cancelled) return { ok: false, code: "cu-unavailable", message: "cancelled" };
    // Người dùng tự bấm chạy đường API (luôn điều khiển máy): mở phiên luôn.
    if (!this.d.cu.active()) { const res = await this.d.cu.start(); if (!res.ok) return { ok: false, code: "cu-unavailable", ...(res.reason ? { message: res.reason } : {}) }; }
    const now = this.d.now();
    const r = new Run(`w${now.toString(36)}${(++this.seq).toString(36)}`, "api", "api", level, cwd, task, now, this.deadlineFor(true, now), true, ["api-billed"], false);
    this.run = r;
    this.add(r, { k: "user", text: cleanAgentText(task, MAX_ITEM_TEXT) });
    if (o.cancelled) { r.stopReason = "user"; r.silent = o.silent === true; this.finalize(r, "stopped"); return { ok: true, id: r.id }; }
    this.note(r, "api-billed");
    r.state = "running";
    r.maxSteps = s.maxSteps;
    r.maxScreenshots = s.maxScreenshots;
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
      case "server_failed": if (!r.fallback?.(w.text)) this.finishError(r, "failed", w.text); return;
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
        // Claude báo chi phí CỘNG DỒN của cả tiến trình ở mỗi lượt; đường API báo riêng từng lần.
        if (w.costUsd !== undefined) r.usage.costUsd = r.provider === "claude" ? w.costUsd : (r.usage.costUsd ?? 0) + w.costUsd;
        if (!w.ok) {
          const c = classifyError(r.provider === "codex" ? "codex" : "claude", { text: w.text, tag: w.errorTag, status: w.status });
          this.finishError(r, c.code, c.message, c.hint);
          return;
        }
        // Yêu cầu chen tới sát lúc xong: CLI chạy tiếp một lượt nữa; giữ kết quả này, báo gộp khi xong hẳn.
        if (w.more) { const part = cleanAgentText(w.text || r.textTurn, REPORT_MAX); if (part) r.partials.push(part); r.textTurn = ""; return; }
        // Hết lượt: hạn thời gian của lượt này xong việc (phiên chờ tin tiếp do bộ hẹn nhàn rỗi lo; lượt sau có hạn mới).
        if (r.deadlineTimer) { this.d.clearTimeout(r.deadlineTimer); r.deadlineTimer = undefined; }
        const summary = cleanAgentText([...r.partials.splice(0), w.text || r.textTurn].filter(Boolean).join("\n\n"), REPORT_MAX);
        r.summary = summary || r.summary;
        r.textTurn = "";
        this.report(r, true, summary || r.summary || "");
        if (r.canFollowUp) {
          r.state = "followup";
          this.clearIdle(r);
          r.idleTimer = this.d.setTimeout(() => { if (r.state === "followup") { r.canFollowUp = false; r.proc?.endInput(); } }, IDLE_END_MS);
        } else { r.state = "done"; r.proc?.endInput(); }
        if (r.cu) this.d.cu.rest?.();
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
    }, { sessionId: `work:${r.id}`, level: gateLevel(r.level, r.computer, s.level, w.tool), cwd: r.cwd, tool: w.tool, input: w.input, timeoutMs: s.approvalSec * 1000, agent: r.provider === "codex" ? "codex" : "claude", readAuto: r.computer });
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

  private respond(r: Run, w: Extract<AgentWire, { w: "perm" }>, v: Verdict) { r.driver.respond(w, v); }

  /* ---------------------------------------------------------------- người dùng */

  /** Gửi tin tiếp theo vào phiên đang chờ (đã xong một lượt; agent còn nhớ việc vừa làm). */
  send(text: unknown, brief?: TaskBrief): { ok: boolean; code?: string } {
    const r = this.run;
    if (!r || r.state !== "followup" || !r.canFollowUp) return { ok: false, code: "not-waiting" };
    const t = typeof text === "string" ? text.trim().slice(0, MAX_TASK_CHARS) : "";
    if (!t) return { ok: false, code: "empty-task" };
    this.clearIdle(r);
    this.add(r, { k: "user", text: cleanAgentText(t, MAX_ITEM_TEXT) });
    r.state = "running";
    r.reported = false;
    this.newTurn(r);
    r.steers = [];
    r.task = t;
    if (!r.driver.followUp(withBrief(t, brief, this.d.lang()))) { this.finishError(r, "failed", "stdin closed"); return { ok: false, code: "closed" }; }
    this.push();
    return { ok: true };
  }

  /** Lượt mới (tin nối tiếp): trần bước/ảnh/thời gian tính lại từ đây. Trần CỨNG của từng lượt vẫn nguyên (maxSteps/maxMinutes/maxScreenshots). */
  private newTurn(r: Run) {
    const now = this.d.now();
    r.turn = { steps: r.usage.steps, shots: r.usage.screenshots, at: now };
    r.stopReason = undefined;
    r.deadline = this.deadlineFor(r.cu, now);
    this.armDeadline(r);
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
  stop(reason: AgentStopReason = "user", /** Việc xếp hàng giữ lại (của cuộc trò chuyện khác). */ keep: StartInput[] = [], /** Báo cáo "đã dừng" chỉ hiện, không đọc to. */ silent = false): boolean {
    this.queue = keep;
    const o = this.opening;
    if (o) { o.cancelled = true; o.silent = silent; this.d.opening?.(false); }
    const r = this.run;
    if (!r || r.ended) return !!o;
    r.stopReason = reason;
    r.silent = silent;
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
    if (r.cu) this.d.cu.rest?.();
    const kill = () => { try { r.proc?.kill(); } catch { /* đã thoát */ } };
    if (r.driver?.interrupt && r.stopReason && r.stopReason !== "quit") { r.driver.interrupt(); this.d.setTimeout(kill, INTERRUPT_GRACE_MS); } else kill();
    this.flush();
    this.afterChange();
    // Lượt đang dở mà phiên kết thúc (lỗi, dừng, chạm trần): vẫn báo về chat để người dùng biết.
    if (!r.reported) {
      if (r.state === "done") this.report(r, true, r.summary ?? "");
      // Người dùng tự bảo dừng là kết quả bình thường, không phải "chưa làm xong".
      else if (r.stopReason === "user" && !r.error) this.report(r, true, this.userStopReport(r));
      else this.report(r, false, this.stopReport(r));
    }
  }

  /** Người dùng bảo dừng: một câu ngắn + phần đã làm (lời model gần nhất, không có thì bước gần nhất). */
  private userStopReport(r: Run): string {
    const vi = this.d.lang() === "vi";
    const lastText = [...r.items].reverse().find((i) => i.k === "text" && i.text.trim());
    const lastTool = [...r.items].reverse().find((i): i is Extract<AgentItem, { k: "tool" }> => i.k === "tool");
    const did = lastText?.k === "text" ? cleanAgentText(lastText.text, 400) : lastTool ? cleanAgentText(`${lastTool.tool}: ${lastTool.summary}`, 160) : "";
    return `${stopText("user", this.d.lang())}${did ? ` ${vi ? "Phần đã làm:" : "Done so far:"} ${did}` : ""}`;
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
    if (r.reported || !r.convId) return;
    r.reported = true;
    this.past.delete(r.convId);
    this.past.set(r.convId, { at: this.d.now(), task: cleanAgentText([r.task, ...r.steers].join("\n+ "), 2000), result: clipMiddle(cleanAgentText(text, REPORT_MAX), 3000) });
    if (this.past.size > MAX_PAST) this.past.delete(this.past.keys().next().value!);
    if (!this.d.chatResult) return;
    try { this.d.chatResult({ convId: r.convId, ok, text: cleanAgentText(text, REPORT_MAX), provider: r.provider, ...(r.model ? { model: r.model } : {}), ...(r.silent ? { silent: true as const } : {}) }); } catch { /* chat đã đóng */ }
  }

  private finishError(r: Run, code: string, message: string, hint?: string) {
    if (r.ended) return;
    r.error = { code, message: cleanAgentText(message, 300), ...(hint ? { hint: cleanAgentText(hint, 120) } : {}) };
    this.finalize(r, "error");
  }

  private onExit(r: Run, x: { code: number | null; stderr: string; error?: string; truncated: boolean }) {
    if (r.ended || this.run !== r) return;
    if (!x.error && r.fallback?.(x.stderr || `exit ${x.code}`)) return;
    if (x.truncated) return this.finishError(r, "failed", "output-too-large");
    if (x.error) {
      const missing = /ENOENT|EACCES|not found/i.test(x.error);
      return this.finishError(r, missing ? "not_installed" : "failed", x.error);
    }
    const completed = r.state === "followup" || r.state === "done" || r.driver.finished();
    if (completed && r.state !== "error") { r.state = "done"; return this.finalize(r, "done"); }
    const c = classifyError(r.provider === "codex" ? "codex" : "claude", { text: x.stderr || r.driver.lastError() || `exit ${x.code}` });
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
