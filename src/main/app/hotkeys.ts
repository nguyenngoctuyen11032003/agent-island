import { globalShortcut } from "electron";
import { toggleLauncher } from "../launcher";
import { safeSend } from "../integrate";
import { applyFocusHotkey } from "../features/input";
import { applyNoteHotkey } from "../features/note";
import { profileApi } from "../modules/profile";
import { fragmentOf } from "../settings-fragments";
import profilesFragment from "../settings-fragments/profiles";
import lncFragment from "../settings-fragments/lnc";
import notesFragment from "../settings-fragments/notes";
import orbChatFragment from "../settings-fragments/orbchat";
import { ORB_CHAT_OFF_REASON } from "../../core/orb-chat";
import { createHotkeyRegistry, type HotkeySpec, type HotkeyStatus } from "../../core/hotkey-registry";
import agentsFragment from "../settings-fragments/agents";
import { cuService } from "../cu";
import { ctx, launcherIndex, modOn } from "./context";
import { jumpToNextNeeds } from "./session-focus";
import { rendererUrl, toggleOrbChat, toggleTab } from "./windows";

/** Bộ điều phối duy nhất của phím tắt toàn cục (core/hotkey-registry): đổi phím / bật tắt chức năng chỉ đăng ký lại phần thay đổi. */
export const hotkeyRegistry = createHotkeyRegistry({ gs: globalShortcut, now: () => Date.now(), log: (m) => console.warn(m) });

const OFF_ASSISTANT = "module-assistant";
const OFF_LAUNCHER = "feature-launcher";
const OFF_AGENTS = "module-agents";

/** Danh sách phím theo cài đặt hiện tại. "toggle": nhấn lần 1 mở, lần 2 đóng (xử lý ở renderer qua kênh toggle / toggle-tab). */
export function hotkeySpecs(): HotkeySpec[] {
  const s = ctx.settings;
  const asst = modOn("assistant");
  const lnc = fragmentOf(s, lncFragment).enabled;
  const oc = fragmentOf(s, orbChatFragment);
  return [
    { id: "hotkey", accelerator: s.hotkey, enabled: true, run: () => { safeSend(ctx.island, "toggle"); } },
    { id: "assistantHotkey", accelerator: s.assistantHotkey, enabled: asst, offReason: OFF_ASSISTANT, run: () => toggleTab("assistant") },
    { id: "liveHotkey", accelerator: s.liveHotkey, enabled: asst, offReason: OFF_ASSISTANT, run: () => toggleTab("live") },
    // Bấm phím để nói thêm giữa chừng không phải là "người dùng giành lại máy": việc đang chạy không bị tạm dừng.
    { id: "voiceHotkey", accelerator: s.voiceHotkey, enabled: asst, offReason: OFF_ASSISTANT, run: () => { cuService()?.absorbUserInput(); toggleTab("voice"); } },
    // Bóng trò chuyện: renderer quyết định mở (phiên MỚI) hay đóng, vì chỉ nó biết bóng đang mở hay chưa (core/orb-chat.ts decideOrbChat).
    { id: "orbChatHotkey", accelerator: oc.hotkey, enabled: asst && oc.enabled, offReason: asst ? ORB_CHAT_OFF_REASON : OFF_ASSISTANT, run: () => toggleOrbChat() },
    { id: "launcherHotkey", accelerator: s.launcherHotkey, enabled: lnc, offReason: OFF_LAUNCHER, run: () => { launcherIndex.resume(); void launcherIndex.refresh(); toggleLauncher(rendererUrl("launcher.html")); } },
    // G2: nhảy tới phiên agent Cần bạn kế tiếp (chặn → lỗi → hỏi-tiếp), mỗi lần bấm một phiên, quay vòng.
    { id: "nextNeedsHotkey", accelerator: modOn("agents") ? fragmentOf(s, agentsFragment).sessions.nextNeedsHotkey : "", enabled: modOn("agents"), offReason: OFF_AGENTS, run: () => { void jumpToNextNeeds(); } },
    { id: "profileHotkey", accelerator: modOn("profile") ? fragmentOf(s, profilesFragment).hotkey : "", enabled: modOn("profile"), run: () => { profileApi.cycle(); } },
  ];
}

/** Phím tắt không đăng ký được (đang bị ứng dụng khác chiếm hoặc không hợp lệ): ctx.hotkeyFailed, hiện cảnh báo ở Cài đặt. */
export function registerHotkeys() {
  hotkeyRegistry.sync(hotkeySpecs());
  ctx.hotkeyFailed = hotkeyRegistry.failedAccelerators();
  // Phím focus (M7) và ghi nhanh (M8) do dịch vụ riêng giữ: idempotent, chỉ đăng ký lại nếu bị gỡ.
  applyFocusHotkey();
  applyNoteHotkey();
}

/** Báo cáo thật cho Cài đặt: trạng thái từng phím đọc lại từ hệ điều hành (isRegistered), cộng phím của dịch vụ focus/ghi nhanh. */
export function hotkeyReport(): HotkeyStatus[] {
  const base = hotkeyRegistry.verify();
  applyFocusHotkey();
  applyNoteHotkey();
  const ui = ctx.settings.features?.ui as Record<string, unknown> | undefined;
  const extra = (id: string, acc: unknown, enabled = true): HotkeyStatus[] => {
    const a = typeof acc === "string" ? acc : "";
    if (!a) return [{ id, accelerator: "", state: "empty" }];
    if (!enabled) return [{ id, accelerator: a, state: "disabled" }];
    let live = false;
    try { live = globalShortcut.isRegistered(a); } catch { /* bỏ qua */ }
    return [{ id, accelerator: a, state: live ? "registered" : "conflict", ...(live ? {} : { reason: "taken" }) }];
  };
  const note = fragmentOf(ctx.settings, notesFragment);
  return [...base, ...extra("focusHotkey", ui?.focusHotkey), ...extra("quickNoteHotkey", note.quickHotkey, note.enabled && modOn("notes"))];
}

/** Nút "Thử": chạy đúng hàm xử lý đã đăng ký (mic thì chỉ kiểm tra đăng ký, không tự mở mic). */
export function testHotkey(id: string): { ok: boolean; ran: boolean; status: HotkeyStatus[] } {
  const status = hotkeyReport();
  const st = status.find((x) => x.id === id);
  if (!st || st.state !== "registered") return { ok: false, ran: false, status };
  if (id === "orbChatHotkey") { toggleOrbChat({ test: true }); return { ok: true, ran: true, status }; }
  if (id === "liveHotkey" || id === "voiceHotkey" || !hotkeyRegistry.status().some((x) => x.id === id)) return { ok: true, ran: false, status };
  return { ok: hotkeyRegistry.trigger(id), ran: true, status };
}
