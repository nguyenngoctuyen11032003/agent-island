import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { connect } from "node:net";
import { globalShortcut, screen, shell } from "electron";
import { evaluate, type DisplayFacts, type FullscreenFacts, type HooksFacts, type HotkeysFacts, type NotificationsFacts } from "../../core/trouble-eval";
import { findNode } from "../../cli/node-detect";
import { buildDisplayFacts, buildHotkeyFacts, hookAgentFacts, hotkeyList, sampleOnce } from "../../core/trouble-facts";
import { isMainFix, isTroubleId, TROUBLE_CHANNELS, TROUBLE_IDS, type CheckResult, type MainFix, type TroubleId } from "../../core/trouble-model";
import { isFocusing } from "../../core/focus-block";
import { hub } from "../app/agents-hub";
import { ctx as app, modOn, store } from "../app/context";
import { getFocusState } from "../focus/suppress";
import { alive } from "../integrate";
import { getInbox } from "../modules/inbox";
import { notifAccess, notifList, pushNotification } from "../modules/notifications";
import { boundPlacement, listDisplays, configFromSettings, realScreen } from "../placement";
import { parseForeground, type ForegroundSample } from "../profiles/foreground";
import { sharedForegroundProbe } from "../profiles/foreground-shared";
import { SPOOL_FILE } from "../paths";
import { fragmentOf } from "../settings-fragments";
import notificationsFragment from "../settings-fragments/notifications";
import peeksFragment from "../settings-fragments/peeks";
import type { FeatureContext } from "../ipc-registry";
import { smartHolds } from "./smart";

/**
 * Feature "trouble" (Gói 12, g12-docs): trang Cài đặt › Nâng cao › Khắc phục sự cố. Mỗi mục có MỘT lần "Kiểm tra tự động" chạy thật trên máy này.
 * Kênh (TROUBLE_CHANNELS trong core/trouble-model.ts):
 *   trouble:list → danh sách mục (TROUBLE_IDS) · trouble:run(id) → CheckResult (sự kiện thật → core/trouble-eval.ts)
 *   trouble:fix(action) → { ok } : chỉ các hành động trong MAIN_FIXES (mở trang Cài đặt Windows bằng URI cố định, đặt lại vị trí island).
 * Không timer nền, không ghi cài đặt, không gửi gì ra mạng. Duy nhất có tác dụng phụ nhìn thấy được: kiểm "Thông báo" gửi MỘT thông báo thử lên island.
 */

const WIN_URIS: Readonly<Record<"open-win-notifications" | "open-win-privacy-notifications" | "open-win-display", string>> = {
  "open-win-notifications": "ms-settings:notifications",
  "open-win-privacy-notifications": "ms-settings:privacy-notifications",
  "open-win-display": "ms-settings:display",
};

const island = () => (app.island && alive(app.island) ? app.island : null);

/** Một mẫu từ probe tiền cảnh dùng chung (cùng tiến trình với "tránh toàn màn hình"/hồ sơ; không dựng thêm nếu đã có). null = không đọc được. */
function foregroundSample(timeoutMs = 4000): Promise<ForegroundSample | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  const probe = sharedForegroundProbe();
  return sampleOnce<ForegroundSample>({
    start: (onLine, onExit) => probe.start({ intervalMs: 500 }, onLine, onExit),
    parse: (l) => parseForeground(l),
    after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
    timeoutMs,
  });
}

/** Cửa sổ phía trước thuộc chính app này (so đường dẫn tệp chạy; nếu không đọc được đường dẫn thì so tên tiến trình). */
function isOwnProcess(path: string, exe: string): boolean {
  const own = process.execPath.toLowerCase();
  if (path) return path.toLowerCase() === own;
  return !!exe && own.endsWith(`\\${exe.toLowerCase()}.exe`);
}

function nodeWorks(): Promise<boolean> {
  return new Promise((done) => {
    // PATH của app có thể cũ: thử thêm PATH trong registry trước khi kết luận là không có.
    const end = (ok: boolean) => done(ok || findNode() !== null);
    try {
      execFile("node", ["--version"], { timeout: 5000, windowsHide: true }, (err, out) => end(!err && /^v\d+/.test(String(out).trim())));
    } catch { end(false); }
  });
}

/** Máy chủ nhận hook có đang nghe ở cổng đã cấu hình? Chỉ mở kết nối TCP tới 127.0.0.1 rồi đóng, không gửi gì. */
function portListening(port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((done) => {
    let fin = false;
    const s = connect({ host: "127.0.0.1", port });
    const end = (v: boolean) => { if (fin) return; fin = true; clearTimeout(t); s.destroy(); done(v); };
    const t = setTimeout(() => end(false), timeoutMs);
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
}

const spoolBytes = (): number => { try { return statSync(SPOOL_FILE).size; } catch { return 0; } };

async function notificationsFacts(f: FeatureContext): Promise<NotificationsFacts> {
  const s = f.settings();
  const nf = fragmentOf(s, notificationsFragment);
  const moduleOn = modOn("notifications");
  const st = f.host.status().notifications;
  const acc = notifAccess();
  let test: NotificationsFacts["test"] = null;
  if (moduleOn) {
    const en = s.language === "en";
    const n = pushNotification({ title: en ? "Troubleshooting test" : "Kiểm tra sự cố", body: en ? "If you can see this, notifications reach the island." : "Nếu bạn thấy dòng này, thông báo đã tới island.", tone: "info" });
    test = n ? { pushed: true, listed: notifList().some((x) => x.id === n.id) } : { pushed: false, listed: false };
  }
  const sample = await foregroundSample();
  const inbox = getInbox()?.health() ?? [];
  return {
    moduleOn,
    ...(st?.status === "error" && st.error ? { moduleError: st.error.slice(0, 160) } : {}),
    mirrorOn: nf.mirrorWindows,
    access: acc.status,
    dndManual: Date.now() < s.dndUntil,
    dndHost: f.host.dndRequested(),
    focusSession: isFocusing(getFocusState()),
    qns: sample?.qns ?? 0,
    test,
    sourceProblems: inbox.filter((x) => x.status === "failing" || x.status === "needs-auth" || x.status === "degraded").map((x) => ({ label: x.label, status: x.status })),
    privacyMode: !!s.privacyMode,
  };
}

async function hooksFacts(f: FeatureContext): Promise<HooksFacts> {
  const s = f.settings();
  const st = f.host.status().agents;
  const sessions = store.all();
  const last = sessions.reduce((m, x) => Math.max(m, x.lastEventAt || 0), 0);
  const [statuses, nodeOk, serverOk] = await Promise.all([
    hub.adapters ? hub.adapters.status().catch(() => []) : Promise.resolve([]),
    nodeWorks(),
    portListening(s.port),
  ]);
  return {
    agentsOn: modOn("agents"),
    ...(st?.status === "error" && st.error ? { moduleError: st.error.slice(0, 160) } : {}),
    agents: hookAgentFacts(statuses),
    nodeOk, serverOk, port: s.port,
    psFallback: process.platform === "win32",
    spoolBytes: spoolBytes(),
    ...(last > 0 ? { lastEventAt: last } : {}),
    now: Date.now(),
    liveSessions: sessions.filter((x) => x.state !== "ended").length,
  };
}

function displayFacts(f: FeatureContext): DisplayFacts {
  const w = island();
  const sc = realScreen();
  const raw = listDisplays(sc);
  const placed = boundPlacement()?.last();
  return buildDisplayFacts({
    island: { alive: !!w, visible: !!w?.isVisible(), ...(w ? { bounds: w.getBounds() } : {}) },
    displays: raw,
    choice: configFromSettings(f.settings()).choice,
    placed: placed ? { displayId: placed.displayId, fellBack: placed.fellBack } : null,
  });
}

function hotkeysFacts(f: FeatureContext): HotkeysFacts {
  const s = f.settings();
  const items = hotkeyList(s as unknown as Record<string, unknown>, modOn, process.platform);
  return buildHotkeyFacts(items, app.hotkeyFailed, (acc) => { try { return globalShortcut.isRegistered(acc); } catch { return null; } }, !!s.doubleCtrl);
}

async function fullscreenFacts(f: FeatureContext): Promise<FullscreenFacts> {
  const peeks = fragmentOf(f.settings(), peeksFragment);
  const sample = await foregroundSample();
  const fg = sample?.facts ?? null;
  return {
    avoid: peeks.avoidFullscreen,
    yielding: !!app.fullscreenWatch?.isFullscreen(),
    fg: fg ? { exe: fg.exe, covers: fg.covers, zoomed: fg.zoomed, ignored: fg.ignored } : null,
    qns: sample?.qns ?? 0,
    exceptions: peeks.fullscreenExceptions,
    includeMedia: peeks.fullscreenIncludeMedia,
    smartMode: smartHolds(),
    probeOk: process.platform !== "win32" ? true : sample !== null,
    selfFg: !!fg && isOwnProcess(fg.path, fg.exe),
  };
}

export async function runCheck(f: FeatureContext, id: TroubleId, now: () => number = Date.now): Promise<CheckResult> {
  const t0 = now();
  const done = (r: Omit<CheckResult, "ms">): CheckResult => ({ ...r, ms: Math.max(0, now() - t0) });
  switch (id) {
    case "notifications": return done(evaluate(id, await notificationsFacts(f), now(), 0));
    case "hooks": return done(evaluate(id, await hooksFacts(f), now(), 0));
    case "display": return done(evaluate(id, displayFacts(f), now(), 0));
    case "hotkeys": return done(evaluate(id, hotkeysFacts(f), now(), 0));
    case "fullscreen": return done(evaluate(id, await fullscreenFacts(f), now(), 0));
  }
}

async function fix(action: MainFix): Promise<{ ok: boolean }> {
  if (action === "replace-island") {
    const c = boundPlacement();
    if (!c || !island()) return { ok: false };
    try { return { ok: c.refresh() !== null }; } catch { return { ok: false }; }
  }
  if (process.platform !== "win32") return { ok: false };
  try { await shell.openExternal(WIN_URIS[action]); return { ok: true }; } catch { return { ok: false }; }
}

export function register(f: FeatureContext): void {
  f.handle(TROUBLE_CHANNELS.list, () => [...TROUBLE_IDS]);
  f.handle(TROUBLE_CHANNELS.run, async (_e, id: unknown) => {
    if (!isTroubleId(id)) return null;
    try { return await runCheck(f, id); }
    catch (e) { f.log(`[trouble] ${id}: ${(e as Error).message}`); return null; }
  });
  f.handle(TROUBLE_CHANNELS.fix, (_e, action: unknown) => {
    return isMainFix(action) ? fix(action) : { ok: false };
  });
}
