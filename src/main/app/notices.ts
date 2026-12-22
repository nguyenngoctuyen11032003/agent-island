import type { Session, AgentEvent as CoreEvent } from "../../core/types";
import { sessionsAwaitingChildren } from "../../core/agent-roster";
import { isBackgroundSession } from "../../core/agent-identity";
import { DedupeGate, newsKind, permNeedsOwnNotice, stalePerms } from "../../core/notify-class";
import { createChimeGate } from "../../core/chime-gate";
import { needStamp } from "../../core/snooze";
import { dueHandlers, snoozer, snoozedUntil } from "./snooze-state";
import { fragmentOf } from "../settings-fragments";
import agentsFragment from "../settings-fragments/agents";
import { safeSend } from "../integrate";
import { inboxTap } from "../modules/inbox";
import { broker, ctx, dnd, modOn, store } from "./context";
import { hub } from "./agents-hub";
import { agentRoster, pushState } from "./snapshot";
import type { PermissionRequest } from "../permissions";

/**
 * Nối thông báo của agent với âm thanh / hộp thư / thẻ quyền (lõi quyết định ở core/notify-class.ts, test ở tests/notif).
 *  - `onStoreChange`: chuyển trạng thái phiên → âm "news" + mục hộp thư, CHỈ cho điều thật sự cần bạn (chờ / hỏi bước tiếp); xong thường thì im lặng
 *    (trừ khi bật "Báo cả khi agent chạy xong"). Chống trùng theo (phiên, loại) trong cửa sổ ngắn.
 *  - `onPermission`: yêu cầu quyền của subagent khi phiên ĐÃ có thẻ đang chờ thì gom vào thẻ đó (không mục hộp thư/âm riêng); không bao giờ nuốt yêu cầu.
 *  - `onEvent`: sự kiện của phiên chứng tỏ yêu cầu cũ đã được trả lời ở terminal → gỡ thẻ (trả `{}` cho hook) và đóng mục hộp thư.
 */
const CHIME_WINDOW_MS = 8_000;
const lang = (): "vi" | "en" => (ctx.settings.language === "en" ? "en" : "vi");

export function createAgentNotices() {
  const doneDeferred = new Set<string>();
  const gate = new DedupeGate(CHIME_WINDOW_MS);
  // Cổng chuông CHUNG giữa mọi phiên: ≤ 1 tiếng/2 giây; tin Cần bạn (chặn, hỏi-tiếp, lỗi) luôn có ít nhất 1 tiếng (core/chime-gate.ts, audit A17/H3).
  const chimes = createChimeGate({
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    emit: (kind) => safeSend(ctx.island, "news", { id: "", kind, sound: ctx.settings.sound }),
  });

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
      // Agent chính đã Stop nhưng subagent còn chạy: chưa phải "xong", đừng phát tiếng/thông báo (M7, roster).
      const holding = modOn("agents") ? sessionsAwaitingChildren(agentRoster()) : new Set<string>();
      const notifyOnDone = fragmentOf(ctx.settings, agentsFragment).notify.onDone;
      for (const s of store.all()) {
        const was = before.get(s.id)?.state;
        // Đã hoãn "xong" vì subagent còn chạy: báo khi subagent cuối cùng xong (trạng thái phiên không đổi nữa nên tự nhận biết ở đây).
        const deferred = doneDeferred.has(s.id) && s.state === "done" && !holding.has(s.id);
        if (deferred) doneDeferred.delete(s.id);
        else if (!before.has(s.id) || was === s.state) { if (s.state !== "done") doneDeferred.delete(s.id); continue; }
        if (s.state === "done" && holding.has(s.id)) { doneDeferred.add(s.id); continue; }
        if (s.state === "ended") {
          hub.perm?.engine.endSession(s.id); // quy tắc "hết phiên" chấm dứt cùng phiên
          snoozer.cancel(s.id);
          // Phiên đã kết thúc: không còn thẻ/mục nào đáng chờ (không để thẻ ma, không để huy hiệu chưa đọc mãi).
          releaseSession(s.id);
          inboxTap.agentMark?.(s.id, ["perm", "waiting", "ask", "done"], "handled");
          gate.forget(`${s.id}|`);
          continue;
        }
        // Rời trạng thái chờ/hỏi sang chạy lại (đã trả lời ở terminal/island): các mục chờ của phiên đã qua.
        if (was === "waiting" && s.state !== "waiting" && !broker.list().some((p) => p.sessionId === s.id)) inboxTap.agentMark?.(s.id, ["perm", "waiting"], "handled");
        if (s.state === "running" && was === "done") inboxTap.agentMark?.(s.id, ["ask", "done"], "handled");
        // Phiên chạy nền (claude -p / codex exec do agent khác sinh ra): không âm báo, không mục hộp thư (thẻ quyền của nó vẫn hiện qua onPermission).
        if (isBackgroundSession(s)) continue;
        const kind = newsKind(s, notifyOnDone);
        if (!kind) continue; // THÔNG TIN (xong không cần bạn, nhàn rỗi…): chỉ cập nhật trạng thái, không popup/âm/hộp thư
        const at = Date.now();
        // Hộp thư ghi mọi điều đáng báo (kể cả khi DND), trừ "Xin quyền" vì đã ghi qua onPermission.
        const isPerm = (s.waitingMessage ?? "").startsWith("Xin quyền");
        if (!(kind === "waiting" && isPerm) && gate.pass(`${s.id}|inbox|${kind}`, at)) {
          if (kind === "ask") inboxTap.agent?.({ type: "ask", sessionId: s.id, project: s.projectName, agent: s.source, at, ...(s.followUp?.excerpt ?? s.failure?.message ? { excerpt: (s.followUp?.excerpt ?? s.failure?.message)! } : {}), ...(s.followUp ? {} : { failure: true }), lang: lang() });
          else inboxTap.agent?.({ type: kind, sessionId: s.id, project: s.projectName, agent: s.source, at, lang: lang() });
        }
        // Đã hẹn nhắc lại: im lặng cho tới hạn (hết hạn → dueHandlers phát chuông). Tin MỚI (mốc khác) không bị hẹn cũ che: snoozedUntil() so mốc.
        if (!dnd() && !s.hidden && !ctx.settings.hiddenProjects.includes(s.projectName) && snoozedUntil(s) === undefined && gate.pass(`${s.id}|chime|${kind === "ask" ? "waiting" : kind}`, at)) {
          chimes.request(kind === "done" ? "done" : "waiting", kind !== "done");
        }
      }
    },

    /** Gọi sau `broker.add` của yêu cầu quyền MỚI. */
    onPermission(req: PermissionRequest, project: string, agent: string) {
      const pending = broker.list();
      // Đã có thẻ quyền đang chờ của phiên này và yêu cầu mới đến từ subagent: gom vào thẻ đó (không thêm mục hộp thư/huy hiệu).
      if (!permNeedsOwnNotice(req, pending)) return;
      inboxTap.agent?.({ type: "permission", sessionId: req.sessionId, project, agent, tool: req.tool, at: Date.now(), requestId: req.id, ...(req.agentId ? { sub: req.agentType || req.agentId.slice(0, 8) } : {}), lang: lang() });
    },

    /** Gắn vào broker: thẻ quyền quyết định/đóng/hết giờ → dọn mục hộp thư. Gọi một lần sau initAgentsHub. */
    attach() {
      // Hết hạn nhắc lại: hiện lại thẻ (ảnh chụp mới) và kêu chuông NẾU phiên vẫn đang cần bạn với đúng tin đã hẹn (không bao giờ làm mất tin).
      dueHandlers.push((id, stamp) => {
        const s = store.get(id);
        pushState();
        if (s && needStamp(s) === stamp && !isBackgroundSession(s) && !dnd() && !s.hidden && !ctx.settings.hiddenProjects.includes(s.projectName)) chimes.request("waiting", true);
      });
      const od = broker.onDecided, oc = broker.onClosed;
      broker.onDecided = (v, r, o, by) => { od(v, r, o, by); permissionGone(v); };
      broker.onClosed = (v, reason) => { oc(v, reason); permissionGone(v); };
    },

    /** Mọi sự kiện agent đã chuẩn hóa (sau store.apply). */
    onEvent(ev: CoreEvent) {
      const pending = broker.list();
      if (pending.length === 0) return;
      const ids = stalePerms(ev.type, { sessionId: ev.sessionId, ...(ev.agentId ? { agentId: ev.agentId } : {}), ...(ev.toolName ? { toolName: ev.toolName } : {}), ...(ev.toolSummary ? { toolSummary: ev.toolSummary } : {}), ...(ev.synthetic ? { synthetic: true } : {}) },
        pending.map((p) => ({ id: p.id, sessionId: p.sessionId, tool: p.tool, target: p.target, createdAt: p.createdAt, ...(p.agentId ? { agentId: p.agentId } : {}) })));
      for (const id of ids) broker.release(id);
    },
  };
}
export type AgentNotices = ReturnType<typeof createAgentNotices>;
