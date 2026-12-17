import { safeStorage, shell } from "electron";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { request as httpsRequest, type Agent } from "node:https";
import { join } from "node:path";
import {
  activeReminders, applyPrivacy, currentMeeting, maskUrl, nextBackoffMs, nextWakeAt, normalizeIcalUrl, pruneDismissed, reminderPriority, toItems, upcoming,
  type AddError, type CalendarState, type CalErrorCode, type CalItem, type CalStatus, type FetchErrorCode, type UpcomingEvent,
} from "../../core/calendar-model";
import { expand, parseIcs } from "../../core/ical";
import { isAllowedMeetingUrl } from "../../core/meeting-link";
import { DATA_DIR } from "../paths";
import type { MainModule, ModuleContext } from "./host";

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

export interface CalSettings { remindMin: number; refreshMin: number; hideTitlesPrivate: boolean; dndInMeeting: boolean; privacy: boolean; language: "vi" | "en" }

export interface Crypto { available(): boolean; encrypt(s: string): string; decrypt(s: string): string }

export interface ServiceDeps {
  dataDir: string;
  crypto: Crypto;
  fetch(url: string, o: FetchOpts): Promise<FetchResult>;
  now(): number;
  openExternal(url: string): void;
  settings(): CalSettings;
  onChange(s: CalendarState): void;
  log(m: string): void;
}

interface StoredCal { id: string; name: string; color: string; enabled: boolean; enc: string; masked: string }
interface CacheEntry { fetchedAt: number; etag?: string; lastModified?: string; items: CalItem[] }
interface Runtime { status: CalStatus; error?: CalErrorCode; httpStatus?: number; failures: number; nextAt: number }

export const MAX_CALENDARS = 20;
const HORIZON_MS = 14 * 86_400_000;
const PAST_MS = 86_400_000;
export const CAL_ID_RE = /^[a-f0-9]{16}$/;
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const PERMS = [
  "Mạng: chỉ tải các link iCal bạn dán (https), mỗi 15 phút. Link lưu mã hóa bằng kho khóa của hệ điều hành; lịch tạm lưu ~/.agent-island/calendar-cache.json (tiêu đề, giờ, địa điểm, link họp).",
];

const readJson = <T,>(file: string, fb: T): T => { try { return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : fb; } catch { return fb; } };
function writeJson(file: string, data: unknown) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  renameSync(tmp, file);
}

export function createCalendarService(d: ServiceDeps) {
  const FILE = join(d.dataDir, "calendars.json");
  const CACHE = join(d.dataDir, "calendar-cache.json");
  const DISMISSED = join(d.dataDir, "calendar-dismissed.json");
  try { mkdirSync(d.dataDir, { recursive: true }); } catch { /* đã có */ }

  const rawCals = readJson<{ calendars?: unknown }>(FILE, {}).calendars;
  let cals: StoredCal[] = Array.isArray(rawCals)
    ? (rawCals as StoredCal[]).filter((c) => !!c && typeof c === "object" && CAL_ID_RE.test(c.id) && typeof c.enc === "string").slice(0, MAX_CALENDARS)
      .map((c) => ({ id: c.id, enc: c.enc, name: String(c.name ?? "").slice(0, 60), color: COLOR_RE.test(c.color) ? c.color : "#4f8cff", enabled: c.enabled !== false, masked: String(c.masked ?? "••••").slice(0, 200) }))
    : [];
  const cache: Record<string, CacheEntry> = {};
  const rawCache = readJson<Record<string, CacheEntry>>(CACHE, {});
  for (const c of cals) { const e = rawCache[c.id]; if (e && Array.isArray(e.items) && typeof e.fetchedAt === "number") cache[c.id] = e; }
  const dismissedRaw = readJson<unknown>(DISMISSED, []);
  let dismissed = pruneDismissed(new Set(Array.isArray(dismissedRaw) ? dismissedRaw.filter((x): x is string => typeof x === "string").slice(0, 2000) : []), d.now());
  const rt = new Map<string, Runtime>();
  const runtime = (id: string) => { let r = rt.get(id); if (!r) rt.set(id, (r = { status: "idle", failures: 0, nextAt: 0 })); return r; };
  const secrets = new Map<string, string>(); // id → link bản rõ, chỉ trong bộ nhớ main

  let ctx: ModuleContext | undefined;
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  let liveKeys = new Set<string>();
  const firstSeen = new Map<string, number>();

  const saveCals = () => writeJson(FILE, { version: 1, calendars: cals });
  const saveCache = () => writeJson(CACHE, cache);
  const saveDismissed = () => writeJson(DISMISSED, [...dismissed]);

  const secretOf = (c: StoredCal): string | undefined => {
    let s = secrets.get(c.id);
    if (s) return s;
    try { s = d.crypto.decrypt(c.enc); } catch { return undefined; }
    secrets.set(c.id, s);
    return s;
  };

  const allItems = (): CalItem[] => {
    const out: CalItem[] = [];
    for (const c of cals) if (c.enabled) for (const it of cache[c.id]?.items ?? []) out.push({ ...it, color: c.color });
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
  };
  const lang = () => d.settings().language === "en" ? "en" : "vi";
  const privacyOn = () => { const s = d.settings(); return s.privacy && s.hideTitlesPrivate; };
  const busyLabel = () => (lang() === "en" ? "Busy" : "Bận");

  function state(): CalendarState {
    const now = d.now();
    const s = d.settings();
    const items = allItems().filter((x) => x.end > now - PAST_MS);
    const meeting = currentMeeting(items, now);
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
      reminders: activeReminders(items, now, s.remindMin, dismissed).map((x) => x.key),
      inMeeting: !!meeting,
      meetingKey: meeting?.key,
      loading: cals.some((c) => runtime(c.id).status === "loading"),
      encryption: d.crypto.available(),
      running,
      now,
    };
  }

  /** Đẩy hoạt động nhắc (mức 2) + dữ liệu tab + DND khi đang họp lên ModuleHost. */
  function publish(st: CalendarState) {
    if (!ctx) return;
    const now = d.now();
    const s = d.settings();
    ctx.setData(st);
    const byKey = new Map(st.items.map((x) => [x.key, x]));
    const next = new Set<string>();
    const fmt = new Intl.DateTimeFormat(lang() === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit" });
    for (const key of st.reminders) {
      const it = byKey.get(key);
      if (!it) continue;
      const ak = `remind:${key}`;
      next.add(ak);
      if (!firstSeen.has(ak)) firstSeen.set(ak, now);
      try { calendarTap.reminder?.({ key, title: it.title, start: it.start, end: it.end, allDay: it.allDay, location: it.location, joinable: !!it.join, at: now }); } catch { /* bỏ qua */ }
      const started = it.start <= now;
      const svc = it.join ? { teams: "Teams", meet: "Google Meet", zoom: "Zoom", webex: "Webex" }[it.join.service] : undefined;
      const lead = lang() === "en" ? (started ? "Started" : "Starts") : started ? "Đã bắt đầu" : "Bắt đầu";
      ctx.emit({
        // T-2 phút: mức 4 để không bị Không làm phiền nuốt và giữ notice có nút Tham gia (xem URGENT_MIN).
        key: ak, priority: reminderPriority(it, now), persistent: true, createdAt: firstSeen.get(ak),
        summary: { icon: "calendar", text: it.title || (lang() === "en" ? "Meeting" : "Cuộc họp"), sub: `${lead} ${fmt.format(it.start)}${svc ? ` · ${svc}` : ""}`, tone: "info", countdownTo: started ? undefined : it.start },
        data: { key, join: !!it.join },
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
    const url = secretOf(c);
    if (!url) { r.status = "error"; r.error = "decrypt"; r.failures++; r.nextAt = d.now() + nextBackoffMs(r.failures, d.settings().refreshMin); return; }
    r.status = "loading"; changed();
    const prev = cache[c.id];
    try {
      const res = await d.fetch(url, { etag: prev?.etag, lastModified: prev?.lastModified });
      const now = d.now();
      if (res.status === 304) { if (prev) prev.fetchedAt = now; }
      else {
        const parsed = parseIcs(res.body);
        const occ = expand(parsed, now - PAST_MS, now + HORIZON_MS);
        cache[c.id] = { fetchedAt: now, etag: res.etag, lastModified: res.lastModified, items: toItems(occ, c.id, c.color) };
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
    })().finally(() => { inflight = undefined; changed(); reschedule(); });
    return inflight;
  }

  function reschedule() {
    clearTimeout(timer);
    if (!running) return;
    const now = d.now();
    let at = now + 15 * 60_000;
    for (const c of cals) if (c.enabled) at = Math.min(at, runtime(c.id).nextAt || now);
    const wake = nextWakeAt(allItems(), now, d.settings().remindMin);
    if (wake !== undefined) at = Math.min(at, wake);
    timer = setTimeout(tick, Math.min(15 * 60_000, Math.max(1000, at - now)));
  }

  function tick() {
    try {
      changed();
      if (cals.some((c) => c.enabled && runtime(c.id).nextAt <= d.now())) void refresh();
      else reschedule();
    } catch (e) { d.log(`tick lỗi: ${(e as Error).message}`); reschedule(); }
  }

  const mainModule: MainModule = {
    id: "calendar",
    requiredPermissions: PERMS,
    start(c) { ctx = c; running = true; changed(); void refresh({ force: true }); },
    stop() {
      running = false; clearTimeout(timer);
      ctx = undefined; liveKeys = new Set(); firstSeen.clear();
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
        enabled: true, enc: d.crypto.encrypt(n.url), masked: maskUrl(n.url),
      };
      cals.push(c); secrets.set(id, n.url); saveCals(); changed();
      void refresh({ id });
      return { ok: true, id };
    },
    update(id: string, patch: { name?: string; color?: string; enabled?: boolean }): boolean {
      const c = cals.find((x) => x.id === id);
      if (!c) return false;
      if (typeof patch.name === "string") c.name = patch.name.trim().slice(0, 60);
      if (typeof patch.color === "string" && COLOR_RE.test(patch.color)) c.color = patch.color;
      if (typeof patch.enabled === "boolean") c.enabled = patch.enabled;
      saveCals(); changed(); reschedule();
      if (patch.enabled === true && !cache[id]) void refresh({ id });
      return true;
    },
    remove(id: string): boolean {
      const before = cals.length;
      cals = cals.filter((x) => x.id !== id);
      if (cals.length === before) return false;
      secrets.delete(id); delete cache[id]; rt.delete(id);
      dismissed = new Set([...dismissed].filter((k) => !k.startsWith(`${id}|`)));
      saveCals(); saveCache(); saveDismissed(); changed(); reschedule();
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
    /** Cho Trợ lý: sự kiện trong `hours` giờ tới (tôn trọng chế độ riêng tư). */
    upcoming: (hours: number): UpcomingEvent[] => upcoming(applyPrivacy(allItems(), privacyOn(), busyLabel()), d.now(), hours),
    /** Xóa toàn bộ dữ liệu lịch trên máy. */
    wipe() {
      cals = []; secrets.clear(); rt.clear(); dismissed = new Set();
      for (const k of Object.keys(cache)) delete cache[k];
      for (const f of [FILE, CACHE, DISMISSED]) { try { unlinkSync(f); } catch { /* không có */ } }
      changed(); reschedule();
    },
  };
}

export type CalendarService = ReturnType<typeof createCalendarService>;

// ---------------- Gắn với Electron ----------------

let service: CalendarService | undefined;
let settingsSource: () => CalSettings = () => ({ remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" });
let changeSink: (s: CalendarState) => void = () => {};
let logSink: (m: string) => void = (m) => console.log(`[calendar] ${m}`);

/** features/calendar.ts gọi khi đăng ký IPC để nối cài đặt + kênh đẩy sự kiện. */
export function bindCalendar(o: { settings(): CalSettings; onChange(s: CalendarState): void; log(m: string): void }) {
  settingsSource = o.settings; changeSink = o.onChange; logSink = o.log;
}

export function getCalendarService(): CalendarService {
  service ??= createCalendarService({
    dataDir: DATA_DIR,
    crypto: {
      available: () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } },
      encrypt: (s) => safeStorage.encryptString(s).toString("base64"),
      decrypt: (s) => safeStorage.decryptString(Buffer.from(s, "base64")),
    },
    fetch: fetchIcs,
    now: Date.now,
    openExternal: (u) => { void shell.openExternal(u); },
    settings: () => settingsSource(),
    onChange: (s) => changeSink(s),
    log: (m) => logSink(m),
  });
  return service;
}

/** Cho Trợ lý (A/B) dùng sau: sự kiện sắp tới, đã áp chế độ riêng tư. */
export const calendar = { getUpcoming: (hours = 24): UpcomingEvent[] => getCalendarService().upcoming(hours) };

/** Module nền đăng ký với ModuleHost (id trùng src/main/modules/index.ts). Dịch vụ tạo lười khi module start. */
export const mainModule: MainModule | null = {
  id: "calendar",
  requiredPermissions: PERMS,
  start: (c) => getCalendarService().mainModule.start(c),
  stop: () => service?.mainModule.stop(),
};
