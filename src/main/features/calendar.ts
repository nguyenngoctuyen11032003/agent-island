import type { FeatureContext } from "../ipc-registry";
import type { EventOverride, SnoozeChoice } from "../../core/calendar-types";
import { bindCalendar, bindCalendarSignals, CAL_ID_RE, COLOR_RE, getCalendarService, type CalSettings } from "../modules/calendar";
import { profileQuietForCalendar } from "../modules/profile";
import tasksFragment from "../settings-fragments/tasks";
import { taskService } from "./task";
import calendarFragment from "../settings-fragments/calendar";
import { fragmentOf } from "../settings-fragments";

/**
 * IPC "calendar:*" (Agent D). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi dịch vụ ở modules/calendar.ts.
 * Renderer không bao giờ nhận link iCal bản rõ; `join` nhận khóa sự kiện, không nhận URL.
 */
const KEY_MAX = 700;
/** `accountId` giả của việc trong dịch vụ Việc cần làm (không phải tài khoản lịch). */
const LOCAL_TASKS = "local";
const isKey = (k: unknown): k is string => typeof k === "string" && k.length > 0 && k.length <= KEY_MAX && k.split("|").length >= 3;
const isId = (x: unknown): x is string => typeof x === "string" && CAL_ID_RE.test(x);

export function register(ctx: FeatureContext): void {
  const settings = (): CalSettings => {
    const s = ctx.settings();
    const f = fragmentOf(s, calendarFragment);
    return { ...f, privacy: !!s.privacyMode || ctx.host.privacyRequested(), language: s.language === "en" ? "en" : "vi" };
  };
  bindCalendar({ settings, onChange: (st) => ctx.broadcast("calendar:changed", st), log: ctx.log });
  const svc = () => getCalendarService();
  // Tín hiệu hệ thống cho lõi nhắc/đang họp: hồ sơ yên lặng (DND của người dùng, Pomodoro…; không tính DND do chính lịch giữ) và mic/camera đang dùng.
  bindCalendarSignals({
    quiet: () => Date.now() < ctx.settings().dndUntil || ctx.host.dndOwners().some((o) => o !== "calendar") || profileQuietForCalendar(),
    callActive: () => ctx.host.allActivities().some((a) => a.moduleId === "calls" && a.key === "incall"),
    // Việc trên máy đến hạn; việc Google/To Do đã do tài khoản lịch đưa vào nên bỏ qua, không thì hiện hai lần (Cài đặt › Việc cần làm › "Hiện trong tab Hôm nay"). buildTimeline tự lọc theo ngày.
    localTasks: () => {
      const cfg = fragmentOf(ctx.settings(), tasksFragment);
      if (!cfg.enabled || !cfg.showInToday) return [];
      return (taskService()?.list() ?? []).flatMap((t) => (t.done || t.due === undefined || t.source !== "local" ? [] : [{ id: t.id, accountId: LOCAL_TASKS, list: "", title: t.title, due: t.due, done: false, updatedAt: t.updatedAt }]));
    },
  });

  ctx.handle("calendar:state", () => svc().state());
  ctx.handle("calendar:add", (_e, input) => {
    const r = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    if (typeof r.url !== "string" || r.url.length > 4096) return { ok: false, error: "invalid" };
    return svc().add({
      url: r.url,
      name: typeof r.name === "string" ? r.name.slice(0, 60) : undefined,
      color: typeof r.color === "string" && COLOR_RE.test(r.color) ? r.color : undefined,
    });
  });
  ctx.handle("calendar:update", (_e, id, patch) => {
    if (!isId(id) || !patch || typeof patch !== "object") return false;
    const p = patch as Record<string, unknown>;
    return svc().update(id, {
      name: typeof p.name === "string" ? p.name.slice(0, 60) : undefined,
      color: typeof p.color === "string" && COLOR_RE.test(p.color) ? p.color : undefined,
      enabled: typeof p.enabled === "boolean" ? p.enabled : undefined,
    });
  });
  ctx.handle("calendar:remove", (_e, id) => (isId(id) ? svc().remove(id) : false));
  ctx.handle("calendar:refresh", async (_e, id) => {
    if (id !== undefined && !isId(id)) return false;
    await svc().refresh(id);
    return true;
  });
  ctx.handle("calendar:join", (_e, key) => (isKey(key) ? svc().join(key) : false));
  ctx.handle("calendar:dismiss", (_e, key) => (isKey(key) ? svc().dismiss(key) : false));
  ctx.handle("calendar:upcoming", (_e, hours) => svc().upcoming(typeof hours === "number" && Number.isFinite(hours) ? hours : 24));

  // ---- M3 ----
  const ACCT_ID = /^[a-f0-9]{16}$/;
  const CAL_REF = /^[A-Za-z0-9:_.-]{1,80}$/;
  const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
  ctx.handle("calendar:snooze", (_e, key, choice) => (isKey(key) && (choice === 1 || choice === 5 || choice === 10 || choice === "free") ? svc().snooze(key, choice as SnoozeChoice) : false));
  ctx.handle("calendar:notMeeting", (_e, key) => (isKey(key) ? svc().notMeeting(key) : false));
  ctx.handle("calendar:missed", () => svc().missed());
  ctx.handle("calendar:dismissMissed", (_e, key) => (isKey(key) ? svc().dismissMissed(key) : false));
  ctx.handle("calendar:today", () => svc().today());
  ctx.handle("calendar:conflicts", () => svc().conflicts());
  ctx.handle("calendar:prepare", (_e, key) => (isKey(key) ? svc().prepare(key) : null));
  ctx.handle("calendar:override", (_e, ref, ov) => {
    const r = str(ref, 520);
    if (!r || r.split("|").length < 2) return false;
    if (ov === null) return svc().override(r, null);
    const o = rec(ov);
    const clean: EventOverride = {};
    if (Array.isArray(o.offsets)) clean.offsets = o.offsets.filter((x): x is number => typeof x === "number");
    if (typeof o.travelMin === "number") clean.travelMin = o.travelMin;
    if (typeof o.starred === "boolean") clean.starred = o.starred;
    return svc().override(r, clean);
  });
  ctx.handle("calendar:accounts", () => svc().accounts());
  ctx.handle("calendar:connect", async (_e, provider, opts) => {
    if (provider !== "google" && provider !== "graph" && provider !== "caldav") return { ok: false, error: "bad-input" };
    const o = rec(opts);
    // UI gửi { serverUrl, username, password }; hợp đồng cũ { caldav: {server…} }: nhận cả hai. Client ID/secret lấy từ cài đặt (UI lưu trước khi gọi).
    const c = Object.keys(rec(o.caldav)).length ? rec(o.caldav) : { server: o.serverUrl, username: o.username, password: o.password, label: o.label };
    let caldav: { server: string; username: string; password: string; label?: string } | undefined;
    if (provider === "caldav") {
      const server = str(c.server, 2048), username = str(c.username, 200), password = str(c.password, 500), label = str(c.label, 60);
      if (!server || !username || !password || !/^https:\/\//i.test(server)) return { ok: false, error: "bad-input" };
      caldav = { server, username, password, ...(label ? { label } : {}) };
    }
    const accountId = str(o.accountId, 32);
    if (accountId !== undefined && !ACCT_ID.test(accountId)) return { ok: false, error: "bad-input" };
    const r = await svc().connect(provider, { scopes: o.scopes === "write" ? "write" : "read", ...(accountId ? { accountId } : {}), ...(caldav ? { caldav } : {}) });
    // Mã lỗi UI hiểu: thiếu client ID / không có kho khóa → "unavailable".
    return r.ok ? r : { ok: false, error: r.error === "not-configured" || r.error === "encryption" ? "unavailable" : r.error };
  });
  ctx.handle("calendar:disconnect", (_e, id) => (typeof id === "string" && ACCT_ID.test(id) ? svc().disconnect(id) : false));
  ctx.handle("calendar:toggleCalendar", (_e, id, calId, on) => (typeof id === "string" && ACCT_ID.test(id) && typeof calId === "string" && CAL_REF.test(calId) && typeof on === "boolean" ? svc().toggleCalendar(id, calId, on) : false));
  ctx.handle("calendar:tasks", () => svc().tasks());
  ctx.handle("calendar:completeTask", (_e, id, taskId) => {
    if (typeof taskId !== "string" || taskId.length === 0 || taskId.length > 300) return false;
    if (id === LOCAL_TASKS) return taskService()?.toggle(taskId, true).ok ?? false;
    return typeof id === "string" && ACCT_ID.test(id) ? svc().completeTask(id, taskId) : false;
  });
  // "Tạo việc" sau họp: vào dịch vụ Việc cần làm của island.
  ctx.handle("calendar:addTask", (_e, title) => (typeof title === "string" && title.trim().length > 0 && title.length <= 1000 ? taskService()?.add({ title }).ok ?? false : false));
  ctx.handle("calendar:tzChange", () => svc().tzChange());
  ctx.handle("calendar:dismissTz", () => svc().dismissTz());

  // Cài đặt đổi (nhắc, riêng tư, client ID…): áp ngay.
  let sig = JSON.stringify(settings());
  ctx.onSettings(() => {
    const next = JSON.stringify(settings());
    if (next !== sig) { sig = next; svc().settingsChanged(); }
  });
}
