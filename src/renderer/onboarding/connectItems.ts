/**
 * Danh sách mục của thẻ "Kết nối nhanh": THUẦN (không React, không IPC), có test. Từ ảnh chụp môi trường thật của máy
 * (do onbApi.connectEnv đọc từ hệ thống) quyết định: mục nào hiện, mục nào ẩn kèm lý do ngắn, mục nào được "Bật tất cả đề xuất".
 * Nguyên tắc: không dựng nút giả; thứ không dùng được trên máy này thì ẩn và nói vì sao.
 */
import type { ConnectSnapshot } from "./onbApi";
import type { ConnectId, ConnectState } from "./model";
import { CONNECT_IDS } from "./model";

export type MicPermission = "granted" | "denied" | "prompt" | "unknown";

/** null = chưa đọc được (lỗi/hết hạn): coi là "chưa rõ", giữ mục hiện để người dùng tự thử thay vì ẩn nhầm. */
export interface ConnectEnv {
  windows: boolean;
  /** Chức năng Agent đang bật (hoặc người dùng vừa chọn "có dùng agent lập trình"). Tắt (cài mới) thì mục Claude/Codex không hiện. Bỏ trống = bật (tương thích). */
  agentsOn?: boolean;
  claude: { found: boolean | null; installed: boolean };
  codex: { found: boolean | null; installed: boolean; nodeMissing: boolean } | null;
  notif: { on: boolean };
  /** canRegister: bản đóng gói NSIS (dev/portable không đăng ký được). on: đang bật thật ở hệ thống. */
  autostart: { canRegister: boolean; on: boolean; blocked: boolean };
  mic: { devices: number | null; permission: MicPermission };
  calendar: { on: boolean; accounts: number | null };
  inbox: { available: boolean; on: boolean; sources: number | null };
}

export type HiddenReason = "notWindows" | "noClaude" | "noCodex" | "noNode" | "noAutostart" | "noMic" | "noInbox";

export interface ConnectItem {
  id: ConnectId;
  /** Đã bật/đã kết nối thật trên hệ thống. */
  done: boolean;
  /** Có nằm trong "Bật tất cả đề xuất" không (bật được một chạm, an toàn, hợp với đa số). */
  recommended: boolean;
  /** Người dùng bấm "Để sau". */
  later: boolean;
}
export interface HiddenItem { id: ConnectId; reason: HiddenReason }
export interface ConnectPlan { items: ConnectItem[]; hidden: HiddenItem[] }

/** Mục có đường vào cài đặt riêng (không bật được một chạm): chỉ mở trang Cài đặt tương ứng. */
export const LINK_ONLY: readonly ConnectId[] = ["calendar", "inbox"];

export function connectPlan(env: ConnectEnv, picked: Readonly<Record<ConnectId, ConnectState>>): ConnectPlan {
  const items: ConnectItem[] = [];
  const hidden: HiddenItem[] = [];
  const add = (id: ConnectId, done: boolean, recommended: boolean) => items.push({ id, done, recommended, later: !done && picked[id] === "skipped" });
  const hide = (id: ConnectId, reason: HiddenReason) => hidden.push({ id, reason });
  for (const id of CONNECT_IDS) {
    switch (id) {
      case "autostart":
        if (!env.windows) hide(id, "notWindows");
        else if (!env.autostart.canRegister) hide(id, "noAutostart");
        else add(id, env.autostart.on, !env.autostart.blocked); // bị tắt trong Windows › Ứng dụng khởi động: tôn trọng, không bật lại
        break;
      case "claude":
        if (env.agentsOn === false) break; // chưa dùng agent lập trình: không hiện (không cả dòng "không hiện trên máy này")
        // found === null (không đọc được) vẫn hiện; chỉ ẩn khi chắc chắn không có và chưa cài hook.
        if (env.claude.found === false && !env.claude.installed) hide(id, "noClaude");
        else add(id, env.claude.installed, true);
        break;
      case "codex":
        if (env.agentsOn === false) break;
        if (!env.codex) add(id, false, false); // không đọc được trạng thái: hiện để người dùng thử, không đưa vào "bật tất cả"
        else if (env.codex.found === false && !env.codex.installed) hide(id, "noCodex");
        else if (env.codex.nodeMissing && !env.codex.installed) hide(id, "noNode");
        else add(id, env.codex.installed, true);
        break;
      case "notif":
        if (!env.windows) hide(id, "notWindows");
        else add(id, env.notif.on, true);
        break;
      case "mic":
        if (env.mic.devices === 0) hide(id, "noMic");
        else add(id, env.mic.permission === "granted" && (env.mic.devices ?? 1) > 0, false);
        break;
      case "calendar": add(id, env.calendar.on && (env.calendar.accounts ?? 0) > 0, false); break;
      case "inbox":
        if (!env.inbox.available) hide(id, "noInbox");
        else add(id, env.inbox.on && (env.inbox.sources ?? 0) > 0, false);
        break;
    }
  }
  return { items, hidden };
}

/** Các mục mà "Bật tất cả đề xuất" sẽ bật: đề xuất, chưa xong, chưa bị "Để sau". Giữ thứ tự hiển thị. */
export function bulkTargets(plan: ConnectPlan): ConnectId[] {
  return plan.items.filter((i) => i.recommended && !i.done && !i.later).map((i) => i.id);
}

export const isLinkOnly = (id: ConnectId) => LINK_ONLY.includes(id);

/** Đếm cho tổng kết: bao nhiêu mục đã bật trên số mục dùng được. */
export function connectCounts(plan: ConnectPlan): { on: number; total: number } {
  return { on: plan.items.filter((i) => i.done).length, total: plan.items.length };
}

// ---------------------------------------------------------------- Dựng môi trường từ ảnh chụp hệ thống

/** Cờ lấy từ cài đặt đã nạp (không cần hỏi hệ thống). */
export interface EnvFlags { agentsOn?: boolean; claudeHookInstalled: boolean; notifOn: boolean; modules: Readonly<Record<string, boolean>>; micChecked?: boolean }

export function buildEnv(snap: ConnectSnapshot | null, f: EnvFlags): ConnectEnv {
  const e = snap?.env ?? null;
  // Claude Code: có lệnh `claude` HOẶC có thư mục ~/.claude. Cả hai nguồn đều không đọc được → chưa rõ (null), vẫn hiện thẻ.
  const found = snap?.claudeCli === true || e?.claudeDir === true ? true : snap?.claudeCli == null && e === null ? null : false;
  const calAccounts = snap?.calendarCount ?? null;
  return {
    windows: e?.windows ?? true,
    ...(f.agentsOn === undefined ? {} : { agentsOn: f.agentsOn }),
    claude: { found, installed: f.claudeHookInstalled },
    codex: snap?.codex ? { found: snap.codex.found, installed: snap.codex.installed, nodeMissing: snap.codex.nodeMissing } : null,
    notif: { on: f.notifOn },
    autostart: e?.autostart ?? { canRegister: false, on: false, blocked: false },
    mic: { devices: snap?.mic.devices ?? null, permission: f.micChecked ? "granted" : snap?.mic.permission ?? "unknown" },
    calendar: { on: f.modules.calendar === true, accounts: calAccounts },
    inbox: { available: f.modules.inbox !== undefined, on: f.modules.inbox !== false, sources: snap?.inboxSources ?? null },
  };
}
