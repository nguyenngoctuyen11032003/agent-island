import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray } from "electron";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { normalizeHook, type HookEnvelope } from "../adapters/hooks";
import { codexPermissionExtras, normalizeCodex } from "../adapters/codex";
import { readOriginator } from "../adapters/codex-sessions";
import { isDesktopAppRunning, readDesktopSessions } from "../adapters/desktop";
import { TranscriptReader } from "../adapters/transcript";
import { install, isInstalled, readSettings, uninstall } from "../cli/hooks-config";
import { arbitrate, nextWake } from "../core/arbiter";
import type { Activity } from "../core/activity";
import { focusWindow, prewarmFocus, stopFocus } from "../platform";
import { PermissionBroker, type Decision } from "./permissions";
import { CLAUDE_SETTINGS, DATA_DIR } from "./paths";
import { ensureToken, loadSettings, saveSettings, type Settings } from "./settings";
import { fragmentOf, mergeFeatures } from "./settings-fragments";
import peeksSettings from "./settings-fragments/peeks";
import codexSettings from "./settings-fragments/codex";
import { startServer } from "./server";
import { drainSpool } from "./spool";
import { SessionStore } from "./store";
import { bringToFront, createIslandWindow, createSettingsWindow, layoutFor, pickDisplay, positionWindow, setIslandTall } from "./window";
import { ModuleHost } from "./modules/host";
import { featureModules } from "./modules";
import { createMedia } from "./modules/media";
import { createCalls } from "./modules/calls";
import { createSystem } from "./modules/system";
import { createPomodoro } from "./modules/pomodoro";
import { notes, saveNote, defaultNotesDir } from "./modules/notes";
import { createClipboard } from "./modules/clipboard";
import { createAssistant, getKey, setKey } from "./modules/assistant";
import { createSchedule } from "./modules/schedule";
import { createVoice, VOICE_DIR } from "./modules/voice";
import { cleanTtsOut, createTts } from "./modules/tts";
import { appIcons } from "./appicons";
import { validateAction } from "../core/actions";
import { HOTKEY_KEYS, isValidAccelerator } from "../core/hotkey";
import { launchAgent, type LaunchAgent } from "./launch";
import { PhoneLink } from "./phone";
import { LauncherIndex, searchEntries } from "./launcher-index";
import { registerChatIpc } from "./chat";
import { ChatController } from "./chat-controller";
import { ChatStore } from "./chat-store";
import { resolveProject } from "./launch";
import type { IslandAction } from "../core/actions";
import { Shelf } from "./shelf";
import { shareWithWindows, stopWindowsShare } from "./share-windows";
import { resolveLanguage, sanitizeMotion, sanitizeTabIds } from "../core/prefs";
import { buildResults, hideLauncher, runItem, setLast, toggleLauncher } from "./launcher";
import { claudeUsage, contextOf, UsageTracker } from "../core/usage";
import type { Session, SessionView, Snapshot } from "../core/types";
import { registerFeatures, type FeatureStatus } from "./ipc-registry";
import { FEATURES } from "./features";
import { codexSessionsToEnd } from "./features/codex";
import { configureMediaPermissions } from "./features/controls";
import { releaseLog } from "./features/release";
import { handleSecondInstance } from "./single-instance";
import { attachRendererRecovery } from "./crash-recovery";
import { createFullscreenWatch, type FullscreenWatch } from "./modules/fullscreen-watch";
import { alive, applyCodexExtras, cleanArgv, codexResponse, memoOriginator, safeSend } from "./integrate";
import { createDoubleCtrlWatch } from "./key-tap";
import { displayLabel } from "../core/labels";
import { sanitizePowerMode } from "../core/power";
import { createPowerModule, isPowerSaving } from "./power";

const DEV = !!process.env.AGENT_ISLAND_DEV;
let settings = loadSettings();
const store = new SessionStore();
const broker = new PermissionBroker();
const phone = new PhoneLink({ list: () => broker.list(), decide: (id, d) => broker.decide(id, d) }, () => settings.approveFromIsland && modOn("agents"));
const launcherIndex = new LauncherIndex();
const chatStore = new ChatStore(join(DATA_DIR, "conversations.json"));
const shelf = new Shelf(join(DATA_DIR, "shelf.json"));
const fileIcons = new Map<string, Electron.NativeImage>();
const usageTracker = new UsageTracker();
const contextBySession = new Map<string, number>();
const transcripts = new TranscriptReader();
let island: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let desktopRunning: boolean | null = null;
let sendTimer: NodeJS.Timeout | undefined;
let wakeTimer: NodeJS.Timeout | undefined;
let manualOpen = false;
/** Kết quả đăng ký IPC của từng feature (lỗi hiện ⚠ ở Cài đặt › Tính năng). */
let featureStatus: Record<string, FeatureStatus> = {};
/** Feature nghe thay đổi cài đặt (ctx.onSettings): gọi sau mỗi lần lưu. */
const settingsListeners = new Set<(next: Settings, prev: Settings) => void>();
/** Giá trị Liquid Glass đang kéo thử trong Cài đặt (chưa lưu): island đổi ngay theo thanh trượt. */
let glassPreview: Partial<Pick<Settings, "glassBlur" | "glassTint" | "glassShine">> = {};

const gotLock = app.requestSingleInstanceLock();
// Bản thứ hai: thoát ngay (app.quit() không dừng code phía dưới). Bản đang chạy đưa island lên; chỉ mở Cài đặt khi có --settings.
if (!gotLock) app.exit(0);
app.on("second-instance", (_e, argv) => { handleSecondInstance(cleanArgv(argv), { island: () => island, openSettings: () => openSettings() }); });
// Không cửa sổ nào được điều hướng sang trang khác (ví dụ thả file vào island) hay mở cửa sổ mới.
app.on("web-contents-created", (_e, wc) => {
  // Cho phép tải lại chính trang đó (ErrorBoundary, vite HMR); chặn mọi trang khác (file thả vào, liên kết).
  wc.on("will-navigate", (e, url) => { if (url.split("#")[0] !== wc.getURL().split("#")[0]) e.preventDefault(); });
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
});
// Bản chạy từ mã nguồn dùng AppUserModelID riêng: nếu trùng với bản đã cài, Windows ghép nút thanh tác vụ vào
// shortcut của bản cài (Start Menu) và hiện icon cũ của nó thay vì icon cửa sổ hiện tại.
app.setAppUserModelId(app.isPackaged ? "vn.ics.agent-island" : "vn.ics.agent-island.dev");
// Giảm RAM khi rảnh: giao diện đơn giản, không cần GPU process riêng.
// Hệ quả: cửa sổ trong suốt được vẽ bằng phần mềm, mỗi khung hình hoạt ảnh đều tốn CPU. Vì vậy hoạt ảnh lặp trên
// viên thuốc chỉ chạy từng đợt ngắn (src/renderer/live-motion.ts) thay vì bật lại GPU.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("renderer-process-limit", "1");

const log = (m: string) => { if (DEV) console.log(m); };
const host = new ModuleHost(() => settings, log);
const mediaMod = createMedia(host);
const callsMod = createCalls(host);
const systemMod = createSystem(host, () => store.all().filter((s) => s.state !== "ended" && s.pid).map((s) => s.pid!));
const pomodoroMod = createPomodoro();
const clipboardMod = createClipboard(host);
const assistantMod = createAssistant((ev) => safeSend(island, "assistant:event", ev), () => store.all(), () => settings);
const scheduleMod = createSchedule((q) => assistantMod.ask(q));
/** Tiết kiệm pin: phần trăm pin lấy từ dữ liệu module Hệ thống (đã đọc sẵn), không chạy thêm PowerShell. */
const powerMod = createPowerModule(() => {
  const b = (host.dataOf("system") as { battery?: { pct?: unknown } } | undefined)?.battery;
  return typeof b?.pct === "number" ? b.pct : undefined;
});
const voiceMod = createVoice((ev) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, "voice:event", ev); });
/** Giọng đọc tiếng Việt offline (Piper). Sự kiện đi chung kênh voice:event, type "tts"; trạng thái sẵn sàng đi kèm snapshot. */
let ensuring = false;
/**
 * Tự cài giọng nói khi cần (gọi nhiều lần cũng chỉ chạy một lượt).
 * Nhận dạng: tải bản Nhanh (~190 MB) trước để dùng được sớm; máy mới cài lần đầu thì tải tiếp phần nặng hơn
 * theo Chất lượng đã chọn (Tự động + GPU NVIDIA → Chính xác) ở nền, xong là tự dùng.
 * Giọng đọc tiếng Việt (Piper ~80 MB) tải song song. Lỗi thì dừng, người dùng bấm Thử lại.
 */
function ensureVoice() {
  if (ensuring) return;
  ensuring = true;
  const jobs: Array<Promise<unknown>> = [];
  if (settings.voiceLang === "vi" && !ttsMod.status().ready && !ttsMod.status().installing) jobs.push(ttsMod.install());
  jobs.push((async () => {
    if (voiceMod.status().ready || voiceMod.status().installing) return;
    if (!(await voiceMod.install("fast", false)).ready) return;
    if (voiceMod.plan(settings.voiceQuality, settings.voiceGpu).length) await voiceMod.install(settings.voiceQuality, settings.voiceGpu);
  })());
  void Promise.allSettled(jobs).then(() => { ensuring = false; });
}
const ttsMod = createTts((ev) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, "voice:event", ev); pushState(); });
cleanTtsOut();
for (const m of [mediaMod, callsMod, systemMod, pomodoroMod, notes, clipboardMod, assistantMod, scheduleMod, powerMod]) host.register(m);
// Module của các tính năng mới (stub null chưa được đăng ký).
for (const m of featureModules()) host.register(m);

const inTempDir = (p?: string) => { if (!p) return false; const t = tmpdir().toLowerCase().replace(/\//g, "\\"); return p.toLowerCase().replace(/\//g, "\\").startsWith(t + "\\"); };
const dnd = () => Date.now() < settings.dndUntil || host.dndRequested();
const modOn = (id: string) => settings.modules[id] !== false;
const rendererUrl = (page: string) => (DEV ? `http://localhost:5173/${page}` : pathToFileURL(join(__dirname, "../../renderer", page)).href);
const hookJsSource = () => (app.isPackaged ? join(process.resourcesPath, "hook", "hook.js") : join(__dirname, "../../../hook/hook.js"));

/** Tên hiển thị: tên tùy chỉnh, thêm hậu tố ngắn khi trùng tên project. */
function views(): SessionView[] {
  const all = store.all().filter((s) => !settings.hiddenProjects.includes(s.projectName) && !/assistant-cwd/i.test(s.cwd ?? ""));
  const counts = new Map<string, number>();
  const nameOf = (s: Session) => settings.projectNames[s.cwd] || settings.projectNames[s.projectName] || s.projectName || (s.source === "desktop" ? "Claude Desktop" : s.source === "vscode" ? "VS Code" : "Claude Code");
  for (const s of all) if (s.state !== "ended") counts.set(nameOf(s), (counts.get(nameOf(s)) ?? 0) + 1);
  return all.map(({ seen: _seen, ...s }) => {
    const n = nameOf(s as Session);
    const context = contextBySession.get(s.id);
    return { ...s, ...(context !== undefined && s.state !== "ended" ? { context } : {}), displayName: (counts.get(n) ?? 0) > 1 ? `${n} · ${s.id.slice(0, 4)}` : n };
  });
}

/** Module Agent đẩy hoạt động theo bảng ưu tiên: chờ=4, xong=2, đang chạy=1. */
function agentActivities(): Activity[] {
  if (!modOn("agents")) return [];
  const out: Activity[] = [];
  const vs = views().filter((s) => !s.hidden);
  for (const s of vs) {
    if (s.state === "waiting") out.push({ moduleId: "agents", key: `wait:${s.id}`, priority: 4, persistent: true, createdAt: s.lastEventAt, summary: { icon: "agent", text: s.displayName, sub: s.waitingMessage, tone: "wait" }, data: { sessionId: s.id, source: s.source } });
    if (s.state === "done" && s.doneAt) out.push({ moduleId: "agents", key: `done:${s.id}`, priority: 2, persistent: false, createdAt: s.doneAt, expiresAt: s.doneAt + settings.collapseSec * 1000 + 500, summary: { icon: "check", text: s.displayName, sub: s.taskTitle, tone: "done" }, data: { sessionId: s.id, source: s.source } });
  }
  const running = vs.filter((s) => s.state === "running");
  if (running.length) out.push({ moduleId: "agents", key: "running", priority: 1, persistent: true, createdAt: Math.min(...running.map((s) => s.turnStartedAt ?? s.startedAt)), summary: { icon: "agent", text: running.length === 1 ? running[0]!.displayName : `${running.length} đang chạy`, sub: running.length === 1 ? running[0]!.currentAction : undefined, tone: "run" }, data: { count: running.length, sources: [...new Set(running.map((s) => s.source))] } });
  return out;
}

function snapshot(): Snapshot {
  const d = pickDisplay(settings);
  const now = Date.now();
  const activities = [...agentActivities(), ...host.allActivities()];
  const arb = arbitrate({ activities, now, dnd: dnd(), manual: manualOpen, noticeMs: settings.collapseSec * 1000, dndOwners: host.dndOwners() });
  return {
    sessions: modOn("agents") ? views() : [],
    permissions: settings.approveFromIsland && modOn("agents") ? broker.list() : [],
    settings: {
      sound: settings.sound, collapseSec: settings.collapseSec, dnd: dnd(), dndUntil: settings.dndUntil, approveFromIsland: settings.approveFromIsland,
      language: settings.language, accent: settings.accent, modules: settings.modules, privacy: settings.privacyMode || host.dndRequested(),
      assistantHotkey: settings.assistantHotkey, hasApiKey: assistantMod.hasKey(), notesDir: settings.notesDir || defaultNotesDir(),
      focusMinutes: settings.focusMinutes, breakMinutes: settings.breakMinutes,
      onboarded: settings.onboarded, theme: settings.theme, assistantProvider: settings.assistantProvider, voiceLang: settings.voiceLang, voiceHotkey: settings.voiceHotkey, speak: settings.speak, ttsReady: ttsMod.status().ready, assistantWeb: settings.assistantWeb, bargeIn: settings.bargeIn,
      openOnHover: settings.openOnHover, passThrough: settings.passThrough, motion: settings.motion, tabOrder: settings.tabOrder, hiddenTabs: settings.hiddenTabs,
      glass: settings.glass, glassBlur: glassPreview.glassBlur ?? settings.glassBlur, glassTint: glassPreview.glassTint ?? settings.glassTint, glassShine: glassPreview.glassShine ?? settings.glassShine, artTint: settings.artTint,
      // Cài đặt theo tính năng (settings.features.<ns>) cho tab island đọc trực tiếp.
      features: settings.features as Record<string, Record<string, unknown>>,
    },
    layout: layoutFor(d, settings),
    desktop: { running: desktopRunning },
    arb, usage: modOn("agents") ? usageTracker.list() : [], shelf: shelf.list(), moduleInfo: host.status(), data: host.dataAll(), now,
  };
}

function pushState() {
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    if (alive(island)) island.webContents.send("state", snapshot());
    // Đặt lịch tính lại khi có hoạt động sắp hết hạn / hết bung ngắn.
    clearTimeout(wakeTimer);
    const w = nextWake([...agentActivities(), ...host.allActivities()], Date.now(), settings.collapseSec * 1000);
    if (w) wakeTimer = setTimeout(pushState, Math.max(50, w - Date.now() + 30));
  }, 30);
  refreshTray();
}

const codexOriginator = memoOriginator((p) => readOriginator(p));
function applyEnvelope(env: HookEnvelope) {
  if (!modOn("agents")) return;
  // Codex: nhãn nguồn (CLI / VS Code / exec), tóm tắt lệnh và lỗi công cụ theo đúng định dạng của Codex.
  const ev = env.agent === "codex"
    ? normalizeCodex(env, { storePrompt: settings.storePrompt }, codexOriginator((env.payload as Record<string, unknown> | undefined)?.transcript_path))
    : normalizeHook(env, { storePrompt: settings.storePrompt });
  if (ev) store.apply(ev);
}

const trayIconFile = () => (app.isPackaged ? join(process.resourcesPath, "tray", "tray.png") : join(__dirname, "../../../build/tray/tray.png"));

function createTrayIcon() {
  // Windows/Linux: logo thương hiệu (sinh bằng npm run icon). macOS cần ảnh template đơn sắc nên giữ viên thuốc vẽ tay.
  if (process.platform !== "darwin") {
    const file = trayIconFile();
    if (existsSync(file)) { const img = nativeImage.createFromPath(file); if (!img.isEmpty()) return img; }
  }
  // Dự phòng: viên thuốc + chấm xanh, vẽ trực tiếp (BGRA) để không cần file ảnh.
  const w = 32, h = 32, buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const inPill = y >= 9 && y < 23 && x >= 3 && x < 29 && !((x < 10 || x > 22) && (x < 10 ? (x - 10) ** 2 + (y - 16) ** 2 > 49 : (x - 22) ** 2 + (y - 16) ** 2 > 49));
    const dot = (x - 21) ** 2 + (y - 16) ** 2 <= 16;
    if (dot) { buf[i] = 0x7a; buf[i + 1] = 0xd3; buf[i + 2] = 0x4a; buf[i + 3] = 255; }
    else if (inPill) { buf[i] = buf[i + 1] = buf[i + 2] = process.platform === "darwin" ? 0 : 235; buf[i + 3] = 255; }
  }
  const img = nativeImage.createFromBitmap(buf, { width: w, height: h });
  if (process.platform === "darwin") img.setTemplateImage(true);
  return img;
}

function refreshTray() {
  if (!tray) return;
  const live = store.all().filter((s) => s.state !== "ended");
  const waiting = live.filter((s) => s.state === "waiting").length;
  tray.setToolTip(`Agent Island — ${live.length} agent${waiting ? `, ${waiting} đang chờ bạn` : ""}${dnd() ? " (không làm phiền)" : ""}`);
}

function snooze(minutes: number) {
  settings = { ...settings, dndUntil: minutes ? Date.now() + minutes * 60_000 : 0 };
  saveSettings(settings);
  pushState();
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: "Bung / thu island", click: () => safeSend(island, "toggle") },
    { label: "Trò chuyện với trợ lý…", click: openAssistant },
    { label: "Nói chuyện trực tiếp với AI", click: openLive },
    { label: "Cài đặt…", click: () => openSettings() },
    { type: "separator" },
    { label: dnd() ? "Bật lại thông báo" : "Tạm tắt thông báo 30 phút", click: () => snooze(dnd() ? 0 : 30) },
    ...(dnd() ? [] : [{ label: "Tạm tắt thông báo 1 giờ", click: () => snooze(60) }]),
    { type: "separator" },
    { label: "Thoát", click: () => app.quit() },
  ]);
}

/** Tìm ứng dụng trước (ưu tiên "Chrome" là app, không phải tệp tên chrome), rồi mới tới tệp. */
function findOnPc(query: string) {
  return searchEntries(launcherIndex.apps, query, { limit: 1 })[0] ?? searchEntries(launcherIndex.files, query, { limit: 1 })[0];
}

/** Chạy một hành động đã được người dùng xác nhận (từ island hoặc cửa sổ trò chuyện). Luôn kiểm tra lại ở đây. */
async function runAction(a: IslandAction): Promise<{ ok: boolean; message?: string }> {
  switch (a.type) {
    case "remind": case "ask": scheduleMod.add({ kind: a.type, at: a.at, text: a.text, repeat: a.type === "ask" ? a.repeat : "none" }); return { ok: true, message: "Đã đặt lịch" };
    case "timer": pomodoroMod.begin("timer", a.minutes, a.label); return { ok: true, message: "Đã bắt đầu hẹn giờ" };
    case "note": try { saveNote(settings.notesDir, a.text); return { ok: true, message: "Đã lưu ghi chú" }; } catch (e) { return { ok: false, message: (e as Error).message }; }
    case "agent": { const r = await launchAgent(a.agent, a.task, store.all(), a.project); return { ok: r.ok, message: r.message }; }
    case "open": {
      // Chỉ mục có thể chưa dựng (launcher chưa mở lần nào): dựng ngay rồi mới tìm.
      if (!launcherIndex.ready()) { launcherIndex.resume(); await launcherIndex.refresh(); }
      const hit = findOnPc(a.query);
      if (!hit) return { ok: false, message: `Không tìm thấy “${a.query}” trên máy.` };
      const err = await shell.openPath(hit.path);
      return err ? { ok: false, message: err } : { ok: true, message: `Đã mở ${hit.name}` };
    }
    case "search": void shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(a.query)}`); return { ok: true, message: "Đã mở trình duyệt" };
  }
}

function openSettings(hash = "") {
  // Đang mở: đưa lên trước (kể cả khi bị thu nhỏ / nằm sau cửa sổ khác) và chuyển trang nếu cần.
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (hash) settingsWin.webContents.send("settings:route", hash);
    bringToFront(settingsWin);
    return;
  }
  const win = createSettingsWindow(settings);
  settingsWin = win;
  win.on("closed", () => { if (settingsWin === win) settingsWin = null; if (Object.keys(glassPreview).length) { glassPreview = {}; pushState(); } });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`Không tải được trang Cài đặt (${code} ${desc}): ${url}`);
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="font:14px system-ui;background:#0a0a0c;color:#eee;padding:24px">Không tải được trang Cài đặt (${code} ${desc}).<br><small>${url}</small></body>`)}`);
  });
  attachRendererRecovery(win.webContents, { name: "settings", log: releaseLog() });
  void win.loadURL(rendererUrl("settings.html") + hash);
}

/** Island không nhận bàn phím (không cướp focus); chỉ nhận khi bạn gõ vào ô nhập. */
function keyboard(take: boolean) {
  if (!alive(island)) return;
  island.setFocusable(take);
  if (take) island.focus();
}

function openAssistant() {
  keyboard(true);
  safeSend(island, "open-tab", "assistant");
}

function openLive() {
  safeSend(island, "open-tab", "live");
}

function openVoice() {
  safeSend(island, "open-tab", "voice");
}

/** Phím tắt không đăng ký được (đang bị ứng dụng khác chiếm hoặc không hợp lệ): hiện cảnh báo ở Cài đặt. */
let hotkeyFailed: string[] = [];
function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyFailed = [];
  const reg = (k: string, fn: () => void) => {
    if (!k) return;
    try { if (!globalShortcut.register(k, fn)) hotkeyFailed.push(k); } catch { hotkeyFailed.push(k); }
  };
  reg(settings.hotkey, () => safeSend(island, "toggle"));
  if (modOn("assistant")) reg(settings.liveHotkey, openLive);
  reg(settings.launcherHotkey, () => { launcherIndex.resume(); void launcherIndex.refresh(); toggleLauncher(rendererUrl("launcher.html")); });
  if (modOn("assistant")) { reg(settings.assistantHotkey, openAssistant); reg(settings.voiceHotkey, openVoice); }
}

const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/** Giá trị số sai (ô trống = 0, NaN, quá lớn) không bao giờ được lưu. */
function sanitize(n: Settings, prev: Settings): Settings {
  return {
    ...n,
    port: clampInt(n.port, 1024, 65535, prev.port),
    collapseSec: clampInt(n.collapseSec, 2, 60, prev.collapseSec),
    staleSec: clampInt(n.staleSec, 30, 3600, prev.staleSec),
    cpuThreshold: clampInt(n.cpuThreshold, 50, 100, prev.cpuThreshold),
    ramThreshold: clampInt(n.ramThreshold, 50, 100, prev.ramThreshold),
    focusMinutes: clampInt(n.focusMinutes, 1, 180, prev.focusMinutes),
    breakMinutes: clampInt(n.breakMinutes, 1, 60, prev.breakMinutes),
    notchOffset: clampInt(n.notchOffset, -300, 300, prev.notchOffset),
    assistantDailyTokens: clampInt(n.assistantDailyTokens, 0, 1e9, prev.assistantDailyTokens),
    glassBlur: clampInt(n.glassBlur, 0, 40, prev.glassBlur),
    glassTint: clampInt(n.glassTint, 35, 100, prev.glassTint),
    glassShine: clampInt(n.glassShine, 0, 100, prev.glassShine),
    voiceQuality: (["auto", "fast", "accurate"] as const).includes(n.voiceQuality) ? n.voiceQuality : prev.voiceQuality,
    voiceMic: typeof n.voiceMic === "string" ? n.voiceMic.slice(0, 200) : prev.voiceMic,
    voiceNoise: !!n.voiceNoise,
    voiceGpu: n.voiceGpu !== false,
    openOnHover: n.openOnHover !== false,
    passThrough: n.passThrough === true,
    motion: sanitizeMotion(n.motion),
    languageAuto: n.languageAuto === true,
    language: resolveLanguage(n.languageAuto === true, n.language === "en" ? "en" : "vi", systemLanguages()),
    tabOrder: sanitizeTabIds(n.tabOrder),
    hiddenTabs: sanitizeTabIds(n.hiddenTabs),
    shelfKeep: n.shelfKeep !== false,
    doubleCtrl: n.doubleCtrl === true,
    // Phím tắt từ renderer (settings:set): chỉ nhận "" hoặc tổ hợp hợp lệ, sai thì giữ giá trị cũ.
    ...(Object.fromEntries(HOTKEY_KEYS.map((k) => [k, isValidAccelerator(n[k]) ? n[k] : prev[k]])) as Pick<Settings, (typeof HOTKEY_KEYS)[number]>),
    powerSaver: sanitizePowerMode(n.powerSaver, prev.powerSaver),
  };
}

/** Ngôn ngữ ưu tiên của Windows (app.getPreferredSystemLanguages; lỗi thì rỗng → giữ lựa chọn). */
function systemLanguages(): string[] {
  try { return app.getPreferredSystemLanguages(); } catch { return []; }
}

async function applySettings(raw: Settings) {
  const next = sanitize(raw, settings);
  glassPreview = {};
  // Tắt duyệt quyền từ island: trả các yêu cầu đang giữ về terminal ngay, không để hook treo tới hết giờ.
  if (settings.approveFromIsland && modOn("agents") && (!next.approveFromIsland || next.modules.agents === false)) broker.releaseAll();
  const portChanged = next.port !== settings.port;
  const modulesChanged = JSON.stringify(next.modules) !== JSON.stringify(settings.modules);
  const prev = settings;
  settings = next;
  saveSettings(settings);
  store.staleMs = settings.staleSec * 1000;
  app.setLoginItemSettings({ openAtLogin: settings.autostart });
  if (alive(island)) island.setContentProtection(settings.hideFromCapture);
  if (settingsWin && !settingsWin.isDestroyed() && process.platform === "win32") {
    try { settingsWin.setBackgroundMaterial(settings.glass ? "acrylic" : "none"); settingsWin.setBackgroundColor(settings.glass ? "#00000000" : "#0a0a0c"); } catch { /* Windows cũ: bỏ qua */ }
  }
  registerHotkeys();
  if (alive(island)) positionWindow(island, settings);
  syncBackground();
  if (modulesChanged) await host.sync(settings.modules);
  if (prev.powerSaver !== settings.powerSaver) powerMod.refresh();
  for (const l of settingsListeners) l(settings, prev); // registry đã bọc try/catch cho từng feature
  pushState();
  return portChanged;
}

/** Đọc transcript để lấy token/tiêu đề cho các phiên; và nhãn desktop. */
function enrich() {
  for (const s of store.all()) {
    if (!s.transcriptPath || (s.state === "ended" && s.stats.tokens !== undefined)) continue;
    const t = transcripts.read(s.transcriptPath);
    if (t) {
      if (t.tokens !== s.stats.tokens) store.setStats(s.id, { tokens: t.tokens });
      if (t.title && !s.title) store.patch(s.id, { title: t.title });
    }
  }
  for (const d of readDesktopSessions()) {
    const s = store.get(d.cliSessionId);
    if (s && s.source !== "desktop") store.patch(s.id, { source: "desktop", title: d.title });
  }
}

async function boot() {
  mkdirSync(DATA_DIR, { recursive: true });
  settings = sanitize(settings, settings);
  // Không giữ kệ qua phiên: bỏ các tệp còn sót (lần trước thoát bất thường).
  if (!settings.shelfKeep) shelf.clear();
  const token = ensureToken();
  store.staleMs = settings.staleSec * 1000;
  store.load();
  for (const env of drainSpool()) applyEnvelope(env);
  store.sweep();

  host.onChange = pushState;
  host.chimeFn = (kind) => { if (!dnd() || kind === "waiting") safeSend(island, "news", { id: "", kind, sound: settings.sound }); };

  store.onChange = (before) => {
    pushState();
    for (const s of store.all()) {
      const was = before.get(s.id)?.state;
      if (!before.has(s.id) || was === s.state) continue;
      if ((s.state === "waiting" || s.state === "done") && !dnd() && !s.hidden && !settings.hiddenProjects.includes(s.projectName)) safeSend(island, "news", { id: s.id, kind: s.state, sound: settings.sound });
    }
  };
  broker.onChange = pushState;
  shelf.onChange = pushState;
  phone.onChange = pushState;

  try {
    await startServer(settings.port, token, {
      onEvent: applyEnvelope,
      onStatus: (status) => {
        if (!modOn("agents")) return;
        let changed = usageTracker.set("claude", claudeUsage(status));
        const sid = typeof status.session_id === "string" ? status.session_id : "";
        const ctx = contextOf(status);
        if (sid && ctx !== undefined && Math.round(contextBySession.get(sid) ?? -1) !== Math.round(ctx)) {
          if (contextBySession.size > 200) contextBySession.delete(contextBySession.keys().next().value as string);
          contextBySession.set(sid, ctx);
          changed = true;
        }
        if (changed) pushState();
      },
      onPermission: (env, res) => {
        if (!settings.approveFromIsland || !modOn("agents")) { res.writeHead(200); return void res.end("{}"); }
        const p = (env.payload ?? {}) as Record<string, unknown>;
        const sessionId = String(p.session_id ?? "");
        applyEnvelope({ ...env, payload: { session_id: sessionId, cwd: p.cwd, transcript_path: p.transcript_path, hook_event_name: "Notification", notification_type: "permission_prompt", message: `Xin quyền: ${String(p.tool_name ?? "")}` } });
        if (env.agent === "codex") {
          // Codex: hiển thị lệnh/diff theo định dạng Codex; trả lời đúng schema Codex (hết hạn → chuỗi rỗng, Codex tự hỏi ở terminal).
          const req = broker.add(sessionId, p, codexResponse(res), "codex");
          applyCodexExtras(req, codexPermissionExtras(p));
        } else broker.add(sessionId, p, res, "claude");
      },
    });
  } catch (e) {
    console.error("Không mở được server cục bộ:", (e as Error).message);
  }

  // Mic: chỉ cửa sổ island (nút mic) và Cài đặt (nút "Thử mic") được xin; renderer chỉ mở mic khi bạn bấm.
  const micOk = (wc: Electron.WebContents | null) => !!wc && ((!!island && wc === island.webContents) || (!!settingsWin && !settingsWin.isDestroyed() && wc === settingsWin.webContents));
  // Camera (Gương) chỉ khi module Điều khiển bật; micro giữ nguyên như trước (giọng nói, barge-in, "Thử mic").
  configureMediaPermissions(session.defaultSession, micOk, () => settings.modules.controls === true);
  voiceMod.cleanTemp();
  // Giữ bản hook.js đã cài luôn là bản mới nhất của app (chỉ khi đã từng cài).
  try { const t = join(DATA_DIR, "hook.js"); if (existsSync(t)) copyFileSync(hookJsSource(), t); } catch { /* bỏ qua */ }

  island = createIslandWindow();
  positionWindow(island, settings);
  island.setContentProtection(settings.hideFromCapture);
  island.loadURL(rendererUrl("index.html"));
  island.once("ready-to-show", () => island?.showInactive());
  island.webContents.on("did-finish-load", () => { pushState(); if (process.env.AGENT_ISLAND_TAB) setTimeout(() => safeSend(island, "open-tab", process.env.AGENT_ISLAND_TAB), 500); });
  // Mất focus bàn phím thì trả lại trạng thái không-focus.
  island.on("blur", () => island?.setFocusable(false));
  island.webContents.on("before-input-event", (_e, input) => { if (input.type === "keyDown" && input.key === "Escape") safeSend(island, "collapse"); });
  // Con trỏ rời hẳn cửa sổ island thì Windows không gửi mouseout/mousemove (cửa sổ không focus, xuyên chuột): island sẽ kẹt ở trạng thái bung.
  // Kiểm tra vị trí con trỏ định kỳ; khi vừa ra ngoài báo renderer vài lần (phòng một lần bị nuốt).
  let outTicks = 0;
  setInterval(() => {
    if (!alive(island) || !island.isVisible()) return;
    const p = screen.getCursorScreenPoint(), b = island.getBounds();
    const out = p.x < b.x || p.x >= b.x + b.width || p.y < b.y || p.y >= b.y + b.height;
    if (!out) { outTicks = 0; return; }
    if (outTicks < 3) { outTicks++; safeSend(island, "pointer-out"); }
  }, 120).unref();
  // Renderer crash: cho chuột đi xuyên trong lúc tải lại; chống vòng lặp crash + ghi log đã che bí mật.
  attachRendererRecovery(island.webContents, { name: "island", log: releaseLog(), before: () => { if (alive(island)) island.setIgnoreMouseEvents(true, { forward: true }); } });

  tray = new Tray(createTrayIcon());
  tray.setContextMenu(buildMenu());
  tray.on("click", () => safeSend(island, "toggle"));
  tray.on("right-click", () => tray?.setContextMenu(buildMenu()));
  registerHotkeys();
  app.setLoginItemSettings({ openAtLogin: settings.autostart });
  const reposition = () => { if (alive(island)) positionWindow(island, settings); fullscreenWatch?.refresh(); };
  screen.on("display-metrics-changed", reposition);
  screen.on("display-added", reposition);
  screen.on("display-removed", reposition);

  fullscreenWatch = createFullscreenWatch({
    config: () => { const p = fragmentOf(settings, peeksSettings); return { enabled: p.avoidFullscreen, exceptions: p.fullscreenExceptions }; },
    islandMonitor: () => {
      if (!alive(island)) return undefined;
      const r = screen.dipToScreenRect(null, screen.getDisplayMatching(island.getBounds()).bounds);
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    },
    onChange: (fs) => { if (!alive(island)) return; if (fs) island.hide(); else island.showInactive(); },
    log,
  });
  syncBackground();

  await host.sync(settings.modules);

  // Quét định kỳ (không polling dày): PID, stale, transcript, app desktop.
  let tickCount = 0, ecoSkip = 0;
  const periodic = async () => {
    // Tiết kiệm pin: quét 60 s/lần thay vì 20 s (bỏ 2 trong 3 lượt).
    if (isPowerSaving() && ++ecoSkip % 3 !== 0) return;
    if (modOn("agents")) { store.sweep(); enrich(); }
    if (modOn("agents") && ++tickCount % 3 === 1) desktopRunning = await isDesktopAppRunning(); // spawn tiến trình: ~60 s/lần
    pushState();
  };
  setInterval(periodic, 20_000);
  void periodic();
  setInterval(() => { if (!dnd() && settings.dndUntil) { settings = { ...settings, dndUntil: 0 }; pushState(); } }, 30_000);
  // Phiên Codex chết (hook không có PID của Codex): ~30 s/lần hỏi còn tiến trình codex không + độ im lặng.
  setInterval(() => { void endDeadCodexSessions(); }, 30_000);

  ipc();
  featureStatus = await registerFeatures(FEATURES, {
    ipc: ipcMain, settings: () => settings, host, log,
    onSettings: (cb) => { settingsListeners.add(cb); return () => { settingsListeners.delete(cb); }; },
    sendIsland: (ch, d) => safeSend(island, ch, d),
    broadcast: (ch, d) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, ch, d); },
  });
  for (const [id, st] of Object.entries(featureStatus)) if (!st.ok) console.error(`Feature ${id} không đăng ký được IPC: ${st.error}`);
  // Lần đầu chạy: mở hướng dẫn làm quen (chạy lại được ở Cài đặt › Nâng cao).
  if (!settings.onboarded || process.env.AGENT_ISLAND_WELCOME) openSettings("#welcome");
  else if (process.env.AGENT_ISLAND_SETTINGS) openSettings(process.env.AGENT_ISLAND_SETTINGS.startsWith("#") ? process.env.AGENT_ISLAND_SETTINGS : "");
}

/** Hook của Claude Code. Codex có trang riêng (Cài đặt › Codex: codex:status / codex:hooks-install / codex:hooks-uninstall). */
function hooksStatus(): { installed: boolean; error?: string } {
  try { return { installed: isInstalled(readSettings(CLAUDE_SETTINGS).data) }; }
  catch (e) { return { installed: false, error: (e as Error).message }; }
}

let codexSweeping = false;
async function endDeadCodexSessions() {
  if (codexSweeping || !modOn("agents")) return;
  codexSweeping = true;
  try {
    const ids = await codexSessionsToEnd(store.all(), fragmentOf(settings, codexSettings).quietMin);
    const now = Date.now();
    for (const id of ids) if (store.get(id)?.state !== "ended") store.apply({ sessionId: id, type: "session_end", ts: now, source: "codex" });
  } catch (e) { log(`codex sweep: ${(e as Error).message}`); }
  finally { codexSweeping = false; }
}

/** Tiến trình nền tuỳ chọn: tránh toàn màn hình (Cài đặt › Peeks) và Ctrl hai lần. Bật/tắt theo cài đặt, gọi lại an toàn. */
let fullscreenWatch: FullscreenWatch | null = null;
const doubleCtrl = createDoubleCtrlWatch({ onDouble: () => { safeSend(island, "toggle"); }, log });
function syncBackground() {
  if (fullscreenWatch) {
    if (fragmentOf(settings, peeksSettings).avoidFullscreen) { fullscreenWatch.start(); fullscreenWatch.refresh(); }
    else fullscreenWatch.stop();
  }
  if (settings.doubleCtrl) doubleCtrl.start(); else doubleCtrl.stop();
}

function ipc() {
  const h = ipcMain.handle.bind(ipcMain);
  h("island:hit", (_e, hit: unknown) => { if (typeof hit === "boolean" && alive(island)) island.setIgnoreMouseEvents(!hit, { forward: true }); });
  h("island:pinned", (_e, _pinned: boolean) => {
    // Esc thu island chỉ khi island đang nhận bàn phím (before-input-event): không chiếm phím Esc của mọi ứng dụng.
  });
  h("island:expanded", (_e, open: boolean) => { host.expanded = open; manualOpen = open; });
  h("island:keyboard", (_e, take: boolean) => keyboard(take));
  h("island:tall", (_e, on: unknown) => { if (alive(island)) setIslandTall(island, settings, on === true); });
  h("state:get", () => snapshot());
  h("session:focus", async (_e, id: string) => {
    const s = store.get(id);
    if (!s) return { ok: false, message: "Phiên không còn tồn tại" };
    return focusWindow({ pid: s.pid, cwd: s.cwd, projectName: s.projectName, vscode: s.source === "vscode" });
  });
  h("session:hide", (_e, id: string) => store.hide(id));
  h("history:clear", () => store.clearHistory());
  h("perm:decide", (_e, id: number, d: Decision, opts?: { picked?: unknown; always?: boolean }) =>
    broker.decide(id, d, { picked: opts?.picked as never, always: opts?.always === true }));
  h("menu:context", () => buildMenu().popup({ window: alive(island) ? island : undefined }));
  h("app:settings", (_e, hash: unknown) => openSettings(typeof hash === "string" && /^#[a-z]+$/.test(hash) ? hash : ""));
  h("app:quit", () => app.quit());
  h("snooze", (_e, m: number) => snooze(m));

  // Module
  h("media:cmd", (_e, c: unknown) => { if (c === "toggle" || c === "next" || c === "prev") mediaMod.command(c); });
  h("media:seek", (_e, sec: unknown) => { if (typeof sec === "number") mediaMod.seek(sec); });
  h("pomodoro:begin", (_e, mode: "focus" | "break" | "timer", minutes: number, label?: string) => pomodoroMod.begin(mode, Math.max(1, Math.min(600, minutes)), label));
  h("pomodoro:cancel", () => pomodoroMod.cancel());
  h("notes:save", (_e, text: string) => { try { return { ok: true, file: saveNote(settings.notesDir, String(text)) }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("notes:open-dir", () => shell.openPath(settings.notesDir || defaultNotesDir()));
  h("clip:copy", (_e, id: number) => clipboardMod.copy(id));
  h("clip:clear", () => clipboardMod.clear());
  h("assistant:send", (_e, id: number, text: string, withAgents: boolean) => { void assistantMod.send(id, String(text), withAgents); });
  h("assistant:stop", () => assistantMod.stopStream());
  h("assistant:history", () => assistantMod.history());
  h("assistant:clear", () => assistantMod.clear());
  h("assistant:models", async () => { try { return { ok: true, models: await assistantMod.models() }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:set-key", (_e, key: string | null) => { try { setKey(key); pushState(); return { ok: true }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  h("assistant:cli-status", () => assistantMod.cliStatus());
  h("assistant:confirm", (_e, raw: unknown) => {
    const a = validateAction(raw);
    if (!a) return { ok: false, message: "Đề xuất không hợp lệ hoặc đã quá hạn." };
    return runAction(a);
  });
  const chat = new ChatController({
    store: chatStore, emit: (ev) => safeSend(island, "chat:event", ev), runAction,
    converse: (o) => assistantMod.converse(o),
    projects: () => [...new Set(store.all().filter((s) => !/assistant-cwd/i.test(s.cwd ?? "") && !inTempDir(s.cwd) && !settings.hiddenProjects.includes(s.projectName)).map((s) => s.projectName))].slice(0, 30),
    preview: (a) => {
      if (a.type === "agent") return a.project ? (resolveProject(a.project, store.all()) ? `Dự án: ${a.project}` : "Không tìm thấy dự án này") : undefined;
      if (a.type === "open") {
        if (!launcherIndex.ready()) { launcherIndex.resume(); void launcherIndex.refresh(); return "Sẽ tìm trên máy khi bạn xác nhận"; }
        const hit = findOnPc(a.query); return hit ? hit.path : "Không tìm thấy trên máy";
      }
      return undefined;
    },
  });
  registerChatIpc(chat, chatStore, (u) => void shell.openExternal(u));
  h("schedule:remove", (_e, id: number) => scheduleMod.remove(id));
  h("schedule:dismiss", (_e, id: number, firedAt: number) => scheduleMod.dismiss(id, firedAt));
  h("app:icons", () => appIcons());
  h("tts:status", () => ({ ...ttsMod.status(), info: ttsMod.infoFor(settings.language) }));
  h("tts:install", () => ttsMod.install());
  h("tts:uninstall", () => ttsMod.uninstall());
  h("tts:speak", async (_e, text: unknown) => {
    if (typeof text !== "string") return { ok: false, message: "bad input" };
    try { const wav = await ttsMod.speak(text); return { ok: true, wav: new Uint8Array(wav) }; } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  const voicePrefs = () => ({ lang: settings.voiceLang, quality: settings.voiceQuality, gpu: settings.voiceGpu });
  h("voice:status", () => {
    const items = voiceMod.plan(settings.voiceQuality, settings.voiceGpu, settings.language);
    const mb = items.reduce((a, i) => a + Number(/([\d.]+)\s*MB/.exec(i.size)?.[1] ?? 0), 0);
    const total = mb >= 1000 ? `≈ ${(mb / 1000).toFixed(1)} GB` : `≈ ${Math.round(mb)} MB`;
    return { ...voiceMod.status(), active: voiceMod.active(voicePrefs()), info: { items, dir: VOICE_DIR, total } };
  });
  h("voice:install", () => voiceMod.install(settings.voiceQuality, settings.voiceGpu));
  // Mic đã chọn (theo tên thiết bị — mã thiết bị của Chromium có thể đổi) và có bật lọc ồn của trình duyệt không.
  h("voice:prefs", () => ({ mic: settings.voiceMic, noise: settings.voiceNoise }));
  h("voice:uninstall", () => voiceMod.uninstall());
  // Bấm mic: nạp mô hình whisper sẵn trong lúc bạn nói (xem modules/voice.ts).
  h("voice:warm", () => { voiceMod.warm(voicePrefs()); return true; });
  // Mở trò chuyện / bấm mic lần đầu: tự tải phần còn thiếu ở nền, không bắt vào Cài đặt bấm "Tải về".
  h("voice:ensure", () => { ensureVoice(); return true; });
  h("voice:transcribe", async (_e, wav: ArrayBuffer) => {
    try { const r = await voiceMod.transcribe(Buffer.from(wav), voicePrefs()); return { ok: true, ...r }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  h("system:snooze", (_e, minutes: number) => applySettings({ ...settings, systemAlertSnoozeUntil: Date.now() + minutes * 60_000 }));

  h("settings:get", () => ({
    settings,
    displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, label: displayLabel(settings.language, i, d.size.width, d.size.height, d.id === screen.getPrimaryDisplay().id) })),
    hooks: hooksStatus(),
    // Danh sách để đổi tên/ẩn: bỏ thư mục nháp tạm (của công cụ khác) và thư mục làm việc riêng của trợ lý.
    projects: [...new Set(store.all().filter((s) => !/assistant-cwd/i.test(s.cwd ?? "") && !inTempDir(s.cwd)).map((s) => s.projectName))],
    moduleInfo: host.status(),
    hotkeyFailed,
    hasApiKey: !!getKey(),
    featureErrors: Object.fromEntries(Object.entries(featureStatus).flatMap(([id, st]) => (st.ok ? [] : [[id, st.error]]))),
  }));
  // Gộp module theo từng khóa: bật/tắt hai module liên tiếp không làm mất thay đổi trước.
  h("glass:preview", (_e, p: Record<string, unknown>) => {
    const n = (k: "glassBlur" | "glassTint" | "glassShine", lo: number, hi: number) => (typeof p?.[k] === "number" && Number.isFinite(p[k]) ? { [k]: Math.min(hi, Math.max(lo, Math.round(p[k] as number))) } : {});
    glassPreview = p ? { ...glassPreview, ...n("glassBlur", 0, 40), ...n("glassTint", 35, 100), ...n("glassShine", 0, 100) } : {};
    // Gửi thẳng, không đợi debounce 30 ms: thanh trượt phải mượt.
    if (alive(island)) island.webContents.send("state", snapshot());
  });
  // Đang ghi phím tắt mới: tạm nhả các phím tắt toàn cục để bấm đúng tổ hợp cũ không kích hoạt chức năng.
  h("hotkeys:pause", () => { globalShortcut.unregisterAll(); return true; });
  h("hotkeys:resume", () => { registerHotkeys(); return true; });
  // features: vá theo từng namespace và kiểm tra bằng validate() của mảnh cài đặt tương ứng.
  h("settings:set", async (_e, patch: Partial<Settings>) => ({ restartNeeded: await applySettings({ ...settings, ...patch, ...(patch.modules ? { modules: { ...settings.modules, ...patch.modules } } : {}), features: patch.features ? mergeFeatures(settings.features, patch.features) : settings.features }) }));
  h("hooks:install", (_e, permissions: boolean) => {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      const target = join(DATA_DIR, "hook.js");
      copyFileSync(hookJsSource(), target);
      const r = install(CLAUDE_SETTINGS, target, permissions);
      return { ok: true, message: `Đã cài hook.${r.backup ? ` Sao lưu: ${r.backup}` : ""}${r.warning ? ` ⚠ ${r.warning}` : ""}` };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  h("hooks:uninstall", () => {
    try { const r = uninstall(CLAUDE_SETTINGS); return { ok: true, message: r.changed ? `Đã gỡ hook. Sao lưu: ${r.backup}` : "Không có hook để gỡ." }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  // Shelf: tham chiếu tệp; kéo ra bằng startDrag của hệ điều hành; gửi sang điện thoại bằng liên kết 10 phút.
  h("shelf:add", async (_e, paths: unknown) => {
    const list = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string").slice(0, 50) : [];
    const added = shelf.add(list);
    for (const i of added) { try { fileIcons.set(i.id, await app.getFileIcon(i.path, { size: "normal" })); } catch { /* dùng biểu tượng mặc định khi kéo */ } }
    return added.length;
  });
  h("shelf:remove", (_e, id: string) => { fileIcons.delete(id); shelf.remove(String(id)); return true; });
  h("shelf:clear", () => { fileIcons.clear(); shelf.clear(); return true; });
  h("shelf:reveal", (_e, id: string) => { const i = shelf.get(String(id)); if (i && existsSync(i.path)) { shell.showItemInFolder(i.path); return true; } return false; });
  // Bảng Share của Windows cho các mục trên kệ (rỗng = mọi mục còn tồn tại); neo ở giữa island.
  h("shelf:share-windows", async (_e, ids: unknown) => {
    const wanted = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    const items = shelf.list().filter((i) => !i.missing && (!wanted.length || wanted.includes(i.id)));
    const b = alive(island) ? island.getBounds() : { x: 0, y: 0, width: 0, height: 0 };
    return shareWithWindows(items.map((i) => i.path), { x: b.x + b.width / 2, y: b.y + 48 }, settings.language === "vi");
  });
  h("shelf:share", async (_e, id: string) => {
    try { return { ok: true, ...(await shelf.share(String(id), settings.language === "vi")) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  ipcMain.on("shelf:drag", (event, id: string) => {
    const i = shelf.get(String(id));
    if (!i || !existsSync(i.path)) return;
    const icon = fileIcons.get(i.id) ?? createTrayIcon().resize({ width: 32, height: 32 });
    try { event.sender.startDrag({ file: i.path, icon }); } catch { /* bỏ qua */ }
  });
  h("launcher:query", (_e, q: unknown) => {
    const built = buildResults(typeof q === "string" ? q.slice(0, 500) : "", { apps: launcherIndex.apps, files: launcherIndex.files, focusMinutes: settings.focusMinutes, vi: settings.language === "vi" });
    setLast(built);
    return { items: built.items, indexing: !launcherIndex.ready() };
  });
  h("launcher:run", async (_e, id: unknown, alt: unknown) => {
    const r = await runItem(Number(id), alt === true, {
      startTimer: (minutes, label) => { if (!modOn("pomodoro")) return false; pomodoroMod.begin("timer", minutes, label); return true; },
      startAgent: (agent, task) => launchAgent(agent, task, store.all()),
    });
    if (r.ok) hideLauncher();
    return r;
  });
  h("launcher:hide", () => hideLauncher());
  h("phone:start", async () => {
    try { const i = await phone.start(settings.language === "vi"); return { ok: true, ...i }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  h("phone:stop", () => { phone.stop(); return true; });
  h("phone:status", () => phone.info);
  h("agent:launch", (_e, agent: LaunchAgent, task: string) => launchAgent(agent, task, store.all()));
  h("open:data", () => shell.openPath(DATA_DIR));
  // Chỉ mở URL web (trình duyệt) hoặc HIỆN file trong thư mục: không bao giờ chạy file do agent chỉ định.
  h("open:link", (_e, link: unknown) => {
    if (typeof link !== "string" || link.length > 2000) return false;
    if (/^https?:\/\//i.test(link)) { void shell.openExternal(link); return true; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) && !/^[a-z]:[\\/]/i.test(link)) return false; // scheme lạ (file:, ms-*, javascript:…)
    if (/^(\\\\|\/\/)/.test(link) || !/^([a-z]:[\\/]|\/)/i.test(link)) return false; // đường dẫn mạng (UNC) hoặc tương đối: không chạm tới
    if (existsSync(link)) { shell.showItemInFolder(link); return true; }
    return false;
  });
}

if (gotLock) void app.whenReady().then(boot).then(() => setTimeout(prewarmFocus, 4000));
app.on("window-all-closed", () => { /* chạy nền với tray */ });
app.on("before-quit", () => { fullscreenWatch?.stop(); doubleCtrl.stop(); stopFocus(); ttsMod.stop(); chatStore.flush(); if (!settings.shelfKeep) shelf.clear(); shelf.stop(); stopWindowsShare(); launcherIndex.clear(); phone.stop(); broker.releaseAll(); store.flush(); globalShortcut.unregisterAll(); voiceMod.stop(); void host.stopAll(); });
