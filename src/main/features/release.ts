import { spawn } from "node:child_process";
import { join } from "node:path";
import { app, Notification, shell } from "electron";
import { checkUrl } from "../../core/update-verify";
import { autostartStatus, electronAutostart } from "../autostart";
import { installProcessHandlers, RotatingLog } from "../crash-recovery";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import updates from "../settings-fragments/updates";
import { bindUpdater, DEFAULT_FEED, emitStatus, getUpdater, parsePublicKey, UPDATE_PUBLIC_KEY, UpdateService } from "../updater";

/**
 * Feature "release" (Agent G) — IPC update:*, platform:*. Không kênh nào nhận tham số (bỏ qua mọi tham số gửi kèm).
 *   update:status | update:check | update:download | update:install | update:dismiss  → UpdateStatus
 *   sự kiện update:status (mọi cửa sổ)
 *   platform:info → phiên bản, đóng gói hay dev, tự khởi động thật, thư mục log
 *   platform:open-logs → mở thư mục log
 * Đồng thời bật log cục bộ có xoay vòng + bắt lỗi main chưa bắt (crash-recovery.ts).
 */

export const LOG_DIR = join(DATA_DIR, "logs");
let log: RotatingLog | null = null;
export const releaseLog = () => (log ??= new RotatingLog(LOG_DIR));

/** Feed thử nghiệm (chỉ để kiểm thử, ví dụ http://127.0.0.1:47706/latest.json). */
function feedConfig() {
  const env = process.env.AGENT_ISLAND_UPDATE_FEED?.trim();
  if (env) return { url: env, allowLoopbackHttp: checkUrl(env, { allowLoopbackHttp: true }) && !checkUrl(env) };
  return { url: DEFAULT_FEED, allowLoopbackHttp: false };
}

function friendlyCrashNotice(logFile: string) {
  if (!Notification.isSupported()) return;
  const vi = !app.getLocale().toLowerCase().startsWith("en");
  new Notification({
    title: "Agent Island",
    body: vi ? `Có lỗi xảy ra nhưng app vẫn chạy. Chi tiết (đã che thông tin nhạy cảm): ${logFile}` : `Something went wrong, but the app is still running. Details (secrets removed): ${logFile}`,
  }).show();
}

/** Khóa công khai đang dùng (biến môi trường chỉ để thử, xem README) và trạng thái của nó: "invalid" = đã điền nhưng hỏng → check() báo bad-key. */
function updateKey() {
  const key = process.env.AGENT_ISLAND_UPDATE_PUBKEY?.trim() || UPDATE_PUBLIC_KEY;
  return { key, state: key === "" ? "not-configured" as const : parsePublicKey(key).ok ? "configured" as const : "invalid" as const };
}

export function register(ctx: FeatureContext): void {
  const lg = releaseLog();
  installProcessHandlers(process, lg, friendlyCrashNotice);
  // Ghi lại mọi lần renderer/tiến trình con dừng bất thường (index.ts vẫn tự tải lại cửa sổ).
  app.on("web-contents-created", (_e, wc) => {
    wc.on("render-process-gone", (_ev, d) => lg.write("error", `renderer dừng (${wc.getType()}): ${d.reason} mã ${d.exitCode}`));
  });
  app.on("child-process-gone", (_e, d) => { if (d.reason !== "clean-exit") lg.write("warn", `tiến trình ${d.type} dừng: ${d.reason} mã ${d.exitCode}`); });
  lg.write("info", `khởi động ${app.getVersion()} (${app.isPackaged ? "đã đóng gói" : "dev"}, Electron ${process.versions.electron})`);

  const feed = feedConfig();
  const uk = updateKey();
  if (uk.state === "invalid") lg.write("error", "khóa công khai cập nhật cấu hình hỏng: mọi lần kiểm tra cập nhật sẽ bị từ chối (bad-key)");
  bindUpdater(() => new UpdateService({
    currentVersion: app.getVersion(),
    feedUrl: feed.url,
    allowLoopbackHttp: feed.allowLoopbackHttp,
    downloadDir: join(app.getPath("userData"), "updates"),
    publicKey: uk.key,
    allowPrerelease: () => fragmentOf(ctx.settings(), updates).allowPrerelease,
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
    },
  }), (c) => fragmentOf(c.settings(), updates).intervalHours);

  const svc = () => {
    const s = getUpdater();
    if (!s) throw new Error("Dịch vụ cập nhật chưa sẵn sàng");
    return s;
  };
  ctx.handle("update:status", () => svc().status());
  ctx.handle("update:check", () => svc().check());
  ctx.handle("update:download", () => svc().download());
  ctx.handle("update:install", () => svc().install());
  ctx.handle("update:dismiss", () => svc().dismiss());

  ctx.handle("platform:info", () => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    logDir: LOG_DIR,
    feedHost: safeHost(feed.url),
    signedFeed: uk.state !== "not-configured",
    /** "not-configured" | "configured" | "invalid" (renderer chưa dùng; xem NOTES/update-signing.md). */
    updateKey: uk.state,
    autostart: autostartStatus(electronAutostart(app), !!ctx.settings().autostart),
  }));
  ctx.handle("platform:open-logs", async () => {
    const err = await shell.openPath(LOG_DIR);
    return { ok: !err, error: err || undefined };
  });
}

function safeHost(u: string): string {
  try { return new URL(u).host; } catch { return ""; }
}
