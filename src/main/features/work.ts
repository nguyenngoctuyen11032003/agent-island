import { app, BrowserWindow, dialog, nativeImage } from "electron";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, parse, resolve } from "node:path";
import { isAgentLevel, WORK_CHANNELS, type AgentAvailability, type AgentModeSettings, type AgentRunView, type ProviderProbe } from "../../core/agent-mode";
import type { AgentImage } from "../../core/agent-mode-parse";
import type { FeatureContext } from "../ipc-registry";
import { emitChatTaskResult, setComputerRunner } from "../app/computer-task";
import cuFragment from "../settings-fragments/cu";
import { broker, ctx as shell } from "../app/context";
import { hub } from "../app/agents-hub";
import { fragmentOf } from "../settings-fragments";
import assistantFragment from "../settings-fragments/assistant";
import workFragment from "../settings-fragments/work";
import { getKey } from "../modules/assistant";
import { DATA_DIR } from "../paths";
import { findBinary, type Resolved } from "../providers/binary";
import { registry } from "../providers/runtime";
import { DEFAULT_CLAUDE_MODEL, resolveWorkModel } from "../providers/models";
import { deepCodexModel, defaultCodexModel } from "../providers/codex-cli";
import { onCuState } from "../cu";
import { controlCu, controlOpening, controlRun } from "../cu/control";
import { registerStopper } from "../app/stop-all";
import { runApiLoop } from "../providers/agent/api-loop";
import { createCuLink } from "../providers/agent/cu-link";
import { PidLedger, realImageOf, realKillPid, spawnAgentProc } from "../providers/agent/process";
import { workReadiness } from "../providers/agent/readiness";
import { AgentService, type ServiceDeps } from "../providers/agent/service";

/**
 * Feature "work" — CHẾ ĐỘ LÀM VIỆC của trợ lý (h-agent). Tiền tố IPC được cấp: work:
 *   work:status                       → { availability, run }       (khả dụng + phiên hiện tại; KHÔNG tốn token)
 *   work:start (task, opts)           → StartResult                 (opts: cwd, level, cu, route, provider — đều được kiểm lại ở service)
 *   work:send (text) / work:stop / work:decide (permId, "allow"|"deny", opts?) / work:pick-dir
 *   work:state (main → island/Cài đặt) AgentRunView
 * Mặc định TẮT (settings.features.work.enabled=false): service từ chối bắt đầu khi tắt. Không nhật ký xuống đĩa. Dọn tiến trình con theo PID khi thoát.
 */
const QUEUED = "Đã xếp hàng: sẽ làm ngay sau việc đang chạy.";
const STEERED = "Đã báo thêm cho việc đang làm.";
const STEER_FAIL: Partial<Record<string, string>> = {
  "not-running": "Không có việc nào đang chạy để thêm yêu cầu.",
  "no-steer": "Việc đang chạy không nhận thêm yêu cầu giữa chừng; chờ xong rồi giao tiếp.",
  "empty-task": "Yêu cầu trống.",
};
const COMPUTER_FAIL: Partial<Record<string, string>> = {
  busy: "Đang có một việc khác chạy; hãy bấm Dừng rồi thử lại.",
  disabled: "Điều khiển máy đang tắt: bật ở Cài đặt › Tính năng › Điều khiển máy.",
  "cu-declined": "Bạn vừa dừng điều khiển máy nên chưa làm gì. Nhờ lại khi bạn muốn.",
  "cu-unavailable": "Không mở được phiên điều khiển máy nên chưa làm gì.",
  "no-provider": "Claude/Codex đang chọn chưa cài hoặc chưa đăng nhập.",
  "bad-cwd": "Không mở được thư mục làm việc.",
  "unsafe-args": "Cấu hình chạy không an toàn nên đã chặn.",
  "spawn-failed": "Không khởi động được Claude/Codex.",
};

/** Lý do phiên điều khiển máy không tự mở được (mã của h-cu) → câu cho người dùng. */
const CU_START_FAIL: Partial<Record<string, string>> = {
  "hotkey-unavailable": "Chưa làm gì: phím dừng khẩn cấp đang bị chương trình khác chiếm. Đổi phím ở Cài đặt › Tính năng › Điều khiển máy.",
  "secure-desktop": "Chưa làm gì: đang có màn hình khóa hoặc hộp thoại xin quyền của Windows. Đóng nó rồi nhờ lại.",
  "helper-failed": "Chưa làm gì: không khởi động được trình điều khiển chuột/phím (PowerShell).",
  disabled: "Điều khiển máy đang tắt: bật ở Cài đặt › Tính năng › Điều khiển máy.",
  cancelled: "Đã dừng theo yêu cầu, chưa làm gì.",
};

/**
 * Thư mục làm việc cho việc giao từ chat khi người dùng không nói dự án: thư mục đã chọn ở Chế độ làm việc (nếu hợp lệ, không phải
 * gốc ổ đĩa / thư mục cá nhân), nếu không thì "Tài liệu\Agent Island" (tự tạo). Tệp ngoài thư mục này vẫn làm được: bộ duyệt sẽ hỏi.
 */
function chatCwd(saved: string): string {
  const isDir = (p: string) => { try { return existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };
  const home = resolve(homedir()).toLowerCase();
  if (saved) {
    const p = resolve(saved);
    if (isDir(p) && parse(p).root.toLowerCase() !== p.toLowerCase() && p.toLowerCase() !== home) return p;
  }
  let docs = join(homedir(), "Documents");
  try { docs = app.getPath("documents"); } catch { /* dùng mặc định */ }
  const dir = join(docs, "Agent Island");
  try { mkdirSync(dir, { recursive: true }); } catch { /* service sẽ báo bad-cwd */ }
  return dir;
}

export function register(f: FeatureContext): void {
  const set = () => fragmentOf(f.settings(), workFragment);
  const probeOf = (s: { installed: boolean; loggedIn: boolean | "unknown" }): ProviderProbe => ({ installed: s.installed, loggedIn: s.loggedIn });
  // Chỉ để thử/e2e (KHÔNG có trong bản đóng gói): chạy `<node thật> <tệp>` thay cho `claude`. Dùng node thật (không dùng Electron ở chế độ node).
  const fakeCli = app.isPackaged || !process.env.AGENT_ISLAND_WORK_FAKE_NODE ? undefined : process.env.AGENT_ISLAND_WORK_FAKE_CLI;
  const fakeNode = process.env.AGENT_ISLAND_WORK_FAKE_NODE ?? "";

  const ledger = new PidLedger({ file: join(DATA_DIR, "work-pids.json"), now: Date.now, imageOf: realImageOf, killPid: realKillPid });
  void ledger.reap().then((n) => { if (n) f.log(`[work] đã dọn ${n} tiến trình mồ côi từ lần chạy trước`); }).catch(() => undefined);

  // Pha điều khiển máy (giao diện thu về bong bóng chat, island không bị ẩn, bàn phím trả cho ứng dụng đích) lấy từ phiên + việc đang chạy.
  onCuState(controlCu);
  const deps: ServiceDeps = {
    settings: set,
    lang: () => (f.settings().language === "en" ? "en" : "vi"),
    now: Date.now,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    binary: async (p): Promise<Resolved | null> => {
      if (fakeCli && p === "claude") return { exe: fakeNode, prefixArgs: [fakeCli], via: "custom" };
      const a = fragmentOf(f.settings(), assistantFragment);
      return findBinary(p, p === "claude" ? a.claudePath : a.codexPath);
    },
    probes: async () => {
      if (fakeCli) return { claude: { installed: true, loggedIn: true } };
      const out: { claude?: ProviderProbe; codex?: ProviderProbe } = {};
      try { for (const s of await registry().statuses(true)) out[s.id] = probeOf(s); } catch { /* chưa khởi tạo provider */ }
      return out;
    },
    spawn: (o) => spawnAgentProc(o, { onPid: (pid, exe) => ledger.add(pid, exe), onGone: (pid) => ledger.remove(pid) }),
    broker,
    rule: (r) => {
      try { return hub.perm?.engine.evaluate({ sessionId: r.sessionId, agent: "claude", tool: r.tool, input: r.input, cwd: r.cwd }).action === "allow" ? "allow" : "ask"; } catch { return "ask"; }
    },
    cu: createCuLink(),
    thumb: (img: AgentImage) => {
      try {
        const n = nativeImage.createFromBuffer(Buffer.from(img.data, "base64"));
        if (n.isEmpty()) return null;
        const { width } = n.getSize();
        const small = width > 360 ? n.resize({ width: 360, quality: "good" }) : n;
        return `data:image/jpeg;base64,${small.toJPEG(60).toString("base64")}`;
      } catch { return null; }
    },
    emit: (v: AgentRunView) => { controlRun(v); f.broadcast(WORK_CHANNELS.state, v); },
    opening: controlOpening,
    existsDir: (p) => { try { return existsSync(p) && statSync(p).isDirectory(); } catch { return false; } },
    log: (m) => f.log(m),
    api: { key: () => getKey(), run: (o) => runApiLoop(o, { fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }) },
    ledger,
    chatResult: (r) => emitChatTaskResult({ convId: r.convId, ok: r.ok, text: r.text, ...(r.provider !== "api" ? { provider: r.provider } : {}), ...(r.model ? { model: r.model } : {}), ...(r.silent ? { silent: true } : {}) }),
  };
  deps.defaultModel = (p) => (p === "claude" ? DEFAULT_CLAUDE_MODEL : defaultCodexModel());
  const svc = new AgentService(deps);
  /** Model cho việc làm thật khi người dùng không chọn tay: "Model mạnh" của Codex lấy theo cache; trống thì service tự điền mặc định. */
  const workModelFor = (provider: "claude" | "codex", setting: string) => resolveWorkModel(provider, setting) || (provider === "codex" && setting === "deep" ? deepCodexModel() : "");
  // Bấm bong bóng chat / phím dừng: dừng việc đang chạy, đang khởi động và cả hàng đợi.
  registerStopper("agent", () => { svc.stop("user", [], true); });
  // Có Claude Code/Codex dùng được không: dò lúc đầu, sau mỗi lần giao việc, và mỗi lần được hỏi khi đang "chưa".
  const work = workReadiness(() => deps.probes());
  setTimeout(work.check, 15_000).unref?.();

  // Trợ lý chat → Điều khiển máy: thư mục trung lập, đúng nhà cung cấp/model của cuộc trò chuyện.
  setComputerRunner({
    ready: () => !!deps.cu.available(),
    canEnable: () => process.platform === "win32" && !fragmentOf(f.settings(), cuFragment).enabled,
    run: async (task, o) => {
      const cwd = join(DATA_DIR, "assistant-cwd");
      try { mkdirSync(cwd, { recursive: true }); } catch { /* service sẽ báo bad-cwd */ }
      const a = fragmentOf(f.settings(), assistantFragment);
      const model = o.model !== undefined ? o.model : workModelFor(o.provider ?? "claude", a.workModel);
      const r = await svc.start({ task, cwd, cu: true, computer: true, ...(o.provider ? { provider: o.provider } : {}), ...(model ? { model } : {}), ...(o.convId ? { convId: o.convId } : {}), ...(o.userAsked ? { userAsked: true, askedAt: o.askedAt } : {}), ...(o.brief ? { brief: o.brief } : {}) });
      if (r.ok) return { ok: true, message: r.steered ? STEERED : r.queued ? QUEUED : "Đang thực hiện trên máy", ...(r.steered ? { steered: true } : {}) };
      // Không làm vì chính người dùng vừa dừng: chỉ hiện chữ, không đọc to.
      const stopped = r.code === "cu-declined" || (r.code === "cu-unavailable" && r.message === "cancelled");
      return { ok: false, message: (r.code === "cu-unavailable" ? CU_START_FAIL[r.message ?? ""] : undefined) ?? COMPUTER_FAIL[r.code] ?? r.message ?? "Không bắt đầu được.", ...(stopped ? { silent: true } : {}) };
    },
    workReady: () => work.ready(),
    // Trợ lý chat → làm việc thật như Claude Code/Codex: đúng nhà cung cấp/model của cuộc trò chuyện, mức quyền theo cài đặt trợ lý.
    work: async (task, o) => {
      // Phòng thủ: ChatController chỉ gọi khi công tắc đã bật (hoặc người dùng vừa bấm "Bật & làm"); đường khác gọi thẳng thì chặn.
      if (!set().enabled) return { ok: false, message: "Chế độ làm việc đang tắt: bật ở Cài đặt › Chế độ làm việc, hoặc bấm “Bật & làm” trên thẻ đề xuất." };
      const a = fragmentOf(f.settings(), assistantFragment);
      const cwd = o.cwd ?? chatCwd(set().cwd);
      // Model: người dùng chọn tay thì theo đó; không thì theo cài đặt "workModel" (mặc định CLI/tầng sâu), không theo chọn tự động.
      const model = o.model !== undefined ? o.model : workModelFor(o.provider ?? "claude", a.workModel);
      const r = await svc.start({ task, cwd, chat: true, level: a.workLevel, ...(o.provider ? { provider: o.provider } : {}), model, ...(o.convId ? { convId: o.convId } : {}), ...(o.cwd ? { dirChosen: true } : {}), ...(o.brief ? { brief: o.brief } : {}) });
      work.check();
      return r.ok ? { ok: true, message: r.steered ? STEERED : r.queued ? QUEUED : "Đang làm", ...(r.steered ? { steered: true } : {}) } : { ok: false, message: COMPUTER_FAIL[r.code] ?? r.message ?? "Không bắt đầu được." };
    },
    active: () => svc.activeTask(),
    steer: async (text, convId) => {
      const r = convId ? svc.steer(text, convId) : { ok: false, code: "not-running" };
      return r.ok ? { ok: true, message: STEERED, steered: true } : { ok: false, message: STEER_FAIL[r.code ?? ""] ?? "Không gửi được yêu cầu vào việc đang chạy." };
    },
    stopTask: (convId) => svc.stopTask(convId),
  });

  // Thoát app: dừng phiên + giết theo PID. `app.exit` (cập nhật/khởi động lại) không chạy before-quit nên còn móc vào process 'exit'.
  app.on("before-quit", () => { svc.dispose(); ledger.killAll(); });
  process.on("exit", () => { try { ledger.killAll(); } catch { /* đang thoát */ } });
  // Tắt công tắc khi đang chạy → dừng ngay.
  f.onSettings((next) => { const v = svc.view(); if (!fragmentOf(next, workFragment).enabled && svc.busy && !v?.computer && !v?.chat) svc.stop("user"); });

  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

  f.handle(WORK_CHANNELS.status, async (): Promise<{ availability: AgentAvailability; run: AgentRunView | null; settings: AgentModeSettings }> => ({ availability: await svc.availability(), run: svc.view(), settings: set() }));
  f.handle(WORK_CHANNELS.start, (_e, task: unknown, opts: unknown) => {
    const o = opts && typeof opts === "object" && !Array.isArray(opts) ? (opts as Record<string, unknown>) : {};
    return svc.start({
      task: str(task, 20_000), cwd: str(o.cwd, 400),
      ...(isAgentLevel(o.level) ? { level: o.level } : {}),
      cu: o.cu === true,
      route: o.route === "api" ? "api" : "cli",
      ...(o.provider === "claude" || o.provider === "codex" ? { provider: o.provider } : {}),
    });
  });
  // Đang làm thì chen vào việc đang chạy, xong lượt rồi thì nối tiếp.
  f.handle(WORK_CHANNELS.send, (_e, text: unknown) => svc.steer(text));
  f.handle(WORK_CHANNELS.stop, () => svc.stop("user"));
  f.handle(WORK_CHANNELS.decide, (_e, permId: unknown, decision: unknown, opts: unknown) => svc.decide(permId, decision, opts));
  f.handle(WORK_CHANNELS.pickDir, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await (win ? dialog.showOpenDialog(win, { properties: ["openDirectory"] }) : dialog.showOpenDialog({ properties: ["openDirectory"] }));
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
}
