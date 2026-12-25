import type { Session, AgentEvent as CoreEvent } from "../../core/types";
import { holdsDone, sessionsAwaitingChildren } from "../../core/agent-roster";
import { isBackgroundSession } from "../../core/agent-identity";
import { ackKey, DedupeGate, newsKind, permNeedsOwnNotice, stalePermsFor } from "../../core/notify-class";
import { sessionCue } from "../../core/cue-events";
import soundFragment from "../settings-fragments/sound";
import { createAppCues } from "./cues";
import { needStamp } from "../../core/snooze";
import { isAcked } from "./notice-state";
import { dueHandlers, snoozer, snoozedUntil } from "./snooze-state";
import { fragmentOf } from "../settings-fragments";
import agentsFragment from "../settings-fragments/agents";
import { safeSend } from "../integrate";
import { inboxTap } from "../modules/inbox";
import { broker, ctx, modOn, store } from "./context";
import { hub } from "./agents-hub";
import { agentRoster, pushState, views } from "./snapshot";
import { focusSession } from "./session-focus";
import type { PermissionRequest } from "../permissions";

/**
 * Nối thông báo của agent với âm thanh / hộp thư / thẻ quyền (lõi quyết định ở core/notify-class.ts, test ở tests/notif).
 *  - `onStoreChange`: chuyển trạng thái phiên → mục hộp thư CHỈ cho điều thật sự cần bạn (chờ / hỏi bước tiếp; xong thường thì không, trừ khi bật
 *    "Báo cả khi agent chạy xong"), và âm báo (core/cue-events.ts → cue-center.ts): cần bạn, xong, lỗi, dừng giữa chừng. Chống trùng theo (phiên, loại).
 *  - `onPermission`: yêu cầu quyền của subagent khi phiên ĐÃ có thẻ đang chờ thì gom vào thẻ đó (không mục hộp thư/âm riêng); không bao giờ nuốt yêu cầu.
 *  - `onEvent`: sự kiện của phiên chứng tỏ yêu cầu cũ đã được trả lời ở terminal → gỡ thẻ (trả `{}` cho hook) và đóng mục hộp thư.
 */
const CHIME_WINDOW_MS = 8_000;
const lang = (): "vi" | "en" => (ctx.settings.language === "en" ? "en" : "vi");

/** Tên hiển thị như ở bảng Agent ("web-app #2"), để hai tab cùng dự án không thành hai hàng hộp thư giống hệt. */
const displayNames = (): Map<string, string> => new Map(views().map((v) => [v.id, v.displayName]));
/** Tên việc làm dòng phụ; bỏ chữ giữ chỗ khi người dùng không lưu prompt. */
const taskOf = (s: Session | undefined): string | undefined => (s?.taskTitle && s.taskTitle !== "(prompt ẩn)" ? s.taskTitle : undefined);

export function createAgentNotices(cues = createAppCues()) {
  const doneDeferred = new Set<string>();
  /** `doneAt` của lượt đã báo: agent phụ xin quyền rồi được trả lời đưa phiên về đúng lượt đó, không phải tin mới. */
  const toldDoneAt = new Map<string, number | undefined>();
  const gate = new DedupeGate(CHIME_WINDOW_MS);
  /** Phiên người dùng không muốn nghe: ẩn, dự án bị ẩn, chạy nền (do agent khác sinh ra). */
  const muted = (s: Session) => isBackgroundSession(s) || !!s.hidden || ctx.settings.hiddenProjects.includes(s.projectName);
  /** Còn đang chờ đúng tin đã kêu (chưa trả lời, chưa bấm xem, chưa hẹn lại): điều kiện để nhắc lại. */
  const stillNeeds = (id: string, stamp: number | undefined) => () => {
    const s = store.get(id);
    return !!s && !muted(s) && needStamp(s) === stamp && snoozedUntil(s) === undefined && !isAcked(ackKey(s.state === "waiting" ? "wait" : "ask", id, stamp!));
  };
  const cueFor = (prev: Session | undefined, s: Session, released: boolean) => {
    if (muted(s) || snoozedUntil(s) !== undefined) return;
    const c = sessionCue(prev, s, { now: Date.now(), released, doneMinMs: fragmentOf(ctx.settings, soundFragment).doneMinSec * 1000 });
    if (!c) return;
    // Cùng phiên vừa kêu xong mà chưa được trả lời (tin trùng, đổi sang yêu cầu kế tiếp): không kêu dồn, nhưng vẫn nhắc lại nếu còn chờ.
    const silent = !gate.pass(`${s.id}|chime|${c.cue}`, Date.now());
    // Cần bạn và lỗi còn "chờ bạn": bị Không làm phiền chặn thì báo sau khi hết, nếu phiên vẫn như thế.
    const waits = c.cue === "need" || c.cue === "error";
    cues.raise({ cue: c.cue, key: c.key, silent, ...(waits ? { remind: c.remind, pending: stillNeeds(s.id, needStamp(s)) } : {}) });
  };

  /** Mọi yêu cầu quyền còn chờ của phiên đã qua (phiên kết thúc / người dùng đã đi tiếp): gỡ thẻ. */
  const releaseSession = (sessionId: string) => { for (const p of broker.list()) if (p.sessionId === sessionId) broker.release(p.id); };

  /** Yêu cầu quyền đã được quyết định/đóng: hết thẻ nào của phiên thì các mục "xin quyền/chờ" trong hộp thư đã qua. */
  const permissionGone = (req: PermissionRequest) => {
    if (broker.list().some((p) => p.sessionId === req.sessionId)) return;
    inboxTap.agentMark?.(req.sessionId, ["perm", "waiting"], "handled");
    pushState();
  };

  return {
    onStoreChange(before: Map<string, Session>) {
      // Agent chính đã Stop nhưng subagent hoặc việc nền còn chạy: chưa phải "xong", đừng phát tiếng/thông báo (M7, roster).
      const holding = modOn("agents") ? sessionsAwaitingChildren(agentRoster()) : new Set<string>();
      const notifyOnDone = fragmentOf(ctx.settings, agentsFragment).notify.onDone;
      let names: Map<string, string> | undefined;
      const nameOf = (s: Session) => (names ??= displayNames()).get(s.id) ?? s.projectName;
      for (const s of store.all()) {
        const prev = before.get(s.id);
        const was = prev?.state;
        // Không còn gì chờ bạn (đã trả lời, chạy tiếp, phiên đóng): ngừng nhắc ngay.
        if (needStamp(s) === undefined) {
          cues.settlePrefix(`need:${s.id}:`);
          // Vừa được trả lời: yêu cầu kế tiếp là việc MỚI, phải có tiếng ngay (cửa sổ chống trùng không được nuốt).
          if (prev && needStamp(prev) !== undefined) gate.forget(`${s.id}|chime|need`);
        }
        const held = holdsDone(s, holding);
        // Việc nền vừa bị bỏ vì QUÁ HẠN (không có tín hiệu xong): bỏ luôn tin đã hoãn, không reo "xong" muộn hàng giờ.
        if (!holding.has(s.id) && s.background?.some((x) => x.expired && prev?.background?.some((y) => y.id === x.id && !y.expired))) doneDeferred.delete(s.id);
        // Đã hoãn "xong" vì subagent/việc nền còn chạy: báo khi cái cuối cùng xong (trạng thái phiên không đổi nữa nên tự nhận biết ở đây).
        const deferred = doneDeferred.has(s.id) && s.state === "done" && !holding.has(s.id);
        // Đã báo ở lượt này (hết hoãn, hoặc lượt mới hỏi/lỗi) thì tin "xong" đang hoãn hết hiệu lực: không báo lần hai.
        if (s.state === "done" && !held) doneDeferred.delete(s.id);
        const told = s.state === "done" && toldDoneAt.has(s.id) && toldDoneAt.get(s.id) === s.doneAt;
        if (s.state === "done" && !held) toldDoneAt.set(s.id, s.doneAt);
        // Âm báo xét riêng với hộp thư/popup: xong thường vẫn có tiếng dù không có thông báo.
        if (!held && !told) cueFor(prev, s, deferred);
        // Phiên mới thấy mà đã cần bạn ngay từ sự kiện đầu (island bật sau, hook vừa cài) vẫn được báo.
        if (!deferred && ((!before.has(s.id) && !newsKind(s, false)) || was === s.state)) { if (s.state !== "done") doneDeferred.delete(s.id); continue; }
        if (held) { doneDeferred.add(s.id); continue; }
        if (s.state === "ended") {
          hub.perm?.engine.endSession(s.id); // quy tắc "hết phiên" chấm dứt cùng phiên
          snoozer.cancel(s.id);
          // Phiên đã kết thúc: không còn thẻ/mục nào đáng chờ (không để thẻ ma, không để huy hiệu chưa đọc mãi).
          releaseSession(s.id);
          inboxTap.agentMark?.(s.id, ["perm", "waiting", "ask", "done"], "handled");
          gate.forget(`${s.id}|`);
          toldDoneAt.delete(s.id);
          continue;
        }
        // Rời trạng thái chờ/hỏi sang chạy lại (đã trả lời ở terminal/island): các mục chờ của phiên đã qua.
        if (was === "waiting" && s.state !== "waiting" && !broker.list().some((p) => p.sessionId === s.id)) inboxTap.agentMark?.(s.id, ["perm", "waiting"], "handled");
        if (s.state === "running" && was === "done") inboxTap.agentMark?.(s.id, ["ask", "done"], "handled");
        // Phiên chạy nền (claude -p / codex exec do agent khác sinh ra): không âm báo, không mục hộp thư (thẻ quyền của nó vẫn hiện qua onPermission).
        if (isBackgroundSession(s) || told) continue;
        const kind = newsKind(s, notifyOnDone);
        if (!kind) continue; // THÔNG TIN (xong không cần bạn, nhàn rỗi…): chỉ cập nhật trạng thái, không popup/âm/hộp thư
        const at = Date.now();
        // Phiên đám mây được dò thấy khi đã xong từ lâu (vd. lúc mở app): hiện trong danh sách, không thành tin mới.
        if (kind === "done" && s.id.startsWith("cloud-") && at - (s.doneAt ?? at) > 2 * 60_000) continue;
        // Hộp thư ghi mọi điều đáng báo (kể cả khi DND), trừ "Xin quyền" vì đã ghi qua onPermission.
        const isPerm = (s.waitingMessage ?? "").startsWith("Xin quyền");
        if (!(kind === "waiting" && isPerm) && gate.pass(`${s.id}|inbox|${kind}`, at)) {
          const detail = (kind === "waiting" ? s.waitingMessage : undefined) ?? taskOf(s);
          const base = { sessionId: s.id, project: nameOf(s), agent: s.source, at, ...(detail ? { detail } : {}), lang: lang() };
          if (kind === "ask") inboxTap.agent?.({ type: "ask", ...base, ...(s.followUp?.excerpt ?? s.failure?.message ? { excerpt: (s.followUp?.excerpt ?? s.failure?.message)! } : {}), ...(s.followUp ? {} : { failure: true }) });
          else inboxTap.agent?.({ type: kind, ...base });
        }
      }
    },

    /** Gọi sau `broker.add` của yêu cầu quyền MỚI. */
    onPermission(req: PermissionRequest, project: string, agent: string, where?: string) {
      const pending = broker.list();
      // Đã có thẻ quyền đang chờ của phiên này và yêu cầu mới đến từ subagent: gom vào thẻ đó (không thêm mục hộp thư/huy hiệu).
      if (!permNeedsOwnNotice(req, pending)) return;
      const detail = req.questions?.[0]?.question || req.target || taskOf(store.get(req.sessionId));
      inboxTap.agent?.({ type: "permission", sessionId: req.sessionId, project: displayNames().get(req.sessionId) ?? project, ...(detail ? { detail } : {}), agent, ...(where ? { where } : {}), tool: req.tool, at: Date.now(), requestId: req.id, ...(req.agentId ? { sub: req.agentType || req.agentId.slice(0, 8) } : {}), lang: lang() });
    },

    /** Gắn vào broker: thẻ quyền quyết định/đóng/hết giờ → dọn mục hộp thư. Gọi một lần sau initAgentsHub. */
    attach() {
      // Hộp thư "Mở"/Enter trên mục agent: đưa cửa sổ của phiên lên trước; không được thì nói rõ bằng toast trên island.
      inboxTap.openAgent = (sessionId) => {
        if (!store.get(sessionId)) return false;
        const fail = lang() === "en" ? "Could not open the session window." : "Không mở được cửa sổ của phiên.";
        void focusSession(sessionId).then((r) => { if (!r.ok) safeSend(ctx.island, "toast", r.message || fail); }, () => safeSend(ctx.island, "toast", fail));
        return true;
      };
      // Hết hạn nhắc lại: hiện lại thẻ (ảnh chụp mới) và kêu chuông NẾU phiên vẫn đang cần bạn với đúng tin đã hẹn (không bao giờ làm mất tin).
      dueHandlers.push((id, stamp) => {
        const s = store.get(id);
        pushState();
        if (s && needStamp(s) === stamp && !muted(s)) cues.raise({ cue: "need", key: `need:${id}:snooze:${Date.now()}`, remind: s.state === "waiting", pending: stillNeeds(id, stamp) });
      });
      const od = broker.onDecided, oc = broker.onClosed;
      broker.onDecided = (v, r, o, by) => { od(v, r, o, by); permissionGone(v); };
      broker.onClosed = (v, reason) => { oc(v, reason); permissionGone(v); };
    },

    /** Mọi sự kiện agent đã chuẩn hóa (sau store.apply). */
    onEvent(ev: CoreEvent) {
      for (const id of stalePermsFor(ev, broker.list())) broker.release(id);
    },
  };
}
export type AgentNotices = ReturnType<typeof createAgentNotices>;
