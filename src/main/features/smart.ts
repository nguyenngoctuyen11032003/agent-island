import { powerMonitor } from "electron";
import { foregroundIntervalMs } from "../../core/poll-pace";
import { applyOverride } from "../../core/smart-settings";
import { SMART_CHANNELS, type SmartState } from "../../core/smart-types";
import { applySettings } from "../app/settings-apply";
import { ctx as appCtx } from "../app/context";
import { alive } from "../integrate";
import type { FeatureContext } from "../ipc-registry";
import { profileSnapshot } from "../modules/profile";
import { createForegroundWatch } from "../profiles/foreground";
import { sharedForegroundProbe } from "../profiles/foreground-shared";
import { isPowerSaving, onPowerSaving } from "../power";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import smartFragment from "../settings-fragments/smart";
import { createCaptureKeys } from "../smart/capture-keys";
import { listCaptureProcesses } from "../smart/process-list";
import { createSmartService, parseSmartInput, type SmartDeps } from "../smart/service";
import { captureGuardActive, onCaptureGuardChange } from "./controls";
import { controlView, onControlChange } from "../cu/control";
import { onOrbReport } from "./orb";

/**
 * Feature "smart" (ux-smart-core): Island thông minh. Kênh (hợp đồng với ux-smart-ui, giữ ổn định):
 *  - smart:state (sự kiện main → mọi cửa sổ): SmartState khi đổi.
 *  - smart:get → SmartState.
 *  - smart:expand → SmartState: người dùng bấm Orb, bung ngay (các quy tắc tự động nghỉ 10 s).
 *  - smart:set-override(app, mode) → SmartAppOverride[] | null: ghi đè theo ứng dụng; mode "auto" xóa; sai tham số → null.
 *  - smart:input({pinned?, assistant?, attention?}) → boolean: renderer báo ghim / trạng thái trợ lý / mức khẩn (main không biết các thứ này).
 *    `level` (mức âm mic) KHÔNG đi qua main: Orb tự đọc tại renderer.
 *  - smart:status → { state, sources, recent, keys }: cho trang Cài đặt (đang ẩn vì ai, ứng dụng gần đây để thêm vào bảng ghi đè).
 */
let lastSmart: SmartState | null = null;
const smartListeners = new Set<() => void>();
/** Island thông minh đang giữ cửa sổ ở chế độ nào (orb/ẩn) — main/index.ts dùng để quy tắc "tránh toàn màn hình" không ẩn mất Orb khi chơi game. */
export function smartHolds(): SmartState["mode"] { return lastSmart?.mode ?? "normal"; }
export function onSmartChange(fn: () => void): void { smartListeners.add(fn); }
let smartSvc: ReturnType<typeof createSmartService> | undefined;
let smartStarted = false;
/**
 * Báo Island thông minh: có ứng dụng toàn màn hình đang che island. Trợ lý đang chạy (Live) thì island chuyển sang Orb thay vì bị ẩn (ẩn ⇒ Chromium giảm tốc cửa sổ, Live im).
 * Trả true nếu dịch vụ thông minh đang chạy (sẽ tự đưa Orb ra); false = tắt (nơi gọi quyết định giữ island hiện hay ẩn).
 */
/** Có việc mức 4 đang được trọng tài cho hiện (từ snapshot). Đẩy vào lõi dưới dạng `attention` 4/0 để toàn màn hình thu về Orb thay vì ẩn hẳn. */
let urgentShown = false;
export const hasUrgentShown = (): boolean => urgentShown;
export function smartUrgent(on: boolean): void {
  if (on === urgentShown) return;
  urgentShown = on;
  if (smartSvc && smartStarted) smartSvc.input({ attention: on ? 4 : 0 });
}
export function smartFullscreen(on: boolean): boolean { if (!smartSvc || !smartStarted) return false; smartSvc.input({ fullscreen: on }); return true; }

export function register(ctx: FeatureContext): void {
  const settings = () => fragmentOf(ctx.settings(), smartFragment);
  const island = () => (appCtx.island && alive(appCtx.island) ? appCtx.island : null);
  let locked = false, suspended = false;
  let hiddenByUs = false;
  /** Island thông minh muốn ẩn; trợ lý đang điều khiển máy thì hoãn (bong bóng chat là nút dừng duy nhất). */
  let wantHidden = false;
  function applyIsland(): void {
    const w = island();
    if (!w) return;
    const held = controlView().phase !== "idle";
    if (wantHidden && !held) { hiddenByUs = true; w.hide(); }
    else if (hiddenByUs) { hiddenByUs = false; if (held || !appCtx.fullscreenWatch?.isFullscreen() || urgentShown) w.showInactive(); }
  }
  onControlChange(applyIsland);
  let svc: ReturnType<typeof createSmartService> | undefined;
  let started = false;
  let keysRunning = false;
  /** Tiến trình nghe phím (nếu đang chạy) cũng trả lời "công cụ quay nào đang chạy" rất rẻ; không có thì dùng tasklist (đắt hơn ~30 lần). */
  let keysHelper: ReturnType<typeof createCaptureKeys> | null = null;
  /** Island thông minh đang yêu cầu che khỏi ảnh chụp/quay (được cập nhật đồng bộ ngay trong lượt tính, trước khi phát sự kiện). */
  let smartProtect = false;

  // ---- Nguồn tiền cảnh: probe DÙNG CHUNG (không dựng tiến trình mới), nhịp theo cùng chính sách với hồ sơ ngữ cảnh.
  const paceMs = (): number | null => {
    let idleSec = 0;
    try { idleSec = powerMonitor.getSystemIdleTime(); } catch { /* coi như đang dùng */ }
    return foregroundIntervalMs({ saving: isPowerSaving(), locked, idleSec, suspended });
  };
  let watch: ReturnType<typeof createForegroundWatch> | undefined;
  const retune = () => watch?.setPace(paceMs());

  const deps: SmartDeps = {
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    settings,
    watchForeground(cb) {
      const w = createForegroundWatch({
        probe: sharedForegroundProbe(),
        onChange: (facts) => cb(facts ? { exe: facts.exe, ignored: facts.ignored } : null),
        log: (m) => ctx.log(m),
      });
      watch = w;
      w.start();
      retune();
      return () => { w.stop(); if (watch === w) watch = undefined; };
    },
    readProfile() {
      const snap = profileSnapshot();
      return { game: snap?.state.primary === "game", pendingAt: snap?.state.pending?.at ?? null };
    },
    listProcesses: () => (keysHelper ? keysHelper.listProcesses() : listCaptureProcesses()),
    startKeys(onKey) {
      const k = createCaptureKeys({ onKey, log: (m) => ctx.log(m) });
      k.start();
      keysRunning = true;
      keysHelper = k;
      return { stop: () => { k.stop(); keysRunning = false; if (keysHelper === k) keysHelper = null; } };
    },
    paused: () => locked || suspended,
    // Island hiện cho người dùng nhưng vắng trong ảnh; cài đặt "luôn ẩn khỏi ảnh chụp" (hideFromCapture) vẫn được giữ.
    applyProtection: (on) => { smartProtect = on; reassert(); },
    applyHidden(hidden) { wantHidden = hidden; applyIsland(); },
    emit: (s: SmartState) => { lastSmart = s; ctx.broadcast(SMART_CHANNELS.state, s); for (const fn of smartListeners) { try { fn(); } catch { /* người nghe lỗi không được làm hỏng kênh */ } } },
    log: (m) => ctx.log(m),
    // 5 s khi hỏi qua tiến trình nghe phím (~15 ms/lần); 10 s khi phải chạy tasklist (~450 ms/lần). Tiết kiệm pin: ×3.
    pollMs: () => (keysHelper ? 5_000 : 10_000) * (isPowerSaving() ? 3 : 1),
  };

  /** Bảo vệ chụp = (đang chụp/quay theo Island thông minh) HOẶC (người dùng chọn luôn ẩn khỏi ảnh chụp). */
  function reassert(): void {
    const w = island();
    if (!w) return;
    const on = smartProtect || captureGuardActive() || appCtx.settings.hideFromCapture === true || controlView().phase !== "idle"; // đang điều khiển máy thì luôn ẩn app khỏi ảnh chụp (phiên chỉ đang chờ đơn thì không)
    try { w.setContentProtection(on); } catch (e) { ctx.log(`setContentProtection lỗi: ${(e as Error).message}`); }
  }

  onCaptureGuardChange(reassert);
  onControlChange(reassert);
  svc = createSmartService(deps);
  smartSvc = svc;
  const sync = () => {
    if (settings().enabled) { if (!started) { started = true; smartStarted = true; svc!.start(); } else svc!.refresh(); }
    else if (started) { started = false; smartStarted = false; svc!.stop(); }
    reassert();
  };

  const on = (ev: string, fn: () => void) => { (powerMonitor as unknown as { on(e: string, f: () => void): void }).on(ev, fn); };
  on("lock-screen", () => { locked = true; retune(); });
  on("unlock-screen", () => { locked = false; retune(); });
  on("suspend", () => { suspended = true; retune(); });
  on("resume", () => { suspended = false; retune(); });
  onPowerSaving(retune);

  ctx.onSettings((next, prev) => {
    if (fragmentOf(next, smartFragment) !== fragmentOf(prev, smartFragment) || next.hideFromCapture !== prev.hideFromCapture) sync();
    else reassert(); // applySettings vừa đặt lại setContentProtection theo hideFromCapture: đặt lại theo trạng thái thật
  });
  setTimeout(sync, 0);

  ctx.handle(SMART_CHANNELS.get, () => svc!.state());
  ctx.handle(SMART_CHANNELS.expand, () => { svc!.expand(); return svc!.state(); });
  ctx.handle(SMART_CHANNELS.setOverride, (_e, app: unknown, mode: unknown) => {
    const cur = ctx.settings();
    const next = applyOverride(settings().overrides, app, mode);
    if (!next) return null;
    const features = mergeFeatures(cur.features, { smart: { overrides: next } });
    void applySettings({ ...cur, features });
    return next;
  });
  // Orb (renderer) là nguồn duy nhất cho: đang ghim, trạng thái trợ lý nghe/nói/nghĩ. Chuyển thẳng vào lõi để quy tắc "bỏ ghim lúc đang nói chuyện → orb, vẫn nghe/nói" có dữ liệu thật.
  onOrbReport((r) => { svc?.input({ pinned: r.pinned, assistant: r.assistant, assistantLive: r.assistantLive }); });
  ctx.handle("smart:input", (_e, v: unknown) => {
    const i = parseSmartInput(v);
    if (!i) return false;
    svc!.input(i);
    return true;
  });
  ctx.handle("smart:status", () => ({ state: svc!.state(), sources: svc!.sources().map((s) => ({ id: s.id, label: s.label, how: s.how })), recent: svc!.recentApps(), keys: keysRunning }));
}
