import { waitingBackground, type AgentRoster, type BackgroundWait, type RosterSession, type RosterUnit } from "./agent-roster";
import { identify, type AgentIdentity } from "./agent-identity";
import type { SessionView, WaitReason } from "./types";

/**
 * Bảng agent THEO PHIÊN (mỗi tab/cửa sổ AI người dùng mở = một dòng). Hàm thuần, dùng chung main (đếm trên viên thuốc, khay)
 * và renderer (tab Agent).
 *
 * Nguyên tắc (yêu cầu người dùng 2026-12-22):
 * - Chỉ hiện PHIÊN CHÍNH. Subagent mà phiên sinh ra KHÔNG thành dòng riêng: chúng gộp vào phiên cha (đếm "n agent phụ"); nếu một
 *   subagent cần duyệt thì chính PHIÊN CHA được đánh dấu "Cần bạn" (đó là nơi bạn trả lời).
 * - Phiên chạy nền (`claude -p`, `codex exec`, SDK) do agent/công cụ khác sinh ra bị ẩn (đếm riêng), trừ khi đang giữ một yêu cầu
 *   quyền cần bạn quyết.
 * - Mỗi phiên đúng MỘT trạng thái: cần bạn > đang chạy > xong > rảnh.
 *   · Cần bạn: chặn chờ người (quyền / câu hỏi / kế hoạch / bổ sung thông tin) — hoặc lượt vừa xong mà AI HỎI bạn / lượt lỗi, khi bạn
 *     chưa xem. Đã xem (mở phiên, nhảy tới cửa sổ, nhấp thông báo) thì chuyển về "xong" kèm dấu (đã hỏi / lỗi).
 *   · Đang chạy: agent chính làm việc, hoặc đã dừng mà agent phụ / việc nền còn chạy (chưa phải xong).
 *   · Xong: lượt cuối đã kết thúc; `unseen` = chưa xem kết quả.
 */

export type BoardStatus = "needs" | "running" | "done" | "idle";
/** Lý do cần bạn. `reply` = AI kết thúc lượt bằng một câu hỏi/đề nghị; `error` = lượt lỗi (StopFailure). */
export type BoardNeed = WaitReason | "error" | "reply";
export const BOARD_STATUSES: readonly BoardStatus[] = ["needs", "running", "done", "idle"];
export const BOARD_NEEDS: readonly BoardNeed[] = ["permission", "question", "plan", "input", "error", "reply"];
/** Cần bạn CHẶN (agent đứng đợi) đứng trước lỗi, lỗi đứng trước câu hỏi cuối lượt. */
const NEED_RANK: Record<BoardNeed, number> = { permission: 0, question: 0, plan: 0, input: 0, error: 1, reply: 2 };

export interface BoardItem {
  sessionId: string;
  /** Tên hiển thị (tên đặt tay / dự án). */
  name: string;
  /** Tên thư mục dự án, khi khác tên hiển thị (tên hiển thị là tên phiên). */
  project?: string;
  /** Thứ tự (2, 3…) khi nhiều phiên trùng tên đang mở; thiếu = tên là duy nhất. */
  dup?: number;
  identity: AgentIdentity;
  status: BoardStatus;
  need?: BoardNeed;
  /** Loại agent phụ đang chờ bạn (nhu cầu đến từ subagent; vẫn trả lời ở phiên cha). */
  needFrom?: string;
  /** Mốc bắt đầu trạng thái hiện tại. */
  since: number;
  /** Câu mô tả cụ thể: lời nhắn chờ / câu AI hỏi / lỗi / việc đang làm. */
  detail?: string;
  /** Việc của lượt (prompt gần nhất) hoặc tên phiên do agent đặt. */
  task?: string;
  /** Số agent phụ còn làm việc trong phiên. */
  helpers: number;
  /** Agent chính đã dừng, chỉ còn agent phụ chạy. */
  awaitingChildren?: boolean;
  /** Agent chính đã dừng, đang đợi việc nền (shell, workflow…). */
  background?: BackgroundWait;
  /** Đang chạy mà không có tín hiệu từ lâu: ms im lặng. */
  quietMs?: number;
  /** Kết quả/câu hỏi chưa được xem. */
  unseen?: boolean;
  /** Lượt xong có câu hỏi/lỗi nhưng bạn đã xem (status "done"). */
  asked?: boolean;
  /** Phiên rảnh nhưng đã từng được giao việc (bảng không ghi "chưa giao việc"). */
  worked?: true;
  failed?: boolean;
  /** Yêu cầu quyền đang chờ trong broker của phiên (cũ nhất trước). */
  permIds: number[];
  startedAt: number;
  doneAt?: number;
  /** Thời lượng lượt vừa xong (ms). */
  turnMs?: number;
  context?: number;
}

export interface AgentBoard {
  items: BoardItem[];
  counts: Record<BoardStatus, number> & { unseen: number };
  needsByReason: Record<BoardNeed, number>;
  /** Phiên chạy nền đã ẩn. */
  background: number;
  /** Phiên chưa kết thúc mà bạn đã ẩn (bảng cho hiện lại). */
  hidden: number;
  /** Tổng agent phụ còn làm việc (chỉ để thông tin). */
  helpers: number;
}

export type BoardSessionInput = Pick<SessionView, "id" | "displayName" | "projectName" | "state" | "source" | "host" | "agent" | "startedAt" | "lastEventAt" | "hidden"
  | "taskTitle" | "title" | "currentAction" | "waitingMessage" | "waitingReason" | "waitingSince" | "followUp" | "failure" | "doneAt" | "turnStartedAt" | "context" | "background"> & { seenAt?: number };

export interface BoardOptions {
  /** Hiện cả phiên chạy nền (mặc định ẩn). */
  showBackground?: boolean;
  /** Tên hiển thị thay thế (tên người dùng đặt). */
  nameOf?(s: BoardSessionInput): string;
}

const zeroNeeds = (): Record<BoardNeed, number> => ({ permission: 0, question: 0, plan: 0, input: 0, error: 0, reply: 0 });
const ACTIVE: ReadonlySet<RosterUnit["state"]> = new Set(["running", "preparing", "silent"]);

/** Phiên đã được xem SAU mốc `at` (mở phiên / nhảy tới cửa sổ / nhấp thông báo). */
const seenSince = (s: BoardSessionInput, at: number | undefined) => at !== undefined && s.seenAt !== undefined && s.seenAt >= at;

function pickNeed(units: RosterUnit[]): RosterUnit | undefined {
  let best: RosterUnit | undefined;
  for (const u of units) {
    if (u.state !== "needsYou" || !u.reason || u.reason === "error") continue; // lỗi do bảng tự suy (có tính "đã xem")
    if (!best || u.since < best.since || (u.since === best.since && u.kind === "main")) best = u;
  }
  return best;
}

function itemOf(s: BoardSessionInput, rs: RosterSession | undefined, opts: BoardOptions): BoardItem {
  const identity = identify(s);
  const units = rs?.units ?? [];
  const main = units.find((u) => u.kind === "main");
  const subs = units.filter((u) => u.kind === "subagent");
  const helpers = subs.filter((u) => ACTIVE.has(u.state) || u.state === "needsYou").length;
  const permIds = units.flatMap((u) => u.permIds ?? []).sort((a, b) => a - b);
  const name = opts.nameOf?.(s) ?? s.displayName;
  const project = s.projectName && s.projectName !== "(không rõ)" && !name.startsWith(s.projectName) ? s.projectName : undefined;
  const base: BoardItem = {
    sessionId: s.id, name, ...(project ? { project } : {}), identity, status: "idle", since: s.lastEventAt || s.startedAt, helpers, permIds,
    startedAt: s.startedAt, ...(s.taskTitle && s.taskTitle !== name ? { task: s.taskTitle } : {}), ...(s.context !== undefined ? { context: s.context } : {}),
  };
  if (s.doneAt !== undefined) { base.doneAt = s.doneAt; if (s.turnStartedAt !== undefined && s.doneAt >= s.turnStartedAt) base.turnMs = s.doneAt - s.turnStartedAt; }

  // 1) Chặn chờ bạn (agent chính hoặc agent phụ).
  const need = pickNeed(units);
  if (need) {
    const detail = need.kind === "main" ? s.waitingMessage ?? need.action : need.action ?? need.description;
    return { ...base, status: "needs", need: need.reason as WaitReason, since: need.since, ...(need.kind === "subagent" ? { needFrom: need.type ?? "subagent" } : {}), ...(detail ? { detail } : {}), unseen: !seenSince(s, need.since) };
  }
  // Phiên bị ẩn khỏi roster nhưng main đang "waiting" (không có yêu cầu quyền nào trong broker): terminal đang hỏi.
  if (!rs && s.state === "waiting") {
    return { ...base, status: "needs", need: s.waitingReason ?? "input", since: s.waitingSince ?? s.lastEventAt, ...(s.waitingMessage ? { detail: s.waitingMessage } : {}), unseen: !seenSince(s, s.waitingSince) };
  }

  // 1b) Lượt vừa xong có câu hỏi/lỗi mà bạn chưa xem thì "Cần bạn" đứng TRƯỚC "đang chạy", kể cả khi agent phụ nền còn chạy
  //     (nếu không câu hỏi/lỗi bị giấu sau "đợi N agent phụ", có thể hàng giờ).
  if (s.state === "done") {
    const doneAt = s.doneAt ?? s.lastEventAt;
    const failed = !!s.failure && s.failure.at >= doneAt - 1000;
    const asked = !failed && !!s.followUp;
    if ((failed || asked) && !seenSince(s, doneAt)) {
      const detail = failed ? s.failure?.message : s.followUp?.excerpt;
      return { ...base, status: "needs", need: failed ? "error" : "reply", since: doneAt, unseen: true, ...(detail ? { detail } : {}) };
    }
  }

  // 2) Đang chạy: agent chính hoặc còn agent phụ / việc nền.
  const background = waitingBackground(s);
  const mainActive = s.state !== "idle" && (main ? ACTIVE.has(main.state) || main.awaitingChildren === true : s.state === "running" || s.state === "stale");
  if (mainActive || helpers > 0 || background || s.state === "running" || s.state === "stale" || s.state === "waiting") {
    const awaiting = main?.awaitingChildren === true || (helpers > 0 && s.state === "done");
    return { ...base, status: "running", since: s.turnStartedAt ?? s.startedAt, ...(s.currentAction ? { detail: s.currentAction } : main?.action ? { detail: main.action } : {}), ...(awaiting ? { awaitingChildren: true } : {}), ...(background ? { background } : {}) };
  }

  // 3) Xong: AI hỏi lại / lượt lỗi mà bạn chưa xem → cần bạn.
  if (s.state === "done") {
    const doneAt = s.doneAt ?? s.lastEventAt;
    const failed = !!s.failure && s.failure.at >= doneAt - 1000;
    const asked = !failed && !!s.followUp;
    const unseen = !seenSince(s, doneAt);
    if ((failed || asked) && unseen) {
      return { ...base, status: "needs", need: failed ? "error" : "reply", since: doneAt, unseen: true, ...((failed ? s.failure?.message : s.followUp?.excerpt) ? { detail: (failed ? s.failure?.message : s.followUp?.excerpt)! } : {}) };
    }
    return { ...base, status: "done", since: doneAt, unseen, ...(asked ? { asked: true, ...(s.followUp?.excerpt ? { detail: s.followUp.excerpt } : {}) } : {}), ...(failed ? { failed: true, ...(s.failure?.message ? { detail: s.failure.message } : {}) } : {}) };
  }
  return s.taskTitle || s.turnStartedAt !== undefined ? { ...base, worked: true } : base;
}

function compare(a: BoardItem, b: BoardItem): number {
  const st = BOARD_STATUSES.indexOf(a.status) - BOARD_STATUSES.indexOf(b.status);
  if (st) return st;
  if (a.status === "needs") return NEED_RANK[a.need!] - NEED_RANK[b.need!] || a.since - b.since || cmpId(a, b);
  if (a.status === "done") return Number(!!b.unseen) - Number(!!a.unseen) || b.since - a.since || cmpId(a, b);
  // Đang chạy / rảnh: thứ tự mở phiên (ổn định, dòng không nhảy chỗ mỗi lần có sự kiện).
  return a.startedAt - b.startedAt || cmpId(a, b);
}
const cmpId = (a: BoardItem, b: BoardItem) => (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0);

/**
 * Dựng bảng. `sessions`: phiên đang hiển thị (đã đổi tên hiển thị); phiên `ended` bị bỏ, phiên `hidden` chỉ được đếm. `roster`: bảng điểm danh đơn vị
 * (core/agent-roster.ts) của CÙNG các phiên + yêu cầu quyền, để biết agent phụ nào chạy/chờ. Không đột biến đầu vào.
 */
export function buildBoard(sessions: readonly BoardSessionInput[], roster: AgentRoster, now: number, opts: BoardOptions = {}): AgentBoard {
  const bySession = new Map(roster.sessions.map((r) => [r.sessionId, r] as const));
  const items: BoardItem[] = [];
  let background = 0;
  let hidden = 0;
  const seen = new Set<string>();
  for (const s of sessions) {
    if (seen.has(s.id) || s.state === "ended") continue;
    seen.add(s.id);
    if (s.hidden) { hidden++; continue; }
    const it = itemOf(s, bySession.get(s.id), opts);
    if (s.state === "stale") it.quietMs = Math.max(0, now - s.lastEventAt);
    // Phiên nền: chỉ hiện khi nó đang giữ một yêu cầu quyền bạn phải quyết (không thì hook treo).
    if (it.identity.background && !opts.showBackground && it.permIds.length === 0) { background++; continue; }
    items.push(it);
  }
  items.sort(compare);
  // Trùng tên (nhiều tab cùng dự án): đánh số theo thứ tự mở phiên, phiên mở trước giữ tên gốc.
  const byName = new Map<string, BoardItem[]>();
  for (const it of items) (byName.get(it.name) ?? byName.set(it.name, []).get(it.name)!).push(it);
  for (const list of byName.values()) if (list.length > 1) [...list].sort((a, b) => a.startedAt - b.startedAt || cmpId(a, b)).forEach((it, i) => { if (i > 0) it.dup = i + 1; });

  const counts = { needs: 0, running: 0, done: 0, idle: 0, unseen: 0 };
  const needsByReason = zeroNeeds();
  let helpers = 0;
  for (const it of items) {
    counts[it.status]++;
    if (it.status === "done" && it.unseen) counts.unseen++;
    if (it.need) needsByReason[it.need]++;
    helpers += it.helpers;
  }
  return { items, counts, needsByReason, background, hidden, helpers };
}

export const EMPTY_BOARD: AgentBoard = { items: [], counts: { needs: 0, running: 0, done: 0, idle: 0, unseen: 0 }, needsByReason: zeroNeeds(), background: 0, hidden: 0, helpers: 0 };

// ---------------------------------------------------------------- hoạt động cho trọng tài + khay (main)

const NEED_VI: Record<BoardNeed, string> = { permission: "Xin quyền", question: "Hỏi bạn", plan: "Duyệt kế hoạch", input: "Cần thông tin", error: "Lỗi", reply: "Đang hỏi bạn" };
const NEED_EN: Record<BoardNeed, string> = { permission: "Permission", question: "Question", plan: "Plan review", input: "Needs info", error: "Error", reply: "Asking you" };
export const boardNeedText = (n: BoardNeed, lang: "vi" | "en" = "vi"): string => (lang === "en" ? NEED_EN : NEED_VI)[n];

const label = (it: BoardItem) => (it.dup ? `${it.name} #${it.dup}` : it.name);

/**
 * Hai hoạt động của module Agent, đếm theo PHIÊN chính:
 * - `needs-you` (mức 3): phiên cần bạn CHẶN (quyền/câu hỏi/kế hoạch/thông tin). Lượt xong có câu hỏi/lỗi đã có thông báo "ask" riêng
 *   (mức 2, thoáng qua) nên không giữ island ở mức 3 vì nó.
 * - `running` (mức 1): `count` = số PHIÊN đang chạy (subagent không cộng thêm).
 */
export function boardActivities(b: AgentBoard, roster?: AgentRoster): import("./activity").Activity[] {
  const out: import("./activity").Activity[] = [];
  const blocking = b.items.filter((i) => i.status === "needs" && NEED_RANK[i.need!] === 0);
  if (blocking.length) {
    const first = blocking[0]!;
    const byReason = zeroNeeds();
    for (const i of blocking) byReason[i.need!]++;
    out.push({
      moduleId: "agents", key: "needs-you", priority: 3, persistent: true, createdAt: Math.min(...blocking.map((i) => i.since)),
      summary: { icon: "needs", text: blocking.length === 1 ? label(first) : `${blocking.length} phiên cần bạn`, sub: blocking.length === 1 ? (first.detail ?? boardNeedText(first.need!)) : BOARD_NEEDS.filter((k) => byReason[k] > 0).map((k) => `${byReason[k]} ${boardNeedText(k).toLowerCase()}`).join(" · "), tone: "wait" },
      data: { count: blocking.length, byReason, sessionId: first.sessionId, sessions: blocking.map((i) => i.sessionId).slice(0, 10) },
    });
  }
  const running = b.items.filter((i) => i.status === "running");
  if (running.length) {
    const single = running.length === 1 ? running[0]! : undefined;
    const sources = [...new Set(running.map((i) => i.identity.agent === "codex" ? "codex" : i.identity.place === "vscode" ? "vscode" : i.identity.place === "app" ? "desktop" : "cli"))];
    out.push({
      moduleId: "agents", key: "running", priority: 1, persistent: true, createdAt: Math.min(...running.map((i) => i.since)),
      summary: { icon: "agent", text: single ? label(single) : `${running.length} phiên đang chạy`, sub: single ? (single.detail ?? single.task) : undefined, tone: "run" },
      data: { count: running.length, subagents: b.helpers, sessions: running.length, sources, ...(single ? { sessionId: single.sessionId } : {}), ...(roster ? { roster } : {}) },
    });
  }
  return out;
}

/** Dòng tooltip khay: "Agent Island — 5 phiên: 2 cần bạn, 2 đang chạy, 1 xong". */
export function boardTooltip(b: AgentBoard, dnd = false, lang: "vi" | "en" = "vi"): string {
  const vi = lang !== "en";
  const n = b.items.length;
  const parts: string[] = [];
  if (b.counts.needs) parts.push(vi ? `${b.counts.needs} cần bạn` : `${b.counts.needs} need you`);
  if (b.counts.running) parts.push(vi ? `${b.counts.running} đang chạy` : `${b.counts.running} running`);
  if (b.counts.done) parts.push(vi ? `${b.counts.done} xong` : `${b.counts.done} done`);
  const head = n === 0 ? (vi ? "Agent Island — không có phiên agent nào" : "Agent Island — no agent sessions") : `Agent Island — ${n} ${vi ? "phiên" : n === 1 ? "session" : "sessions"}${parts.length ? `: ${parts.join(", ")}` : ""}`;
  return `${head}${dnd ? (vi ? " (không làm phiền)" : " (do not disturb)") : ""}`;
}
