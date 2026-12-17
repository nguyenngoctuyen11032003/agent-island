import { globalShortcut } from "electron";
import { toggleLauncher } from "../launcher";
import { safeSend } from "../integrate";
import { applyFocusHotkey } from "../features/input";
import { applyNoteHotkey } from "../features/note";
import { profileApi } from "../modules/profile";
import { fragmentOf } from "../settings-fragments";
import profilesFragment from "../settings-fragments/profiles";
import lncFragment from "../settings-fragments/lnc";
import { ctx, launcherIndex, modOn } from "./context";
import { openAssistant, openLive, openVoice, rendererUrl } from "./windows";

/** Phím tắt không đăng ký được (đang bị ứng dụng khác chiếm hoặc không hợp lệ): ctx.hotkeyFailed, hiện cảnh báo ở Cài đặt. */
export function registerHotkeys() {
  globalShortcut.unregisterAll();
  ctx.hotkeyFailed = [];
  const reg = (k: string, fn: () => void) => {
    if (!k) return;
    try { if (!globalShortcut.register(k, fn)) ctx.hotkeyFailed.push(k); } catch { ctx.hotkeyFailed.push(k); }
  };
  reg(ctx.settings.hotkey, () => safeSend(ctx.island, "toggle"));
  if (modOn("assistant")) reg(ctx.settings.liveHotkey, openLive);
  if (fragmentOf(ctx.settings, lncFragment).enabled) reg(ctx.settings.launcherHotkey, () => { launcherIndex.resume(); void launcherIndex.refresh(); toggleLauncher(rendererUrl("launcher.html")); });
  if (modOn("profile")) reg(fragmentOf(ctx.settings, profilesFragment).hotkey, () => { profileApi.cycle(); });
  if (modOn("assistant")) { reg(ctx.settings.assistantHotkey, openAssistant); reg(ctx.settings.voiceHotkey, openVoice); }
  // unregisterAll() ở đầu hàm cũng gỡ phím focus của M7: đăng ký lại ở cuối.
  applyFocusHotkey();
  applyNoteHotkey();
}
