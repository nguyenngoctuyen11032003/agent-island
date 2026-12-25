import type { Activity } from "./activity";
import { DONE_WINDOW_MS, ERROR_ATTENTION_MS, IDLE_PREPARING_MS, PREPARING_MS, SILENT_MS, SILENT_TOOL_OPEN_MS, SUBAGENT_EXPIRE_TOOL_OPEN_MS } from "./roster-timing";
import type { AgentSource, PermissionView, Session, Subagent, WaitReason } from "./types";

export * from "./roster-timing";

/**
 * Bảng điểm danh agent (M7): đếm theo ĐƠN VỊ. Mỗi phiên = một agent chính + mỗi subagent còn mở/vừa xong.
 * Hàm thuần, không phụ thuộc Electron/React; chạy ở main (dựng hoạt động, tooltip khay) và được renderer dùng lại.
 *
 * Nguồn dữ liệu (đã quan sát trên Claude Code 2.1.348, xem NOTES/agent-roster.md):
 * - SubagentStart/SubagentStop mang `agent_id` + `agent_type`; PreToolUse/PostToolUse/PermissionRequest bên trong subagent mang `agent_id`.
 * - Hook Stop của agent chính có thể bắn khi subagent nền VẪN chạy, kèm `background_tasks` (nguồn sự thật để đối chiếu).
 */

/** Trạng thái một đơn vị. Mỗi đơn vị thuộc đúng MỘT trạng thái (không đếm đôi). */
export type UnitState = "preparing" | "running" | "needsYou" | "done" | "failed" | "silent" | "idle";
/** Lý do "cần bạn": quyền, câu hỏi (AskUserQuestion), kế hoạch (ExitPlanMode), bổ sung thông tin, lỗi (StopFailure). */
export type NeedReason = WaitReason | "error";

export const UNIT_STATES: readonly UnitState[] = ["needsYou", "running", "preparing", "failed", "done", "silent", "idle"];
export const NEED_REASONS: readonly NeedReason[] = ["permission", "question", "plan", "input", "error"];
/** Thứ tự ưu tiên hiển thị: cần bạn > đang chạy > chuẩn bị > thất bại > xong; im lặng/rảnh xếp cuối. */
export const STATE_PRIORITY: Record<UnitState, number> = { needsYou: 6, running: 5, preparing: 4, failed: 3, done: 2, silent: 1, idle: 0 };

/** Giữ tối đa ngần này đơn vị ĐÃ XONG được liệt kê mỗi phiên (tổng vẫn đếm đủ; phần còn lại nằm trong `moreDone`). */
export const MAX_LISTED_DONE = 12;

export interface RosterUnit {
  /** `sessionId` (agent chính) hoặc `sessionId#agentId`. */
  key: string;
  sessionId: string;
  kind: "main" | "subagent";
  agentId?: string;
  /** Tên hiển thị gốc (tiếng Việt/trung tính): loại subagent + số thứ tự; giao diện có thể tự dịch từ `type`/`ordinal`. */
  name: string;
  type?: string;
  ordinal?: number;
  state: UnitState;
  reason?: NeedReason;
  /** Mốc bắt đầu trạng thái hiện tại (ms); với `needsYou` = lúc bắt đầu chờ. */
  since: number;
  action?: string;
  description?: string;
  /** Yêu cầu quyền đang chờ trong broker (cũ nhất trước). */
  permId?: number;
  permIds?: number[];
  /** Agent chính đang đợi subagent của nó (bản thân không làm gì, nhưng tác vụ còn chạy). */
  awaitingChildren?: boolean;
  /** Agent chính đã dừng, đang đợi việc nền (shell, workflow…) chạy xong. */
  background?: BackgroundWait;
  /** Dựng lại vì mất SubagentStart. */
  inferred?: boolean;
}

/** Việc nền mà một phiên đang đợi: số việc và mô tả của việc đầu tiên có mô tả. */
export interface BackgroundWait { count: number; description?: string }

/** Agent chính đã nghỉ (xong/rảnh) mà việc nền còn chạy thì trả về việc đang đợi. */
export function waitingBackground(s: Pick<Session, "state" | "background">): BackgroundWait | undefined {
  if (s.state !== "done" && s.state !== "idle") return undefined;
  const live = (s.background ?? []).filter((x) => !x.expired);
  if (!live.length) return undefined;
  const description = live.find((x) => x.description)?.description;
  return { count: live.length, ...(description ? { description } : {}) };
}

/** Mô tả ngắn cho nhãn: "Lay out report (+2)"; rỗng khi không việc nào có mô tả. */
export const backgroundDesc = (b: BackgroundWait): string => (b.description ? `${b.description}${b.count > 1 ? ` (+${b.count - 1})` : ""}` : "");

export interface RosterSession {
  sessionId: string;
  name: string;
  source?: AgentSource;
  /** Trạng thái cao nhất của các đơn vị trong phiên (theo STATE_PRIORITY). */
  state: UnitState;
  units: RosterUnit[];
  counts: Record<UnitState, number>;
  /** Số đơn vị đã xong không được liệt kê vì quá giới hạn MAX_LISTED_DONE. */
  moreDone: number;
}

export interface RosterNeed {
  key: string;
  sessionId: string;
  sessionName: string;
  agentId?: string;
  name: string;
  reason: NeedReason;
  since: number;
  waitedMs: number;
  permId?: number;
  permIds: number[];
}

export interface AgentRoster {
  now: number;
  totals: Record<UnitState, number>;
  /** Số agent đang hoạt động = chuẩn bị + đang chạy + cần bạn (gồm cả subagent). */
  active: number;
  /** Số agent KHÔNG cần bạn mà đang làm việc (chuẩn bị + đang chạy): con số hiện trên viên thuốc. */
  working: number;
  subagentsActive: number;
  sessionsActive: number;
  needs: RosterNeed[];
  needsByReason: Record<NeedReason, number>;
  /** Có ít nhất một đơn vị cần bạn. */
  attention: boolean;
  /** Tổng số yêu cầu quyền đang chờ trong broker (có thể lớn hơn số đơn vị: một đơn vị có thể có nhiều yêu cầu). */
  pendingPermissions: number;
  sessions: RosterSession[];
}

/** Tối thiểu của một phiên mà roster cần (SessionView, Session đều khớp). */
export type RosterSessionInput = Omit<Session, "seen"> & { displayName?: string };
export type RosterPermission = Pick<PermissionView, "id" | "sessionId" | "tool" | "createdAt"> & { agentId?: string; agentType?: string };

const zeroStates = (): Record<UnitState, number> => ({ needsYou: 0, running: 0, preparing: 0, failed: 0, done: 0, silent: 0, idle: 0 });
const zeroReasons = (): Record<NeedReason, number> => ({ permission: 0, question: 0, plan: 0, input: 0, error: 0 });

/** Lý do cần bạn từ công cụ đang xin quyền. */
export function reasonOfTool(tool: string): WaitReason {
  if (tool === "AskUserQuestion") return "question";
  if (tool === "ExitPlanMode") return "plan";
  return "permission";
}

const subName = (type: string | undefined, ordinal: number) => `${type || "subagent"} #${ordinal}`;

interface Pending { ids: number[]; since: number; reason: WaitReason }
function groupPerms(perms: RosterPermission[]): Pending {
  const sorted = [...perms].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  // Ưu tiên lý do nổi bật nhất trong nhóm: kế hoạch/câu hỏi (cần suy nghĩ) hơn quyền thường.
  const reason = sorted.some((p) => reasonOfTool(p.tool) === "plan") ? "plan" : sorted.some((p) => reasonOfTool(p.tool) === "question") ? "question" : "permission";
  return { ids: sorted.map((p) => p.id), since: sorted[0]!.createdAt, reason };
}

/** Một subagent còn mở: bao lâu im lặng thì "im lặng", bao lâu thì coi là mất sự kiện (không tính). */
function openSubState(sub: Subagent, now: number): { state: "preparing" | "running" | "silent"; expired: boolean } {
  const toolOpen = (sub.openTools ?? 0) > 0;
  const last = sub.lastEventAt ?? sub.startedAt;
  const age = now - last;
  // Roster chỉ bỏ hẳn khi quá ngưỡng dài nhất; ngưỡng ngắn hơn (PID không rõ) do reducer.tick đóng trước.
  if (age > SUBAGENT_EXPIRE_TOOL_OPEN_MS) return { state: "silent", expired: true };
  if (age > (toolOpen ? SILENT_TOOL_OPEN_MS : SILENT_MS)) return { state: "silent", expired: false };
  if ((sub.toolCalls ?? 0) === 0 && !toolOpen && now - sub.startedAt < PREPARING_MS) return { state: "preparing", expired: false };
  return { state: "running", expired: false };
}

function topState(units: RosterUnit[]): UnitState {
  let best: UnitState = "idle";
  for (const u of units) if (STATE_PRIORITY[u.state] > STATE_PRIORITY[best]) best = u.state;
  return best;
}

function buildSession(s: RosterSessionInput, perms: RosterPermission[], now: number): RosterSession {
  const name = s.displayName || s.projectName || s.id.slice(0, 8);
  const mainPerms = perms.filter((p) => !p.agentId);
  const permsByAgent = new Map<string, RosterPermission[]>();
  for (const p of perms) if (p.agentId) (permsByAgent.get(p.agentId) ?? permsByAgent.set(p.agentId, []).get(p.agentId)!).push(p);

  // ---- subagent
  const subs: RosterUnit[] = [];
  const ordered = [...s.subagents].sort((a, b) => a.startedAt - b.startedAt);
  const known = new Set<string>();
  ordered.forEach((x, i) => {
    known.add(x.id);
    const base = { key: `${s.id}#${x.id}`, sessionId: s.id, kind: "subagent" as const, agentId: x.id, name: subName(x.type, i + 1), ...(x.type ? { type: x.type } : {}), ordinal: i + 1, ...(x.description ? { description: x.description } : {}), ...(x.inferred ? { inferred: true } : {}) };
    const mine = permsByAgent.get(x.id);
    // Yêu cầu quyền còn nằm trong broker thì hook vẫn đang chờ: dù subagent đã đóng/quá hạn vẫn phải hiện "cần bạn".
    if (mine?.length) {
      const g = groupPerms(mine);
      subs.push({ ...base, state: "needsYou", reason: g.reason, since: g.since, permId: g.ids[0], permIds: g.ids, ...(x.currentAction ? { action: x.currentAction } : {}) });
      return;
    }
    if (x.endedAt !== undefined) {
      if (x.endReason === "orphan" || x.endReason === "expired") return; // phiên đã dừng/mất sự kiện: không bao giờ là "đang chạy" hay "xong"
      if (now - x.endedAt > DONE_WINDOW_MS) return;
      subs.push({ ...base, state: x.lastToolFailed ? "failed" : "done", since: x.endedAt });
      return;
    }
    if (x.waiting) {
      subs.push({ ...base, state: "needsYou", reason: x.waiting.reason, since: x.waiting.since, ...(x.currentAction ? { action: x.currentAction } : {}) });
      return;
    }
    const st = openSubState(x, now);
    if (st.expired) return;
    subs.push({ ...base, state: st.state, since: st.state === "silent" ? (x.lastEventAt ?? x.startedAt) : x.startedAt, ...(x.currentAction ? { action: x.currentAction } : {}) });
  });
  // Yêu cầu quyền của subagent mà ta chưa biết (mất SubagentStart): vẫn phải hiện đúng một đơn vị "cần bạn".
  for (const [agentId, list] of permsByAgent) {
    if (known.has(agentId)) continue;
    const g = groupPerms(list);
    subs.push({ key: `${s.id}#${agentId}`, sessionId: s.id, kind: "subagent", agentId, name: subName(list[0]!.agentType, known.size + 1 + subs.filter((u) => u.inferred).length), ...(list[0]!.agentType ? { type: list[0]!.agentType } : {}), state: "needsYou", reason: g.reason, since: g.since, permId: g.ids[0], permIds: g.ids, inferred: true });
  }

  // ---- agent chính
  const liveChildren = subs.some((u) => u.state === "needsYou" || u.state === "running" || u.state === "preparing");
  const main: RosterUnit = { key: s.id, sessionId: s.id, kind: "main", name, state: "idle", since: s.lastEventAt };
  const background = waitingBackground(s);
  const failedRecently = s.failure !== undefined && s.state === "done" && now - s.failure.at < ERROR_ATTENTION_MS;
  if (mainPerms.length) {
    const g = groupPerms(mainPerms);
    Object.assign(main, { state: "needsYou", reason: g.reason, since: g.since, permId: g.ids[0], permIds: g.ids });
  } else if (s.state === "waiting" && !s.waitingAgentId && perms.length === 0) {
    // Thông báo cần người dùng mà không có yêu cầu quyền nào trong broker (terminal đang hỏi, hoặc duyệt từ island tắt).
    Object.assign(main, { state: "needsYou", reason: s.waitingReason ?? "input", since: s.waitingSince ?? s.lastEventAt });
  } else if (failedRecently) {
    Object.assign(main, { state: "needsYou", reason: "error", since: s.failure!.at });
  } else if (s.state === "running" || s.state === "waiting") {
    const preparing = s.state === "running" && !s.currentAction && now - (s.turnStartedAt ?? s.startedAt) < PREPARING_MS;
    Object.assign(main, { state: preparing ? "preparing" : "running", since: s.turnStartedAt ?? s.startedAt, ...(s.currentAction ? { action: s.currentAction } : {}), ...(s.state === "waiting" && liveChildren ? { awaitingChildren: true } : {}) });
  } else if (s.state === "stale") {
    Object.assign(main, { state: liveChildren ? "running" : "silent", since: s.lastEventAt, ...(liveChildren ? { awaitingChildren: true } : {}) });
  } else if (liveChildren) {
    // Hook Stop của agent chính bắn khi subagent nền vẫn chạy (đã quan sát): tác vụ chưa xong.
    Object.assign(main, { state: "running", since: s.doneAt ?? s.lastEventAt, awaitingChildren: true, ...(background ? { background } : {}) });
  } else if (background) {
    Object.assign(main, { state: "running", since: s.doneAt ?? s.lastEventAt, background });
  } else if (s.state === "done" && s.doneAt !== undefined && now - s.doneAt <= DONE_WINDOW_MS) {
    Object.assign(main, { state: "done", since: s.doneAt });
  } else if (s.state === "idle" && s.turnStartedAt === undefined && now - s.lastEventAt < IDLE_PREPARING_MS) {
    Object.assign(main, { state: "preparing", since: s.lastEventAt });
  }

  // ---- gộp, sắp xếp, giới hạn danh sách
  const rank = (u: RosterUnit) => STATE_PRIORITY[u.state];
  subs.sort((a, b) => rank(b) - rank(a) || a.since - b.since);
  const all = [main, ...subs];
  const counts = zeroStates();
  for (const u of all) counts[u.state]++;
  const open = subs.filter((u) => u.state !== "done" && u.state !== "failed");
  const closed = subs.filter((u) => u.state === "done" || u.state === "failed");
  const listedClosed = closed.slice(0, MAX_LISTED_DONE);
  const units = [main, ...open, ...listedClosed];
  return { sessionId: s.id, name, source: s.source, state: topState(all), units, counts, moreDone: closed.length - listedClosed.length };
}

/**
 * Dựng roster. `sessions`: phiên (đã loại phiên ẩn nếu muốn); phiên `ended` hoặc `hidden` không tính. `permissions`: yêu cầu quyền
 * đang chờ trong broker (mỗi yêu cầu gắn đúng agent qua `agentId`). Không đột biến đầu vào.
 */
export function buildRoster(sessions: RosterSessionInput[], permissions: RosterPermission[], now: number): AgentRoster {
  const permsBySession = new Map<string, RosterPermission[]>();
  for (const p of permissions) (permsBySession.get(p.sessionId) ?? permsBySession.set(p.sessionId, []).get(p.sessionId)!).push(p);

  const out: RosterSession[] = [];
  const seen = new Set<string>();
  for (const s of sessions) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    if (s.hidden || s.state === "ended") continue;
    out.push(buildSession(s, permsBySession.get(s.id) ?? [], now));
  }
  // Yêu cầu quyền của phiên không có trong danh sách (đã bị xóa/chưa kịp thấy): vẫn phải đòi sự chú ý.
  for (const [sid, list] of permsBySession) {
    if (seen.has(sid)) continue;
    const g = groupPerms(list);
    const name = sid.slice(0, 8) || "?";
    const unit: RosterUnit = { key: sid, sessionId: sid, kind: "main", name, state: "needsYou", reason: g.reason, since: g.since, permId: g.ids[0], permIds: g.ids };
    const counts = zeroStates(); counts.needsYou = 1;
    out.push({ sessionId: sid, name, state: "needsYou", units: [unit], counts, moreDone: 0 });
  }
  out.sort((a, b) => STATE_PRIORITY[b.state] - STATE_PRIORITY[a.state] || a.name.localeCompare(b.name) || (a.sessionId < b.sessionId ? -1 : 1));

  const totals = zeroStates();
  const byReason = zeroReasons();
  const needs: RosterNeed[] = [];
  let subagentsActive = 0;
  let sessionsActive = 0;
  for (const rs of out) {
    for (const k of UNIT_STATES) totals[k] += rs.counts[k];
    if (rs.counts.needsYou + rs.counts.running + rs.counts.preparing > 0) sessionsActive++;
    for (const u of rs.units) {
      if (u.kind === "subagent" && (u.state === "running" || u.state === "preparing" || u.state === "needsYou")) subagentsActive++;
      if (u.state === "needsYou" && u.reason) {
        byReason[u.reason]++;
        needs.push({ key: u.key, sessionId: u.sessionId, sessionName: rs.name, ...(u.agentId ? { agentId: u.agentId } : {}), name: u.kind === "main" ? rs.name : u.name, reason: u.reason, since: u.since, waitedMs: Math.max(0, now - u.since), ...(u.permId !== undefined ? { permId: u.permId } : {}), permIds: u.permIds ?? [] });
      }
    }
  }
  needs.sort((a, b) => a.since - b.since || (a.key < b.key ? -1 : 1));
  return {
    now, totals, active: totals.preparing + totals.running + totals.needsYou, working: totals.preparing + totals.running,
    subagentsActive, sessionsActive, needs, needsByReason: byReason, attention: totals.needsYou > 0,
    pendingPermissions: permissions.length, sessions: out,
  };
}

/** Phiên mà agent chính đã Stop nhưng subagent hoặc việc nền vẫn chạy: chưa được báo "xong" (không hiện thông báo xong, không phát tiếng xong). */
export function sessionsAwaitingChildren(r: AgentRoster): Set<string> {
  return new Set(r.sessions.filter((s) => s.units[0]?.kind === "main" && (s.units[0].awaitingChildren === true || s.units[0].background !== undefined)).map((s) => s.sessionId));
}

/** Chỉ hoãn "xong" THƯỜNG: lượt kết thúc bằng câu hỏi hoặc lỗi vẫn báo ngay. */
export const holdsDone = (s: Pick<Session, "id" | "state" | "followUp" | "failure">, awaiting: ReadonlySet<string>): boolean =>
  s.state === "done" && awaiting.has(s.id) && !s.followUp && !s.failure;

export const EMPTY_ROSTER: AgentRoster = buildRoster([], [], 0);

// ---------------------------------------------------------------- hoạt động cho trọng tài

const REASON_VI: Record<NeedReason, string> = { permission: "Xin quyền", question: "Câu hỏi", plan: "Duyệt kế hoạch", input: "Cần bổ sung thông tin", error: "Lỗi" };

/**
 * Hai hoạt động của module Agent do roster sinh ra (snapshot.ts dùng):
 * - `running` (mức 1): `count` = số AGENT đang làm việc (chuẩn bị + đang chạy, gồm subagent), không phải số phiên;
 * - `needs-you` (mức 3, cao hơn running, thấp hơn "chờ" mức 4 nên KHÔNG đổi hành vi khẩn/tự bung của yêu cầu quyền): có đơn vị cần bạn.
 * `data.roster` là đối tượng JSON thuần.
 */
export function rosterActivities(r: AgentRoster): Activity[] {
  const out: Activity[] = [];
  if (r.needs.length) {
    const first = r.needs[0]!;
    const n = r.needs.length;
    const sub = n === 1 ? REASON_VI[first.reason] : (NEED_REASONS.filter((k) => r.needsByReason[k] > 0).map((k) => `${r.needsByReason[k]} ${REASON_VI[k].toLowerCase()}`).join(" · "));
    out.push({
      moduleId: "agents", key: "needs-you", priority: 3, persistent: true, createdAt: first.since,
      summary: { icon: "needs", text: n === 1 ? first.name : `${n} cần bạn`, sub, tone: "wait" },
      data: { count: n, byReason: r.needsByReason, needs: r.needs.slice(0, 10) },
    });
  }
  if (r.working > 0) {
    const live = r.sessions.flatMap((s) => s.units).filter((u) => u.state === "running" || u.state === "preparing");
    const single = live.length === 1 ? live[0]! : undefined;
    const sources = [...new Set(r.sessions.filter((s) => s.counts.running + s.counts.preparing > 0 && s.source).map((s) => s.source!))];
    out.push({
      moduleId: "agents", key: "running", priority: 1, persistent: true, createdAt: Math.min(...live.map((u) => u.since)),
      summary: { icon: "agent", text: single ? (single.kind === "main" ? single.name : `${r.sessions.find((s) => s.sessionId === single.sessionId)?.name ?? ""} · ${single.name}`) : `${r.working} đang chạy`, sub: single?.action, tone: "run" },
      data: { count: r.working, subagents: r.subagentsActive, sessions: r.sessionsActive, sources, roster: r },
    });
  }
  return out;
}

/** Dòng tooltip khay hệ thống (tiếng Việt, như phần còn lại của main): "Agent Island — 11 agent, 2 cần bạn". */
export function rosterTooltip(r: AgentRoster, dnd = false, lang: "vi" | "en" = "vi"): string {
  const n = r.active;
  const vi = lang !== "en";
  const sub = r.subagentsActive ? ` (${r.subagentsActive} subagent)` : "";
  const head = n === 0 ? (vi ? "Agent Island — không có agent đang chạy" : "Agent Island — no agents running") : `Agent Island — ${n} agent${!vi && n !== 1 ? "s" : ""}${sub}`;
  return `${head}${r.attention ? (vi ? `, ${r.totals.needsYou} cần bạn` : `, ${r.totals.needsYou} need you`) : ""}${dnd ? (vi ? " (không làm phiền)" : " (do not disturb)") : ""}`;
}
