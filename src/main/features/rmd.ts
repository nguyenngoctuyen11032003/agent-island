import { join } from "node:path";
import { Notification, powerMonitor } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { createSystemClock, Scheduler } from "../../core/scheduler";
import { DEFAULT_TASKS_SETTINGS, RMD_CHANNELS } from "../../core/m8-types";
import type { RmdFiredEvent } from "../../core/rmd-types";
import { fragmentOf } from "../settings-fragments";
import tasksFragment from "../settings-fragments/tasks";
import { createProcessLister } from "../remind/process-list";
import { createRmdHandlers } from "../remind/handlers";
import { createRemindService, type RemindNotification, type RemindService, type TimeScheduler } from "../remind/service";
import { createReminderStore } from "../remind/store";

/**
 * Feature "rmd" (M8, Prompt 12.2: lời nhắc theo giờ / theo ứng dụng). TIỀN TỐ IPC `rmd:`, nhóm kênh RMD_CHANNELS (core/m8-types.ts):
 *   list · add (câu tự nhiên HOẶC đối tượng) · cancel · snooze · parse (xem trước, không lưu).
 * Sự kiện main → mọi cửa sổ: `rmd:changed` (RmdListResult) · `rmd:fired` (RmdFiredEvent).
 * Cài đặt đọc từ settings.features.tasks (remindersEnabled, appReminders).
 *
 * MẶC ĐỊNH tự chạy được ngay: bộ lập lịch riêng (core/scheduler), dò tiến trình bằng `tasklist`, thông báo bằng toast Windows.
 * Người tích hợp có thể thay từng phần bằng `configureRmd({ scheduler, listProcessNames, notify, file })` GỌI TRƯỚC registerFeatures
 * (xem NOTES/tools-remind.md). Chỉ ĐỌC ctx qua FeatureContext như features/input.ts.
 */
export interface RmdIntegration {
  /** Cắm Scheduler dùng chung (core/scheduler.Scheduler). Không truyền: dùng một bộ riêng của feature. */
  scheduler?: TimeScheduler;
  /** Tên tiến trình đang chạy. Không truyền: `tasklist /FO CSV /NH`. */
  listProcessNames?: () => Promise<readonly string[]>;
  /** Hiển thị lời nhắc (island/âm báo). Không truyền, hoặc trả false (không hiện được): toast Windows. Sự kiện `rmd:fired` luôn được phát. */
  notify?: (n: RemindNotification) => boolean | void;
  /** Đường dẫn reminders.json. Mặc định ~/.agent-island/reminders.json. */
  file?: string;
}

let integration: RmdIntegration = {};
let service: RemindService | null = null;
let ownScheduler: Scheduler | null = null;

/** Cắm các phần phụ thuộc. Gọi trước khi feature được đăng ký. */
export function configureRmd(i: RmdIntegration): void { integration = { ...integration, ...i }; }
/** Áp lại cài đặt / bắn bù sau khi máy dậy hoặc đổi giờ hệ thống (feature tự gọi khi nhận sự kiện nguồn điện). Idempotent. */
export function refreshRmd(): void { try { ownScheduler?.onResume(); } catch { /* bỏ qua */ } service?.refresh(); }
/** Gỡ mọi bộ hẹn (thoát app). */
export function stopRmd(): void { service?.stop(); ownScheduler?.dispose(); ownScheduler = null; service = null; }

export function register(f: FeatureContext): void {
  if (service) stopRmd();
  const view = () => {
    const t = { ...DEFAULT_TASKS_SETTINGS, ...fragmentOf(f.settings(), tasksFragment) };
    return { reminders: t.remindersEnabled !== false, apps: t.appReminders !== false };
  };
  const lang = () => (f.settings().language === "en" ? "en" : "vi") as "vi" | "en";

  let scheduler = integration.scheduler;
  if (!scheduler) {
    ownScheduler = new Scheduler(createSystemClock(), { onError: (id, e) => f.log(`[rmd] tác vụ ${id} lỗi: ${e instanceof Error ? e.message : String(e)}`) });
    scheduler = ownScheduler;
  }

  const notify = (n: RemindNotification) => {
    const ev: RmdFiredEvent = { reminder: n.reminder, title: n.title, text: n.text, late: n.late, missedMs: n.missedMs };
    f.broadcast("rmd:fired", ev);
    if (integration.notify && integration.notify(n) !== false) return;
    try { if (Notification.isSupported()) new Notification({ title: n.title, body: n.text }).show(); } catch (e) { f.log(`[rmd] toast lỗi: ${e instanceof Error ? e.message : String(e)}`); }
  };

  const svc = createRemindService({
    store: createReminderStore({ file: integration.file ?? join(DATA_DIR, "reminders.json"), now: () => Date.now() }),
    scheduler,
    listProcessNames: integration.listProcessNames ?? createProcessLister(),
    notify,
    settings: view,
    now: () => Date.now(),
    lang,
    log: (m) => f.log(`[rmd] ${m}`),
    onChanged: () => f.broadcast("rmd:changed", svc.list()),
  });
  service = svc;
  const h = createRmdHandlers({ service: svc, now: () => Date.now() });

  const handlers: Record<(typeof RMD_CHANNELS)[number], (...args: unknown[]) => unknown> = {
    list: () => h.list(),
    add: (input, opts) => h.add(input, opts),
    cancel: (id) => h.cancel(id),
    snooze: (id, minutes) => h.snooze(id, minutes),
    parse: (text) => h.parse(text),
  };
  for (const name of RMD_CHANNELS) f.handle(`rmd:${name}`, (_e, ...args) => handlers[name](...args));

  svc.start();

  // Máy dậy / mở khóa: bắn bù nhắc quá hạn. (Bộ lập lịch cũng tự phát hiện, nhưng ở đây chắc chắn hơn.)
  try {
    const wake = () => refreshRmd();
    powerMonitor.on("resume", wake);
    powerMonitor.on("unlock-screen", wake);
  } catch (e) { f.log(`[rmd] không nghe được sự kiện nguồn điện: ${e instanceof Error ? e.message : String(e)}`); }

  f.onSettings((next, prev) => {
    const a = fragmentOf(next, tasksFragment), b = fragmentOf(prev, tasksFragment);
    if (a.remindersEnabled !== b.remindersEnabled || a.appReminders !== b.appReminders) svc.refresh();
    if (next.language !== prev.language) f.broadcast("rmd:changed", svc.list());
  });
}
