import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, dialog, Notification, shell } from "electron";
import { langFromLocales } from "../../core/lang";
import { UPDATE_HEALTHY_AFTER_MS } from "../../core/m10-types";
import { detectPortable } from "../../core/update-portable";
import { resolveUpdateConfig } from "../../core/update-config";
import { UPDATE_DIALOG_TEXT } from "../../core/update-messages";
import type { BootDecision } from "../../core/update-rollback";
import { AUTOSTART_ARGS, canRegisterAutostart, autostartStatus, electronAutostart } from "../autostart";
import { installProcessHandlers, RotatingLog } from "../crash-recovery";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import updates from "../settings-fragments/updates";
import { bindUpdater, DEFAULT_FEED, emitStatus, getUpdater, parsePublicKey, UPDATE_BACKUP_PUBLIC_KEY, UPDATE_MIN_SCHEME, UPDATE_PUBLIC_KEY, UpdateService } from "../updater";
import { openExternalSafe } from "../security/install";
import { RollbackManager } from "../updater/rollback";
import { createFileSeenStore } from "../updater/state-store";

/**
 * Feature "release" (Agent G) — IPC update:*, platform:*. Không kênh nào nhận tham số (bỏ qua mọi tham số gửi kèm).
 *   update:status | update:check | update:reinstall | update:download | update:install | update:dismiss | update:open-release  → UpdateStatus
 *   (bản portable: download/install bị từ chối, open-release mở trang Release của bản mới; xem core/update-portable.ts)
 *   sự kiện update:status (mọi cửa sổ)
 *   platform:info → phiên bản, đóng gói hay dev, tự khởi động thật, thư mục log
 *   platform:open-logs → mở thư mục log
 * Đồng thời bật log cục bộ có xoay vòng + bắt lỗi main chưa bắt (crash-recovery.ts).
 */

export const LOG_DIR = join(DATA_DIR, "logs");
let log: RotatingLog | null = null;
export const releaseLog = () => (log ??= new RotatingLog(LOG_DIR));

/**
 * Nguồn + khóa cập nhật. Biến môi trường ghi đè (AGENT_ISLAND_UPDATE_FEED/PUBKEY) CHỈ có tác dụng khi chưa đóng gói;
 * bản đóng gói bỏ qua và ghi MỘT dòng log (chỉ tên biến, không giá trị). Bản đóng gói chỉ tải https từ miền cố định.
 */
function updateConfig() {
  return resolveUpdateConfig({
    packaged: app.isPackaged,
    env: { AGENT_ISLAND_UPDATE_FEED: process.env.AGENT_ISLAND_UPDATE_FEED, AGENT_ISLAND_UPDATE_PUBKEY: process.env.AGENT_ISLAND_UPDATE_PUBKEY },
    defaultFeed: DEFAULT_FEED,
    keys: { primary: UPDATE_PUBLIC_KEY, ...(UPDATE_BACKUP_PUBLIC_KEY ? { backup: UPDATE_BACKUP_PUBLIC_KEY } : {}) },
  });
}

// Ngôn ngữ đã resolve của app (cài đặt người dùng hoặc theo Windows); trước khi register() chạy thì theo locale Windows.
let viNow = (): boolean => langFromLocales([app.getLocale()]) === "vi";
const vi = () => viNow();
const pick = (t: { vi: string; en: string }) => (vi() ? t.vi : t.en);

function friendlyCrashNotice(logFile: string) {
  if (!Notification.isSupported()) return;
  new Notification({
    title: "Agent Island",
    body: vi() ? `Có lỗi xảy ra nhưng app vẫn chạy. Chi tiết (đã che thông tin nhạy cảm): ${logFile}` : `Something went wrong, but the app is still running. Details (secrets removed): ${logFile}`,
  }).show();
}

/** Trạng thái khóa chính: "invalid" = đã điền nhưng hỏng → check() báo bad-key. Khóa phụ hỏng cũng tính là invalid. */
function keyState(keys: { primary: string; backup?: string }) {
  if (keys.primary === "" && !keys.backup) return "not-configured" as const;
  const ok = parsePublicKey(keys.primary).ok && (!keys.backup || parsePublicKey(keys.backup).ok);
  return ok ? "configured" as const : "invalid" as const;
}

/** Sau khi app khởi động ở bản mới mà đã crash liên tiếp: HỎI người dùng (hộp thoại gốc, không phụ thuộc renderer) rồi mới quay về. */
async function offerRollback(d: Extract<BootDecision, { action: "offer-rollback" }>, mgr: RollbackManager, lg: RotatingLog) {
  await app.whenReady();
  const T = UPDATE_DIALOG_TEXT;
  const manual = d.source === "manual";
  const r = await dialog.showMessageBox({
    type: "warning",
    title: pick(T.rollbackTitle),
    message: pick(T.rollbackTitle),
    detail: pick(T.rollbackBody(d.crashes, d.to, d.from, d.source)),
    buttons: [pick(manual ? T.rollbackManual : T.rollbackYes), pick(T.rollbackNo)],
    defaultId: 0, cancelId: 1, noLink: true,
  });
  if (r.response !== 0) { mgr.declined(); lg.write("info", "người dùng giữ bản hiện tại sau đề xuất quay về"); return; }
  if (manual || !d.prev) { mgr.declined(); void shell.openExternal(DEFAULT_FEED.replace(/\/releases\/.*$/, "/releases")); return; }
  mgr.accepted();
  lg.write("info", `người dùng đồng ý quay về ${d.from}`);
  const st = await getUpdater()?.rollbackTo(d.prev);
  if (st?.state === "error") lg.write("error", `quay về thất bại: ${st.code} ${st.message}`);
}

export function register(ctx: FeatureContext): void {
  viNow = () => ctx.settings().language === "vi";
  const lg = releaseLog();
  installProcessHandlers(process, lg, friendlyCrashNotice);
  // Ghi lại mọi lần renderer/tiến trình con dừng bất thường (index.ts vẫn tự tải lại cửa sổ).
  app.on("web-contents-created", (_e, wc) => {
    wc.on("render-process-gone", (_ev, d) => lg.write("error", `renderer dừng (${wc.getType()}): ${d.reason} mã ${d.exitCode}`));
  });
  app.on("child-process-gone", (_e, d) => { if (d.reason !== "clean-exit") lg.write("warn", `tiến trình ${d.type} dừng: ${d.reason} mã ${d.exitCode}`); });
  lg.write("info", `khởi động ${app.getVersion()} (${app.isPackaged ? "đã đóng gói" : "dev"}, Electron ${process.versions.electron})`);

  const cfg = updateConfig();
  if (cfg.ignoredEnv.length) lg.write("warn", `bản đóng gói: bỏ qua biến môi trường ghi đè cập nhật (${cfg.ignoredEnv.join(", ")})`);
  const ks = keyState(cfg.keys);
  if (ks === "invalid") lg.write("error", "khóa công khai cập nhật cấu hình hỏng: mọi lần kiểm tra cập nhật sẽ bị từ chối (bad-key)");

  // Giữ bản cũ + rollback: chỉ ở bản đóng gói (dev khởi động lại liên tục, không có trình cài để quay về).
  const updatesDir = join(app.getPath("userData"), "updates");
  // Bản portable (tệp đánh dấu cạnh .exe, không có trình gỡ): không có bộ cài để quay về/cập nhật tại chỗ.
  const exeDir = dirname(process.execPath);
  const portable = detectPortable({ packaged: app.isPackaged, exeDir, hasFile: (n) => existsSync(join(exeDir, n)) });
  if (portable) lg.write("info", "chạy bản portable: cập nhật chỉ mở trang Release, không chạy bộ cài");
  const mgr = app.isPackaged && !portable ? new RollbackManager({ stateFile: join(DATA_DIR, "update-rollback.json"), downloadDir: updatesDir, log: (l, t) => lg.write(l, t) }) : null;
  if (mgr) {
    const decision = mgr.startup(app.getVersion());
    app.on("before-quit", () => mgr.markCleanExit());
    const healthy = setTimeout(() => mgr.markHealthy(), UPDATE_HEALTHY_AFTER_MS);
    healthy.unref();
    if (decision.action === "offer-rollback") void offerRollback(decision, mgr, lg).catch((e) => lg.write("error", `đề xuất quay về lỗi: ${(e as Error).message}`));
  }

  bindUpdater(() => new UpdateService({
    currentVersion: app.getVersion(),
    feedUrl: cfg.feedUrl,
    allowLoopbackHttp: cfg.allowLoopbackHttp,
    allowedHosts: cfg.allowedHosts,
    portable,
    openExternal: (u) => openExternalSafe(u, { schemes: ["https:"] }),
    downloadDir: updatesDir,
    publicKey: cfg.keys.primary,
    backupPublicKey: cfg.keys.backup,
    minScheme: UPDATE_MIN_SCHEME,
    seenStore: createFileSeenStore(join(DATA_DIR, "update-seen.json"), () => lg.write("warn", "tệp seq cập nhật hỏng: coi như chưa thấy gì")),
    ...(mgr ? { rollback: mgr } : {}),
    allowPrerelease: () => fragmentOf(ctx.settings(), updates).allowPrerelease,
    // Báo trước khi cài (hộp thoại gốc): app sắp đóng, trình cài mở; nói rõ có/không có bản trước để quay về.
    beforeInstall: async (i) => {
      const T = UPDATE_DIALOG_TEXT;
      const r = await dialog.showMessageBox({ type: "question", title: pick(T.installTitle), message: pick(T.installTitle), detail: pick(T.installBody(i.from, i.to, i.canRollback)), buttons: [pick(T.installYes), pick(T.installNo)], defaultId: 0, cancelId: 1, noLink: true });
      return r.response === 0;
    },
    // Trình cài có giao diện, tách khỏi app (app thoát ngay sau đó). Không shell, không tham số im lặng.
    launchInstaller: (file) => new Promise<void>((ok, fail) => {
      const p = spawn(file, [], { detached: true, stdio: "ignore", windowsHide: false });
      p.once("error", fail);
      p.once("spawn", () => { p.unref(); ok(); });
    }),
    quit: () => setTimeout(() => app.quit(), 300),
    onStatus: (s) => {
      emitStatus(s);
      ctx.broadcast("update:status", s);
      if (s.state === "error") lg.write("warn", `cập nhật: ${s.code} ${s.message}`);
      if (s.state === "installing") lg.write("info", `chạy trình cài ${s.version}`);
      if (s.state === "available" && s.warnings?.length) lg.write("warn", `cập nhật ${s.version}: ${s.warnings.join(", ")}`);
    },
  }), (c) => fragmentOf(c.settings(), updates).intervalHours);

  const svc = () => {
    const s = getUpdater();
    if (!s) throw new Error("Dịch vụ cập nhật chưa sẵn sàng");
    return s;
  };
  ctx.handle("update:status", () => svc().status());
  ctx.handle("update:check", () => svc().check());
  /** Người dùng tự chọn cài lại (cùng phiên bản/manifest đã thấy): vẫn bắt buộc chữ ký + hạn dùng. */
  ctx.handle("update:reinstall", () => svc().check({ reinstall: true }));
  ctx.handle("update:download", () => svc().download());
  ctx.handle("update:install", () => svc().install());
  ctx.handle("update:dismiss", () => svc().dismiss());
  ctx.handle("update:open-release", () => svc().openReleasePage());

  ctx.handle("platform:info", () => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    /** Chạy từ zip portable (không có bộ cài): Cài đặt › Cập nhật đổi nút Tải về thành "Mở trang tải". */
    portable,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    logDir: LOG_DIR,
    feedHost: safeHost(cfg.feedUrl),
    signedFeed: ks !== "not-configured",
    /** "not-configured" | "configured" | "invalid" (renderer chưa dùng; xem NOTES/update-signing.md). */
    updateKey: ks,
    /** Có khóa phụ để xoay khi nghi lộ khóa chính. */
    updateBackupKey: !!cfg.keys.backup,
    autostart: autostartStatus(canRegisterAutostart({ isPackaged: app.isPackaged, env: process.env, platform: process.platform }) ? electronAutostart(app, { args: [...AUTOSTART_ARGS] }) : { isEnabled: () => !!ctx.settings().autostart, setEnabled: () => {} }, !!ctx.settings().autostart),
  }));
  ctx.handle("platform:open-logs", async () => {
    const err = await shell.openPath(LOG_DIR);
    return { ok: !err, error: err || undefined };
  });
}

function safeHost(u: string): string {
  try { return new URL(u).host; } catch { return ""; }
}
