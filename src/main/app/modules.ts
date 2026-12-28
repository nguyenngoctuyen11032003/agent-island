import { join } from "node:path";
import { app, BrowserWindow } from "electron";
import { openRunStore } from "../focus/run-store";
import { syncBox } from "../secure/boot";
import { createClipForegroundApp } from "../clip/foreground-app";
import { DATA_DIR } from "../paths";
import { ModuleHost } from "../modules/host";
import { featureModules } from "../modules";
import { createMedia } from "../modules/media";
import { createCalls } from "../modules/calls";
import { createSystem } from "../modules/system";
import { createPomodoro } from "../modules/pomodoro";
import { notes } from "../modules/notes";
import { createClipboard } from "../modules/clipboard";
import { createAssistant } from "../modules/assistant";
import { createSchedule } from "../modules/schedule";
import { createVoice } from "../modules/voice";
import { releaseLog } from "../features/release";
import { cleanTtsOut, createTts } from "../modules/tts";
import { createPowerModule, onWake } from "../power";
import { createDoubleCtrlWatch } from "../key-tap";
import { safeSend } from "../integrate";
import { memoryContext } from "../../core/memory";
import { broker, ctx, log, memoryStore, mods, store } from "./context";
import { pushState, views } from "./snapshot";

/** Dựng các module của main. Gọi một lần ở index.ts, sau app.setAppUserModelId/disableHardwareAcceleration/appendSwitch (như thứ tự cũ). */
export function initModules() {
  const host = (mods.host = new ModuleHost(() => ctx.settings, log));
  const mediaMod = (mods.mediaMod = createMedia(host, onWake));
  const callsMod = (mods.callsMod = createCalls(host));
  const systemMod = (mods.systemMod = createSystem(host, () => store.all().filter((s) => s.state !== "ended" && s.pid).map((s) => s.pid!)));
  const pomodoroMod = (mods.pomodoroMod = createPomodoro(openRunStore(join(DATA_DIR, "focus-run.json"), log)));
  const clipboardMod = (mods.clipboardMod = createClipboard(host, {
    // Mã hóa lịch sử clipboard khi người dùng bật "lưu đĩa": không có safeStorage thì không bao giờ ghi nội dung ra đĩa.
    secretBox: {
      available: () => syncBox.available(),
      encrypt: (s) => Buffer.from(syncBox.encrypt(s), "utf8"),
      decrypt: (b) => syncBox.decrypt(b),
    },
    foreground: createClipForegroundApp({ dir: DATA_DIR }),
  }));
  const assistantMod = (mods.assistantMod = createAssistant((ev) => safeSend(ctx.island, "assistant:event", ev), () => store.all(), () => ctx.settings, () => ({ sessions: views(), permissions: ctx.settings.approveFromIsland ? broker.list() : [] }), () => memoryContext(memoryStore.list())));
  const scheduleMod = (mods.scheduleMod = createSchedule((q) => assistantMod.ask(q)));
  /** Tiết kiệm pin: phần trăm pin lấy từ dữ liệu module Hệ thống (đã đọc sẵn), không chạy thêm PowerShell. */
  const powerMod = (mods.powerMod = createPowerModule(() => {
    const b = (host.dataOf("system") as { battery?: { pct?: unknown } } | undefined)?.battery;
    return typeof b?.pct === "number" ? b.pct : undefined;
  }));
  /** DLL Visual C++ đi kèm (scripts/fetch-vcrt.mjs): bản đóng gói ở resources/vcrt, chạy từ mã nguồn ở build/vcrt. */
  const vcrtDir = app.isPackaged === true ? join(process.resourcesPath, "vcrt") : join(__dirname, "../../../../build/vcrt");
  mods.voiceMod = createVoice((ev) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, "voice:event", ev); }, { log: (m) => releaseLog().write("warn", m), vcrtDir });
  /** Giọng đọc tiếng Việt offline (Piper). Sự kiện đi chung kênh voice:event, type "tts"; trạng thái sẵn sàng đi kèm snapshot. */
  mods.ttsMod = createTts((ev) => { for (const w of BrowserWindow.getAllWindows()) safeSend(w, "voice:event", ev); pushState(); }, { vcrtDir });
  cleanTtsOut();
  for (const m of [mediaMod, callsMod, systemMod, pomodoroMod, notes, clipboardMod, assistantMod, scheduleMod, powerMod]) host.register(m);
  // Module của các tính năng mới (stub null chưa được đăng ký).
  for (const m of featureModules()) host.register(m);
  // Ctrl hai lần (key-tap): bật/tắt theo cài đặt trong syncBackground().
  mods.doubleCtrl = createDoubleCtrlWatch({ onDouble: () => { safeSend(ctx.island, "toggle"); }, log });
}
