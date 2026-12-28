import { sameTarget } from "./notify-class";
import { basename } from "./path";
import {
  type AgentEvent,
  type BackgroundTask,
  type Session,
  type Subagent,
  type TimelineItem,
  type WaitReason,
  MAX_SEEN,
  MAX_SUBAGENTS_DONE,
  MAX_TIMELINE,
} from "./types";
import { BACKGROUND_EXPIRE_MS, SUBAGENT_EXPIRE_MS, SUBAGENT_EXPIRE_TOOL_OPEN_MS } from "./roster-timing";

/**
 * Reducer thuần: (phiên | undefined, sự kiện) -> phiên mới.
 * - Idempotent: loại trùng theo (ts, type, tool) và không đổi trạng thái bằng sự kiện cũ hơn lastEventAt.
 * - Chịu lỗi: trường thiếu dùng mặc định.
 * Không phụ thuộc Electron.
 */
export function reduce(prev: Session | undefined, e: AgentEvent): Session {
  const key = `${e.ts}|${e.type}|${e.toolUseId ?? e.toolName ?? ""}|${e.agentId ?? ""}`;
  if (prev?.seen.includes(key)) return prev;

  const s: Session = prev ? clone(prev) : fresh(e);
  s.seen.push(key);
  if (s.seen.length > MAX_SEEN) s.seen.splice(0, s.seen.length - MAX_SEEN);

  // Phiên đã kết thúc mà tiến trình MỚI tiếp tục (claude --resume dùng lại session_id): sống lại và theo PID mới;
  // giữ PID cũ (đã chết) thì `tick` kết thúc phiên ngay lần quét kế tiếp. Sự kiện cũ hơn lúc kết thúc không làm phiên sống lại.
  // Kết thúc do SUY ĐOÁN (quét PID, Codex im lặng lâu, máy vừa ngủ dậy) thì MỌI sự kiện mới hơn lúc đó đều chứng tỏ phiên còn sống:
  // nếu không, Stop/xin quyền tới sau bị nuốt và bạn không bao giờ biết phiên đã xong hay đang cần bạn.
  const starts = e.type === "session_start" || e.type === "prompt" || e.type === "tool_start";
  const guessed = prev?.state === "ended" && prev.endedBy === "probe" && e.type !== "session_end" && e.type !== "subagent_stop" && e.ts > (prev.endedAt ?? 0);
  const revive = prev?.state === "ended" && e.ts >= s.lastEventAt && (starts || guessed);
  if (revive) {
    // Cùng PID đã bị coi là chết mà SAU đó vẫn gửi sự kiện: PID đó là shell trung gian của hook, không phải agent.
    // Sự kiện xảy ra TRƯỚC lúc dò (đọc lại từ spool sau khi app tắt lâu) không chứng tỏ điều đó: vẫn dò PID như thường, không thì phiên chết kẹt mãi.
    if (guessed && e.ts > (prev.probedAt ?? 0) && e.type !== "session_start" && e.pid !== undefined && e.pid === s.pid) s.pidSuspect = true;
    if (e.type === "session_start") s.pidSuspect = undefined;
    s.state = "running";
    s.endedAt = undefined;
    s.endedBy = undefined;
    s.probedAt = undefined;
    s.doneAt = undefined;
    s.background = undefined; // lần chạy trước đã hết: việc nền của nó không còn
    s.jobStartedAt = undefined;
    if (e.pid) s.pid = e.pid;
    if (e.transcriptPath) s.transcriptPath = e.transcriptPath;
  }

  // Bổ sung metadata nếu trước đó thiếu.
  if (e.cwd && (!s.cwd || s.cwd === "")) {
    s.cwd = e.cwd;
    s.projectName = basename(e.cwd);
  }
  if (e.pid && !s.pid) s.pid = e.pid;
  if (e.transcriptPath && !s.transcriptPath) s.transcriptPath = e.transcriptPath;
  if (e.source !== "unknown" && s.source === "unknown") s.source = e.source;
  if (e.host && !s.host) s.host = e.host;
  if (e.agent && !s.agent) s.agent = e.agent;
  if (e.envLabel && !s.envLabel) s.envLabel = e.envLabel;
  if (e.ts < s.startedAt) s.startedAt = e.ts; // sự kiện đầu phiên tới sau (đảo thứ tự): giữ mốc sớm nhất

  // `ts` là giờ KHỞI ĐỘNG tiến trình hook (Node ~100 ms+), nên một Notification có thể "cũ hơn" sự kiện đã tới trước nó dù xảy ra SAU.
  // Cho nó dung sai ngắn: chậm hơn ngưỡng này mới coi là đến sai thứ tự.
  // Stop/ngắt của agent chính: so với việc gần nhất của CHÍNH nó (`aliveAt`). `lastEventAt` còn gồm agent phụ nền, mà hook của chúng chen ngang
  // vài ms là Stop bị coi là "cũ" và phiên kẹt "đang chạy".
  const turnEnd = !e.agentId && (e.type === "turn_stop" || e.type === "interrupt");
  const stale = e.ts < (turnEnd ? Math.min(s.aliveAt ?? s.lastEventAt, s.lastEventAt) : s.lastEventAt - (e.type === "notification" ? NOTIFICATION_JITTER_MS : 0));
  const timelineOnly = stale;
  if ((e.type === "session_start" || e.type === "prompt" || (e.type === "tool_start" && !e.agentId)) && e.ts > (s.aliveAt ?? 0)) s.aliveAt = e.ts;

  // Công cụ của agent chính bắt đầu/xong, hoặc nó đã xong lượt: nó không còn chờ bạn.
  if (s.mainWaiting && !timelineOnly && !e.agentId && (e.type === "turn_stop" || e.type === "tool_start" || (e.type === "tool_end" && (!s.mainWaiting.tools?.length || !e.toolUseId || s.mainWaiting.tools.includes(e.toolUseId))))) s.mainWaiting = undefined;

  switch (e.type) {
    case "session_start":
      if (!timelineOnly && (!prev || revive)) s.state = "idle";
      // Mở lại/resume khi tiến trình cũ chưa kịp báo SessionEnd: tiến trình mới đứng ở dấu nhắc, lượt cũ và agent phụ cũ không còn.
      // "compact"/"clear" bắn giữa phiên đang chạy nên không đụng.
      else if (!timelineOnly && (e.message === "resume" || e.message === "startup")) {
        orphanSubagents(s, e.ts);
        if (s.state === "running" || s.state === "waiting" || s.state === "stale") stopTurn(s, e.ts);
      }
      if (!timelineOnly && (e.message === "resume" || e.message === "startup")) s.background = s.jobStartedAt = undefined;
      // Tiến trình MỚI nhận lại phiên (claude --resume): theo PID mới, để SessionEnd của tiến trình cũ tới muộn không kết thúc phiên.
      if (!timelineOnly && e.pid && s.pid && e.pid !== s.pid) s.pid = e.pid;
      break;

    case "prompt":
      if (!timelineOnly) {
        const kept = e.synthetic === true && subWaiting(s); // tác vụ nền báo kết quả: không phải bạn trả lời
        s.state = kept ? "waiting" : "running";
        s.turnStartedAt = e.ts;
        s.doneAt = undefined;
        if (!kept) clearWait(s);
        s.failure = undefined;
        s.followUp = undefined;
        s.currentAction = undefined;
        if (e.message && !(e.synthetic && s.taskTitle)) s.taskTitle = e.message; // báo kết quả tác vụ nền không phải việc bạn giao
        if (!e.synthetic && s.hidden) s.hidden = undefined; // "Ẩn" chỉ tới khi có việc mới
        // Không còn việc nền nào đang đợi: việc trước đã tổng kết xong. (Danh sách chưa trừ `finishedTasks` của chính sự kiện này.)
        if (!hasLiveBackground(s)) s.jobStartedAt = undefined;
      }
      dropInferred(s, "prompt", e);
      addItem(s, { kind: "prompt", ts: e.ts, label: e.message ?? "(prompt)", depth: 0, ...(e.inferred ? { inferred: true } : {}) }, e);
      break;

    case "tool_start": {
      const depth = e.agentId ? 1 : 0;
      const label = [e.toolName, e.toolSummary].filter(Boolean).join(": ") || "tool";
      // Một agent khác (subagent song song) đang chờ người dùng thì công cụ của agent này bắt đầu KHÔNG xóa "chờ" của nó.
      // So khớp cả khi agent chính đang chờ (waitingAgentId rỗng) mà một subagent làm việc: chờ của agent chính phải được giữ.
      const otherWaiting = s.state === "waiting" && (s.waitingAgentId ?? "") !== (e.agentId ?? "");
      // Agent chính đã dừng (xong, đang hỏi bạn, lỗi, bị ngắt) mà agent phụ NỀN chạy công cụ: phiên giữ nguyên trạng thái đó. Lật về "đang chạy"
      // thì câu hỏi/lỗi bị giấu và phiên kẹt "đang chạy" sau khi agent phụ xong (không có Stop nào nữa). Agent phụ vẫn hiện là đang chạy ở bảng.
      const parked = mainParked(s, e);
      if (!timelineOnly && !parked) {
        if (!otherWaiting) {
          if (e.agentId && s.state === "waiting") answered(s, e.agentId);
          else { s.state = "running"; clearWait(s); } // quay lại running sau waiting
        }
        s.currentAction = label;
        if (!e.agentId) { s.doneAt = undefined; s.followUp = undefined; } // agent chính đã làm tiếp: câu hỏi cũ hết hiệu lực
        if (!s.turnStartedAt) s.turnStartedAt = e.ts;
      }
      // PostToolUse tới TRƯỚC PreToolUse (hook chậm nằm trong spool, công cụ quá nhanh): công cụ đã xong, đừng mở lại thành mục chạy mãi.
      const closed = e.toolUseId ? s.timeline.find((t) => t.kind === "tool" && t.toolUseId === e.toolUseId) : undefined;
      // PreToolUse của lượt đã dừng tới muộn: PostToolUse của nó đã qua hoặc sẽ không tới nữa.
      const over = timelineOnly && !e.agentId && (s.state === "done" || s.state === "idle" || e.ts < (s.turnStartedAt ?? 0));
      const sub = e.agentId ? touchSub(s, e) : undefined;
      const ghost = over || (!!e.agentId && !sub); // agent phụ đó đã xong
      // Mục do PreToolUse dựng luôn có cờ `open`, mục do PostToolUse (tới trước) dựng thì chưa: hook bắn lặp chỉ đếm một lần.
      const counted = closed?.open !== undefined;
      if (sub && closed) { if (!counted) sub.toolCalls = (sub.toolCalls ?? 0) + 1; }
      else if (sub) { sub.currentAction = label; sub.openTools = (sub.openTools ?? 0) + 1; sub.toolCalls = (sub.toolCalls ?? 0) + 1; sub.waiting = undefined; }
      if (!counted) s.stats.toolCalls += 1;
      if (!counted && isEdit(e.toolName)) {
        if (e.toolLink) {
          const files = (s.stats.editedFiles ??= []);
          if (!files.includes(e.toolLink) && files.length < 500) files.push(e.toolLink);
          s.stats.filesEdited = files.length;
        } else s.stats.filesEdited += 1;
      }
      if (closed) { closed.ts = Math.min(closed.ts, e.ts); closed.open ??= false; if (e.toolLink) closed.link = e.toolLink; }
      else addItem(s, { kind: "tool", ts: e.ts, ...(ghost ? { endTs: e.ts } : {}), label, toolName: e.toolName, toolUseId: e.toolUseId, ...(e.toolLink ? { link: e.toolLink } : {}), depth, open: !ghost, ...(e.agentId ? { agentId: e.agentId } : {}) }, e);
      // Hai công cụ này chỉ làm một việc là chờ bạn trả lời: "cần bạn" ngay, không đợi Notification (có nơi không bắn).
      const ask: WaitReason | undefined = e.toolName === "AskUserQuestion" ? "question" : e.toolName === "ExitPlanMode" ? "plan" : undefined;
      if (ask && !e.agentId && !timelineOnly && !ghost && !closed?.endTs) {
        const tools = e.toolUseId ? [e.toolUseId] : undefined;
        if (otherWaiting) s.mainWaiting = { reason: ask, since: e.ts, tools };
        else { s.state = "waiting"; s.waitingReason = ask; s.waitingSince = e.ts; s.waitingTools = tools; }
        s.hidden = undefined;
      }
      break;
    }

    case "tool_end": {
      const item = e.toolUseId
        ? s.timeline.find((t) => t.toolUseId === e.toolUseId)
        // Không có tool_use_id (agent/phiên bản không gửi): đóng mục mở CŨ NHẤT cùng tên tool và cùng cấp (agent chính/subagent),
        // nếu không mục "đang chạy" mở mãi và làm lệch ngưỡng stale.
        : e.toolName ? s.timeline.find((t) => t.kind === "tool" && t.open && t.toolName === e.toolName && !t.toolUseId && t.depth === (e.agentId ? 1 : 0)) : undefined;
      const subEnd = e.agentId ? touchSub(s, e) : undefined;
      if (subEnd) {
        subEnd.openTools = Math.max(0, (subEnd.openTools ?? 0) - 1);
        if (subEnd.openTools === 0) subEnd.currentAction = undefined;
        if (e.ok !== undefined) subEnd.lastToolFailed = e.ok === false;
        subEnd.waiting = undefined;
      }
      const cut = s.state === "idle" && item !== undefined && !item.open && !e.agentId; // lượt đã bị ngắt và mục này đã đóng theo: không làm phiên "chạy" lại
      if (item) {
        item.endTs = e.durationMs ? item.ts + e.durationMs : e.ts;
        item.ok = e.ok;
        item.open = false;
      } else {
        const depth = e.agentId ? 1 : 0;
        const label = [e.toolName, e.toolSummary].filter(Boolean).join(": ") || "tool";
        addItem(s, { kind: "tool", ts: e.ts, endTs: e.ts, label, toolName: e.toolName, toolUseId: e.toolUseId, ok: e.ok, depth }, e);
      }
      if (!timelineOnly && s.state !== "done" && s.state !== "ended" && !cut && !mainParked(s, e)) {
        // Đang chờ duyệt: tool kết thúc mà không còn tool nào đang mở nghĩa là yêu cầu đã được trả lời
        // (tool được duyệt đã chạy xong). Còn tool mở (chính tool đang chờ duyệt) thì vẫn giữ "chờ".
        // Biết đích xác thông báo nói tới công cụ nào thì chỉ xét các công cụ đó (lệnh Agent của agent chính mở suốt lúc agent phụ làm việc).
        if (s.state !== "waiting") { s.state = "running"; clearWait(s); }
        else if (waitAnswered(s, e)) answered(s, s.waitingAgentId);
        // Nhãn "đang làm": công cụ vừa xong mà công cụ khác còn chạy thì nói về cái CÒN chạy.
        const live = lastOpenTool(s);
        if (live) s.currentAction = live.label;
        // Esc giữa lúc công cụ chạy: Claude Code báo is_interrupt ở công cụ rồi thôi, không có Stop.
        if (e.interrupted && !e.agentId) stopTurn(s, e.ts);
      }
      break;
    }

    case "notification":
      // Chỉ những thông báo cần người dùng mới chuyển waiting.
      if (!timelineOnly && needsUser(e.notificationType) && s.state !== "ended") {
        const reason = waitReasonOf(e.notificationType, e.message);
        // Notification của Claude Code không kèm agent_id kể cả khi agent phụ xin quyền: đang chờ sẵn cùng lý do thì là lời nhắc của lần chờ đó;
        // không thì tìm agent đang mở đúng công cụ mà câu thông báo nêu tên (chỉ khi duy nhất, không đoán giữa nhiều agent).
        const target = waitTarget(s, e);
        const again = !e.agentId && !e.agentKnown && s.state === "waiting" && s.waitingReason === reason;
        const agentId = e.agentId ?? (e.agentKnown ? undefined : again ? s.waitingAgentId : target.agentId);
        // Cùng một yêu cầu nhắc lại (Notification thật + thông báo tổng hợp): giữ mốc bắt đầu chờ, không đặt lại bộ đếm "đã chờ".
        const sameWait = s.waitingSince !== undefined && s.waitingReason === reason && (s.waitingAgentId ?? "") === (agentId ?? "");
        parkMainWait(s, agentId);
        s.state = "waiting";
        s.waitingMessage = e.message;
        s.waitingReason = reason;
        if (!sameWait) s.waitingSince = e.ts;
        s.waitingAgentId = agentId;
        s.waitingTools = target.tools;
        // Việc cần bạn thắng lựa chọn "ẩn phiên": nếu không, yêu cầu quyền/câu hỏi của phiên đã ẩn sẽ không hiện ở đâu cả.
        if (s.hidden) s.hidden = undefined;
        // Thông báo của một subagent: ghi đúng subagent đó cần bạn (không dồn vào agent chính).
        const w = agentId ? touchSub(s, { ...e, agentId }) : undefined;
        if (w) w.waiting = { reason, since: s.waitingSince!, ...(e.message ? { message: e.message } : {}) };
      } else if (e.notificationType === "idle_prompt" && !e.agentId && stuckAtPrompt(s, e.ts)) stopTurn(s, e.ts);
      addItem(s, { kind: "notification", ts: e.ts, label: e.message ?? e.notificationType ?? "thông báo", depth: 0 }, e);
      break;

    case "turn_stop":
      if (!timelineOnly && s.state !== "ended") {
        s.doneAt = e.ts;
        s.currentAction = undefined;
        if (e.ok === false) s.failure = { at: e.ts, ...(e.message ? { message: e.message } : {}) };
        s.followUp = e.followUp && e.ok !== false ? { at: e.ts, kind: e.followUp.kind, excerpt: e.followUp.excerpt } : undefined;
        // Hook Stop có thể xong trong khi subagent nền vẫn chạy: chỉ đóng mục của agent chính, giữ mục của subagent còn mở.
        closeOpenItems(s, e.ts, true);
        if (e.backgroundTasks) {
          reconcileSubagents(s, e);
          if (!e.agentId) replaceBackground(s, e);
          if (hasLiveBackground(s)) s.jobStartedAt ??= s.turnStartedAt;
        }
        // Lượt kết thúc bằng câu hỏi hoặc lỗi = cần bạn: thắng lựa chọn "ẩn phiên" như yêu cầu quyền.
        if (!e.agentId && (s.followUp || e.ok === false)) s.hidden = undefined;
        // Agent chính xong nhưng agent phụ nền vẫn đang xin quyền ở terminal: vẫn "cần bạn"; trả lời xong thì về "xong".
        if (subWaiting(s)) s.state = "waiting";
        else if (s.state === "waiting") answered(s, undefined);
        else { s.state = "done"; clearWait(s); }
      }
      dropInferred(s, "stop", e);
      addItem(s, { kind: "stop", ts: e.ts, label: e.message ? `Xong: ${e.message}` : "Xong lượt", depth: 0, ...(e.inferred ? { inferred: true } : {}) }, e);
      break;

    case "interrupt":
      // Người dùng nhấn Esc: không phải "done", chỉ quay về idle.
      if (!timelineOnly && s.state !== "ended") stopTurn(s, e.ts);
      addItem(s, { kind: "interrupt", ts: e.ts, label: "Bị ngắt", depth: 0 }, e);
      break;

    case "subagent_start": {
      // Không có agent_id (phiên bản cũ): vẫn đếm bằng id tạm, kẻo subagent "vô hình" và số đếm thiếu.
      const id = e.agentId ?? `anon-${e.ts}-${counter++}`;
      const known = s.subagents.find((x) => x.id === id);
      if (known) {
        // Tool của subagent đến trước SubagentStart (đảo thứ tự) hoặc Stop đối chiếu đã dựng sẵn: bổ sung thông tin.
        if (e.agentType && !known.type) known.type = e.agentType;
        if (known.inferred && e.ts < known.startedAt) known.startedAt = e.ts;
        known.inferred = undefined;
        // Agent phụ đã xong được gọi tiếp bằng chính id đó (SendMessage/resume): một lần chạy mới, không mang kết quả cũ.
        if (known.endedAt !== undefined && e.ts > known.endedAt && s.state !== "ended") reopenSub(known, e.ts);
      } else if (s.state !== "ended") {
        s.subagents.push({ id, type: e.agentType, startedAt: e.ts, lastEventAt: e.ts });
        trimSubagents(s);
      }
      addItem(s, { kind: "subagent", ts: e.ts, label: `Subagent ${e.agentType ?? ""} bắt đầu`.trim(), depth: 1, open: true, agentId: id }, e);
      break;
    }

    case "subagent_stop": {
      let sub = e.agentId ? s.subagents.find((x) => x.id === e.agentId) : undefined;
      // Không có agent_id: đóng subagent mở CŨ NHẤT (cùng loại nếu biết), không bao giờ để số "đang chạy" kẹt.
      if (!e.agentId) sub = s.subagents.find((x) => !x.endedAt && (!e.agentType || !x.type || x.type === e.agentType)) ?? s.subagents.find((x) => !x.endedAt);
      if (!sub && e.agentId) {
        // Mất SubagentStart: vẫn ghi nhận một subagent đã xong (số "xong" không hụt).
        sub = { id: e.agentId, type: e.agentType, startedAt: e.ts, inferred: true };
        s.subagents.push(sub);
      }
      if (sub && !sub.endedAt) {
        sub.endedAt = e.ts;
        sub.endReason = "stop";
        sub.lastEventAt = Math.max(sub.lastEventAt ?? 0, e.ts);
        sub.currentAction = undefined;
        sub.openTools = 0;
        sub.waiting = undefined;
        // Yêu cầu đang chờ chính là của subagent này: không còn nữa.
        if (s.waitingAgentId === sub.id) { if (s.state === "waiting") answered(s, sub.id); else clearWait(s); }
      }
      if (sub) trimSubagents(s);
      const open = (sub && s.timeline.find((t) => t.kind === "subagent" && t.open && t.agentId === sub!.id))
        ?? s.timeline.find((t) => t.kind === "subagent" && t.open && !t.agentId && t.label.startsWith("Subagent"));
      if (open) {
        open.open = false;
        open.endTs = e.ts;
      }
      addItem(s, { kind: "subagent", ts: e.ts, label: `Subagent ${e.agentType ?? ""} xong`.trim(), depth: 1, ...(sub ? { agentId: sub.id } : {}) }, e);
      // Giữ nguyên trạng thái phiên.
      break;
    }

    case "session_end":
      // SessionEnd của tiến trình CŨ (PID khác PID hiện tại, do phiên đã được tiến trình mới nhận lại) không kết thúc phiên.
      if (e.pid && s.pid && e.pid !== s.pid && !s.pidSuspect) break;
      // SessionEnd của lần chạy TRƯỚC tới muộn (đọc lại từ spool, cùng PID): phiên đã được mở lại sau mốc đó thì không kết thúc oan.
      if (s.state !== "ended" && s.aliveAt !== undefined && e.ts < s.aliveAt) break;
      s.state = "ended";
      s.endedAt = e.ts;
      s.endedBy = e.inferred ? "probe" : undefined;
      s.currentAction = undefined;
      s.followUp = undefined;
      s.background = s.jobStartedAt = undefined;
      clearWait(s);
      orphanSubagents(s, e.ts);
      closeOpenItems(s, e.ts);
      break;
  }

  // Tín hiệu đã xong chỉ BỎ việc nền (không bao giờ thêm) nên đến sai thứ tự vẫn áp được.
  if (e.finishedTasks && s.background) {
    const left = s.background.filter((x) => !e.finishedTasks!.includes(x.id));
    s.background = left.length ? left : undefined;
  }
  if (e.title) s.title = e.title;
  if (e.ts > s.lastEventAt) s.lastEventAt = e.ts;
  return s;
}

/** Chuyển trạng thái do đồng hồ (không có sự kiện hook): stale / ended. */
export interface Probe {
  now: number;
  staleMs: number;
  /** true/false nếu biết; undefined nếu không có pid. */
  pidAlive?: boolean;
  /** mtime transcript, nếu đọc được. */
  transcriptMtime?: number;
  /** Máy vừa ngủ dậy lúc này (ms): thời gian ngủ không phải "im lặng", đếm lại từ đây trước khi kết luận phiên không còn tín hiệu. */
  awakeSince?: number;
  /** Sổ phiên của Claude Code đang báo bận: im lặng bao lâu cũng không phải "stale" (suy nghĩ lâu, lệnh dài, agent nền). */
  busy?: boolean;
}

/** Sai lệch cho phép giữa đồng hồ của hook và của app trước khi coi là đồng hồ đã lùi. */
export const CLOCK_SKEW_MS = 60_000;
/** Dung sai thứ tự cho Notification (hook khởi động chậm). */
export const NOTIFICATION_JITTER_MS = 3000;
/** Chờ duyệt mà không biết PID: sau staleMs x hệ số này không có dấu hiệu sống thì coi là stale. */
const WAITING_STALE_FACTOR = 10;
/** ...nhưng không dưới mức này: người dùng đi ăn trưa lúc Codex (không có PID) chờ duyệt thì không được mất "Cần bạn". */
export const WAITING_NO_PID_MIN_MS = 6 * 60 * 60 * 1000;

/**
 * Còn tool/subagent đang mở (PreToolUse chưa có PostToolUse) mà KHÔNG biết PID: ngưỡng stale = staleMs x hệ số này, nhưng không quá
 * TOOL_OPEN_STALE_MAX_MS (và không bao giờ dưới staleMs). PID biết là còn sống thì không bao giờ stale vì lệnh dài.
 */
export const TOOL_OPEN_STALE_FACTOR = 10;
export const TOOL_OPEN_STALE_MAX_MS = 4 * 60 * 60 * 1000;

export function tick(s: Session, p: Probe): Session {
  if (s.state === "ended") return s;
  // Đồng hồ máy lùi lại (NTP, đổi giờ tay): lastEventAt ở tương lai làm mọi sự kiện mới bị coi là "cũ"
  // và phiên không bao giờ stale. Đưa về hiện tại.
  if (s.lastEventAt > p.now + CLOCK_SKEW_MS) s = { ...s, lastEventAt: p.now };
  if (p.pidAlive === false) {
    const n = clone(s);
    n.state = "ended";
    n.endedAt = n.endedAt ?? p.now;
    n.endedBy = "probe";
    n.currentAction = undefined;
    n.background = n.jobStartedAt = undefined;
    clearWait(n);
    orphanSubagents(n, p.now);
    closeOpenItems(n, p.now);
    return n;
  }
  // Subagent im lặng quá lâu (mất SubagentStop) thì đóng, không để số "đang chạy" treo mãi. Giữ nguyên tham chiếu nếu không đổi.
  s = expireSubagents(s, p.now, p.pidAlive, p.awakeSince);
  s = expireBackground(s, p.now, p.pidAlive, p.awakeSince);
  // Transcript vừa được ghi thì phiên vẫn đang làm việc dù hook im.
  const lastSign = Math.max(s.lastEventAt, p.transcriptMtime ?? 0);
  const quietFrom = Math.max(lastSign, p.awakeSince ?? 0);
  // Tool còn mở (Bash/build dài): PID sống thì không stale; không rõ PID thì ngưỡng x10.
  const toolOpen = s.timeline.some((t) => t.open);
  const staleMs = toolOpen ? (p.pidAlive === true ? Infinity : Math.max(p.staleMs, Math.min(p.staleMs * TOOL_OPEN_STALE_FACTOR, TOOL_OPEN_STALE_MAX_MS))) : p.staleMs;
  // Chờ duyệt: PID sống thì chờ bao lâu cũng được; không biết PID thì không được kẹt "chờ bạn" mãi.
  if (s.state === "waiting" && p.pidAlive !== true && p.now - quietFrom > Math.max(p.staleMs * WAITING_STALE_FACTOR, WAITING_NO_PID_MIN_MS)) {
    const n = clone(s);
    n.state = "stale";
    clearWait(n);
    return n;
  }
  if (s.state === "running" && !p.busy && p.now - quietFrom > staleMs) {
    const n = clone(s);
    n.state = "stale";
    return n;
  }
  if (s.state === "stale" && (p.busy || p.now - lastSign <= staleMs)) {
    const n = clone(s);
    n.state = "running";
    return n;
  }
  return s;
}

function fresh(e: AgentEvent): Session {
  const cwd = e.cwd ?? "";
  return {
    id: e.sessionId,
    projectName: cwd ? basename(cwd) : "(không rõ)",
    cwd,
    source: e.source,
    state: "idle",
    pid: e.pid,
    transcriptPath: e.transcriptPath,
    startedAt: e.ts,
    lastEventAt: 0,
    timeline: [],
    subagents: [],
    stats: { toolCalls: 0, filesEdited: 0 },
    host: e.host,
    seen: [],
  };
}

function clone(s: Session): Session {
  return { ...s, timeline: s.timeline.map((t) => ({ ...t })), subagents: s.subagents.map((x) => ({ ...x })), stats: { ...s.stats }, seen: [...s.seen] };
}

/** Hook chậm tới sau khi island đã tự dựng mục cho đúng lượt đó (cách nhau không quá chừng này): bỏ mục tự dựng. */
const INFERRED_MERGE_MS = 15_000;
function dropInferred(s: Session, kind: "prompt" | "stop", e: AgentEvent) {
  if (!e.inferred) s.timeline = s.timeline.filter((t) => !(t.kind === kind && t.inferred && Math.abs(e.ts - t.ts) <= INFERRED_MERGE_MS));
}

let counter = 0;
function addItem(s: Session, it: Omit<TimelineItem, "id">, _e: AgentEvent) {
  // Phiên đã kết thúc: không để lại mục "đang chạy" không bao giờ đóng.
  const item = s.state === "ended" && it.open ? { ...it, open: false, endTs: it.endTs ?? it.ts } : it;
  s.timeline.push({ ...item, id: `${it.ts}-${counter++}` });
  // Giữ theo thứ tự thời gian dù sự kiện đến muộn.
  s.timeline.sort((a, b) => a.ts - b.ts);
  trimTimeline(s);
}

/**
 * Cắt về MAX_TIMELINE mục: bỏ mục ĐÃ ĐÓNG cũ nhất trước. Mục còn mở (lệnh dài, subagent) là bằng chứng "phiên đang làm việc"
 * cho `tick`; cắt mất nó thì phiên đang build 30 phút bị gắn "stale" sai. Chỉ khi toàn bộ là mục mở mới bỏ mục mở cũ nhất.
 */
function trimTimeline(s: Session) {
  let extra = s.timeline.length - MAX_TIMELINE;
  if (extra <= 0) return;
  const drop = new Set<number>();
  for (let i = 0; i < s.timeline.length && drop.size < extra; i++) if (!s.timeline[i]!.open) drop.add(i);
  for (let i = 0; i < s.timeline.length && drop.size < extra; i++) drop.add(i);
  s.timeline = s.timeline.filter((_, i) => !drop.has(i));
}

/** `keepSubagents`: không đóng mục của subagent còn đang chạy (hook Stop/ngắt của agent chính không kết thúc subagent nền). */
function closeOpenItems(s: Session, ts: number, keepSubagents = false) {
  const live = keepSubagents ? new Set(s.subagents.filter((x) => !x.endedAt).map((x) => x.id)) : undefined;
  for (const t of s.timeline) if (t.open && !(live && t.agentId && live.has(t.agentId))) { t.open = false; t.endTs = t.endTs ?? ts; }
}

/**
 * Người dùng đã trả lời thẻ quyền (Cho phép/Từ chối) ở island/điện thoại: phiên thôi "chờ" ngay, không đợi sự kiện kế tiếp
 * (tool được duyệt có thể chạy rất lâu mới có PostToolUse). Chỉ đổi khi đang chờ vì quyền; trả về chính `s` nếu không đổi.
 */
export function resolvePermissionWait(prev: Session): Session {
  if (prev.state !== "waiting" || (prev.waitingReason !== "permission" && prev.waitingPerm === undefined)) return prev;
  const s = clone(prev);
  answered(s, prev.waitingAgentId);
  return s;
}

/** Một yêu cầu của `agentId` (rỗng = agent chính) đã được trả lời trong khi island còn giữ yêu cầu khác (`held`) của phiên. */
export function resolveOne(prev: Session, agentId: string, held: readonly HeldPermission[]): Session {
  if (prev.state !== "waiting" || (prev.waitingAgentId ?? "") !== agentId) return dropSubWait(prev, agentId);
  const s = clone(prev);
  answered(s, agentId);
  return holdWaiting(s, held);
}

function dropSubWait(prev: Session, agentId: string): Session {
  if (!agentId) return prev.mainWaiting ? { ...prev, mainWaiting: undefined } : prev;
  if (!prev.subagents.some((x) => x.id === agentId && x.waiting)) return prev;
  const s = clone(prev);
  s.subagents.find((x) => x.id === agentId)!.waiting = undefined;
  return s;
}

/**
 * Bạn vừa TỪ CHỐI một yêu cầu trên island: công cụ đó không chạy và Claude Code không bắn PostToolUse/PostToolUseFailure cho nó
 * ("Permission denials fire PreToolUse but not this event"). Đóng mục của nó, nếu không nó hiện "đang chạy" tới hết lượt.
 * Chỉ đóng khi chắc chắn là công cụ nào (trùng nội dung, hoặc duy nhất). Trả chính `s` nếu không đổi.
 */
export function closeDenied(prev: Session, p: { tool: string; target?: string; agentId?: string }, now: number): Session {
  const asked = askedTools(prev, p);
  const id = asked[0]?.id;
  if (!id || (asked.length > 1 && new Set(asked.map((t) => t.label)).size > 1)) return prev;
  const s = clone(prev);
  const item = s.timeline.find((t) => t.id === id)!;
  item.open = false; item.ok = false; item.endTs = Math.max(item.ts, now);
  const sub = p.agentId ? s.subagents.find((x) => x.id === p.agentId) : undefined;
  if (sub) { sub.openTools = Math.max(0, (sub.openTools ?? 0) - 1); if (!sub.openTools) sub.currentAction = undefined; }
  if (s.currentAction === item.label) s.currentAction = lastOpenTool(s)?.label;
  return s;
}

/** Yêu cầu quyền island đang giữ hộ (broker). */
export interface HeldPermission { id: number; sessionId: string; tool: string; target?: string; createdAt: number; agentId?: string }

/** Công cụ đang mở mà một yêu cầu quyền nói tới: trùng nội dung nếu đối chiếu được, không thì mọi công cụ cùng tên của agent đó. */
function askedTools(s: Session, p: { tool: string; target?: string; agentId?: string }): TimelineItem[] {
  const mine = openTools(s).filter((t) => t.toolName === p.tool && (t.agentId ?? "") === (p.agentId ?? ""));
  const exact = p.target ? mine.filter((t) => sameTarget(t.label.slice(p.tool.length + 2), p.target!, p.tool)) : [];
  return exact.length ? exact : mine;
}

/**
 * Bất biến: còn yêu cầu quyền chưa trả lời thì phiên "chờ bạn", mô tả đúng yêu cầu CŨ NHẤT (khớp thẻ đang hiện).
 * `held`: yêu cầu còn giữ của phiên này. `prev`: phiên trước sự kiện vừa áp (để giữ nguyên mốc của lần chờ đang có). Trả chính `s` nếu không đổi.
 */
export function holdWaiting(s: Session, held: readonly HeldPermission[], prev?: Session): Session {
  if (s.state === "ended" || !held.length) return s;
  const from = s.state === "waiting" ? s : prev?.state === "waiting" ? prev : undefined;
  const oldest = held.reduce((a, b) => (b.createdAt < a.createdAt || (b.createdAt === a.createdAt && b.id < a.id) ? b : a));
  // Lần chờ đang có thuộc về yêu cầu nào: chưa gắn thì là yêu cầu cũ nhất; yêu cầu đó đã được trả lời thì chuyển sang cái cũ nhất còn lại.
  const same = from ? held.find((h) => h.id === from.waitingPerm) ?? (from.waitingPerm === undefined ? oldest : undefined) : undefined;
  const p = same ?? oldest;
  const message = `Xin quyền: ${p.tool}`;
  const reason = waitReasonOf("permission_prompt", message);
  const since = same ? from!.waitingSince ?? p.createdAt : p.createdAt;
  // Công cụ của ĐÚNG yêu cầu này (thông báo của yêu cầu khác có thể vừa ghi đè): nó xong là hết chờ, kể cả khi island đã trả thẻ về terminal.
  const asked = askedTools(s, p).flatMap((t) => (t.toolUseId ? [t.toolUseId] : []));
  const tools = asked.length ? asked : same ? from!.waitingTools : undefined;
  if (s.state === "waiting" && s.waitingPerm === p.id && s.waitingMessage === message && s.waitingReason === reason && s.waitingSince === since && (s.waitingAgentId ?? "") === (p.agentId ?? "") && String(s.waitingTools ?? "") === String(tools ?? "")) return s;
  const n = clone(s);
  parkMainWait(n, p.agentId);
  n.state = "waiting";
  n.waitingPerm = p.id;
  n.waitingMessage = message;
  n.waitingReason = reason;
  n.waitingSince = since;
  n.waitingAgentId = p.agentId;
  n.waitingTools = tools;
  if (n.hidden) n.hidden = undefined;
  return n;
}

/**
 * Đồng hồ máy vừa bị chỉnh `d` ms (NTP, đổi giờ tay). LÙI: dời mọi mốc của phiên theo, nếu không sự kiện mới bị coi là "cũ" (mất Stop) và thời gian
 * đã chạy bị âm/tụt. TỚI: chỉ dời mốc của lượt đang chạy (để không cộng thêm giờ ảo, không thành "im lặng"); mốc đã xong giữ nguyên vì
 * dấu "đã xem" so theo nó. `seen` giữ mốc gốc để vẫn loại được sự kiện trùng.
 */
export function shiftClock(s: Session, d: number): Session {
  if (!d) return s;
  const back = d < 0;
  // Hạn của việc nền tính từ `since`: dời cả hai chiều, kể cả phiên đã xong lượt.
  const background = s.background?.map((x) => ({ ...x, since: x.since + d }));
  const job = { ...(background ? { background } : {}), ...(s.jobStartedAt === undefined ? {} : { jobStartedAt: s.jobStartedAt + d }) };
  if (!back && s.state !== "running" && s.state !== "stale" && s.state !== "waiting") return background || s.jobStartedAt !== undefined ? { ...s, ...job } : s;
  const mv = (t: number | undefined) => (t === undefined || t <= 0 ? t : t + d);
  const n = clone(s);
  Object.assign(n, job);
  const turn = s.turnStartedAt ?? s.startedAt;
  n.lastEventAt = mv(n.lastEventAt)!;
  n.turnStartedAt = mv(n.turnStartedAt);
  n.aliveAt = mv(n.aliveAt);
  n.timeline = n.timeline.map((t) => (back || t.ts >= turn ? { ...t, ts: mv(t.ts)!, ...(t.endTs !== undefined ? { endTs: mv(t.endTs) } : {}) } : t));
  n.subagents = n.subagents.map((x) => (back || x.endedAt === undefined
    ? { ...x, startedAt: mv(x.startedAt)!, ...(x.endedAt !== undefined ? { endedAt: mv(x.endedAt) } : {}), ...(x.lastEventAt !== undefined ? { lastEventAt: mv(x.lastEventAt) } : {}), ...(x.waiting && back ? { waiting: { ...x.waiting, since: mv(x.waiting.since)! } } : {}) } : x));
  if (!back) return n;
  n.startedAt = mv(n.startedAt)!;
  n.doneAt = mv(n.doneAt);
  n.endedAt = mv(n.endedAt);
  n.probedAt = mv(n.probedAt);
  n.waitingSince = mv(n.waitingSince);
  if (n.mainWaiting) n.mainWaiting = { ...n.mainWaiting, since: mv(n.mainWaiting.since) };
  if (n.followUp) n.followUp = { ...n.followUp, at: mv(n.followUp.at)! };
  if (n.failure) n.failure = { ...n.failure, at: mv(n.failure.at)! };
  return n;
}

/** Hết chờ thì về đâu: agent chính đã xong lượt (agent phụ nền mới là bên chờ) → "xong"; còn lại → đang chạy. */
const resumeState = (s: Session): "done" | "running" => (s.doneAt !== undefined ? "done" : "running");

/** Sự kiện công cụ của AGENT PHỤ khi agent chính đã dừng hẳn (xong lượt, hoặc bị ngắt sau khi đã có lượt). */
const mainParked = (s: Session, e: AgentEvent): boolean => !!e.agentId && (s.state === "done" || (s.state === "idle" && s.turnStartedAt !== undefined));

/**
 * Yêu cầu của `agentId` (rỗng = agent chính) đã được trả lời. Còn agent phụ khác cũng đang chờ bạn thì phiên chuyển sang chờ bên chờ lâu nhất,
 * không thì hết chờ. Cần cho lúc island không giữ thẻ (đã trả về terminal): trả lời một bên không được giấu bên còn lại.
 */
function answered(s: Session, agentId: string | undefined) {
  const rest = s.subagents.filter((x) => x.endedAt === undefined && x.waiting && x.id !== agentId).map((x) => ({ x, w: x.waiting! }));
  const main = agentId ? s.mainWaiting : undefined;
  clearWait(s);
  s.state = resumeState(s);
  if (main) {
    for (const { x, w } of rest) x.waiting = w;
    s.state = "waiting";
    s.waitingReason = main.reason; s.waitingSince = main.since; s.waitingMessage = main.message; s.waitingTools = main.tools;
    return;
  }
  if (!rest.length) return;
  for (const { x, w } of rest) x.waiting = w;
  const next = rest.reduce((a, b) => (b.w.since < a.w.since ? b : a));
  s.state = "waiting";
  s.waitingAgentId = next.x.id;
  s.waitingReason = next.w.reason;
  s.waitingSince = next.w.since;
  s.waitingMessage = next.w.message;
  const open = openTools(s).filter((t) => t.agentId === next.x.id && t.toolUseId).map((t) => t.toolUseId!);
  if (open.length) s.waitingTools = open;
}

/** Bên đang chờ bạn là một agent phụ còn chạy (không phải agent chính). */
const subWaiting = (s: Session): boolean => s.state === "waiting" && !!s.waitingAgentId && s.subagents.some((x) => x.id === s.waitingAgentId && x.endedAt === undefined);

/** Lượt dừng mà không xong (Esc, bị ngắt): về rảnh, không bịa "xong"; agent phụ nền giữ nguyên. */
function stopTurn(s: Session, ts: number) {
  s.state = "idle";
  s.currentAction = undefined;
  s.followUp = undefined;
  clearWait(s);
  closeOpenItems(s, ts, true);
}

/** Claude Code gửi `idle_prompt` khi đã đứng ở dấu nhắc một lúc. Lặng ít nhất chừng này trước đó thì chắc chắn không phải lời nhắc cũ chen vào lượt mới. */
export const IDLE_PROMPT_QUIET_MS = 5000;
/** Phiên còn ghi "đang chạy/cần bạn" trong khi Claude đã đứng ở dấu nhắc: lượt bị ngắt hoặc từ chối ở terminal (không có hook Stop). */
function stuckAtPrompt(s: Session, ts: number): boolean {
  if (ts - s.lastEventAt < IDLE_PROMPT_QUIET_MS) return false;
  return s.state === "running" || s.state === "stale" || (s.state === "waiting" && !s.waitingAgentId && s.waitingPerm === undefined);
}

const CONTAINER_TOOLS = new Set(["Agent", "Task"]);
const openTools = (s: Session) => s.timeline.filter((t) => t.open && t.kind === "tool");
const lastOpenTool = (s: Session): TimelineItem | undefined => { const o = openTools(s); return o.filter((t) => t.depth === 0 && !CONTAINER_TOOLS.has(t.toolName ?? "")).at(-1) ?? o.at(-1); };

/** Công cụ (và agent) mà một thông báo chờ nói tới: đang mở và được nêu tên; không nêu tên thì mọi công cụ đang mở (trừ lệnh sinh agent phụ). */
function waitTarget(s: Session, e: AgentEvent): { agentId?: string; tools?: string[] } {
  const open = openTools(s).filter((t) => t.toolUseId && (!e.agentId || t.agentId === e.agentId));
  const words = new Set((e.message ?? "").split(/[^\w-]+/));
  const named = open.filter((t) => t.toolName && words.has(t.toolName));
  const plain = open.filter((t) => !CONTAINER_TOOLS.has(t.toolName ?? ""));
  const hit = named.length ? named : plain.length ? plain : open;
  if (!hit.length) return {};
  const agents = new Set(named.map((t) => t.agentId ?? ""));
  const only = agents.size === 1 ? [...agents][0] : undefined;
  return { ...(only ? { agentId: only } : {}), tools: hit.map((t) => t.toolUseId!) };
}

/** Công cụ vừa xong có chứng tỏ yêu cầu đang chờ đã được trả lời không. */
function waitAnswered(s: Session, e: AgentEvent): boolean {
  const w = s.waitingTools;
  if (w?.length && e.toolUseId && w.includes(e.toolUseId)) return !s.timeline.some((t) => t.open && t.toolUseId && w.includes(t.toolUseId));
  return !s.timeline.some((t) => t.open);
}

function reopenSub(x: Subagent, ts: number) {
  x.startedAt = ts;
  x.lastEventAt = ts;
  x.endedAt = undefined;
  x.endReason = undefined;
  x.lastToolFailed = undefined;
  x.currentAction = undefined;
  x.openTools = 0;
  x.toolCalls = 0;
  x.waiting = undefined;
}

/** Sắp mô tả lần chờ của agent phụ `agentId`: nhớ lần chờ của agent chính nếu nó đang chờ; mô tả lại chính agent chính thì thôi nhớ. */
function parkMainWait(s: Session, agentId: string | undefined) {
  if (!agentId) s.mainWaiting = undefined;
  else if (s.state === "waiting" && !s.waitingAgentId) s.mainWaiting = { reason: s.waitingReason, since: s.waitingSince, message: s.waitingMessage, tools: s.waitingTools };
}

function clearWait(s: Session) {
  s.mainWaiting = undefined;
  s.waitingMessage = undefined;
  s.waitingReason = undefined;
  s.waitingSince = undefined;
  s.waitingAgentId = undefined;
  s.waitingTools = undefined;
  s.waitingPerm = undefined;
  for (const x of s.subagents) if (x.waiting) x.waiting = undefined;
}

/**
 * Subagent của sự kiện có `agentId`: tìm hoặc DỰNG LẠI nếu mất SubagentStart (tool/thông báo của subagent là bằng chứng nó đang chạy).
 * Trả undefined khi nó đã kết thúc (sự kiện muộn không mở lại) hoặc phiên đã ended.
 */
function touchSub(s: Session, e: AgentEvent): Subagent | undefined {
  if (!e.agentId) return undefined;
  let sub = s.subagents.find((x) => x.id === e.agentId);
  if (!sub) {
    if (s.state === "ended") return undefined;
    sub = { id: e.agentId, type: e.agentType, startedAt: e.ts, inferred: true };
    s.subagents.push(sub);
    trimSubagents(s);
  }
  if (sub.endedAt !== undefined) {
    // Bị đóng do SUY ĐOÁN (không có trong việc nền của Stop, im lặng quá lâu) mà vẫn chạy công cụ/xin quyền: đoán sai, mở lại.
    // Đã có SubagentStop thật thì chỉ công cụ mới bắt đầu rõ ràng SAU đó mới mở lại (mất SubagentStart của lần chạy sau).
    const live = e.type === "tool_start" || e.type === "notification";
    if (s.state === "ended" || !live || e.ts <= sub.endedAt + (sub.endReason === "stop" ? NOTIFICATION_JITTER_MS : 0) || (sub.endReason === "stop" && e.type !== "tool_start")) return undefined;
    reopenSub(sub, e.ts);
  }
  if (e.agentType && !sub.type) sub.type = e.agentType;
  sub.lastEventAt = Math.max(sub.lastEventAt ?? 0, e.ts);
  return sub;
}

/** Giữ tối đa MAX_SUBAGENTS_DONE subagent đã xong mỗi phiên (bỏ cái xong sớm nhất); subagent đang mở không bao giờ bị bỏ. */
function trimSubagents(s: Session) {
  const closed = s.subagents.filter((x) => x.endedAt !== undefined);
  const extra = closed.length - MAX_SUBAGENTS_DONE;
  if (extra <= 0) return;
  const drop = new Set([...closed].sort((a, b) => a.endedAt! - b.endedAt!).slice(0, extra).map((x) => x.id));
  s.subagents = s.subagents.filter((x) => !drop.has(x.id));
}

/** Đóng mục timeline còn mở của một subagent đã kết thúc (kẻo "còn mục mở" làm phiên không bao giờ stale). */
function closeAgentItems(s: Session, agentId: string, ts: number) {
  for (const t of s.timeline) if (t.open && t.agentId === agentId) { t.open = false; t.endTs = t.endTs ?? ts; }
}

/** Phiên kết thúc/chết: subagent còn mở thành "mồ côi" (không bao giờ tính là đang chạy). */
function orphanSubagents(s: Session, ts: number) {
  for (const x of s.subagents) if (!x.endedAt) { x.endedAt = ts; x.endReason = "orphan"; x.currentAction = undefined; x.openTools = 0; x.waiting = undefined; }
  trimSubagents(s);
}

/** Đóng subagent im lặng quá ngưỡng (mất SubagentStop). Trả về chính `s` nếu không có gì đổi. */
function expireSubagents(s: Session, now: number, pidAlive?: boolean, awakeSince = 0): Session {
  // PID còn sống: không đoán mò bằng thời gian ngắn (quyết định cũ "PID sống thì không stale vì im lặng"); chỉ ngưỡng dài nhất. PID không rõ: ngưỡng thường.
  const limit = (x: Subagent) => (pidAlive === true || (x.openTools ?? 0) > 0 ? SUBAGENT_EXPIRE_TOOL_OPEN_MS : SUBAGENT_EXPIRE_MS);
  const quiet = (x: Subagent) => now - Math.max(x.lastEventAt ?? x.startedAt, awakeSince); // thời gian máy ngủ không phải im lặng
  const stale = s.subagents.some((x) => !x.endedAt && quiet(x) > limit(x));
  if (!stale) return s;
  const n = clone(s);
  for (const x of n.subagents) {
    if (!x.endedAt && quiet(x) > limit(x)) {
      x.endedAt = x.lastEventAt ?? x.startedAt; x.endReason = "expired"; x.currentAction = undefined; x.openTools = 0; x.waiting = undefined;
      closeAgentItems(n, x.id, x.endedAt);
      // Subagent hết hạn chính là bên đang chờ duyệt: bỏ thông tin chờ, không để phiên kẹt "waiting" mà không còn lý do (giống SubagentStop).
      if (n.waitingAgentId === x.id) { if (n.state === "waiting") answered(n, x.id); else clearWait(n); }
    }
  }
  trimSubagents(n);
  return n;
}

/**
 * Đánh dấu việc nền quá hạn (tính từ lần đầu thấy), để phiên không kẹt "đang chạy" mãi. PID không rõ: ngưỡng ngắn.
 * Thời gian máy ngủ không tính (như subagent). Trả về chính `s` nếu không có gì đổi.
 */
function expireBackground(s: Session, now: number, pidAlive?: boolean, awakeSince = 0): Session {
  const limit = (type: string) => (pidAlive !== true ? SUBAGENT_EXPIRE_MS : type === "workflow" ? SUBAGENT_EXPIRE_TOOL_OPEN_MS : BACKGROUND_EXPIRE_MS);
  const over = (x: { type: string; since: number; expired?: true }) => !x.expired && now - Math.max(x.since, awakeSince) > limit(x.type);
  if (!s.background?.some(over)) return s;
  const n = { ...s, background: s.background.map((x) => (over(x) ? { ...x, expired: true as const } : x)) };
  if (!hasLiveBackground(n)) n.jobStartedAt = undefined; // thôi đợi: lượt sau không tính từ đầu việc này
  return n;
}

const hasLiveBackground = (s: Session): boolean => s.background?.some((x) => !x.expired) === true;

/** Việc nền còn sống theo trạng thái hook Stop báo ("pending" cũng tính). */
const taskAlive = (t: BackgroundTask): boolean => t.status === undefined || t.status === "running" || t.status === "pending";

/** Hook Stop của agent chính kèm danh sách = nguồn sự thật: thay cả danh sách, giữ mốc lần đầu thấy của id đã biết. */
function replaceBackground(s: Session, e: AgentEvent) {
  const known = new Map((s.background ?? []).map((x) => [x.id, x] as const));
  const next = new Map<string, NonNullable<Session["background"]>[number]>();
  for (const t of e.backgroundTasks ?? []) {
    // Subagent đã có đơn vị riêng; teammate/dream không phải việc của lượt này. Không rõ loại = subagent (như đối chiếu bên dưới).
    if (!t.type || /subagent|teammate|dream/i.test(t.type) || !taskAlive(t)) continue;
    const old = known.get(t.id);
    next.set(t.id, { id: t.id, type: t.type, ...(t.description ? { description: t.description } : {}), since: old?.since ?? e.ts, ...(old?.expired ? { expired: true as const } : {}) });
  }
  s.background = next.size ? [...next.values()] : undefined;
}

/** Cho phép chậm tối đa ngần này giữa lúc subagent bắt đầu và hook Stop kế tiếp trước khi coi "không có trong danh sách" là đã kết thúc. */
const RECONCILE_GRACE_MS = 1500;

/** Hook Stop kèm danh sách việc nền còn chạy: đóng subagent không còn trong đó (mất SubagentStop), dựng subagent có trong đó mà ta chưa biết. */
function reconcileSubagents(s: Session, e: AgentEvent) {
  const tasks = (e.backgroundTasks ?? []).filter((t) => t.type === undefined || t.type === "subagent");
  const running = new Map(tasks.filter(taskAlive).map((t) => [t.id, t] as const));
  // Agent của workflow không được liệt kê riêng: còn workflow chạy thì đừng đóng chúng.
  const workflow = (e.backgroundTasks ?? []).some((t) => t.type === "workflow" && taskAlive(t));
  for (const x of s.subagents) {
    const t = running.get(x.id);
    if (t) { if (t.description && !x.description) x.description = t.description; if (t.agentType && !x.type) x.type = t.agentType; continue; }
    if (workflow && x.type === "workflow-subagent") continue;
    if (!x.endedAt && x.startedAt < e.ts - RECONCILE_GRACE_MS) { x.endedAt = e.ts; x.endReason = "reconciled"; x.currentAction = undefined; x.openTools = 0; x.waiting = undefined; closeAgentItems(s, x.id, e.ts); }
  }
  for (const t of running.values()) {
    if (s.subagents.some((x) => x.id === t.id)) continue;
    s.subagents.push({ id: t.id, type: t.agentType, startedAt: e.ts, lastEventAt: e.ts, inferred: true, ...(t.description ? { description: t.description } : {}) });
  }
  trimSubagents(s);
}

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const isEdit = (t?: string) => !!t && EDIT_TOOLS.has(t);

/**
 * permission_prompt / elicitation / agent_needs_input cần người dùng.
 * idle_prompt ("Claude đang chờ bạn" ~60 s sau khi xong) bị bỏ qua: phiên đã done/idle rồi.
 */
/** Lý do chờ người dùng từ loại thông báo và nội dung ("Xin quyền: AskUserQuestion" do island tự phát khi có yêu cầu quyền). */
export function waitReasonOf(type?: string, message?: string): WaitReason {
  const m = message ?? "";
  if (/\bExitPlanMode\b/.test(m)) return "plan";
  if (/\bAskUserQuestion\b/.test(m)) return "question";
  if (type === "elicitation_dialog" || type === "elicitation_url_dialog") return "question";
  if (type === "permission_prompt") return "permission";
  if (type === "agent_needs_input") return "input";
  return "input";
}

function needsUser(t?: string): boolean {
  if (!t) return true; // thông báo không phân loại: coi như cần xem
  return t === "permission_prompt" || t === "elicitation_dialog" || t === "elicitation_url_dialog" || t === "agent_needs_input";
}
