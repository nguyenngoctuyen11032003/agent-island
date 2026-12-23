import { powerMonitor, shell } from "electron";
import { seal } from "../secure/electron-seal";
import { registerQuitFlush } from "../secure/quit";
import { dataCodec } from "../secure/data-codec";
import { readJsonSafe, writeJsonAtomic, type FileCodec } from "../safe-fs";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, unlinkSync } from "node:fs";
import { request as httpsRequest, type Agent } from "node:https";
import { basename, join } from "node:path";
import {
  applyPrivacy, dedupeCrossCalendar, maskUrl, nextBackoffMs, nextWakeAt, normalizeIcalUrl, pruneDismissed, toItems, upcoming,
  type AddError, type CalendarState, type CalErrorCode, type CalItem, type CalStatus, type FetchErrorCode, type UpcomingEvent,
} from "../../core/calendar-model";
import {
  DEFAULT_REMINDER_SETTINGS, DEFAULT_WORK_HOURS, type ActiveReminder, type EventOverride, type MissedMeeting, type PrepareCard, type ReminderSettings,
  type CalendarAccountSummary, type SnoozeChoice, type TaskItem, type TimelineEntry, type TimezoneChange, type WorkHours,
} from "../../core/calendar-types";
import { detectTzChange, findConflicts } from "../../core/calendar-conflicts";
import { learnNotMeeting, meetingState } from "../../core/calendar-meeting";
import { deliverable, missedOnWake, overrideKey, planReminders, releaseFreeSnoozes, snoozeUntil } from "../../core/calendar-remind";
import { afterMeetingWakeAt, buildPrepareCard, buildTimeline, PREPARE_LEAD_MS, prepareCardDue } from "../../core/calendar-timeline";
import { expand, parseIcs } from "../../core/ical";
import { isAllowedMeetingUrl } from "../../core/meeting-link";
import { createAccountEngine, type AccountEngine, type ConnectOpts, type ConnectResult } from "../calendar/engine";
import { DATA_DIR } from "../paths";
import type { MainModule, ModuleContext } from "./host";
import { openExternalSafe } from "../security/install";

/**
 * Module "calendar" (Agent D): đọc link iCal bí mật, tải định kỳ ở main, nhắc trước giờ họp, cờ "đang họp".
 *
 * Bí mật: link iCal chỉ nằm trong bộ nhớ main và trong ~/.agent-island/calendars.json dưới dạng mã hóa safeStorage.
 * Không bao giờ log, không gửi bản rõ sang renderer (chỉ bản đã che). Cache chỉ giữ tiêu đề/giờ/địa điểm/link họp.
 */

// ---------------- Tải .ics ----------------

export class FetchError extends Error {
  constructor(public code: FetchErrorCode, public httpStatus?: number) { super(httpStatus ? `${code} ${httpStatus}` : code); }
}
export interface FetchOpts { etag?: string; lastModified?: string; timeoutMs?: number; maxBytes?: number; maxRedirects?: number; agent?: Agent }
export type FetchResult = { status: 200; body: string; etag?: string; lastModified?: string } | { status: 304 };

export const FETCH_TIMEOUT_MS = 15_000;
export const FETCH_MAX_BYTES = 5 * 1024 * 1024;

/** GET một link https với timeout tổng, giới hạn kích thước, ETag/If-Modified-Since. Redirect tự xử lý (≤ 3), chỉ sang https. */
export function fetchIcs(url: string, o: FetchOpts = {}): Promise<FetchResult> {
  const timeoutMs = o.timeoutMs ?? FETCH_TIMEOUT_MS, maxBytes = o.maxBytes ?? FETCH_MAX_BYTES;
  const deadline = Date.now() + timeoutMs;
  const go = (target: string, hops: number): Promise<FetchResult> => new Promise((resolve, reject) => {
    let u: URL;
    try { u = new URL(target); } catch { reject(new FetchError("network")); return; }
    if (u.protocol !== "https:") { reject(new FetchError("redirect")); return; }
    const headers: Record<string, string> = { Accept: "text/calendar, */*;q=0.5", "User-Agent": "AgentIsland-Calendar/1" };
    if (o.etag) headers["If-None-Match"] = o.etag;
    if (o.lastModified) headers["If-Modified-Since"] = o.lastModified;
    let settled = false;
    const done = () => { settled = true; clearTimeout(timer); };
    const fail = (e: FetchError) => { if (!settled) { done(); req.destroy(); reject(e); } };
    const req = httpsRequest(u, { method: "GET", headers, agent: o.agent }, (res) => {
      const status = res.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        res.resume();
        const loc = res.headers.location;
        if (!loc || hops >= (o.maxRedirects ?? 3)) return fail(new FetchError("redirect"));
        let next: URL;
        try { next = new URL(loc, u); } catch { return fail(new FetchError("redirect")); }
        if (next.protocol !== "https:") return fail(new FetchError("redirect"));
        done();
        go(next.href, hops + 1).then(resolve, reject);
        return;
      }
      if (status === 304) { res.resume(); done(); resolve({ status: 304 }); return; }
      if (status !== 200) { res.resume(); return fail(new FetchError("http", status)); }
      const declared = Number(res.headers["content-length"]);
      if (Number.isFinite(declared) && declared > maxBytes) return fail(new FetchError("too_large"));
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > maxBytes) fail(new FetchError("too_large")); else chunks.push(c); });
      res.on("error", () => fail(new FetchError("network")));
      res.on("end", () => {
        if (settled) return;
        const body = Buffer.concat(chunks).toString("utf8");
        if (!/BEGIN:VCALENDAR/i.test(body.slice(0, 4096))) return fail(new FetchError("not_calendar"));
        done();
        const h = (k: string) => { const v = res.headers[k]; return typeof v === "string" && v.length < 300 ? v : undefined; };
        resolve({ status: 200, body, etag: h("etag"), lastModified: h("last-modified") });
      });
    });
    const timer = setTimeout(() => fail(new FetchError("timeout")), Math.max(1, deadline - Date.now()));
    req.on("error", () => fail(new FetchError("network")));
    req.end();
  });
  return go(url, 0);
}

// ---------------- Kiểu ----------------

export type { AddError, CalendarState, CalendarSummary, CalErrorCode, CalStatus, FetchErrorCode } from "../../core/calendar-model";

/** Điểm nghe cho hộp thư (M2): mỗi nhắc lịch được ghi lại một lần trước khi hiện. Lỗi của người nghe không ảnh hưởng island. */
export const calendarTap: { reminder?: (r: { key: string; title: string; start: number; end: number; allDay: boolean; location: string; joinable: boolean; at: number }) => void } = {};

export interface CalSettings {
  remindMin: number; refreshMin: number; hideTitlesPrivate: boolean; dndInMeeting: boolean; privacy: boolean; language: "vi" | "en";
  /** M3: thiếu thì suy từ remindMin (bản cài đặt cũ). */
  reminders?: ReminderSettings;
  workHours?: WorkHours;
  prepareCard?: boolean;
  /** Client ID công khai do người dùng tự nhập (không đóng gói sẵn). */
  googleClientId?: string; googleClientSecret?: string; msClientId?: string;
}

/** `available()` đồng bộ (cờ đã khởi tạo lúc khởi động); mã hóa/giải mã có thể là Promise (safeStorage Async). */
export interface Crypto { available(): boolean; encrypt(s: string): string | Promise<string>; decrypt(s: string): string | Promise<string> }

export interface ServiceDeps {
  dataDir: string;
  crypto: Crypto;
  fetch(url: string, o: FetchOpts): Promise<FetchResult>;
  now(): number;
  openExternal(url: string): void;
  settings(): CalSettings;
  onChange(s: CalendarState): void;
  log(m: string): void;
  /** Hồ sơ yên lặng đang bật (không làm phiền do người dùng/Pomodoro…; KHÔNG tính DND do chính module lịch giữ). */
  quiet?(): boolean;
  /** Mic/camera đang được ứng dụng khác dùng (module Calls). */
  callActive?(): boolean;
  /** Múi giờ máy hiện tại (IANA). */
  zone?(): string;
  /** Tài khoản Google / Microsoft / CalDAV (M3). Thiếu = chỉ có iCal. */
  accounts?: AccountEngine;
  /** Mã hóa nghỉ cho bản lưu tạm (tiêu đề, giờ, địa điểm, link họp). Thiếu = chữ thường (test, máy không có kho khóa). */
  codec?: FileCodec;
}

interface StoredCal { id: string; name: string; color: string; enabled: boolean; enc: string; masked: string }
interface CacheEntry { fetchedAt: number; /** Lần cuối parse + expand từ thân iCal thật (304 không làm mới). Thiếu (cache cũ) = coi như đã cũ. */ parsedAt?: number; etag?: string; lastModified?: string; items: CalItem[] }
interface Runtime { status: CalStatus; error?: CalErrorCode; httpStatus?: number; failures: number; nextAt: number }

export const MAX_CALENDARS = 20;
const HORIZON_MS = 14 * 86_400_000;
const PAST_MS = 86_400_000;
/** Sau ngần này kể từ lần expand cuối thì bỏ ETag/Last-Modified để lấy lại thân iCal và expand theo cửa sổ hiện tại (E-C1: 304 giữ items cũ làm sự kiện lặp cạn sau ~14 ngày). */
export const REEXPAND_MS = 86_400_000;
export const CAL_ID_RE = /^[a-f0-9]{16}$/;
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PERMS = [
  "Mạng: chỉ tải các link iCal bạn dán (https), mỗi 15 phút. Link lưu mã hóa bằng kho khóa của hệ điều hành; lịch tạm lưu ~/.agent-island/calendar-cache.json (tiêu đề, giờ, địa điểm, link họp).",
];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const asObj = (v: unknown): Record<string, unknown> | undefined => (isObj(v) ? v : undefined);

export function createCalendarService(d: ServiceDeps) {
  const FILE = join(d.dataDir, "calendars.json");
  const CACHE = join(d.dataDir, "calendar-cache.json");
  const DISMISSED = join(d.dataDir, "calendar-dismissed.json");
  try { mkdirSync(d.dataDir, { recursive: true }); } catch { /* đã có */ }

  const rawCals = readJsonSafe<Record<string, unknown>>(FILE, { label: "calendars", now: d.now, shape: asObj }).value?.calendars;
  let cals: StoredCal[] = Array.isArray(rawCals)
    ? (rawCals as StoredCal[]).filter((c) => !!c && typeof c === "object" && CAL_ID_RE.test(c.id) && typeof c.enc === "string").slice(0, MAX_CALENDARS)
      .map((c) => ({ id: c.id, enc: c.enc, name: String(c.name ?? "").slice(0, 60), color: COLOR_RE.test(c.color) ? c.color : "#4f8cff", enabled: c.enabled !== false, masked: String(c.masked ?? "••••").slice(0, 200) }))
    : [];
  const cache: Record<string, CacheEntry> = {};
  // Bản lưu tạm tải lại được từ máy chủ lịch: không giữ .bak/.corrupt (xóa lịch rồi thì nội dung cũ không nằm lại).
  const cacheRead = readJsonSafe<Record<string, unknown>>(CACHE, { label: "calendar-cache", now: d.now, quarantine: false, shape: asObj, ...(d.codec ? { codec: d.codec } : {}) });
  const rawCache = (cacheRead.value ?? {}) as Record<string, CacheEntry | undefined>;
  for (const c of cals) { const e = rawCache[c.id]; if (e && Array.isArray(e.items) && typeof e.fetchedAt === "number") cache[c.id] = e; }
  const dismissedRaw = readJsonSafe(DISMISSED, { label: "calendar-dismissed", now: d.now, quarantine: false }).value;
  let dismissed = pruneDismissed(new Set(Array.isArray(dismissedRaw) ? dismissedRaw.filter((x): x is string => typeof x === "string").slice(0, 2000) : []), d.now());
  const rt = new Map<string, Runtime>();
  const runtime = (id: string) => { let r = rt.get(id); if (!r) rt.set(id, (r = { status: "idle", failures: 0, nextAt: 0 })); return r; };
  const secrets = new Map<string, string>(); // id → link bản rõ, chỉ trong bộ nhớ main

  let ctx: ModuleContext | undefined;
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  let liveKeys = new Set<string>();
  const firstSeen = new Map<string, number>();

  const EXTRAS = join(d.dataDir, "calendar-extras.json");
  interface Extras { overrides?: Record<string, EventOverride>; notMeeting?: string[]; notMeetingCounts?: Record<string, number>; lastCheckAt?: number; lastZone?: string; tzDismissed?: string }
  const ex = (readJsonSafe<Record<string, unknown>>(EXTRAS, { label: "calendar-extras", now: d.now, shape: asObj }).value ?? {}) as Extras;
  const overrides = new Map<string, EventOverride>(Object.entries(ex.overrides && typeof ex.overrides === "object" ? ex.overrides : {}).slice(0, 2000));
  const notMeeting = new Set<string>(Array.isArray(ex.notMeeting) ? ex.notMeeting.filter((x): x is string => typeof x === "string").slice(0, 2000) : []);
  const notMeetingCounts = new Map<string, number>(Object.entries(ex.notMeetingCounts ?? {}).filter(([, v]) => typeof v === "number").slice(0, 2000));
  let learned = new Set<string>([...notMeetingCounts].filter(([, n]) => n >= 2).map(([k]) => k));
  let lastCheckAt = typeof ex.lastCheckAt === "number" && ex.lastCheckAt <= d.now() ? ex.lastCheckAt : d.now();
  let lastTickAt = d.now();
  let lastZone = typeof ex.lastZone === "string" ? ex.lastZone : (d.zone?.() ?? "");
  let tzDismissed = typeof ex.tzDismissed === "string" ? ex.tzDismissed : "";
  let tzChange: TimezoneChange | null = null;
  const snoozedUntil = new Map<string, number>();
  let freeSnoozed = new Set<string>();
  let missedList: MissedMeeting[] = [];
  /** Họp lỡ đã chuyển vào hộp thư (mỗi key một lần). */
  const missedTapped = new Set<string>();
  let prevQuiet = false;
  let lastSaveAt = 0;
  const announced = new Set<string>();
  const acctItems = new Map<string, CalItem[]>();
  let acctTasks: TaskItem[] = [];
  const acctNext = new Map<string, number>();
  let acctSummaries: CalendarAccountSummary[] = d.accounts?.accounts() ?? [];
  let acctBusy = false;
  let wakeHint: number | undefined;
  const saveExtras = () => {
    lastSaveAt = d.now();
    try { writeJsonAtomic(EXTRAS, { version: 1, overrides: Object.fromEntries(overrides), notMeeting: [...notMeeting].slice(-2000), notMeetingCounts: Object.fromEntries(notMeetingCounts), lastCheckAt, lastZone, tzDismissed } satisfies Extras & { version: number }, { mode: 0o600, backup: { minIntervalMs: 600_000 } }); }
    catch (e) { d.log(`ghi extras lỗi: ${(e as Error).message}`); }
  };

  /** Lỗi đĩa (đầy, bị khóa) không được làm hỏng lịch đang chạy: ghi log, trả false để người gọi báo hoặc hoàn tác. */
  const attempt = (what: string, fn: () => void): boolean => { try { fn(); return true; } catch (e) { d.log(`ghi ${what} lỗi: ${(e as Error).message}`); return false; } };
  const saveCals = () => attempt("danh sách lịch", () => writeJsonAtomic(FILE, { version: 1, calendars: cals }, { mode: 0o600 }));
  const saveCache = () => attempt("bản lưu tạm", () => writeJsonAtomic(CACHE, cache, { mode: 0o600, backup: false, ...(d.codec ? { codec: d.codec } : {}) }));
  const saveDismissed = () => attempt("nhắc đã bỏ qua", () => writeJsonAtomic(DISMISSED, [...dismissed], { mode: 0o600, backup: false }));
  if (cacheRead.reencode) saveCache(); // bản cũ dạng rõ: chuyển sang dạng mã hóa ngay

  const secretOf = async (c: StoredCal): Promise<string | undefined> => {
    let s = secrets.get(c.id);
    if (s) return s;
    try { s = await d.crypto.decrypt(c.enc); } catch { return undefined; }
    secrets.set(c.id, s);
    return s;
  };

  const allItems = (): CalItem[] => {
    const out: CalItem[] = [];
    for (const c of cals) if (c.enabled) for (const it of cache[c.id]?.items ?? []) out.push({ ...it, color: c.color });
    for (const list of acctItems.values()) for (const it of list) out.push(it);
    return dedupeCrossCalendar(out).sort((a, b) => a.start - b.start || a.end - b.end);
  };
  const lang = () => d.settings().language === "en" ? "en" : "vi";
  const privacyOn = () => { const s = d.settings(); return s.privacy && s.hideTitlesPrivate; };
  const busyLabel = () => (lang() === "en" ? "Busy" : "Bận");

  /** Cài đặt nhắc hiệu lực: bản mới nếu có, không thì suy từ remindMin cũ (giữ hành vi cũ: mốc N phút, 2 phút, đúng giờ). */
  const remSettings = (): ReminderSettings => {
    const s = d.settings();
    if (s.reminders) return s.reminders;
    const m = s.remindMin;
    return { ...DEFAULT_REMINDER_SETTINGS, offsets: m > 0 ? [...new Set([m, 2, 0])].sort((x, y) => y - x) : [], escalate: false, respectAlarms: false };
  };
  const quietNow = () => { try { return d.quiet?.() === true; } catch { return false; } };

  /** Lời nhắc đang áp dụng + thời điểm đổi kế tiếp (thuần theo trạng thái hiện tại). */
  const plan = (items: CalItem[], now: number) => planReminders({
    items, now, settings: remSettings(), overrides: overrides, dismissed, snoozedUntil, freeSnoozed, quietNow: quietNow(),
  });
  const meetingOf = (items: CalItem[], now: number) => meetingState({ now, items, callActive: d.callActive?.() === true, notMeeting, learnedNotMeeting: learned });

  function state(): CalendarState {
    const now = d.now();
    const s = d.settings();
    const items = allItems().filter((x) => x.end > now - PAST_MS);
    const pl = plan(items, now);
    const ms = meetingOf(items, now);
    latestMeeting.certainty = ms.certainty;
    const staleAfter = Math.max(2, s.refreshMin * 2) * 60_000;
    return {
      calendars: cals.map((c) => {
        const r = runtime(c.id), e = cache[c.id];
        return {
          id: c.id, name: c.name, color: c.color, enabled: c.enabled, masked: c.masked, status: r.status, error: r.error, httpStatus: r.httpStatus,
          lastOk: e?.fetchedAt, stale: !!e && (r.status === "error" || now - e.fetchedAt > staleAfter), count: e?.items.filter((x) => x.end > now).length ?? 0,
        };
      }),
      items: applyPrivacy(items, privacyOn(), busyLabel()),
      reminders: pl.active.map((x) => x.key),
      activeReminders: pl.active,
      inMeeting: ms.certainty === "certain" || (ms.certainty === "possible" && ms.reason === "calendar"),
      meetingCertainty: ms.certainty,
      meetingKey: ms.key,
      missed: missedList,
      conflicts: findConflicts(items),
      tzChange,
      accounts: acctSummaries,
      loading: acctBusy || cals.some((c) => runtime(c.id).status === "loading"),
      encryption: d.crypto.available(),
      running,
      now,
    };
  }

  /** Đẩy hoạt động nhắc + dữ liệu tab + DND khi đang họp lên ModuleHost. */
  function publish(st: CalendarState) {
    if (!ctx) return;
    const now = d.now();
    const s = d.settings();
    ctx.setData(st);
    const byKey = new Map(st.items.map((x) => [x.key, x]));
    const next = new Set<string>();
    const fmt = new Intl.DateTimeFormat(lang() === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit" });
    // Hồ sơ yên lặng: chỉ lời nhắc vượt được yên lặng (họp trong ≤ 2 phút) hiện ngay; còn lại chờ hết yên lặng.
    const { show } = deliverable(st.activeReminders ?? [], quietNow());
    for (const ar of show) {
      const it = byKey.get(ar.key);
      if (!it) continue;
      const ak = `remind:${ar.key}`;
      next.add(ak);
      if (!firstSeen.has(ak)) firstSeen.set(ak, now);
      const mark = `${ar.key}|${ar.stage}|${ar.offsetMin}`;
      const fresh = !announced.has(mark);
      // Sang mốc nhắc mới: hạn 8 giây của lần bung ngắn tính từ mốc này, không từ mốc đầu tiên (nếu không thì mốc thứ hai hết hạn sẵn, không bao giờ hiện).
      if (fresh && ar.presence === "brief") firstSeen.set(ak, now);
      if (fresh) {
        announced.add(mark);
        if (announced.size > 500) announced.delete(announced.values().next().value as string);
        if (ar.sound) ctx.chime("waiting");
        try { calendarTap.reminder?.({ key: ar.key, title: it.title, start: it.start, end: it.end, allDay: it.allDay, location: it.location, joinable: !!it.join, at: now }); } catch { /* bỏ qua */ }
      }
      const started = it.start <= now;
      const svc = it.join ? { teams: "Teams", meet: "Google Meet", zoom: "Zoom", webex: "Webex" }[it.join.service] : undefined;
      const lead = lang() === "en" ? (started ? "Started" : "Starts") : started ? "Đã bắt đầu" : "Bắt đầu";
      // brief: bung ngắn rồi về viên thuốc có đếm ngược; floating/hold: ở lại tới khi xử lý (hold = bung và giữ, mức 4).
      const brief = ar.presence === "brief";
      ctx.emit({
        key: ak, priority: ar.priority, persistent: !brief, createdAt: firstSeen.get(ak),
        ...(brief ? { expiresAt: (firstSeen.get(ak) ?? now) + 8_000 } : {}),
        ...(ar.breaksQuiet ? { breakThrough: true } : {}),
        summary: { icon: "calendar", text: it.title || (lang() === "en" ? "Meeting" : "Cuộc họp"), sub: `${lead} ${fmt.format(it.start)}${svc ? ` · ${svc}` : ""}`, tone: "info", countdownTo: started ? undefined : it.start },
        data: { key: ar.key, join: !!it.join, stage: ar.stage },
      });
    }
    for (const k of liveKeys) if (!next.has(k)) { ctx.remove(k); firstSeen.delete(k); }
    liveKeys = next;
    ctx.setDnd(s.dndInMeeting && st.inMeeting);
  }

  const changed = () => {
    try { const st = state(); publish(st); d.onChange(st); } catch (e) { d.log(`cập nhật lỗi: ${(e as Error).message}`); }
  };

  async function refreshOne(c: StoredCal): Promise<void> {
    const r = runtime(c.id);
    const url = await secretOf(c);
    if (!url) { r.status = "error"; r.error = "decrypt"; r.failures++; r.nextAt = d.now() + nextBackoffMs(r.failures, d.settings().refreshMin); return; }
    r.status = "loading"; changed();
    const prev = cache[c.id];
    try {
      const stale = !prev || d.now() - (prev.parsedAt ?? 0) > REEXPAND_MS;
      const res = await d.fetch(url, stale ? {} : { etag: prev.etag, lastModified: prev.lastModified });
      const now = d.now();
      if (res.status === 304) { if (prev) prev.fetchedAt = now; }
      else {
        const parsed = parseIcs(res.body);
        const occ = expand(parsed, now - PAST_MS, now + HORIZON_MS);
        cache[c.id] = { fetchedAt: now, parsedAt: now, etag: res.etag, lastModified: res.lastModified, items: toItems(occ, c.id, c.color) };
        if (!c.name && parsed.name) { c.name = parsed.name.slice(0, 60); saveCals(); }
      }
      saveCache();
      r.status = "ok"; r.error = undefined; r.httpStatus = undefined; r.failures = 0;
    } catch (e) {
      r.status = "error";
      r.error = e instanceof FetchError ? e.code : "network";
      r.httpStatus = e instanceof FetchError ? e.httpStatus : undefined;
      r.failures++;
      d.log(`tải lịch ${c.id} lỗi: ${r.error}${r.httpStatus ? ` ${r.httpStatus}` : ""}`); // không bao giờ in link
    }
    r.nextAt = d.now() + nextBackoffMs(r.failures, d.settings().refreshMin);
  }

  /** Đồng bộ tài khoản (Google/Graph/CalDAV): tuần tự, thay thế toàn bộ sự kiện của từng lịch. Engine tự backoff nên gọi sớm chỉ trả cache. */
  async function syncAccounts(force = false, only?: string): Promise<void> {
    const eng = d.accounts;
    if (!eng) return;
    acctBusy = true; changed();
    try {
      await eng.ready?.(); // tài khoản đã lưu được giải mã (Async) một lần trước lần đồng bộ đầu
      for (const a of eng.accounts()) {
        if (only && a.id !== only) continue;
        if (!force && (acctNext.get(a.id) ?? 0) > d.now()) continue;
        if (a.status === "needs-auth" && !force) continue;
        try {
          const out = await eng.syncAccount(a.id, { force });
          if (!eng.accounts().some((x) => x.id === a.id)) continue; // vừa bị ngắt kết nối trong lúc tải: không đưa sự kiện của nó trở lại
          for (const k of [...acctItems.keys()]) if (k.startsWith(`${a.id}\u0000`)) acctItems.delete(k);
          for (const [calId, r] of Object.entries(out.calendars)) acctItems.set(`${a.id}\u0000${calId}`, r.items);
          if (out.error) d.log(`đồng bộ tài khoản lỗi: ${out.error}`); // không in nhãn/token
        } catch (e) { d.log(`đồng bộ tài khoản lỗi: ${(e as Error).name}`); }
        // Island đang bung (xem lịch/Hôm nay): hỏi mỗi 60 s (đồng bộ tăng dần rẻ, mục 7.7); rảnh: theo chu kỳ cài đặt.
        acctNext.set(a.id, d.now() + (ctx?.isExpanded() ? 60_000 : Math.max(2, d.settings().refreshMin) * 60_000));
      }
      acctSummaries = eng.accounts();
      acctTasks = eng.tasks();
    } finally { acctBusy = false; changed(); }
  }

  let inflight: Promise<void> | undefined;
  /** Tải lịch đến hạn (mặc định), tất cả (force) hoặc một id. Tuần tự để không dồn mạng. */
  function refresh(opts: { force?: boolean; id?: string } = {}): Promise<void> {
    if (inflight) return inflight.then(() => refresh(opts));
    inflight = (async () => {
      const now = d.now();
      for (const c of [...cals]) {
        if (opts.id ? c.id !== opts.id : !c.enabled) continue;
        if (!opts.force && !opts.id && runtime(c.id).nextAt > now) continue;
        if (!cals.includes(c)) continue; // bị xóa trong lúc chờ
        await refreshOne(c);
      }
      await syncAccounts(!!opts.force && !opts.id, opts.id);
    })().finally(() => { inflight = undefined; changed(); reschedule(); });
    return inflight;
  }

  /** Mốc đánh thức kế tiếp của phần nhắc/họp/chuẩn bị/sau họp; luôn bị chặn trên bởi watchdog 60 s (timer có thể không chạy lúc máy ngủ). */
  function nextTimer(now: number): number {
    let at = now + 60_000;
    for (const c of cals) if (c.enabled) at = Math.min(at, Math.max(now, runtime(c.id).nextAt || now));
    // Tài khoản cần đăng nhập lại không tự đồng bộ nên không được đòi đánh thức (nếu không, mốc đã qua làm lịch tính lại 4 lần mỗi giây mãi).
    for (const a of d.accounts?.accounts() ?? []) { const t = acctNext.get(a.id); if (t !== undefined && a.status !== "needs-auth") at = Math.min(at, Math.max(now, t)); }
    const items = allItems();
    const pl = plan(items.filter((x) => x.end > now - PAST_MS), now);
    const cand = [pl.wakeAt, nextWakeAt(items, now, 0), afterMeetingWakeAt(items, now), wakeHint];
    for (const it of items) if (!it.allDay && it.start - PREPARE_LEAD_MS > now) cand.push(it.start - PREPARE_LEAD_MS);
    for (const c of cand) if (c !== undefined && c > now) at = Math.min(at, c);
    return at;
  }

  function reschedule() {
    clearTimeout(timer);
    if (!running) return;
    const now = d.now();
    timer = setTimeout(() => tick("timer"), Math.min(60_000, Math.max(250, nextTimer(now) - now)));
  }

  /** Việc phụ của mỗi lần đánh thức: máy vừa dậy/đồng hồ nhảy → tìm họp đã lỡ; hết yên lặng → thả "nhắc khi rảnh"; đổi múi giờ. */
  function step(reason: "start" | "timer" | "resume" | "change") {
    const now = d.now();
    const gap = now - lastTickAt;
    const woke = reason === "resume" || reason === "start" || gap > 90_000 || gap < -5_000;
    const items = allItems();
    if (woke) {
      const found = missedOnWake({ items, lastCheckAt: Math.min(lastCheckAt, now), now, handled: dismissed, settings: remSettings(), overrides });
      const have = new Set(missedList.map((m) => m.key));
      for (const m of found) {
        if (have.has(m.key)) continue;
        missedList.push(m);
        // Họp trôi qua (hoặc đã bắt đầu) lúc máy ngủ: đưa vào hộp thư MỘT lần mỗi key để vào "Bạn đã bỏ lỡ" (idempotent theo remind|<key> phía hộp thư).
        if (!missedTapped.has(m.key)) {
          missedTapped.add(m.key);
          if (missedTapped.size > 500) missedTapped.delete(missedTapped.values().next().value as string);
          const it = items.find((x) => x.key === m.key);
          try { calendarTap.reminder?.({ key: m.key, title: m.title, start: m.start, end: m.end, allDay: false, location: it?.location ?? "", joinable: m.joinable, at: m.start }); } catch { /* hộp thư lỗi không được làm hỏng lịch */ }
        }
      }
    }
    // Thẻ lỡ chỉ còn nghĩa khi chưa xử lý và họp chưa kết thúc quá 2 giờ; cập nhật "bao lâu trước".
    missedList = missedList.filter((m) => !dismissed.has(m.key) && now - m.end <= 2 * 3_600_000).map((m) => ({ ...m, minutesAgo: Math.max(0, Math.floor((now - m.start) / 60_000)), ongoing: now < m.end }));
    const q = quietNow();
    if (prevQuiet && !q) {
      const r = releaseFreeSnoozes(freeSnoozed, q, now);
      freeSnoozed = r.free;
      for (const [k, t] of r.released) snoozedUntil.set(k, t);
    }
    prevQuiet = q;
    for (const [k, t] of snoozedUntil) if (t < now - 3_600_000) snoozedUntil.delete(k);
    const zone = d.zone?.() ?? "";
    if (zone) {
      if (!lastZone) lastZone = zone;
      else if (zone !== lastZone) {
        const ch = detectTzChange(lastZone, zone, now);
        if (ch && ch.to !== tzDismissed) tzChange = ch;
        lastZone = zone; saveExtras();
      }
    }
    lastTickAt = now; lastCheckAt = now;
    if (now - lastSaveAt > 30_000) saveExtras();
  }

  function tick(reason: "timer" | "resume" | "change" = "timer") {
    try {
      step(reason);
      changed();
      if (cals.some((c) => c.enabled && runtime(c.id).nextAt <= d.now()) || (d.accounts?.accounts().some((a) => a.status !== "needs-auth" && (acctNext.get(a.id) ?? 0) <= d.now()) ?? false)) void refresh();
      else reschedule();
    } catch (e) { d.log(`tick lỗi: ${(e as Error).message}`); reschedule(); }
  }

  const mainModule: MainModule = {
    id: "calendar",
    requiredPermissions: PERMS,
    start(c) { ctx = c; running = true; try { step("start"); } catch (e) { d.log(`start lỗi: ${(e as Error).message}`); } changed(); void refresh({ force: true }); },
    stop() {
      running = false; clearTimeout(timer); saveExtras();
      ctx = undefined; liveKeys = new Set(); firstSeen.clear(); announced.clear();
      changed();
    },
  };

  return {
    mainModule,
    state,
    /** Cài đặt đổi (N phút, riêng tư…): tính lại ngay. */
    settingsChanged() { changed(); reschedule(); },
    refresh: (id?: string) => refresh(id ? { id } : { force: true }),
    async add(input: { url: string; name?: string; color?: string }): Promise<{ ok: true; id: string } | { ok: false; error: AddError }> {
      const n = normalizeIcalUrl(input.url);
      if (!n.ok) return n;
      if (cals.length >= MAX_CALENDARS) return { ok: false, error: "limit" };
      if (!d.crypto.available()) return { ok: false, error: "encryption" };
      const id = randomBytes(8).toString("hex");
      const c: StoredCal = {
        id, name: (input.name ?? "").trim().slice(0, 60), color: input.color && COLOR_RE.test(input.color) ? input.color : "#4f8cff",
        enabled: true, enc: "", masked: maskUrl(n.url),
      };
      try { c.enc = await d.crypto.encrypt(n.url); } catch { return { ok: false, error: "encryption" }; }
      if (cals.length >= MAX_CALENDARS) return { ok: false, error: "limit" }; // có thể đã đầy trong lúc chờ mã hóa
      cals.push(c);
      if (!saveCals()) { cals = cals.filter((x) => x !== c); return { ok: false, error: "disk" }; } // không để lịch ma biến mất ở lần mở sau
      secrets.set(id, n.url); changed();
      void refresh({ id });
      return { ok: true, id };
    },
    update(id: string, patch: { name?: string; color?: string; enabled?: boolean }): boolean {
      const c = cals.find((x) => x.id === id);
      if (!c) return false;
      const old = { ...c };
      if (typeof patch.name === "string") c.name = patch.name.trim().slice(0, 60);
      if (typeof patch.color === "string" && COLOR_RE.test(patch.color)) c.color = patch.color;
      if (typeof patch.enabled === "boolean") c.enabled = patch.enabled;
      if (!saveCals()) { Object.assign(c, old); changed(); return false; }
      changed(); reschedule();
      if (patch.enabled === true && !cache[id]) void refresh({ id });
      return true;
    },
    remove(id: string): boolean {
      const before = cals;
      cals = cals.filter((x) => x.id !== id);
      if (cals.length === before.length) return false;
      if (!saveCals()) { cals = before; changed(); return false; } // chưa xóa được khỏi đĩa: vẫn hiện để người dùng thử lại
      // Bản sao lưu còn giữ link (đã mã hóa) của lịch vừa xóa: bỏ nó rồi tạo lại từ danh sách mới.
      attempt("bản sao danh sách lịch", () => { rmSync(`${FILE}.bak`, { force: true }); writeJsonAtomic(FILE, { version: 1, calendars: cals }, { mode: 0o600 }); });
      secrets.delete(id); delete cache[id]; rt.delete(id);
      dismissed = new Set([...dismissed].filter((k) => !k.startsWith(`${id}|`)));
      for (const k of [...overrides.keys()]) if (k.startsWith(`${id}|`)) overrides.delete(k);
      missedList = missedList.filter((m) => !m.key.startsWith(`${id}|`));
      saveCache(); saveDismissed(); saveExtras(); changed(); reschedule();
      return true;
    },
    /** Mở link họp của sự kiện (theo khóa, không nhận URL từ renderer). Kiểm whitelist lại ngay trước khi mở. */
    join(key: string): boolean {
      const it = allItems().find((x) => x.key === key);
      if (!it?.join || !isAllowedMeetingUrl(it.join.url)) return false;
      d.openExternal(it.join.url);
      if (!dismissed.has(key)) { dismissed.add(key); saveDismissed(); changed(); }
      return true;
    },
    /** Bỏ qua nhắc của một lần họp: không nhắc lại (kể cả sau khi mở lại app). */
    dismiss(key: string): boolean {
      if (!allItems().some((x) => x.key === key)) return false;
      dismissed = pruneDismissed(dismissed, d.now());
      dismissed.add(key); saveDismissed(); changed();
      return true;
    },
    /** Hoãn một lời nhắc: 1/5/10 phút hoặc "free" (nhắc lại khi hồ sơ yên lặng kết thúc). */
    snooze(key: string, choice: SnoozeChoice): boolean {
      const it = allItems().find((x) => x.key === key);
      if (!it || !(choice === 1 || choice === 5 || choice === 10 || choice === "free")) return false;
      const t = snoozeUntil(choice, d.now());
      if (t === undefined) freeSnoozed.add(key); else { snoozedUntil.set(key, t); wakeHint = t; }
      changed(); reschedule();
      return true;
    },
    /** "Tôi không họp": ghi nhớ sự kiện này và học theo uid (hai lần thì lần sau chỉ coi là "có thể"). */
    notMeeting(key: string): boolean {
      const it = allItems().find((x) => x.key === key);
      if (!it) return false;
      notMeeting.add(key);
      learned = learnNotMeeting(notMeetingCounts, `${it.calId}|${it.uid}`);
      saveExtras(); changed();
      return true;
    },
    missed: (): MissedMeeting[] => missedList,
    dismissMissed(key: string): boolean {
      const had = missedList.some((m) => m.key === key);
      if (!had) return false;
      dismissed = pruneDismissed(dismissed, d.now()); dismissed.add(key); saveDismissed();
      missedList = missedList.filter((m) => m.key !== key);
      changed();
      return true;
    },
    conflicts: () => findConflicts(allItems().filter((x) => x.end > d.now())),
    /** Dòng thời gian hôm nay. `tasks` do tài khoản (Google Tasks, To Do) cung cấp. */
    today(tasks: Parameters<typeof buildTimeline>[0]["tasks"] = acctTasks): TimelineEntry[] {
      const now = d.now();
      const items = applyPrivacy(allItems(), privacyOn(), busyLabel());
      return buildTimeline({ items, tasks: [...tasks, ...extra.localTasks()], reminders: plan(allItems(), now).active, conflicts: findConflicts(allItems()), now });
    },
    /** Thẻ Chuẩn bị (từ 5 phút trước giờ họp tới khi bắt đầu). `inboxHints` do người tích hợp cấp từ Hộp thư. */
    prepare(key: string, inboxHints: Array<{ senderName: string; unread: number }> = []): PrepareCard | null {
      const it = allItems().find((x) => x.key === key);
      if (!it || d.settings().prepareCard === false || !prepareCardDue(it, d.now())) return null;
      const priv = applyPrivacy([it], privacyOn(), busyLabel())[0]!;
      return buildPrepareCard(priv, { inboxHints, links: privacyOn() ? [] : it.links ?? [] });
    },
    /** Ghi đè nhắc theo từng sự kiện (khóa calId|uid); null = xóa. */
    override(uidKey: string, ov: EventOverride | null): boolean {
      if (!/^[a-f0-9]{16}\|.{1,500}$/.test(uidKey) && !/^[a-z0-9:_-]{1,64}\|.{1,500}$/i.test(uidKey)) return false;
      if (ov === null) overrides.delete(uidKey);
      else {
        const clean: EventOverride = {};
        if (Array.isArray(ov.offsets)) clean.offsets = ov.offsets.filter((x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 10_080).slice(0, 8);
        if (typeof ov.travelMin === "number" && Number.isFinite(ov.travelMin)) clean.travelMin = Math.max(0, Math.min(240, Math.round(ov.travelMin)));
        if (typeof ov.starred === "boolean") clean.starred = ov.starred;
        if (overrides.size >= 2000 && !overrides.has(uidKey)) return false;
        overrides.set(uidKey, clean);
      }
      saveExtras(); changed(); reschedule();
      return true;
    },
    tzChange: (): TimezoneChange | null => tzChange,
    accounts: (): CalendarAccountSummary[] => d.accounts?.accounts() ?? [],
    tasks: (): TaskItem[] => acctTasks,
    async connect(provider: "google" | "graph" | "caldav", opts?: ConnectOpts): Promise<ConnectResult> {
      if (!d.accounts) return { ok: false, error: "not-configured" };
      const r = await d.accounts.connect(provider, opts);
      if (r.ok) { acctSummaries = d.accounts.accounts(); changed(); void syncAccounts(true, r.accountId); }
      return r;
    },
    async disconnect(accountId: string): Promise<boolean> {
      if (!d.accounts) return false;
      const ok = await d.accounts.disconnect(accountId);
      for (const k of [...acctItems.keys()]) if (k.startsWith(`${accountId}\u0000`)) acctItems.delete(k);
      acctTasks = d.accounts.tasks(); acctSummaries = d.accounts.accounts(); acctNext.delete(accountId);
      changed(); reschedule();
      return ok;
    },
    toggleCalendar(accountId: string, calendarId: string, enabled: boolean): boolean {
      if (!d.accounts) return false;
      const ok = d.accounts.toggleCalendar(accountId, calendarId, enabled);
      if (ok) { if (!enabled) acctItems.delete(`${accountId}\u0000${calendarId}`); acctSummaries = d.accounts.accounts(); changed(); if (enabled) void syncAccounts(true, accountId); }
      return ok;
    },
    async completeTask(accountId: string, id: string): Promise<boolean> {
      if (!d.accounts) return false;
      const ok = await d.accounts.completeTask(accountId, id);
      if (ok) { acctTasks = d.accounts.tasks(); changed(); }
      return ok;
    },
    taskToken: async (provider: "google" | "graph"): Promise<string | null> => (await d.accounts?.taskToken(provider)) ?? null,
    dismissTz(): boolean { if (!tzChange) return false; tzDismissed = tzChange.to; tzChange = null; saveExtras(); changed(); return true; },
    /** Máy vừa dậy / đồng hồ đổi: kiểm họp đã lỡ và tính lại ngay. */
    wake(reason: "resume" | "change" = "resume") { tick(reason); },
    /** Cho Trợ lý: sự kiện trong `hours` giờ tới (tôn trọng chế độ riêng tư). */
    upcoming: (hours: number): UpcomingEvent[] => upcoming(applyPrivacy(allItems(), privacyOn(), busyLabel()), d.now(), hours),
    /** Xóa toàn bộ dữ liệu lịch trên máy. */
    wipe() {
      if (d.accounts) for (const a of d.accounts.accounts()) void d.accounts.disconnect(a.id);
      acctItems.clear(); acctTasks = []; acctSummaries = []; acctNext.clear();
      cals = []; secrets.clear(); rt.clear(); dismissed = new Set();
      for (const k of Object.keys(cache)) delete cache[k];
      overrides.clear(); notMeeting.clear(); notMeetingCounts.clear(); learned = new Set(); missedList = []; missedTapped.clear(); snoozedUntil.clear(); freeSnoozed = new Set();
      // Gồm cả bản sao lưu, bản tạm và bản hỏng giữ lại (`<tệp>.bak`, `.corrupt`…).
      const own = [FILE, CACHE, DISMISSED, EXTRAS].map((f) => basename(f));
      let names: string[] = [];
      try { names = readdirSync(d.dataDir); } catch { /* chưa có thư mục */ }
      for (const n of names) if (own.some((o) => n === o || n.startsWith(`${o}.`))) { try { unlinkSync(join(d.dataDir, n)); } catch { /* đang bị giữ */ } }
      changed(); reschedule();
    },
  };
}

export type CalendarService = ReturnType<typeof createCalendarService>;

// ---------------- Gắn với Electron ----------------

let service: CalendarService | undefined;
let accountEngine: AccountEngine | undefined;
let quitFlushBound = false;
let settingsSource: () => CalSettings = () => ({ remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" });
let changeSink: (s: CalendarState) => void = () => {};
let logSink: (m: string) => void = (m) => console.log(`[calendar] ${m}`);

/** features/calendar.ts gọi khi đăng ký IPC để nối cài đặt + kênh đẩy sự kiện. */
export function bindCalendar(o: { settings(): CalSettings; onChange(s: CalendarState): void; log(m: string): void }) {
  settingsSource = o.settings; changeSink = o.onChange; logSink = o.log;
}

/** Mức chắc chắn "đang họp" mới nhất (module hồ sơ M4 đọc, không dựng lại cả trạng thái lịch). */
const latestMeeting: { certainty: "none" | "possible" | "certain" } = { certainty: "none" };
export const getMeetingCertainty = (): "none" | "possible" | "certain" => latestMeeting.certainty;

/** Tín hiệu hệ thống do index/module khác cấp (features/calendar.ts nối): hồ sơ yên lặng và mic/camera. */
const extra = { quiet: (): boolean => false, callActive: (): boolean => false, localTasks: (): TaskItem[] => [] };
export function bindCalendarSignals(o: { quiet(): boolean; callActive(): boolean; localTasks?(): TaskItem[] }) { extra.quiet = o.quiet; extra.callActive = o.callActive; if (o.localTasks) extra.localTasks = o.localTasks; }

let resumeHook: (() => void) | undefined;
function watchPower() {
  if (resumeHook) return;
  resumeHook = () => { service?.wake("resume"); };
  try { powerMonitor.on("resume", resumeHook); powerMonitor.on("unlock-screen", resumeHook); } catch { /* chưa sẵn sàng */ }
}
function unwatchPower() {
  if (!resumeHook) return;
  try { powerMonitor.removeListener("resume", resumeHook); powerMonitor.removeListener("unlock-screen", resumeHook); } catch { /* đang tắt */ }
  resumeHook = undefined;
}

export function getCalendarService(): CalendarService {
  service ??= createCalendarService({
    dataDir: DATA_DIR,
    crypto: { available: () => seal.availableNow(), encrypt: (s) => seal.seal(s), decrypt: (s) => seal.open(s) },
    fetch: fetchIcs,
    now: Date.now,
    openExternal: (u) => { openExternalSafe(u, { schemes: ["https:"] }); },
    settings: () => settingsSource(),
    codec: dataCodec,
    onChange: (s) => changeSink(s),
    log: (m) => logSink(m),
    quiet: () => extra.quiet(),
    callActive: () => extra.callActive(),
    zone: () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } },
    accounts: (accountEngine ??= createAccountEngine({
      dataDir: DATA_DIR,
      box: { available: () => seal.availableNow(), encrypt: (x) => seal.seal(x), decrypt: (x) => seal.open(x) },
      openExternal: (u) => { if (/^https:\/\//i.test(u)) void shell.openExternal(u); },
      now: Date.now,
      clients: () => { const s = settingsSource(); return { googleClientId: s.googleClientId ?? "", googleClientSecret: s.googleClientSecret ?? "", msClientId: s.msClientId ?? "" }; },
      log: (m) => logSink(m),
    })),
  });
  if (accountEngine && !quitFlushBound) { quitFlushBound = true; const eng = accountEngine; registerQuitFlush(() => eng.flushed()); } // token vừa làm mới phải xuống đĩa trước khi thoát
  return service;
}

/** Cho Trợ lý (A/B) dùng sau: sự kiện sắp tới, đã áp chế độ riêng tư. */
export const calendar = { getUpcoming: (hours = 24): UpcomingEvent[] => getCalendarService().upcoming(hours) };

/** Module nền đăng ký với ModuleHost (id trùng src/main/modules/index.ts). Dịch vụ tạo lười khi module start. */
export const mainModule: MainModule | null = {
  id: "calendar",
  requiredPermissions: PERMS,
  start: (c) => { getCalendarService().mainModule.start(c); watchPower(); },
  stop: () => { unwatchPower(); service?.mainModule.stop(); },
};
