import "./app/compile-cache";
import { app, BrowserWindow, globalShortcut, ipcMain, Notification, powerMonitor, screen, session, Tray } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { detectSource } from "../adapters/hooks";
import { adapterFor } from "../adapters/registry";
import { claudeUsage, contextOf } from "../core/usage";
import { stopFocus } from "../platform";
import { DATA_DIR, SPOOL_FILE } from "./paths";
import { watchDirs } from "../adapters/dir-watch";
import { ensureToken, saveSettings } from "./settings";
import { fragmentOf } from "./settings-fragments";
import peeksSettings from "./settings-fragments/peeks";
import { startServer } from "./server";
import { drainSpool, drainSpoolInto } from "./spool";
import { createIslandWindow, setIslandIgnore, setKeepAliveWhenHidden, islandHitBounds, islandPointerHeld, settleIsland } from "./window";
import { controlView, onControlChange } from "./cu/control";
import { bindOrb, bindPlacement, createIslandOrb, createIslandPlacement, wirePlacementPower } from "./placement";
import { publishDisplays } from "./features/place";
import { hasUrgentShown, onSmartChange, smartFullscreen, smartHolds, smartUrgent } from "./features/smart";
import { lastOrbReport, onOrbReport } from "./features/orb";
import { registerFeatures } from "./ipc-registry";
import { installSecurity } from "./security/install";
import { runCleanupIfRequested } from "./cleanup-cli";
import { releaseLog } from "./features/release";
import { handleSecondInstance } from "./single-instance";
import { attachRendererRecovery, onFatalFlush } from "./crash-recovery";
import { giveUpNoticeText, wireRecoveryNotice } from "./health/recovery-notice";
import { onRecovery } from "./safe-fs";
import { initDataVault, keepDataReachable } from "./secure/boot";
import { createFullscreenWatch } from "./modules/fullscreen-watch";
import { alive, applyCodexExtras, cleanArgv, safeSend } from "./integrate";
import { isPowerSaving, onPowerSaving } from "./power";
import { stopWindowsShare } from "./share-windows";
import { learnSessionWindow } from "./app/session-focus";
import { broker, chatStore, memoryStore, contextAtBySession, contextBySession, ctx, launcherIndex, log, modOn, mods, settingsListeners, shelf, store, usageTracker } from "./app/context";
import { initModules } from "./app/modules";
import { applied, applyEnvelope, pushState, urgentTap } from "./app/snapshot";
import { fullscreenWindowAction } from "../core/smart-decide";
import { createAgentNotices } from "./app/notices";
import { createAppCues, cueEnv, cueTaps } from "./app/cues";
import { createCueWatch } from "../core/cue-events";
import soundSettings from "./settings-fragments/sound";
import { WORK_CHANNELS, type AgentRunView } from "../core/agent-mode";
import type { CuStatusView } from "../core/cu";
import { profileView } from "./modules/profile";
import { agentsSettings, hub, initAgentsHub } from "./app/agents-hub";
import { createRemoteService } from "./remote/service";
import { createEnvStore } from "./remote/env-store";
import type { ServerHandlers } from "./server";
import type { RemoteEnv } from "../core/agent-types";
import { decisionOutput } from "../core/permission-info";
import { buildMenu, createTrayIcon, expireSnooze } from "./app/tray";
import { DEV_UI, hookJsSource, openSettings, rendererUrl } from "./app/windows";
import { registerHotkeys } from "./app/hotkeys";
import { applySettings, sanitize, syncBackground } from "./app/settings-apply";
import { endDeadCodexSessions, enrich } from "./app/enrich";
import { discoverSessions, hasRealAgentSession, watchCloudSessions, watchLocalSessions } from "./app/discover";
import { registerCoreIpc } from "./app/ipc-core";
import { autoEnableAgentsFromSessions, markAgentsAutoReady, wireAgentsAutoEnable } from "./app/agents-auto";
import { registerAssistantIpc } from "./app/ipc-assistant";
import { registerSettingsIpc } from "./app/ipc-settings";
import { registerLauncherIpc } from "./app/ipc-launcher";
import { wireTools } from "./app/tools-wire";
import { registerShelfIpc } from "./app/ipc-shelf";
import { startPerfReport } from "./app/perf";
import { createPointerWatch } from "./app/pointer-watch";
import { createAppScheduling } from "./app/schedule";
import { mark } from "./app/startup-marks";
import { createStartupQueue, detectLaunchMode, resolveTierDelays } from "../core/startup-plan";
import { applyBootAutostart, canRegisterAutostart } from "./autostart";
import { uptime as osUptime } from "node:os";
import { startupConfig, startupGate } from "./startup";
import { firstRunDecision, markFirstRunDone, writeFirstRunMarker } from "./first-run";

mark("main-loaded");
// Trình gỡ NSIS gọi exe với cờ dọn hook: làm xong rồi thoát, TRƯỚC khóa một-bản (bản đang chạy không được chặn việc gỡ hook).
const cleanupRun = runCleanupIfRequested(process.argv);
const gotLock = cleanupRun ? false : app.requestSingleInstanceLock();
// Bản thứ hai: thoát ngay (app.quit() không dừng code phía dưới). Bản đang chạy đưa island lên; chỉ mở Cài đặt khi có --settings.
if (!gotLock && !cleanupRun) app.exit(0);
app.on("second-instance", (_e, argv) => { handleSecondInstance(cleanArgv(argv), { island: () => ctx.island, openSettings: () => openSettings() }); });
// M10 / 14.6: bọc ipcMain (kiểm nguồn), quyền trình duyệt, điều hướng, window.open, webview, tải xuống. PHẢI chạy trước initModules() và mọi ipcMain.handle.
const sec = installSecurity({ dev: DEV_UI, log: (m) => releaseLog().write("warn", m) });
// Bản chạy từ mã nguồn dùng AppUserModelID riêng: nếu trùng với bản đã cài, Windows ghép nút thanh tác vụ vào
// shortcut của bản cài (Start Menu) và hiện icon cũ của nó thay vì icon cửa sổ hiện tại.
app.setAppUserModelId(app.isPackaged ? "vn.ics.agent-island" : "vn.ics.agent-island.dev");
// Bản cũ (Live Activity) có thể đã đăng ký giao thức island:// với Windows: gỡ để không còn khóa mồ côi. Chỉ gỡ khi khóa trỏ đúng exe này.
try { if (app.isPackaged) app.removeAsDefaultProtocolClient("island"); } catch { /* registry bị khóa: bỏ qua */ }
// Giảm RAM khi rảnh: giao diện đơn giản, không cần GPU process riêng.
// Hệ quả: cửa sổ trong suốt được vẽ bằng phần mềm, mỗi khung hình hoạt ảnh đều tốn CPU. Vì vậy hoạt ảnh lặp trên
// viên thuốc chỉ chạy từng đợt ngắn (src/renderer/live-motion.ts) thay vì bật lại GPU.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("renderer-process-limit", "1");
// renderer-process-limit không đủ: island + launcher ẩn vẫn ra 2 tiến trình Tab. process-per-site gộp mọi cửa sổ file:// vào 1 renderer.
app.commandLine.appendSwitch("process-per-site");
// Không dùng NetworkServiceInProcess2: lãi ~13 MB nhưng chưa kiểm được net.fetch ở main (cập nhật, nhà cung cấp AI, lời bài hát) và là tính năng thử nghiệm.
// Không dùng in-process-gpu: lãi ròng chỉ ~10 MB nhưng GPU lỗi sẽ kéo sập cả tiến trình Browser (xem NOTES/audit-perf.md).

// Dựng module sau các lệnh app.* ở trên (đúng thứ tự cũ).
initModules();

async function boot() {
  mark("boot-start");
  mkdirSync(DATA_DIR, { recursive: true });
  ctx.settings = sanitize(ctx.settings, ctx.settings);
  // ƯU TIÊN SỐ 1: island hiện trước. Cửa sổ + trang giao diện được tạo trước mọi việc nặng (kho dữ liệu, server, module, tính năng);
  // renderer nạp trong tiến trình riêng nên chồng thời gian với phần boot bên dưới. Việc nặng xếp lớp sau khi island hiện (core/startup-plan.ts).
  const launchMode = detectLaunchMode(process.argv, osUptime());
  // Độ trễ "khởi động cùng Windows" (Cài đặt › Chung) là mốc của hàng đợi này; cổng ./startup chỉ lo chế độ an toàn, không chờ.
  const startup = createStartupQueue(launchMode, { setTimeout: (fn, ms) => setTimeout(fn, ms) }, (m) => log(m), resolveTierDelays(launchMode, process.argv, startupConfig().delaySec));
  mark("island-create");
  ctx.island = createIslandWindow();
  // ux-smart-ui: cửa sổ orb. placement KHÔNG đặt lại cỡ island khi đang ở orb; màn hình đổi thì orb tự đặt lại theo neo.
  const orbWin = createIslandOrb({ getWindow: () => (alive(ctx.island) ? ctx.island : null), restoreIsland: () => { ctx.placement?.refresh(); }, onSpot: (s) => { safeSend(ctx.island, "orb:spot", s); }, log });
  bindOrb(orbWin);
  ctx.placement = createIslandPlacement({
    hold: () => orbWin.active,
    onHeld: () => { orbWin.reapply(); if (alive(ctx.island)) settleIsland(ctx.island); },
    getWindow: () => (alive(ctx.island) ? ctx.island : null),
    getSettings: () => ctx.settings,
    canFollow: () => !ctx.manualOpen,
    onPlaced: () => { if (alive(ctx.island)) settleIsland(ctx.island); ctx.fullscreenWatch?.refresh(); },
    onDisplays: publishDisplays,
  });
  bindPlacement(ctx.placement);
  ctx.placement.refresh();
  ctx.island.setContentProtection(ctx.settings.hideFromCapture);
  ctx.island.loadURL(rendererUrl("index.html"));
  ctx.island.once("ready-to-show", () => { mark("island-shown"); ctx.island?.showInactive(); startup.start(); });
  setTimeout(() => startup.start(), 6_000).unref(); // phòng khi ready-to-show không tới: việc nền vẫn chạy
  ctx.island.webContents.on("did-finish-load", () => { mark("island-loaded"); pushState(); if (process.env.AGENT_ISLAND_TAB) setTimeout(() => safeSend(ctx.island, "open-tab", process.env.AGENT_ISLAND_TAB), 500); });
  // Mất focus bàn phím thì trả lại trạng thái không-focus.
  ctx.island.on("blur", () => ctx.island?.setFocusable(false));
  ctx.island.webContents.on("before-input-event", (_e, input) => { if (input.type === "keyDown" && input.key === "Escape") safeSend(ctx.island, "collapse", "esc"); });
  // Con trỏ rời hẳn cửa sổ island thì Windows không gửi mouseout/mousemove (cửa sổ không focus, xuyên chuột): island sẽ kẹt ở trạng thái bung.
  // Chỉ dò vị trí con trỏ khi renderer báo chuột đang trên island hoặc island đang bung (app/pointer-watch.ts); nhàn rỗi thì không có timer nào.
  ctx.pointerWatch = createPointerWatch({
    isAlive: () => alive(ctx.island),
    isVisible: () => !!ctx.island?.isVisible(),
    cursor: () => screen.getCursorScreenPoint(),
    bounds: () => islandHitBounds(ctx.island!),
    held: (p) => islandPointerHeld(ctx.island!, p),
    // Báo renderer VÀ phát mouseLeave vào Chromium: cửa sổ đang xuyên chuột không nhận WM_MOUSELEAVE nên nút vừa rê qua kẹt trạng thái :hover.
    sendOut: () => {
      safeSend(ctx.island, "pointer-out");
      try { if (alive(ctx.island)) ctx.island.webContents.sendInputEvent({ type: "mouseLeave", x: -1, y: -1 }); } catch { /* cửa sổ đang đóng */ }
    },
  });
  // Renderer crash: cho chuột đi xuyên trong lúc tải lại; chống vòng lặp crash + ghi log đã che bí mật.
  attachRendererRecovery(ctx.island.webContents, {
    name: "island", log: releaseLog(),
    before: () => { if (alive(ctx.island)) setIslandIgnore(ctx.island, true); },
    // Bỏ cuộc tạm thời (sập liên tục): báo người dùng một lần, app tự thử lại sau 1 phút.
    onGiveUp: () => { try { if (Notification.isSupported()) new Notification({ title: "Agent Island", body: giveUpNoticeText(ctx.settings.language === "vi") }).show(); } catch { /* không có thông báo thì thôi: log đã ghi */ } },
  });

  // M11: dữ liệu vừa tự khôi phục từ bản sao lưu (hoặc bị mất) → MỘT thông báo hệ thống mỗi đợt; trang Sức khỏe nhận sự kiện `health:recovered`.
  // Đăng ký sớm: các kho nạp trước boot() được phát lại cho bộ nghe mới.
  const recoveryNotice = wireRecoveryNotice({
    subscribe: onRecovery,
    show: (n) => { if (Notification.isSupported()) new Notification(n).show(); },
    vi: () => ctx.settings.language === "vi",
    log: (m) => log(m),
  });
  app.once("will-quit", () => recoveryNotice.stop());
  // Lỗi chưa bắt (release.ts đã cài bộ xử lý): đẩy nốt dữ liệu còn nằm trong bộ nhớ xuống đĩa. Hộp thư SQLite không cần (mỗi ingest là một giao dịch).
  // Mã hóa nghỉ (DPAPI): mở khóa dữ liệu (Async, một lần) TRƯỚC khi nạp sessions.json / conversations.json. Không mở được → dữ liệu giữ dạng cũ, không mất gì.
  const vaultLog = (m: string) => { log(m); releaseLog().write("info", m); };
  await initDataVault(vaultLog);
  chatStore.load();
  memoryStore.load();
  void keepDataReachable([
    { base: "conversations.json", merge: (v) => chatStore.mergeRecovered(v) },
    { base: "assistant-memory.json", merge: (v) => memoryStore.mergeRecovered(v) },
  ], vaultLog).then((r) => {
    if (r.items === 0 || !Notification.isSupported()) return;
    new Notification({ title: "Agent Island", body: ctx.settings.language === "vi" ? `Đã khôi phục ${r.items} mục dữ liệu trợ lý từng không mở được.` : `Recovered ${r.items} assistant item(s) that could not be opened before.` }).show();
  }).catch(() => { /* rescue không ném; thông báo hỏng thì thôi */ });
  onFatalFlush(() => store.flush());
  onFatalFlush(() => chatStore.flush());
  onFatalFlush(() => hub.perm?.rules.flush());
  // Không giữ kệ qua phiên: bỏ các tệp còn sót (lần trước thoát bất thường).
  if (!ctx.settings.shelfKeep) shelf.clear();
  wireAgentsAutoEnable(); // trước khi spool/server nhận sự kiện: phiên agent thật đầu tiên tự bật chức năng Agent nếu đang ẩn
  const token = ensureToken();
  store.staleMs = ctx.settings.staleSec * 1000;
  store.load();
  for (const env of drainSpool()) applyEnvelope(env);
  store.sweep();
  pushState(); // island đã nạp trước khi kho dữ liệu sẵn sàng: đẩy lại trạng thái thật

  mods.host.onChange = pushState;
  // Một bộ điều phối âm báo cho mọi nguồn (core/cue-center.ts): gộp tiếng dồn dập, ưu tiên "cần bạn", nhắc lại, tôn trọng yên lặng.
  const cues = createAppCues();
  cueEnv.profileSound = () => (modOn("profile") ? profileView()?.policy.sound ?? "normal" : "normal");
  cueEnv.idleMs = () => { try { return powerMonitor.getSystemIdleTime() * 1000; } catch { return 0; } };
  const cueWatch = createCueWatch(cues, {
    now: () => Date.now(),
    later: (fn) => { setTimeout(fn, 400).unref?.(); },
    doneMinMs: () => fragmentOf(ctx.settings, soundSettings).doneMinSec * 1000,
    actionState: (convId, msgId, i) => chatStore.get(convId)?.messages.find((m) => m.id === msgId)?.actions?.[i]?.state,
    usageWarn: () => agentsSettings().insight.usageWarn,
  });
  cueTaps.chat = (ev) => cueWatch.chat(ev);
  // Hẹn giờ, nhắc việc, lịch: "waiting" (họp đến giờ) vượt Không làm phiền như trước, "done" thì không.
  let moduleCue = 0;
  mods.host.chimeFn = (kind) => cues.raise({ cue: "reminder", key: `module:${++moduleCue}`, urgent: kind === "waiting" });

  // Thông báo của agent (core/notify-class.ts, app/notices.ts): chỉ báo điều thật sự cần bạn (chờ duyệt / hỏi bước tiếp); xong thường thì im lặng.
  const notices = createAgentNotices(cues);
  store.onChange = (before) => { pushState(); notices.onStoreChange(before); };
  applied.onEvent = (ev) => { learnSessionWindow(ev); notices.onEvent(ev); };
  broker.onChange = pushState;
  shelf.onChange = pushState;

  initAgentsHub({ pushState, broadcast: (ch, d) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, ch, d); }, applySettings });
  notices.attach();
  const handlers: ServerHandlers = {
    onEvent: (env, remote) => applyEnvelope(env, remote),
    onStatus: (status) => {
      if (!modOn("agents")) return;
      const sid = typeof status.session_id === "string" ? status.session_id : "";
      let changed = usageTracker.set("claude", claudeUsage(status), sid || undefined);
      const context = contextOf(status); // (trước đây tên biến là ctx; đổi để không che đối tượng ctx dùng chung)
      if (sid && context !== undefined && Math.round(contextBySession.get(sid) ?? -1) !== Math.round(context)) {
        if (contextBySession.size > 200) { const old = contextBySession.keys().next().value as string; contextBySession.delete(old); contextAtBySession.delete(old); }
        contextBySession.set(sid, context);
        changed = true;
      }
      if (sid && context !== undefined) contextAtBySession.set(sid, Date.now());
      if (changed) { pushState(); cueWatch.usage(usageTracker.list()); }
    },
    onPermission: (env, res, remote) => onPermission(env, res, remote),
  };
  const onPermission = (env: Parameters<ServerHandlers["onPermission"]>[0], res: Parameters<ServerHandlers["onPermission"]>[1], remote?: RemoteEnv) => {
    if (!ctx.settings.approveFromIsland || !modOn("agents")) { res.writeHead(200); return void res.end("{}"); }
    // Adapter của agent (Claude, Codex, Copilot…): chuẩn hóa câu trả lời đúng schema của công cụ đó; agent không có quyền ⇒ để terminal hỏi.
    const a = adapterFor(env.agent ?? "claude");
    if (!a?.permission || (agentsSettings().adapters as Record<string, boolean>)[a.id] === false) { res.writeHead(200); return void res.end("{}"); }
    const p = (env.payload ?? {}) as Record<string, unknown>;
    const sessionId = String(p.session_id ?? p.sessionId ?? "");
    const tool = String(p.tool_name ?? p.toolName ?? "");
    const source = a.id === "claude" ? "claude" : "codex";
    const wrapped = a.permission.wrapResponse ? a.permission.wrapResponse(res) : res;
    // Quy tắc "Luôn cho phép" / danh sách an toàn: tự duyệt (engine đã ghi nhật ký), KHÔNG đưa vào hàng đợi. Lệnh nguy hiểm luôn hỏi.
    const input = p.tool_input && typeof p.tool_input === "object" && !Array.isArray(p.tool_input) ? (p.tool_input as Record<string, unknown>) : {};
    const d = hub.perm?.engine.evaluate({ sessionId, agent: a.id, tool, input, cwd: String(p.cwd ?? ""), env: remote?.label });
    if (d?.action === "allow") {
      try { wrapped.writeHead(200, { "content-type": "application/json" }); wrapped.end(decisionOutput("allow", p, {}, source)); } catch { /* hook đã đi */ }
      return;
    }
    // Mang theo agent_id/agent_type: quyền của subagent được ghi đúng subagent đó (không dồn vào agent chính).
    applyEnvelope({ ...env, payload: { session_id: sessionId, cwd: p.cwd, transcript_path: p.transcript_path, hook_event_name: "Notification", notification_type: "permission_prompt", message: `Xin quyền: ${tool}`, agent_known: true, ...(typeof p.agent_id === "string" && p.agent_id ? { agent_id: p.agent_id } : {}), ...(typeof p.agent_type === "string" && p.agent_type ? { agent_type: p.agent_type } : {}) } }, remote);
    // Broker chỉ phân biệt "claude" (có câu hỏi) và còn lại (cho phép/từ chối đơn giản).
    const req = broker.add(sessionId, p, wrapped, source, { agent: a.id, envLabel: remote?.label });
    if (a.id !== "claude") applyCodexExtras(req, a.permission.extras(p));
    notices.onPermission(req, String(p.cwd ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "", a.id, a.id === "claude" ? detectSource(env.env) : undefined);
  };
  try {
    // Môi trường từ xa (WSL2/SSH/container): mặc định TẮT; token riêng cho mỗi môi trường, chỉ lưu băm (src/main/remote).
    hub.remote = createRemoteService({
      store: createEnvStore({ file: join(DATA_DIR, "remote-envs.json") }),
      hookSource: () => readFileSync(hookJsSource(), "utf8"),
      settings: () => agentsSettings().remote,
      port: () => ctx.settings.port,
      handlers,
      log: (m) => log(`[remote] ${m}`),
    });
    await startServer(ctx.settings.port, token, handlers, { verifyEnv: (id, t) => hub.remote!.verifyEnv(id, t) });
    void hub.remote.sync();
    const stopWatch = hub.remote.startWatch();
    settingsListeners.add((next, prev) => { if (JSON.stringify(agentsSettings(next).remote) !== JSON.stringify(agentsSettings(prev).remote)) void hub.remote?.sync(); });
    app.once("will-quit", () => { stopWatch(); void hub.remote?.stop(); });
  } catch (e) {
    console.error("Không mở được server cục bộ:", (e as Error).message);
  }

  // Quyền micro/camera/clipboard do security/install.ts quyết định (chỉ island + Cài đặt, trang của app).
  mods.voiceMod.cleanTemp();
  // Giữ bản hook.js đã cài luôn là bản mới nhất của app (chỉ khi đã từng cài).
  try { const t = join(DATA_DIR, "hook.js"); if (existsSync(t)) copyFileSync(hookJsSource(), t); } catch { /* bỏ qua */ }

  ctx.tray = new Tray(createTrayIcon());
  ctx.tray.setContextMenu(buildMenu());
  ctx.tray.on("click", () => safeSend(ctx.island, "toggle"));
  ctx.tray.on("right-click", () => ctx.tray?.setContextMenu(buildMenu()));
  registerHotkeys();
  ctx.placement.start(); // theo dõi display-metrics-changed/added/removed (thay cho 3 dòng screen.on cũ)
  wirePlacementPower(powerMonitor, ctx.placement); // ngủ/khóa rồi dậy: Windows có thể dời cửa sổ hoặc bỏ "trên cùng"

  // Toàn màn hình (chỉ khi người dùng BẬT "ẩn khi toàn màn hình" ở Island thông minh; mặc định tắt): ẩn island, TRỪ khi Island thông minh đang thu về Orb (chơi game) — khi đó Orb phải còn hiện. Đang ở chế độ "ẩn" của smart thì không tự hiện lại.
  let fsActive = false;
  cueEnv.fullscreen = () => fsActive;
  // Trợ lý đang nói chuyện (Live) thì KHÔNG ẩn cửa sổ (ẩn ⇒ Chromium giảm tốc/ngắt, Live im): báo Island thông minh để đưa Orb ra, Orb nghe/nói tiếp.
  const applyFullscreen = () => {
    if (!alive(ctx.island)) return;
    smartFullscreen(fsActive);
    // Trợ lý đang điều khiển máy: bong bóng chat (nút dừng) không bao giờ bị ẩn.
    if (controlView().phase !== "idle") { ctx.island.showInactive(); return; }
    const held = smartHolds();
    // Việc mức 4 (agent chờ bạn, họp khẩn) không bị che: smart bật → Orb; smart tắt → island thu gọn vẫn hiện (B1). Luật ở fullscreenWindowAction.
    const act = fullscreenWindowAction({ fsActive, held, assistantLive: lastOrbReport().assistantLive, urgent: hasUrgentShown() });
    if (act === "show") ctx.island.showInactive();
    else if (act === "hide") ctx.island.hide();
  };
  urgentTap.set = (u) => { const was = hasUrgentShown(); smartUrgent(u); if (u !== was && fsActive) applyFullscreen(); };
  onSmartChange(applyFullscreen);
  onControlChange(() => { if (fsActive) applyFullscreen(); });
  onOrbReport(() => { if (fsActive) applyFullscreen(); });
  setKeepAliveWhenHidden(() => lastOrbReport().assistantLive);
  ctx.fullscreenWatch = createFullscreenWatch({
    config: () => { const p = fragmentOf(ctx.settings, peeksSettings); return { enabled: p.avoidFullscreen, exceptions: p.fullscreenExceptions, includeMedia: p.fullscreenIncludeMedia }; },
    islandMonitor: () => {
      if (!alive(ctx.island)) return undefined;
      const r = screen.dipToScreenRect(null, screen.getDisplayMatching(ctx.island.getBounds()).bounds);
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    },
    onChange: (fs) => { fsActive = fs; applyFullscreen(); },
    log,
  });
  // Module nền (PowerShell/helper, phím tắt nền) + đăng ký tự khởi động: chạy SAU khi island đã hiện (lúc đăng nhập: chờ ~5 s).
  startup.add("modules", "modules", async () => {
    syncBackground();
    await mods.host.sync(ctx.settings.modules);
    mark("modules-started");
  });
  startup.add("modules", "autostart", () => {
    const r = applyBootAutostart(app, { wanted: ctx.settings.autostart, canRegister: canRegisterAutostart({ isPackaged: app.isPackaged, env: process.env, platform: process.platform }), execPath: process.execPath });
    if (r.error) log(`[autostart] ${r.error}`);
    // Người dùng đã tắt trong Windows Settings › Startup apps: không bật lại, cài đặt của app khớp theo hệ thống.
    if (r.settingsAutostart !== ctx.settings.autostart) { ctx.settings = { ...ctx.settings, autostart: r.settingsAutostart }; saveSettings(ctx.settings); pushState(); }
  });

  // Quét định kỳ gom vào một bộ lập lịch (app/schedule.ts): PID, stale, transcript, app desktop; hết hạn DND; phiên Codex chết.
  // Máy ngủ thì dừng hẳn, dậy thì chạy bù một lần; tiết kiệm pin thì quét thưa (60 s thay vì 20 s).
  const cloudWatch = watchCloudSessions(() => modOn("agents"));
  const localWatch = watchLocalSessions(() => modOn("agents"), () => { void enrich(); });
  // Hook ghi spool lúc app bận: đọc ngay, không chờ lượt quét.
  const spoolWatch = watchDirs(() => [dirname(SPOOL_FILE)], () => { if (modOn("agents")) drainSpoolInto(applyEnvelope); }, { gapMs: 500, match: (f) => f === basename(SPOOL_FILE) });
  const sweep = async () => {
    if (!modOn("agents")) autoEnableAgentsFromSessions(() => hasRealAgentSession()); // máy không chạy được hook: phiên thật vẫn tự bật tab Agent
    if (modOn("agents")) {
      cloudWatch.refresh(); localWatch.refresh(); spoolWatch.refresh();
      drainSpoolInto(applyEnvelope); // sự kiện hook bị spool lúc app bận (timeout 500 ms) được đọc lại, không chờ tới lần mở sau
      await discoverSessions(); // phiên mở sẵn, phiên đám mây của app Claude, phiên Codex: hook không báo
      store.sweep(); await enrich(); hub.agentx?.tick();
      // Adapter mức "process" (opencode, aider): chỉ spawn `tasklist` khi người dùng đã bật ít nhất một adapter loại này.
      try { for (const ev of (await hub.adapters?.pollProcesses((id) => agentsSettings().adapters[id])) ?? []) store.apply(ev); } catch (e) { log(`[adapters] pollProcesses: ${(e as Error).message}`); }
    }
    pushState();
  };
  const scheduling = createAppScheduling({
    power: powerMonitor, isPowerSaving, onPowerSaving, sweep, log,
    dndExpiry: () => { if (expireSnooze()) pushState(); },
    codexSweep: () => endDeadCodexSessions(),
  });
  startup.add("sweep", "scheduling", () => scheduling.start()); // lượt quét đầu spawn tiến trình (tasklist…): chờ island hiện xong
  app.once("will-quit", () => { cloudWatch.close(); localWatch.close(); spoolWatch.close(); scheduling.stop(); ctx.pointerWatch?.stop(); });

  registerCoreIpc();
  assistantStop = registerAssistantIpc().stop;
  registerSettingsIpc();
  registerShelfIpc();
  registerLauncherIpc();
  wireTools(); // M8: nối Launcher/ghi chú/việc/nhắc (cấu hình phải sẵn trước khi feature đăng ký)
  const { FEATURES } = require("./features") as typeof import("./features"); // ~0,5 s biên dịch: nạp SAU khi cửa sổ island đã được tạo
  ctx.featureStatus = await registerFeatures(FEATURES, {
    ipc: ipcMain, settings: () => ctx.settings, host: mods.host, log, trust: sec.trust,
    onSettings: (cb) => { settingsListeners.add(cb); return () => { settingsListeners.delete(cb); }; },
    sendIsland: (ch, d) => safeSend(ctx.island, ch, d),
    broadcast: (ch, d) => {
      // Việc của trợ lý và Điều khiển máy: âm báo nghe ngay trên kênh trạng thái sẵn có.
      if (ch === WORK_CHANNELS.state) cueWatch.work(d as AgentRunView);
      else if (ch === "cu:state") cueWatch.cu(d as CuStatusView);
      for (const w of BrowserWindow.getAllWindows()) safeSend(w, ch, d);
    },
  });
  for (const [id, st] of Object.entries(ctx.featureStatus)) if (!st.ok) console.error(`Feature ${id} không đăng ký được IPC: ${st.error}`);
  // Lần đầu chạy của BẢN CÀI/hồ sơ này: mở hướng dẫn làm quen (chạy lại được ở Cài đặt › Giới thiệu). Quyết định theo dấu riêng của hồ sơ app
  // (src/core/first-run.ts), không chỉ theo `onboarded` trong ~/.agent-island (dữ liệu cũ còn sót không được che mất hướng dẫn của bản cài mới).
  const fr = firstRunDecision(ctx.settings.onboarded);
  if (fr.writeMarker) writeFirstRunMarker(fr.writeMarker);
  if (fr.resetConfigFlag) { ctx.settings = { ...ctx.settings, onboarded: false }; saveSettings(ctx.settings); pushState(); }
  if (fr.show || process.env.AGENT_ISLAND_WELCOME) {
    openSettings("#welcome");
    // Lần đầu: đóng cửa sổ bằng nút X cũng tính là "đã xem" (giống nút Thoát), không bắt người dùng xem lại ở mỗi lần mở máy; xem lại ở Cài đặt › Giới thiệu.
    const first = ctx.settingsWin;
    if (fr.show) first?.once("closed", () => { if (!ctx.settings.onboarded) { ctx.settings = { ...ctx.settings, onboarded: true }; saveSettings(ctx.settings); pushState(); } markFirstRunDone(); });
  } else if (process.env.AGENT_ISLAND_SETTINGS) openSettings(process.env.AGENT_ISLAND_SETTINGS.startsWith("#") ? process.env.AGENT_ISLAND_SETTINGS : "");
  markAgentsAutoReady();
  mark("boot-done");
  startPerfReport(); // chỉ chạy khi có AGENT_ISLAND_PERF_OUT (npm run perf)
}

if (gotLock) void app.whenReady().then(() => startupGate()).then(boot);
app.on("window-all-closed", () => { /* chạy nền với tray */ });
let assistantStop: (() => Promise<void>) | undefined;
app.on("before-quit", () => { void assistantStop?.().catch(() => {}); ctx.placement?.stop(); ctx.fullscreenWatch?.stop(); mods.doubleCtrl.stop(); stopFocus(); mods.ttsMod.stop(); chatStore.flush(); if (!ctx.settings.shelfKeep) shelf.clear(); shelf.stop(); stopWindowsShare(); launcherIndex.clear(); broker.releaseAll(); hub.perm?.rules.flush(); store.flush(); globalShortcut.unregisterAll(); mods.voiceMod.stop(); mods.pomodoroMod.suspend(); void mods.host.stopAll(); });
