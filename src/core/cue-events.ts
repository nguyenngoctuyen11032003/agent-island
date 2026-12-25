/**
 * Dịch thay đổi thật trong app thành âm báo (core/cue-center.ts). Thuần.
 * Khóa của việc cần bạn luôn bắt đầu bằng `need:` để gỡ theo tiền tố khi đã được trả lời.
 */
import type { AgentRunState, AgentRunView } from "./agent-mode";
import { waitingBackground } from "./agent-roster";
import type { CueCenter } from "./cue-center";
import type { CuStatusView } from "./cu";
import { needStamp } from "./snooze";
import { USAGE_WARN_PCT } from "./session-insight";
import type { Session } from "./types";
import type { UsageInfo } from "./usage";

/** Tin cũ hơn ngần này (đọc lại từ spool, app vừa mở) không kêu. */
const FRESH_MS = 2 * 60_000;
const USAGE_CRITICAL_PCT = 95;

export interface SessionCue { cue: "need" | "done" | "error" | "stopped"; key: string; remind?: boolean }

/**
 * Âm cho MỘT lần đổi trạng thái của phiên. `prev` = phiên trước sự kiện (thiếu = mới thấy);
 * `released` = lượt "xong" đã hoãn vì agent phụ còn chạy, nay chúng xong.
 */
export function sessionCue(prev: Session | undefined, s: Session, o: { now: number; doneMinMs: number; released?: boolean }): SessionCue | undefined {
  // Máy từ xa (WSL, SSH) có đồng hồ riêng: phiên đã thấy trước đó mà đổi trạng thái thì là tin mới, dù mốc có vẻ cũ.
  const fresh = (at: number) => o.now - at <= FRESH_MS || (!!s.envLabel && !!prev);
  if (s.state === "waiting") {
    const at = needStamp(s)!;
    if (prev ? prev.state === "waiting" && needStamp(prev) === at : !fresh(at)) return undefined;
    return { cue: "need", key: `need:${s.id}:${at}`, remind: true };
  }
  if (s.state === "ended") {
    // Chỉ khi tiến trình biến mất GIỮA việc (kể cả lúc đang đợi việc nền); bạn tự đóng phiên (SessionEnd) thì im.
    const at = s.endedAt ?? s.lastEventAt;
    const busy = !!prev && (prev.state === "running" || prev.state === "waiting" || !!waitingBackground(prev));
    if (s.endedBy !== "probe" || !busy || !fresh(at)) return undefined;
    return { cue: "stopped", key: `stopped:${s.id}:${at}` };
  }
  if (s.state !== "done") return undefined;
  if (!o.released && prev?.state === "done") return undefined;
  const at = s.doneAt ?? s.lastEventAt;
  if (!o.released && !fresh(at)) return undefined;
  if (s.failure && s.failure.at >= at - 1000) return { cue: "error", key: `error:${s.id}:${at}` };
  if (s.followUp) return { cue: "need", key: `need:${s.id}:ask:${at}`, remind: false };
  if (!prev) return undefined; // thấy lần đầu đã xong: không biết có phải việc mới không
  const began = s.jobStartedAt ?? s.turnStartedAt;
  if (began !== undefined && at - began < o.doneMinMs) return undefined;
  return { cue: "done", key: `done:${s.id}:${at}` };
}

export interface CueWatchDeps {
  now(): number;
  /** Chạy sau một nhịp ngắn (thẻ tự chạy đổi trạng thái trước khi kịp kêu). */
  later(fn: () => void): void;
  doneMinMs(): number;
  actionState(convId: string, msgId: string, index: number): string | undefined;
  usageWarn(): boolean;
}

/** Sự kiện chat:event cần cho âm báo (phần còn lại bỏ qua). */
export interface ChatCueEvent { type: string; convId?: string; msgId?: string; index?: number; actions?: ReadonlyArray<{ state: string; action: { type: string } }> }

const ACTIVE: ReadonlySet<AgentRunState> = new Set(["starting", "running", "waiting"]);

export function createCueWatch(center: Pick<CueCenter, "raise" | "settle">, d: CueWatchDeps) {
  let run: { id: string; state: AgentRunState; since: number } | undefined;
  const perms = new Set<string>();
  let prompt: string | undefined;
  let stopAt: number | undefined;
  const levels = new Map<string, number>();

  return {
    /** Chế độ làm việc và việc giao từ chat (work:state). */
    work(v: AgentRunView): void {
      const pending = new Set(v.items.flatMap((i) => (i.k === "perm" && i.state === "pending" ? [`need:work:${v.id}:${i.permId}`] : [])));
      for (const key of perms) if (!pending.has(key)) { perms.delete(key); center.settle(key); }
      for (const key of pending) {
        if (perms.has(key)) continue;
        perms.add(key);
        center.raise({ cue: "need", key, remind: true, pending: () => perms.has(key) });
      }
      const was = run?.id === v.id ? run : undefined;
      if (was?.state === v.state) return;
      const active = !!was && ACTIVE.has(was.state);
      const since = ACTIVE.has(v.state) ? (active ? was!.since : d.now()) : was?.since ?? d.now();
      run = { id: v.id, state: v.state, since };
      const key = `work:${v.id}:${since}:${v.state}`;
      if (v.state === "error") center.raise({ cue: "error", key });
      else if (active && (v.state === "done" || v.state === "followup")) { if (d.now() - since >= d.doneMinMs()) center.raise({ cue: "done", key }); }
      else if (active && v.state === "stopped" && v.stopReason !== "user" && v.stopReason !== "quit") center.raise({ cue: v.stopReason === "error" ? "error" : "stopped", key });
    },

    /** Điều khiển máy (cu:state). */
    cu(v: CuStatusView): void {
      const id = v.prompt?.id;
      if (id !== prompt) {
        if (prompt !== undefined) center.settle(`need:cu:${prompt}`);
        prompt = id;
        if (id !== undefined) center.raise({ cue: "need", key: `need:cu:${id}`, remind: true, pending: () => prompt === id });
      }
      const stop = v.lastStop;
      if (!stop || stop.at === stopAt) return;
      stopAt = stop.at;
      if (d.now() - stop.at > FRESH_MS) return;
      if (stop.reason === "error" || stop.reason === "helper-died") center.raise({ cue: "error", key: `cu:${stop.at}` });
      else if (stop.reason === "secure-desktop") center.raise({ cue: "stopped", key: `cu:${stop.at}` });
    },

    /** Thẻ xác nhận hành động trong chat (chat:event). */
    chat(ev: ChatCueEvent): void {
      const { convId, msgId } = ev;
      if (!convId || !msgId) return;
      if (ev.type === "action") { center.settle(`need:chat:${msgId}:${ev.index}`); return; }
      if (ev.type !== "done" || !ev.actions?.length) return;
      const cards = ev.actions.flatMap((a, i) => (a.action.type === "remember" ? [] : [i]));
      if (!cards.length) return;
      d.later(() => {
        for (const i of cards) {
          const pending = () => d.actionState(convId, msgId, i) === "pending";
          if (pending()) center.raise({ cue: "need", key: `need:chat:${msgId}:${i}`, remind: true, pending });
        }
      });
    },

    /** Hạn mức gói: chỉ khi VƯỢT mốc (lần đọc đầu là số có sẵn, không kêu). */
    usage(list: readonly UsageInfo[]): void {
      for (const u of list) {
        for (const w of u.windows) {
          const id = `${u.agent}:${w.minutes}`;
          const level = w.used >= USAGE_CRITICAL_PCT ? 2 : w.used >= USAGE_WARN_PCT ? 1 : 0;
          const before = levels.get(id);
          levels.set(id, level);
          if (before !== undefined && level > before && d.usageWarn()) center.raise({ cue: "limit", key: `limit:${id}:${w.resetsAt ?? 0}:${level}` });
        }
      }
    },
  };
}
export type CueWatch = ReturnType<typeof createCueWatch>;
