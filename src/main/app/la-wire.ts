import { app, safeStorage } from "electron";
import { DEFAULT_LA_SETTINGS, type LaSettings } from "../../core/m9-types";
import { KNOWN_TABS } from "../../core/presets";
import { safeSend } from "../integrate";
import { attachLaProtocol, registerConnectors, setLaPaths, setLaSecretBox } from "../features/la";
import { createCiConnector } from "../la-int/ci";
import { createDownloadsConnector } from "../la-int/downloads";
import { createHaConnector } from "../la-int/ha/connector";
import { createJiraConnector } from "../la-int/jira";
import { createLinearConnector } from "../la-int/linear";
import { createObsConnector } from "../la-int/obs/connector";
import { fragmentOf } from "../settings-fragments";
import laFragment from "../settings-fragments/la";
import { DATA_DIR } from "../paths";
import { join } from "node:path";
import { ctx } from "./context";

/**
 * Nối Live Activity API (M9, Prompt 13) vào ứng dụng. Gọi MỘT lần trong boot(), TRƯỚC registerFeatures.
 * Cổng mặc định TẮT (la.enabled=false): không nghe cổng nào, không connector nào chạy, không timer.
 * Tab hợp lệ cho `island://open/<tab>` = tab dock/tính năng đã biết (KNOWN_TABS) + "settings" không có; chỉ MỞ màn hình, không thực thi gì.
 */
const cfg = (): LaSettings => ({ ...DEFAULT_LA_SETTINGS, ...(fragmentOf(ctx.settings, laFragment) as Partial<LaSettings>) });

export function wireLiveActivity(): { handleArgv(argv: readonly string[]): void } {
  setLaPaths({ pluginsFile: join(DATA_DIR, "la-plugins.json"), secretsFile: join(DATA_DIR, "la-secrets.json") });
  // Bí mật connector (mật khẩu OBS, token HA/Jira/Linear, bí mật webhook): chỉ lưu khi safeStorage khả dụng.
  setLaSecretBox({
    available: () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } },
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b as Buffer),
  });
  registerConnectors([
    createCiConnector(() => cfg().integrations.ci),
    createDownloadsConnector(() => cfg().integrations.downloads),
    createObsConnector(() => cfg().integrations.obs),
    createHaConnector(() => cfg().integrations.ha),
    createJiraConnector(() => cfg().integrations.jira),
    createLinearConnector(() => cfg().integrations.linear),
  ]);
  const open = (tab: string) => { safeSend(ctx.island, "open-tab", tab); };
  const proto = attachLaProtocol(app, {
    openTab: (tab) => { if (KNOWN_TABS.includes(tab)) open(tab); },
    showActivity: () => open("liveact"),
    // Chỉ MỞ tab hẹn giờ để người dùng tự bấm bắt đầu: đường island:// không bao giờ tự bắt đầu phiên hay làm gì có hại.
    startFocus: () => open("timer"),
    log: (m: string) => console.warn(`[la] ${m}`),
  }, app.isPackaged ? {} : { execPath: process.execPath, args: [process.argv[1] ?? ""] });
  return { handleArgv: (argv) => proto.handleArgv(argv) };
}
