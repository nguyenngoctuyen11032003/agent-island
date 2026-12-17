import { app, BrowserWindow, dialog } from "electron";
import { homedir } from "node:os";
import { PRIV_CHANNELS } from "../../core/m10-types";
import { hostOnly, type ConnRuntime } from "../../core/priv-connections";
import { exportConfig, type ConfigEnv, type FragmentLike } from "../../core/settings-export";
import type { FeatureContext } from "../ipc-registry";
import { getCalendarService } from "../modules/calendar";
import { CLAUDE_DIR, CODEX_DIR, DATA_DIR } from "../paths";
import { nodePrivFs } from "../priv/fs";
import { registerPrivChannels, type PrivDeps } from "../priv/ipc";
import { wipeData } from "../priv/wipe";
import { DEFAULTS } from "../settings";
import { FRAGMENTS } from "../settings-fragments";

/**
 * Feature "priv" (M10, Prompt 14.5: riêng tư). TIỀN TỐ IPC `priv:`, nhóm kênh PRIV_CHANNELS trong core/m10-types.ts.
 *   priv:connections() → NetConnectionView[] (core/priv-connections.ts, dựng từ cài đặt + tên máy chủ lịch)
 *   priv:dataInventory() → PrivDataItem[] · priv:wipePreview() → PrivDataItem[] (có thêm action: delete|keep|elsewhere)
 *   priv:exportData({dir?}) → PrivExportResult (không có dir: mở hộp thoại chọn thư mục) · priv:wipe({confirm:true}) → PrivWipeResult
 * Logic ở src/main/priv/** (không import electron, thử trong thư mục tạm). Chỉ chạy khi người dùng thao tác: không timer, không poll
 * (ngoại lệ duy nhất: sau khi xóa xong, một lần hẹn ~1,2 s để dọn tệp bị module đang chạy ghi lại rồi khởi động lại app).
 */
export const CHANNELS = PRIV_CHANNELS;

const ENV: ConfigEnv = { defaults: DEFAULTS as unknown as Record<string, unknown>, fragments: FRAGMENTS as unknown as readonly FragmentLike[] };
const AFTER_WIPE_MS = 1200;

export function register(f: FeatureContext): void {
  const env = { dataDir: DATA_DIR, home: homedir(), fs: nodePrivFs, claudeDir: CLAUDE_DIR, codexDir: CODEX_DIR };

  const runtime = (): ConnRuntime => {
    // Chỉ hỏi dịch vụ lịch khi module lịch đang bật (không dựng dịch vụ chỉ để vẽ trang Riêng tư).
    if (f.settings().modules?.calendar !== true) return {};
    const svc = getCalendarService();
    const st = svc.state();
    const icalHosts = (st.calendars ?? []).filter((c) => c.enabled).map((c) => hostOnly(c.masked)).filter(Boolean);
    const calendarAccounts = (st.accounts ?? svc.accounts()).map((a) => a.provider);
    return { icalHosts, calendarAccounts };
  };

  const deps: PrivDeps = {
    env,
    now: () => Date.now(),
    appVersion: () => app.getVersion(),
    settings: () => f.settings() as never,
    settingsExport: () => exportConfig(f.settings() as unknown as Record<string, unknown>, ENV),
    runtime,
    chooseDir: async () => {
      const win = BrowserWindow.getFocusedWindow() ?? undefined;
      const opts = { title: "Agent Island", properties: ["openDirectory" as const, "createDirectory" as const] };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    },
    log: (m) => f.log(m),
    afterWipe: () => {
      // Một lần, do người dùng bấm: dọn lại những gì module đang chạy kịp ghi lại, rồi khởi động lại. app.exit không chạy before-quit
      // (không có ai lưu lại cài đặt cũ đè lên).
      setTimeout(() => {
        void wipeData(env, { confirm: true }).finally(() => { app.relaunch(); app.exit(0); });
      }, AFTER_WIPE_MS);
    },
  };
  registerPrivChannels({ handle: (ch, fn) => f.handle(ch, fn) }, deps);
}
