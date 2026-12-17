import type { BreakDue, BreakKind, EntSettings, PlayRecord } from "./ent-types";

/**
 * Lõi thuần của gói Game (M5): theo dõi phiên chơi, nhắc nghỉ, dữ liệu tóm tắt sau game.
 * Không I/O, không Date.now: mọi hàm nhận `now` (ms UTC). Chỉ dùng `new Date(ms)` để tính NGÀY ĐỊA PHƯƠNG.
 * Trạng thái tuần tự hóa được (JSON) để người tích hợp lưu qua lần khởi động lại.
 */

// ================================================================ Theo dõi phiên chơi

/** Phiên ngắn hơn ngưỡng này bị bỏ (mở nhầm, màn hình khởi động). */
export const MIN_SESSION_MS = 30_000;
/** Thoát rồi vào lại CÙNG exe trong khoảng này thì ghép làm một phiên (Alt+Tab, game sập rồi mở lại). */
export const MERGE_GAP_MS = 20_000;
export const MAX_HISTORY = 30;
/** Giữ tổng thời gian chơi theo ngày bấy nhiêu ngày gần nhất. */
export const MAX_DAYS = 14;

export type PlayEvent =
  /** Bắt đầu một phiên mới (chưa biết có đủ 30 s hay không). */
  | { type: "enter"; record: PlayRecord }
  /** Vào lại cùng exe trong thời gian ghép: phiên cũ tiếp tục (record là phiên gốc, không có `to`). */
  | { type: "resume"; record: PlayRecord }
  /** Phiên đã kết thúc hẳn (qua thời gian ghép, đủ dài) và đã vào lịch sử. */
  | { type: "exit"; record: PlayRecord; durationMs: number }
  /** Phiên quá ngắn: bỏ, không vào lịch sử, không cộng thời gian. */
  | { type: "discard"; record: PlayRecord };

export interface PlayTrackerSnapshot {
  v: 1;
  /** Cũ → mới. */
  history: PlayRecord[];
  /** Phiên đang mở (đang ở game khi lưu). */
  current?: PlayRecord;
  /** Phiên vừa thoát, đang chờ hết thời gian ghép. */
  pending?: PlayRecord;
  /** Lần cuối thấy đang ở game (ms); dùng để chốt `to` chính xác. */
  lastInGame?: number;
  /** Tổng ms chơi theo ngày địa phương "YYYY-MM-DD" (chỉ phiên đã chốt). */
  days: Record<string, number>;
}

export interface PlayTracker {
  /**
   * Gọi định kỳ (vài giây/lần) hoặc khi trạng thái đổi. `exe`/`name` chỉ cần khi inGame.
   * Trả các sự kiện phát sinh (thường rỗng).
   */
  update(now: number, inGame: boolean, exe?: string, name?: string): PlayEvent[];
  /** Phiên đang mở (đang ở game); không gồm phiên đang chờ ghép. */
  current(): PlayRecord | undefined;
  /** Tổng thời gian chơi trong ngày địa phương chứa `now` (gồm cả phần đang chạy). */
  todayMs(now: number): number;
  /** Số phiên đã chốt trong ngày địa phương chứa `now` (còn trong 30 phiên gần nhất). */
  sessionsToday(now: number): number;
  /** Mới → cũ, tối đa 30. */
  history(): PlayRecord[];
  clearHistory(): void;
  snapshot(): PlayTrackerSnapshot;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const exeKey = (s: string): string => s.trim().toLowerCase().replace(/\.exe$/, "");

function cleanRecord(v: unknown): PlayRecord | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.exe !== "string" || !r.exe || !isNum(r.from)) return undefined;
  const rec: PlayRecord = { exe: r.exe.slice(0, 64), name: typeof r.name === "string" ? r.name.slice(0, 120) : r.exe.slice(0, 64), from: r.from };
  if (isNum(r.to)) rec.to = Math.max(r.to, r.from);
  return rec;
}

/** Khóa ngày địa phương "YYYY-MM-DD". */
export function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** 00:00 địa phương của ngày chứa `ms`, và 00:00 ngày kế (xử lý đúng ngày chuyển giờ mùa hè). */
export function localDayBounds(ms: number): { start: number; end: number } {
  const d = new Date(ms);
  return { start: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
}
/** Tách [from,to) theo ngày địa phương: khóa ngày → ms. */
export function splitByLocalDay(from: number, to: number): Record<string, number> {
  const out: Record<string, number> = {};
  let t = from;
  let guard = 0;
  while (t < to && guard++ < 400) {
    const b = localDayBounds(t);
    const seg = Math.min(to, b.end) - t;
    if (seg > 0) { const k = localDayKey(t); out[k] = (out[k] ?? 0) + seg; }
    t = b.end;
  }
  return out;
}

export function createPlayTracker(init?: unknown): PlayTracker {
  let history: PlayRecord[] = [];
  let current: PlayRecord | undefined;
  let pending: PlayRecord | undefined;
  let lastInGame: number | undefined;
  let days: Record<string, number> = {};

  if (init && typeof init === "object") {
    const s = init as Partial<PlayTrackerSnapshot>;
    if (Array.isArray(s.history)) history = s.history.map(cleanRecord).filter((r): r is PlayRecord => !!r && r.to !== undefined).slice(-MAX_HISTORY);
    const cur = cleanRecord(s.current);
    if (cur) { current = { exe: cur.exe, name: cur.name, from: cur.from }; }
    const pen = cleanRecord(s.pending);
    if (pen && pen.to !== undefined) pending = pen;
    if (isNum(s.lastInGame)) lastInGame = s.lastInGame;
    if (s.days && typeof s.days === "object") {
      for (const [k, v] of Object.entries(s.days)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && isNum(v) && v > 0) days[k] = v;
    }
  }

  const prune = () => {
    const keys = Object.keys(days).sort();
    while (keys.length > MAX_DAYS) delete days[keys.shift()!];
  };
  const addDays = (from: number, to: number) => {
    for (const [k, v] of Object.entries(splitByLocalDay(from, to))) days[k] = (days[k] ?? 0) + v;
    prune();
  };
  /** Chốt phiên đang chờ: đủ dài thì vào lịch sử, ngắn thì bỏ. */
  const finalize = (out: PlayEvent[]) => {
    const p = pending; pending = undefined;
    if (!p || p.to === undefined) return;
    const dur = p.to - p.from;
    if (dur < MIN_SESSION_MS) { out.push({ type: "discard", record: p }); return; }
    history.push(p);
    if (history.length > MAX_HISTORY) history = history.slice(-MAX_HISTORY);
    addDays(p.from, p.to);
    out.push({ type: "exit", record: p, durationMs: dur });
  };

  const overlap = (r: PlayRecord | undefined, endFallback: number, b: { start: number; end: number }): number => {
    if (!r) return 0;
    const to = r.to ?? endFallback;
    return Math.max(0, Math.min(to, b.end) - Math.max(r.from, b.start));
  };

  return {
    update(now, inGame, exe, name) {
      const out: PlayEvent[] = [];
      // Phiên mở nhưng đã tắt từ lần chạy trước (khôi phục từ snapshot): cứ để nhánh !inGame chốt theo lastInGame.
      if (pending && !inGame && pending.to !== undefined && now - pending.to > MERGE_GAP_MS) finalize(out);
      if (inGame) {
        const key = exeKey(exe ?? "");
        if (!key) return out; // thiếu tên tiến trình: không biết là game nào, giữ nguyên trạng thái
        const display = (name ?? "").trim() || key;
        if (current && exeKey(current.exe) !== key) {
          // Đổi sang game khác ngay (không qua trạng thái "không game"): chốt phiên cũ rồi mở phiên mới.
          const end = Math.max(current.from, Math.min(now, lastInGame ?? now));
          if (pending) finalize(out);
          pending = { ...current, to: end }; current = undefined; finalize(out);
        }
        if (!current) {
          if (pending && exeKey(pending.exe) === key && pending.to !== undefined && now - pending.to <= MERGE_GAP_MS) {
            const { to: _to, ...rest } = pending; void _to;
            current = rest; pending = undefined;
            out.push({ type: "resume", record: { ...current } });
          } else {
            if (pending) finalize(out);
            current = { exe: key, name: display, from: now };
            out.push({ type: "enter", record: { ...current } });
          }
        }
        lastInGame = now;
        return out;
      }
      if (current) {
        const end = Math.max(current.from, Math.min(now, lastInGame ?? now));
        if (pending) finalize(out);
        pending = { ...current, to: end }; current = undefined;
        if (now - end > MERGE_GAP_MS) finalize(out);
      }
      return out;
    },
    current: () => (current ? { ...current } : undefined),
    todayMs(now) {
      const b = localDayBounds(now);
      let t = days[localDayKey(now)] ?? 0;
      // Phiên đang chờ ghép chỉ tính khi chắc chắn đủ dài (nếu ngắn sẽ bị bỏ).
      if (pending && pending.to !== undefined && pending.to - pending.from >= MIN_SESSION_MS) t += overlap(pending, now, b);
      if (current) t += overlap(current, now, b);
      return t;
    },
    sessionsToday(now) {
      const b = localDayBounds(now);
      return history.filter((r) => r.to !== undefined && r.to > b.start && r.from < b.end).length;
    },
    history: () => history.slice().reverse().map((r) => ({ ...r })),
    clearHistory() { history = []; days = {}; },
    snapshot() {
      const s: PlayTrackerSnapshot = { v: 1, history: history.map((r) => ({ ...r })), days: { ...days } };
      if (current) s.current = { ...current };
      if (pending) s.pending = { ...pending };
      if (lastInGame !== undefined) s.lastInGame = lastInGame;
      return s;
    },
  };
}

// ================================================================ Tóm tắt sau game

export interface GameDigest {
  /** Thời lượng phiên vừa kết thúc. */
  durationMs: number;
  name: string;
  /** Tổng thời gian chơi trong ngày (gồm phiên này). */
  todayMs: number;
  /** Số phiên trong ngày (gồm phiên này); 0 nếu không biết. */
  sessionsToday: number;
}
/** Chỉ dựng CẤU TRÚC; giao diện tự ghép chữ (có i18n). Phần tin bỏ lỡ do người tích hợp lấy từ hộp thư. */
export function gameDigestText(record: PlayRecord, stats: { todayMs: number; sessionsToday?: number }): GameDigest {
  const durationMs = Math.max(0, (record.to ?? record.from) - record.from);
  return { durationMs, name: record.name || record.exe, todayMs: Math.max(durationMs, stats.todayMs), sessionsToday: Math.max(0, Math.trunc(stats.sessionsToday ?? 0)) };
}

// ================================================================ Nhắc nghỉ

export type BreakSettings = EntSettings["game"]["breaks"];
export const BREAK_KINDS: readonly BreakKind[] = ["rest", "eyes", "water"]; // thứ tự ưu tiên khi gộp
/** Vắng/khóa máy từ ngần này trở lên thì coi như đã nghỉ thật: đặt lại đồng hồ "liên tục" (nghỉ, mắt). */
export const BREAK_RESET_IDLE_MS = 5 * 60_000;
/** Khoảng cách tối thiểu giữa hai lần phát nhắc (các mục còn lại chờ tiếp). */
export const BREAK_MIN_GAP_MS = 2 * 60_000;
/** Khoảng trống giữa hai tick lớn hơn mức này (máy ngủ, ứng dụng không chạy) không được tính là thời gian dùng máy. */
export const BREAK_MAX_TICK_MS = 90_000;

export interface BreakContext {
  /** Người dùng đang ngồi ở máy: máy không khóa và không vắng (do người tích hợp suy ra từ idle/lock). */
  active: boolean;
  inGame: boolean;
  /** Đang ở màn hình chờ/menu trong game hoặc idle trong game: cho phép phát dù inGame. */
  lobby?: boolean;
}
export interface BreakNotice { kinds: BreakKind[]; at: number }
export interface BreakTick {
  /** Có = hiện MỘT nhắc gộp các loại này. */
  notice?: BreakNotice;
  /** Đang chờ (hoãn vì đang trong game, hoặc người dùng vắng, hoặc giãn cách). */
  held: BreakDue[];
}
export interface BreakSnapshot {
  v: 1;
  /** Mili-giây dùng máy từ lần nhắc/xong gần nhất (có thể âm sau khi báo lại). */
  elapsed: Record<BreakKind, number>;
  /** Lúc loại nhắc đến hạn mà chưa phát được. */
  pending: Partial<Record<BreakKind, number>>;
  lastTick?: number;
  lastActive: boolean;
  /** Bắt đầu chuỗi không hoạt động hiện tại. */
  inactiveSince?: number;
  lastNoticeAt?: number;
}
export interface BreakScheduler {
  tick(now: number, ctx: BreakContext): BreakTick;
  /** Người dùng báo lại: nhắc lại sau `minutes` phút DÙNG MÁY. Gỡ khỏi hàng chờ. */
  snooze(kind: BreakKind, minutes: number, now: number): boolean;
  /** Người dùng đã nghỉ/uống nước: đặt lại đồng hồ loại này. */
  done(kind: BreakKind, now: number): boolean;
  /** Mục đang chờ phát. */
  held(): BreakDue[];
  /** Ước tính giờ đến hạn kế tiếp của từng loại bật (giả sử tiếp tục dùng máy). */
  upcoming(now: number): BreakDue[];
  /** Đổi cài đặt: loại bị tắt thì xóa trạng thái; loại mới bật bắt đầu từ 0. */
  configure(settings: BreakSettings): void;
  snapshot(): BreakSnapshot;
}

const intervalMs = (s: BreakSettings, k: BreakKind): number | undefined => {
  const c = k === "water" ? s.water : k === "eyes" ? s.eyes : s.rest;
  if (!c.enabled) return undefined;
  const min = k === "rest" ? (c as BreakSettings["rest"]).afterMin : (c as BreakSettings["water"]).everyMin;
  return isNum(min) && min > 0 ? Math.round(min * 60_000) : undefined;
};

export function createBreakScheduler(settings: BreakSettings, init?: unknown): BreakScheduler {
  let cfg = settings;
  const elapsed: Record<BreakKind, number> = { water: 0, eyes: 0, rest: 0 };
  const pending: Partial<Record<BreakKind, number>> = {};
  let lastTick: number | undefined;
  let lastActive = true;
  let inactiveSince: number | undefined;
  let lastNoticeAt: number | undefined;

  if (init && typeof init === "object") {
    const s = init as Partial<BreakSnapshot>;
    for (const k of BREAK_KINDS) {
      const e = s.elapsed?.[k]; if (isNum(e)) elapsed[k] = e;
      const p = s.pending?.[k]; if (isNum(p)) pending[k] = p;
    }
    if (isNum(s.lastTick)) lastTick = s.lastTick;
    if (typeof s.lastActive === "boolean") lastActive = s.lastActive;
    if (isNum(s.inactiveSince)) inactiveSince = s.inactiveSince;
    if (isNum(s.lastNoticeAt)) lastNoticeAt = s.lastNoticeAt;
  }

  const heldList = (): BreakDue[] => BREAK_KINDS.filter((k) => pending[k] !== undefined && intervalMs(cfg, k) !== undefined).map((k) => ({ kind: k, dueAt: pending[k]! }));

  return {
    tick(now, ctx) {
      const prev = lastTick;
      const dt = prev === undefined ? 0 : now - prev;
      // Đồng hồ chạy khi cả hai đầu khoảng đều "đang dùng máy" và khoảng không quá dài.
      if (prev !== undefined && dt > 0 && dt <= BREAK_MAX_TICK_MS && lastActive && ctx.active) {
        for (const k of BREAK_KINDS) elapsed[k] += dt;
      }
      // Vắng đủ dài (kể cả khi người tích hợp không tick suốt lúc máy ngủ) = đã nghỉ thật: đặt lại đồng hồ "liên tục".
      if (!ctx.active && inactiveSince === undefined) inactiveSince = prev !== undefined && lastActive ? prev : now;
      const away = inactiveSince !== undefined ? now - inactiveSince : prev !== undefined && dt > BREAK_RESET_IDLE_MS ? dt : 0;
      if (away >= BREAK_RESET_IDLE_MS) { elapsed.rest = 0; elapsed.eyes = 0; delete pending.rest; delete pending.eyes; }
      if (ctx.active) inactiveSince = undefined;
      lastTick = now; lastActive = ctx.active;

      // Loại nào đến hạn thì vào hàng chờ (một lần).
      for (const k of BREAK_KINDS) {
        const iv = intervalMs(cfg, k);
        if (iv === undefined) { delete pending[k]; continue; }
        if (pending[k] === undefined && elapsed[k] >= iv) pending[k] = now - (elapsed[k] - iv);
      }

      let notice: BreakNotice | undefined;
      const canShow = ctx.active && (!ctx.inGame || ctx.lobby === true);
      const waiting = BREAK_KINDS.filter((k) => pending[k] !== undefined);
      if (canShow && waiting.length > 0 && (lastNoticeAt === undefined || now - lastNoticeAt >= BREAK_MIN_GAP_MS || now < lastNoticeAt)) {
        notice = { kinds: waiting, at: now };
        for (const k of waiting) { delete pending[k]; elapsed[k] = 0; }
        if (waiting.includes("rest")) elapsed.eyes = 0; // nghỉ dài cũng là nghỉ mắt
        lastNoticeAt = now;
      }
      return notice ? { notice, held: heldList() } : { held: heldList() };
    },
    snooze(kind, minutes, _now) {
      void _now;
      const iv = intervalMs(cfg, kind);
      if (iv === undefined || !isNum(minutes) || minutes <= 0) return false;
      delete pending[kind];
      elapsed[kind] = iv - Math.round(Math.min(minutes, 24 * 60) * 60_000);
      return true;
    },
    done(kind, _now) {
      void _now;
      if (intervalMs(cfg, kind) === undefined) return false;
      delete pending[kind]; elapsed[kind] = 0;
      if (kind === "rest") elapsed.eyes = 0;
      return true;
    },
    held: heldList,
    upcoming(now) {
      const out: BreakDue[] = [];
      for (const k of BREAK_KINDS) {
        const iv = intervalMs(cfg, k);
        if (iv === undefined) continue;
        out.push({ kind: k, dueAt: pending[k] ?? now + Math.max(0, iv - elapsed[k]) });
      }
      return out.sort((a, b) => a.dueAt - b.dueAt);
    },
    configure(s) {
      const before = cfg; cfg = s;
      for (const k of BREAK_KINDS) {
        if (intervalMs(s, k) === undefined) { delete pending[k]; elapsed[k] = 0; }
        else if (intervalMs(before, k) === undefined) elapsed[k] = 0;
        else if (pending[k] !== undefined && elapsed[k] < intervalMs(s, k)!) delete pending[k]; // tăng chu kỳ: chưa đến hạn nữa
      }
    },
    snapshot() {
      const s: BreakSnapshot = { v: 1, elapsed: { ...elapsed }, pending: { ...pending }, lastActive };
      if (lastTick !== undefined) s.lastTick = lastTick;
      if (inactiveSince !== undefined) s.inactiveSince = inactiveSince;
      if (lastNoticeAt !== undefined) s.lastNoticeAt = lastNoticeAt;
      return s;
    },
  };
}
