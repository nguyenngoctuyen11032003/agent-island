/**
 * Dịch vụ lời nhắc (M8, Prompt 12.2). KHÔNG import electron: kho, bộ lập lịch, danh sách tiến trình, thông báo, đồng hồ đều TIÊM VÀO.
 *
 *  - Nhắc theo giờ: mỗi lời nhắc đăng ký một tác vụ `once` vào bộ lập lịch được truyền vào (`TimeScheduler`; `core/scheduler.Scheduler` thỏa giao diện này).
 *    Bền qua khởi động lại và máy ngủ: lúc `start()`/`refresh()` mọi lời nhắc quá hạn được bắn BÙ đúng MỘT lần (kèm cờ `late`), nhắc lặp được dời sang lần kế.
 *  - Nhắc theo ứng dụng: CHỈ dò tên tiến trình khi có ít nhất một nhắc loại này đang chờ (không có thì không có timer nào chạy).
 *    Chu kỳ 5 s, chỉ bắn khi tiến trình XUẤT HIỆN mới (chưa chạy → chạy), không bắn khi ứng dụng đã chạy sẵn, có thời gian chống dội.
 *    Không bao giờ dùng vị trí.
 */
import { isRunning, runningSet, exeGroup, normExe } from "../../core/rmd-apps";
import { MAX_AHEAD_MS as MAX_AHEAD, MAX_REMINDER_TEXT, type Bilingual } from "../../core/rmd-parse";
import { formatDuration, localZone, nextRepeat, realignRepeat, wallOf, type RmdLang, type Zone } from "../../core/rmd-time";
import {
  MAX_PENDING_REMINDERS, SNOOZE_DEFAULT_MIN, SNOOZE_MAX_MIN, type Reminder, type RmdAddFailCode, type RmdListResult, type RmdNewReminder, type StoredReminder,
} from "../../core/rmd-types";
import { isPending, isRepeating, type ReminderStore } from "./store";

/** Phần của `core/scheduler.Scheduler` mà dịch vụ dùng. Người tích hợp có thể truyền thẳng một Scheduler chung. */
export interface TimeScheduler {
  once(id: string, fn: (ctx: { now: number; catchUp: boolean; missedMs: number }) => void | Promise<void>, o: { at: number; group?: string; catchUp?: boolean }): void;
  every(id: string, fn: () => void | Promise<void>, o: { intervalMs: number; initialDelayMs?: number; group?: string; catchUp?: boolean }): void;
  cancel(id: string): boolean;
}

export interface RemindNotification { title: string; text: string; reminder: Reminder; late: boolean; missedMs: number }

export interface RemindSettingsView { reminders: boolean; apps: boolean }

export interface RemindServiceDeps {
  store: ReminderStore;
  scheduler: TimeScheduler;
  /** Tên tiến trình đang chạy (vd tasklist). Có thể ném lỗi hoặc trả rỗng: lần dò đó bị bỏ qua. */
  listProcessNames: () => Promise<readonly string[]>;
  notify: (n: RemindNotification) => void;
  settings: () => RemindSettingsView;
  now: () => number;
  zone?: Zone;
  lang?: () => RmdLang;
  newId?: () => string;
  log?: (m: string) => void;
  onChanged?: () => void;
  /** Chu kỳ dò tiến trình (ms). Mặc định 5000. */
  pollMs?: number;
  /** Chống dội: sau khi bắn cho một ứng dụng, bỏ qua lần xuất hiện kế trong khoảng này (ms). Mặc định 30000. */
  cooldownMs?: number;
  /** Trễ hơn mức này so với giờ hẹn thì coi là bắn trễ (ms). Mặc định 120000. */
  lateAfterMs?: number;
}

export type AddOutcome = { ok: true; reminder: StoredReminder } | { ok: false; code: RmdAddFailCode; message: Bilingual };

export interface RemindService {
  /** Nạp + gắn bộ hẹn + bắn bù. Idempotent. */
  start(): void;
  /** Gỡ mọi bộ hẹn (thoát app). Dữ liệu đã nằm trên đĩa. */
  stop(): void;
  /** Gọi sau khi máy dậy, đổi giờ hệ thống, hoặc đổi cài đặt: bắn bù quá hạn rồi gắn lại bộ hẹn, bật/tắt dò ứng dụng theo cài đặt. */
  refresh(): void;
  list(): RmdListResult;
  add(n: RmdNewReminder): AddOutcome;
  cancel(id: string): boolean;
  snooze(id: string, minutes?: number): StoredReminder | undefined;
  /** Dò tiến trình ngay (dùng trong test; app thật để bộ lập lịch gọi). */
  pollNow(): Promise<void>;
  /** Số bộ hẹn mà dịch vụ đang giữ (kiểm tra "không tốn CPU khi rảnh"). */
  armedCount(): { time: number; apps: boolean };
}

const GROUP = "rmd";
/** Cho phép bộ lập lịch gọi sớm tối đa chừng này so với giờ hẹn (cửa sổ gộp nhịp ±250 ms; đồng hồ lùi nhẹ). */
const EARLY_SLACK_MS = 1000;
const timeTaskId = (id: string) => `rmd:t:${id}`;
const APP_TASK = "rmd:apps";
/** Tệp lời nhắc bị khóa lúc mở app: thử đọc lại theo nhịp này cho tới khi được. */
const RELOAD_TASK = "rmd:reload";
const RELOAD_MS = 5000;

const M = (vi: string, en: string): Bilingual => ({ vi, en });

/** Mốc nhắc kế tiếp của lời nhắc theo giờ (nhắc sớm do hoãn xét trước). */
function dueOf(r: StoredReminder): number {
  if (r.trigger.kind !== "time") return Infinity;
  return r.snoozeUntil !== undefined && isRepeating(r) ? Math.min(r.trigger.at, r.snoozeUntil) : r.trigger.at;
}

export function createRemindService(deps: RemindServiceDeps): RemindService {
  const { store, scheduler, now } = deps;
  const zone = deps.zone ?? localZone;
  const pollMs = deps.pollMs ?? 5000;
  const cooldownMs = deps.cooldownMs ?? 30_000;
  const lateAfterMs = deps.lateAfterMs ?? 120_000;
  const log = deps.log ?? (() => {});
  let seq = 0;
  const newId = deps.newId ?? (() => `r${now().toString(36)}${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`);

  const armed = new Set<string>();
  let started = false;
  let appPolling = false;
  let prev: Set<string> | null = null;
  const baseline = new Set<string>();
  const cooldown = new Map<string, number>();
  let inflight = false;

  const lang = (): RmdLang => deps.lang?.() ?? "vi";
  const changed = () => { try { deps.onChanged?.(); } catch (e) { log(`onChanged lỗi: ${String(e)}`); } };

  // ───── nhắc theo giờ ─────
  function disarm(id: string): void {
    if (armed.delete(id)) scheduler.cancel(timeTaskId(id));
  }
  function arm(r: StoredReminder): void {
    disarm(r.id);
    if (!started || !deps.settings().reminders || r.trigger.kind !== "time" || !isPending(r)) return;
    const at = dueOf(r);
    if (!Number.isFinite(at)) return;
    armed.add(r.id);
    scheduler.once(timeTaskId(r.id), () => onDue(r.id), { at, group: GROUP, catchUp: true });
  }
  function onDue(id: string): void {
    const r = store.get(id);
    if (!r || !isPending(r) || r.trigger.kind !== "time") { armed.delete(id); return; }
    armed.delete(id);
    if (!deps.settings().reminders) return;
    const t = now();
    if (t < dueOf(r) - EARLY_SLACK_MS) { arm(r); return; } // đồng hồ vừa lùi: chưa tới giờ
    fire(r, t);
  }

  function notifyFire(r: StoredReminder, t: number, due: number): void {
    const missed = Math.max(0, t - due);
    const late = Number.isFinite(due) && missed > lateAfterMs;
    const l = lang();
    const base = l === "vi" ? "Nhắc việc" : "Reminder";
    const title = late ? `${base} (${l === "vi" ? "trễ" : "late"} ${formatDuration(missed, l)})` : base;
    const rem: Reminder = { ...r };
    delete (rem as StoredReminder).snoozeUntil;
    try { deps.notify({ title, text: r.text, reminder: rem, late, missedMs: late ? missed : 0 }); } catch (e) { log(`notify lỗi: ${String(e)}`); }
  }

  function fire(r: StoredReminder, t: number): void {
    const due = dueOf(r);
    let updated: StoredReminder | undefined;
    if (r.trigger.kind === "time") {
      // Bộ lập lịch gộp nhịp nên có thể gọi sớm vài trăm ms (onDue chấp nhận sớm tới EARLY_SLACK_MS): tính "đã tới hạn" với cùng độ lệch,
      // và lần lặp kế tính từ max(t, hạn) để không gắn lại đúng mốc cũ (sẽ báo hai lần).
      const snoozeFire = r.snoozeUntil !== undefined && r.snoozeUntil <= t + EARLY_SLACK_MS;
      const atFire = r.trigger.at <= t + EARLY_SLACK_MS;
      updated = store.update(r.id, (d) => {
        d.firedAt = t;
        if (snoozeFire) delete d.snoozeUntil;
        if (isRepeating(d) && d.trigger.kind === "time" && atFire) {
          d.wall ??= wallOf(zone, d.trigger.at);
          d.trigger = { kind: "time", at: nextRepeat(zone, d.trigger.at, Math.max(t, d.trigger.at), d.repeat as "daily" | "weekdays", d.wall) };
        }
      });
    } else {
      updated = store.update(r.id, (d) => { d.firedAt = t; delete d.snoozeUntil; });
    }
    if (updated) { arm(updated); }
    notifyFire(r, t, due);
    store.prune();
    updateAppPolling();
    changed();
  }

  // ───── nhắc theo ứng dụng ─────
  const pendingApps = () => store.list().filter((r) => r.trigger.kind === "app" && isPending(r));

  function updateAppPolling(): void {
    const s = deps.settings();
    const want = started && s.reminders && s.apps && pendingApps().length > 0;
    if (want && !appPolling) {
      appPolling = true; prev = null;
      scheduler.every(APP_TASK, () => poll(), { intervalMs: pollMs, initialDelayMs: 0, group: GROUP, catchUp: false });
    } else if (!want && appPolling) {
      appPolling = false; prev = null; baseline.clear();
      scheduler.cancel(APP_TASK);
    }
  }

  async function poll(): Promise<void> {
    if (!appPolling || inflight) return;
    inflight = true;
    let cur: Set<string>;
    try {
      const names = await deps.listProcessNames();
      cur = runningSet(names);
    } catch (e) { log(`dò tiến trình lỗi: ${e instanceof Error ? e.message : String(e)}`); return; }
    finally { inflight = false; }
    // Hệ thống thật luôn có tiến trình; danh sách rỗng = lần đọc hỏng, giữ nguyên trạng thái trước đó (tránh coi mọi ứng dụng là "vừa tắt").
    if (cur.size === 0 || !appPolling) return;
    if (prev === null) { prev = cur; baseline.clear(); return; }
    const t = now();
    const before = prev;
    prev = cur;
    for (const r of pendingApps()) {
      if (baseline.has(r.id)) continue;
      if (r.trigger.kind !== "app") continue;
      const app = r.trigger.app;
      if (isRunning(app, before) || !isRunning(app, cur)) continue;
      if (r.snoozeUntil !== undefined && r.snoozeUntil > t) continue;
      const key = exeGroup(app)[0] ?? app;
      if ((cooldown.get(key) ?? 0) > t) continue;
      cooldown.set(key, t + cooldownMs);
      fire(r, t);
    }
    baseline.clear();
    for (const [k, until] of cooldown) if (until <= t) cooldown.delete(k);
  }

  // ───── API ─────
  function refresh(): void {
    if (!started) return;
    const s = deps.settings();
    const t = now();
    if (!s.reminders) {
      for (const id of [...armed]) disarm(id);
      updateAppPolling();
      return;
    }
    for (let r of store.list()) {
      if (r.trigger.kind !== "time" || !isPending(r)) continue;
      if (isRepeating(r) && r.wall !== undefined) {
        const at = realignRepeat(zone, r.trigger.at, r.repeat as "daily" | "weekdays", r.wall); // máy đã sang múi giờ khác
        if (at !== r.trigger.at) r = store.update(r.id, (d) => { d.trigger = { kind: "time", at }; }) ?? r;
      }
      if (dueOf(r) <= t) fire(r, t); // bắn bù một lần; fire() tự gắn lại nhắc lặp ở lần kế
      else arm(r);
    }
    updateAppPolling();
  }

  function add(n: RmdNewReminder): AddOutcome {
    const s = deps.settings();
    const bad = (code: RmdAddFailCode, vi: string, en: string): AddOutcome => ({ ok: false, code, message: M(vi, en) });
    if (!s.reminders) return bad("disabled", "Lời nhắc đang tắt trong Cài đặt.", "Reminders are turned off in Settings.");
    const text = typeof n?.text === "string" ? n.text.trim() : "";
    if (!text || text.length > MAX_REMINDER_TEXT) return bad("invalid", `Nội dung nhắc phải có từ 1 đến ${MAX_REMINDER_TEXT} ký tự.`, `Reminder text must be 1–${MAX_REMINDER_TEXT} characters.`);
    const t = now();
    const trig = n.trigger as unknown as Record<string, unknown> | undefined;
    let trigger: StoredReminder["trigger"];
    let repeat: StoredReminder["repeat"] = "once";
    if (trig && trig.kind === "time" && typeof trig.at === "number" && Number.isFinite(trig.at)) {
      if (trig.at <= t) return bad("past", "Mốc nhắc đã qua. Hãy chọn giờ trong tương lai.", "That time is in the past. Pick a future time.");
      if (trig.at > t + MAX_AHEAD) return bad("invalid", "Mốc nhắc quá xa.", "That time is too far ahead.");
      trigger = { kind: "time", at: trig.at };
      if (n.repeat === "daily" || n.repeat === "weekdays") repeat = n.repeat;
    } else if (trig && trig.kind === "app" && typeof trig.app === "string" && normExe(trig.app)) {
      if (!s.apps) return bad("apps-disabled", "Nhắc theo ứng dụng đang tắt trong Cài đặt.", "App-based reminders are turned off in Settings.");
      trigger = { kind: "app", app: normExe(trig.app) };
    } else return bad("invalid", "Điều kiện nhắc không hợp lệ.", "Invalid reminder trigger.");
    if (store.list().filter(isPending).length >= MAX_PENDING_REMINDERS) return bad("limit", `Tối đa ${MAX_PENDING_REMINDERS} lời nhắc đang chờ. Hãy hủy bớt.`, `At most ${MAX_PENDING_REMINDERS} pending reminders. Cancel some first.`);
    let id = newId();
    while (store.get(id)) id = newId();
    const rec: StoredReminder = { id, text, trigger, createdAt: t, repeat, ...(trigger.kind === "time" && repeat !== "once" ? { wall: wallOf(zone, trigger.at) } : {}) };
    const added = store.add(rec);
    if (!added || store.lastError()) { // đĩa đầy hoặc tệp đang bị khóa: báo thật, không để lời nhắc chỉ sống tới lúc tắt app
      if (added) store.remove(id);
      return bad("internal", "Không ghi được lời nhắc ra ổ đĩa (đầy hoặc đang bị khóa). Hãy thử lại.", "Could not write the reminder to disk (full or locked). Try again.");
    }
    if (trigger.kind === "time") arm(rec);
    else { baseline.add(id); const wasPolling = appPolling; updateAppPolling(); if (wasPolling) void poll(); }
    changed();
    return { ok: true, reminder: stripInternal(rec) };
  }

  function cancel(id: string): boolean {
    disarm(id);
    baseline.delete(id);
    const ok = store.remove(id);
    if (ok) { updateAppPolling(); changed(); }
    return ok;
  }

  function snooze(id: string, minutes?: number): StoredReminder | undefined {
    const m = Math.min(SNOOZE_MAX_MIN, Math.max(1, Math.round(Number.isFinite(minutes) ? (minutes as number) : SNOOZE_DEFAULT_MIN)));
    const target = now() + m * 60_000;
    const cur = store.get(id);
    if (!cur) return undefined;
    const updated = store.update(id, (d) => {
      if (d.trigger.kind === "time" && !isRepeating(d)) { d.trigger = { kind: "time", at: target }; delete d.firedAt; delete d.snoozeUntil; }
      else { d.snoozeUntil = target; if (!isRepeating(d)) delete d.firedAt; }
    });
    if (!updated) return undefined;
    arm(updated);
    if (updated.trigger.kind === "app") baseline.add(id);
    updateAppPolling();
    changed();
    return stripInternal(updated);
  }

  function list(): RmdListResult {
    const s = deps.settings();
    const all = store.list();
    const pending = all.filter(isPending).sort((a, b) => {
      const ka = a.trigger.kind === "time" ? 0 : 1, kb = b.trigger.kind === "time" ? 0 : 1;
      if (ka !== kb) return ka - kb;
      return ka === 0 ? dueOf(a) - dueOf(b) : a.createdAt - b.createdAt;
    });
    const fired = all.filter((r) => !isPending(r)).sort((a, b) => (b.firedAt ?? 0) - (a.firedAt ?? 0));
    return { pending: pending.map(stripInternal), fired: fired.map(stripInternal), enabled: s.reminders, appsEnabled: s.apps };
  }

  return {
    start() {
      if (started) { refresh(); return; }
      started = true;
      store.prune();
      refresh();
      if (store.blocked()) {
        log("reminders.json đang bị khóa: sẽ đọc lại");
        scheduler.every(RELOAD_TASK, () => { if (store.blocked()) return; scheduler.cancel(RELOAD_TASK); refresh(); changed(); }, { intervalMs: RELOAD_MS, group: GROUP, catchUp: false });
      }
    },
    stop() {
      if (!started) return;
      started = false;
      scheduler.cancel(RELOAD_TASK);
      for (const id of [...armed]) disarm(id);
      if (appPolling) { appPolling = false; prev = null; baseline.clear(); scheduler.cancel(APP_TASK); }
    },
    refresh,
    list,
    add,
    cancel,
    snooze,
    pollNow: () => poll(),
    armedCount: () => ({ time: armed.size, apps: appPolling }),
  };
}

function stripInternal(r: StoredReminder): StoredReminder {
  const out: StoredReminder = { id: r.id, text: r.text, trigger: { ...r.trigger }, createdAt: r.createdAt };
  if (r.firedAt !== undefined) out.firedAt = r.firedAt;
  if (r.repeat) out.repeat = r.repeat;
  if (r.snoozeUntil !== undefined && r.snoozeUntil > 0) out.snoozeUntil = r.snoozeUntil;
  return out;
}
