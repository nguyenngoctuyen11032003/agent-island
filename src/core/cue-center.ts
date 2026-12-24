/**
 * Bộ điều phối âm báo DÙNG CHUNG cho mọi nguồn (phiên agent, trợ lý, điều khiển máy, hẹn giờ, lịch). Thuần: đồng hồ, hẹn giờ, cài đặt,
 * trạng thái "đang yên lặng" và hàm phát được đưa vào. Luật:
 *  - Dồn dập: tối đa một tiếng mỗi `CUE_GAP_MS`; riêng tin quan trọng hơn tiếng vừa phát được phát sau `CUE_STEP_MS` (cần bạn thắng xong).
 *  - Một sự kiện (khóa) chỉ kêu một lần.
 *  - Việc còn chờ bạn (`pending`): nhắc lại ở giây 20 và 60, ngừng ngay khi `settle` hoặc `pending()` trả false.
 *  - Không làm phiền: việc đang chờ được GIỮ, kêu một lần khi hết yên lặng; tin còn lại bỏ.
 *  - Vắng mặt: điều xảy ra khi bạn không chạm máy được kêu lại MỘT lần lúc bạn quay lại.
 */
import type { CueSound } from "./cue-synth";

export type CueId = CueSound;

export interface CueSettings {
  /** 0..100 */
  volume: number;
  need: boolean; done: boolean; error: boolean; stopped: boolean; limit: boolean; reminder: boolean;
  /** Nhắc lại khi việc cần bạn chưa được trả lời. */
  repeatNeed: boolean;
  /** Kêu lại một lần khi bạn quay lại sau lúc vắng mặt. */
  awayRecap: boolean;
  /** Việc chạy ngắn hơn ngần này giây thì không báo "xong". */
  doneMinSec: number;
}
export const DEFAULT_CUE_SETTINGS: Readonly<CueSettings> = { volume: 60, need: true, done: true, error: true, stopped: true, limit: true, reminder: true, repeatNeed: true, awayRecap: true, doneMinSec: 15 };

/** `enabled` là công tắc âm báo chung (`settings.sound`). */
export type CuePrefs = CueSettings & { enabled: boolean };
export const DEFAULT_CUE_PREFS: Readonly<CuePrefs> = { ...DEFAULT_CUE_SETTINGS, enabled: true };

/** "all": Không làm phiền (gồm tập trung, họp, đang gọi) hoặc hồ sơ tắt tiếng. "minimal": game, phim, toàn màn hình: chỉ điều cần thiết. */
export type Quiet = "no" | "minimal" | "all";

export const CUE_GAP_MS = 2_000;
export const CUE_STEP_MS = 700;
export const REMIND_AT_MS: readonly number[] = [20_000, 60_000];
export const AWAY_MS = 3 * 60_000;
const BACK_MS = 15_000;
const POLL_MS = 5_000;
const REMIND_GAIN = 0.7;
const MAX_SEEN = 500;
const RANK: Record<CueId, number> = { need: 5, reminder: 4, error: 3, limit: 2, stopped: 1, done: 0 };
const PASS_MINIMAL: ReadonlySet<CueId> = new Set(["need", "error", "reminder"]);

export interface CueRequest {
  cue: CueId;
  /** Khóa sự kiện. */
  key: string;
  /** Có = đang chờ người dùng; trả false khi không còn chờ (đã xem, hẹn lại, phiên đóng). */
  pending?(): boolean;
  /** Nhắc lại nếu vẫn chờ. */
  remind?: boolean;
  /** Vượt Không làm phiền (nhắc lịch họp đến giờ). */
  urgent?: boolean;
  /** Ghi nhận để nhắc sau, không kêu ngay. */
  silent?: boolean;
}

export interface CueDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  prefs(): CuePrefs;
  quiet(): Quiet;
  /** ms kể từ lần cuối người dùng chạm chuột/phím. */
  idleMs(): number;
  emit(cue: CueId, volume: number): void;
  /** Bảo giao diện dừng/bỏ âm loại này (đã được trả lời). */
  cancel(cue: CueId): void;
}

export interface CueCenter {
  raise(r: CueRequest): void;
  settle(key: string): void;
  settlePrefix(prefix: string): void;
  dispose(): void;
}

interface Open { req: CueRequest; since: number; reminded: number; held: boolean }

export function createCueCenter(d: CueDeps): CueCenter {
  const seen = new Set<string>();
  const open = new Map<string, Open>();
  /** Loại âm đã xảy ra trong lúc bạn vắng mặt. */
  const missed = new Set<CueId>();
  let lastAt = -Infinity;
  let lastRank = -1;
  let slot: { cue: CueId; volume: number; at: number; tracked: boolean } | undefined;
  let slotTimer: unknown;
  let tickTimer: unknown;

  const on = (p: CuePrefs, cue: CueId): boolean => ({ need: p.need, done: p.done, error: p.error, stopped: p.stopped, limit: p.limit, reminder: p.reminder })[cue];
  const blocked = (r: CueRequest, q: Quiet): boolean => !r.urgent && (q === "all" || (q === "minimal" && !PASS_MINIMAL.has(r.cue)));
  /** Còn việc nào đang chờ bạn. */
  const needOpen = (): boolean => [...open.values()].some((o) => o.req.cue === "need" && o.req.pending!());
  /** Còn việc nào sẽ KÊU nữa (nhắc lại, hoặc đang giữ): câu hỏi đã báo một lần không tính, kẻo nó giữ tiếng của việc vừa được trả lời. */
  const needRinging = (): boolean => [...open.values()].some((o) => o.req.cue === "need" && (o.req.remind !== false || o.held) && o.req.pending!());

  const emit = (cue: CueId, volume: number): void => { lastAt = d.now(); lastRank = RANK[cue]; d.emit(cue, volume); };
  const dropSlot = (): void => { if (slotTimer !== undefined) d.clearTimer(slotTimer); slotTimer = undefined; slot = undefined; };
  const flushSlot = (): void => {
    const s = slot;
    dropSlot();
    if (s && !(s.tracked && !needOpen())) emit(s.cue, s.volume);
  };

  function play(cue: CueId, volume: number, tracked = false): void {
    if (slot && d.now() >= slot.at) flushSlot(); // hẹn giờ trễ: phát cái đang chờ trước, không bao giờ hai tiếng sát nhau
    if (slot) { if (RANK[cue] > RANK[slot.cue]) slot = { cue, volume, at: slot.at, tracked }; return; }
    const since = d.now() - lastAt;
    if (since >= CUE_GAP_MS || (RANK[cue] > lastRank && since >= CUE_STEP_MS)) return emit(cue, volume);
    if (RANK[cue] <= lastRank) return; // gộp vào tiếng vừa phát
    slot = { cue, volume, at: lastAt + CUE_STEP_MS, tracked };
    slotTimer = d.setTimer(flushSlot, slot.at - d.now());
  }

  function arm(): void {
    if (tickTimer !== undefined) d.clearTimer(tickTimer);
    tickTimer = undefined;
    const now = d.now();
    const repeat = d.prefs().repeatNeed;
    let at = Infinity;
    for (const o of open.values()) {
      if (o.held) at = Math.min(at, now + POLL_MS);
      else if (o.req.remind && repeat && o.reminded < REMIND_AT_MS.length) at = Math.min(at, o.since + REMIND_AT_MS[o.reminded]!);
    }
    if (missed.size) at = Math.min(at, now + POLL_MS);
    if (at !== Infinity) tickTimer = d.setTimer(tick, Math.max(0, at - now));
  }

  function tick(): void {
    tickTimer = undefined;
    const p = d.prefs(), now = d.now(), q = d.quiet();
    let answeredNeed = false;
    for (const [key, o] of open) if (!o.req.pending!()) { open.delete(key); answeredNeed ||= o.req.cue === "need"; }
    if (answeredNeed && !needRinging()) d.cancel("need");
    if (!p.enabled) { open.clear(); missed.clear(); return; }

    let best: { cue: CueId; volume: number } | undefined;
    const pick = (cue: CueId, volume: number) => { if (!best || RANK[cue] > RANK[best.cue] || (cue === best.cue && volume > best.volume)) best = { cue, volume }; };
    for (const o of open.values()) {
      if (o.held) {
        if (blocked(o.req, q) || !on(p, o.req.cue)) continue;
        o.held = false; o.since = now; o.reminded = 0;
        pick(o.req.cue, p.volume / 100);
      } else if (o.req.remind && p.repeatNeed && o.reminded < REMIND_AT_MS.length && now >= o.since + REMIND_AT_MS[o.reminded]!) {
        if (blocked(o.req, q)) { o.held = true; continue; }
        // Máy ngủ dậy: nhiều mốc đã qua chỉ tính một lần nhắc.
        while (o.reminded < REMIND_AT_MS.length && now >= o.since + REMIND_AT_MS[o.reminded]!) o.reminded++;
        if (on(p, o.req.cue)) pick(o.req.cue, (p.volume / 100) * REMIND_GAIN);
      }
    }
    if (missed.size && d.idleMs() < BACK_MS && q !== "all") {
      // Về đúng lúc đang game/phim/toàn màn hình: chỉ điều cần thiết; phần còn lại nhớ tiếp tới khi hết.
      const due = [...missed].filter((c) => q === "no" || PASS_MINIMAL.has(c));
      const rest = due.filter((c) => c !== "need").sort((a, b) => RANK[b] - RANK[a]);
      const cue = needOpen() ? "need" : rest[0];
      if (cue && p.awayRecap && on(p, cue)) pick(cue, p.volume / 100);
      for (const c of due) missed.delete(c);
    }
    if (best) play(best.cue, best.volume, best.cue === "need" && needOpen());
    arm();
  }

  function settle(key: string): void {
    const o = open.get(key);
    if (!o) return;
    open.delete(key);
    if (o.req.cue === "need" && !needRinging()) {
      if (slot?.cue === "need") dropSlot();
      if (!needOpen()) missed.delete("need");
      d.cancel("need");
    }
    arm();
  }

  return {
    raise(r) {
      if (seen.has(r.key)) return;
      seen.add(r.key);
      if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value!);
      const p = d.prefs();
      if (!p.enabled || !on(p, r.cue)) return;
      const q = r.urgent ? "no" : d.quiet();
      const held = blocked(r, q);
      // Mục không còn hẹn gì mà đã hết chờ: bỏ, không để danh sách lớn dần.
      for (const [key, o] of open) if (!o.held && !o.req.remind && !o.req.pending!()) open.delete(key);
      if (r.pending) open.set(r.key, { req: r, since: d.now(), reminded: 0, held });
      if (p.awayRecap && q !== "all" && d.idleMs() >= AWAY_MS) missed.add(r.cue);
      if (!held && !r.silent) play(r.cue, p.volume / 100, r.cue === "need" && !!r.pending);
      arm();
    },
    settle,
    settlePrefix(prefix) { for (const key of [...open.keys()]) if (key.startsWith(prefix)) settle(key); },
    dispose() {
      dropSlot();
      if (tickTimer !== undefined) d.clearTimer(tickTimer);
      tickTimer = undefined;
      open.clear(); missed.clear();
    },
  };
}
