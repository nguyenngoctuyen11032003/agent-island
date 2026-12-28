import { Notification } from "electron";
import type { HookEnvelope } from "../../adapters/hooks";
import { agentsUndecided, shouldAutoEnableAgents } from "../../core/first-run";
import { safeSend } from "../integrate";
import { ctx, log } from "./context";
import { saveSettings } from "../settings";
import { applySettings } from "./settings-apply";
import { agentsGate, pushState } from "./snapshot";

/** Thông báo nhẹ sau khi tự bật (đã che sẵn: không chứa đường dẫn/nội dung phiên). */
export const autoEnableText = (vi: boolean) => (vi ? "Đã bật Agent vì phát hiện phiên Claude/Codex. Tắt lại ở Cài đặt › Tính năng." : "Agent turned on because a Claude/Codex session was detected. Turn it off in Settings › Features.");

/**
 * Cài mới ẩn chức năng Agent (core/first-run.ts). Khi phiên Claude/Codex THẬT đầu tiên gửi sự kiện và người dùng chưa quyết định,
 * bật module `agents` (agentsPref = "auto"), báo MỘT thông báo nhẹ rồi để applyEnvelope xử lý tiếp phong bì đó.
 * applySettings gán ctx.settings ngay (trước khi await), nên modOn("agents") đã đúng khi hàm này trả về.
 */
let ready = false;
/** Gọi khi boot xong: từ đó tự bật đi qua applySettings đầy đủ. Trước đó (spool đọc lúc khởi động) chỉ ghi cài đặt; hàng đợi khởi động sẽ đồng bộ module sau. */
export const markAgentsAutoReady = (): void => { ready = true; };

function enable(): void {
  log("[agents] phát hiện phiên agent thật: tự bật chức năng Agent");
  const next = { ...ctx.settings, modules: { ...ctx.settings.modules, agents: true }, agentsPref: "auto" as const };
  if (ready) void applySettings(next).catch((e) => log(`[agents] tự bật lỗi: ${(e as Error).message}`));
  else { ctx.settings = next; saveSettings(next); pushState(); }
  const text = autoEnableText(ctx.settings.language !== "en");
  safeSend(ctx.island, "toast", text);
  try { if (Notification.isSupported()) new Notification({ title: "Agent Island", body: text, silent: true }).show(); } catch { /* không có thông báo hệ thống thì thôi: island đã báo */ }
}

/**
 * Không cần hook: lượt quét thấy phiên thật trên máy (`found`, chỉ hỏi khi còn được phép tự bật) thì bật như trên. Chờ xong Hướng dẫn làm quen,
 * để không đổi công tắc ngay dưới tay người đang trả lời câu "có dùng agent không".
 */
export function autoEnableAgentsFromSessions(found: () => boolean): boolean {
  if (!ctx.settings.onboarded || !agentsUndecided(ctx.settings) || !found()) return false;
  enable();
  return true;
}

export function wireAgentsAutoEnable(): void {
  agentsGate.autoEnable = (env: HookEnvelope) => { if (shouldAutoEnableAgents(ctx.settings, env)) enable(); };
}
