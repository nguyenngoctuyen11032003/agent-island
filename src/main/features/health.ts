import { app, BrowserWindow, dialog } from "electron";
import { freemem, homedir, platform, release, totalmem, userInfo } from "node:os";
import { join } from "node:path";
import type { DiagApp, DiagModule, DiagProcess, DiagRecovery, DiagSource } from "../../core/health-diag";
import { exportConfig, type ConfigEnv, type FragmentLike } from "../../core/settings-export";
import { readLogs } from "../health/logs";
import { registerHealthChannels } from "../health/ipc";
import type { FeatureContext } from "../ipc-registry";
import { getInbox } from "../modules/inbox";
import { DATA_DIR } from "../paths";
import { onRecovery, recentRecoveries, writeAtomic, type RecoveryEvent } from "../safe-fs";
import { DEFAULTS } from "../settings";
import { FRAGMENTS } from "../settings-fragments";

/**
 * Feature "health" (M11, Prompt 5.1 + 15.4): trang **Sức khỏe** + gói chẩn đoán ĐÃ CHE bí mật. Tiền tố IPC `health:`.
 *   health:snapshot({fps?}) → HealthSnapshot (RAM/CPU từng tiến trình, busyMsPerMin từng module, nguồn dữ liệu, sự cố khôi phục dữ liệu, cảnh báo)
 *   health:preview({includeLogs?, fps?}) → HealthPreview (số lượng đã che + đoạn đầu của gói) · health:export({includeLogs?, fps?}) → HealthExportResult
 *   Sự kiện: `health:recovered` (DiagRecovery) khi một kho dữ liệu vừa tự khôi phục từ bản sao lưu.
 * Logic ở src/main/health/ipc.ts (không import electron). Không timer ở main; không gửi gì ra mạng; người dùng tự chọn nơi lưu file.
 */
const ENV: ConfigEnv = { defaults: DEFAULTS as unknown as Record<string, unknown>, fragments: FRAGMENTS as unknown as readonly FragmentLike[] };

const mb = (kb: number | undefined) => (typeof kb === "number" ? kb / 1024 : 0);
const toDiag = (e: RecoveryEvent): DiagRecovery => ({ at: e.at, label: e.label, kind: e.kind, ...(e.from ? { from: e.from } : {}), problem: e.problem });

export function register(f: FeatureContext): void {
  const LOG_DIR = join(DATA_DIR, "logs");
  registerHealthChannels({ handle: (ch, fn) => f.handle(ch, fn) }, {
    now: () => Date.now(),
    app: (): DiagApp => ({
      version: app.getVersion(), electron: process.versions.electron ?? "", chrome: process.versions.chrome ?? "", node: process.versions.node ?? "",
      platform: platform(), osRelease: release(), arch: process.arch, locale: app.getLocale(), uptimeSec: process.uptime(),
      totalMemMB: totalmem() / 1048576, freeMemMB: freemem() / 1048576,
    }),
    processes: (): DiagProcess[] => app.getAppMetrics().map((m) => ({
      pid: m.pid, type: String(m.type), workingSetMB: mb(m.memory.workingSetSize), privateMB: mb(m.memory.privateBytes),
      cpuPercent: m.cpu.percentCPUUsage, idleWakeups: m.cpu.idleWakeupsPerSecond,
    })),
    modules: (): DiagModule[] => Object.entries(f.host.status()).map(([id, s]) => ({ id, status: String(s.status), ...(s.error ? { error: s.error } : {}), busyMsPerMin: s.busyMsPerMin, permissions: [...s.permissions] })),
    sources: (): DiagSource[] => (getInbox()?.health() ?? []).map((x) => ({
      id: x.sourceId, label: x.label, status: x.status, ...(x.reason ? { reason: x.reason } : {}), reliability: x.reliability,
      ...(x.lastEventAt !== undefined ? { lastEventAt: x.lastEventAt } : {}), ...(x.lastSuccessAt !== undefined ? { lastSuccessAt: x.lastSuccessAt } : {}), ...(x.message ? { message: x.message } : {}),
    })),
    config: () => exportConfig(f.settings() as unknown as Record<string, unknown>, ENV),
    logs: () => readLogs(LOG_DIR),
    recoveries: () => recentRecoveries().map(toDiag),
    homes: () => [homedir(), process.env.USERPROFILE ?? "", process.env.APPDATA ?? "", process.env.LOCALAPPDATA ?? ""].filter(Boolean),
    userName: () => { try { return userInfo().username; } catch { return ""; } },
    chooseSavePath: async (defaultName) => {
      const win = BrowserWindow.getFocusedWindow() ?? undefined;
      let dir: string; try { dir = app.getPath("downloads"); } catch { dir = homedir(); }
      const opts = { title: "Agent Island", defaultPath: join(dir, defaultName), filters: [{ name: "JSON", extensions: ["json"] }] };
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    writeFile: (p, data) => writeAtomic(p, data, { backup: false }),
    log: (m) => f.log(m),
  });
  // Kho dữ liệu vừa tự khôi phục (có thể xảy ra TRƯỚC khi feature đăng ký: onRecovery phát lại các sự cố cũ) → báo trang Sức khỏe.
  onRecovery((e) => f.broadcast("health:recovered", toDiag(e)));
}
