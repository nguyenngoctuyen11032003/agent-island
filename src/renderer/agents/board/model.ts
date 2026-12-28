// Mô hình hiển thị của bảng agent theo phiên (thuần, test không cần DOM). Dữ liệu dựng ở core/agent-board.ts.
import { useMemo } from "react";
import { buildBoard, EMPTY_BOARD, type AgentBoard, type BoardItem, type BoardStatus } from "../../../core/agent-board";
import { identityLabel } from "../../../core/agent-identity";
import { backgroundDesc, type AgentRoster } from "../../../core/agent-roster";
import type { AgentSource, AgentState, Snapshot } from "../../../core/types";
import { duration } from "../../format";
import type { Lang } from "../../i18n";
import { formatTime } from "../../i18n/format";
import { readPrefs } from "../session-model";
import type { Bt } from "./i18n";

export type BoardFilter = "all" | BoardStatus;

/** Bảng của ảnh chụp: phiên (đã có `seenAt`, tên hiển thị) + roster (agent phụ, yêu cầu quyền) + tên người dùng đặt. */
export function boardOf(snap: Pick<Snapshot, "sessions" | "now" | "settings"> | undefined, roster: AgentRoster, opts: { showBackground?: boolean } = {}): AgentBoard {
  if (!snap || snap.settings.modules?.agents === false) return EMPTY_BOARD;
  const aliases = readPrefs(snap.settings.features).aliases;
  return buildBoard(snap.sessions, roster, snap.now, { ...opts, nameOf: (s) => aliases[s.id] || s.displayName });
}

export function useBoard(snap: Pick<Snapshot, "sessions" | "now" | "settings"> | undefined, roster: AgentRoster, opts: { showBackground?: boolean } = {}): AgentBoard {
  return useMemo(() => boardOf(snap, roster, opts), [snap?.sessions, snap?.now, snap?.settings, roster, opts.showBackground]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Trạng thái phiên cũ (cho avatar/màu) tương ứng trạng thái bảng. */
export function avatarState(it: BoardItem): AgentState {
  if (it.status === "needs") return "waiting";
  if (it.status === "running") return it.quietMs !== undefined ? "stale" : "running";
  return it.status;
}

/** Biểu tượng nơi chạy: Codex luôn là biểu tượng Codex; Claude theo nơi (VS Code / app / terminal). */
export function iconSource(it: BoardItem): AgentSource {
  if (it.identity.agent === "codex") return "codex";
  if (it.identity.place === "vscode") return "vscode";
  if (it.identity.place === "app") return "desktop";
  return "cli";
}

export const placeText = (it: BoardItem, lang: Lang): string => identityLabel(it.identity, lang === "en" ? "en" : "vi");

/** Dòng trạng thái: nói CỤ THỂ phiên đang ở đâu và cần gì. */
export function statusLine(it: BoardItem, bt: Bt): { head: string; text?: string } {
  switch (it.status) {
    case "needs": {
      const head = it.needFrom ? `${bt("fromHelper", { type: it.needFrom })} · ${bt(`need_${it.need!}` as const).toLowerCase()}` : bt(`need_${it.need!}` as const);
      // Lời chờ do island dựng là "Xin quyền: <công cụ>": đầu dòng đã nói rồi, chỉ giữ tên công cụ (câu hỏi/kế hoạch thì bỏ luôn).
      const bare = it.detail?.replace(/^Xin quyền:\s*/, "");
      const text = bare !== it.detail && (bare === "AskUserQuestion" || bare === "ExitPlanMode") ? "" : bare;
      return { head, ...(text ? { text } : {}) };
    }
    case "running":
      if (it.quietMs !== undefined && it.quietMs >= 60_000) return { head: bt("quiet", { t: duration(it.quietMs) }) };
      if (it.awaitingChildren) return { head: bt("awaiting", { n: Math.max(1, it.helpers) }) };
      if (it.background) {
        const desc = backgroundDesc(it.background);
        return { head: desc ? bt("awaitingBg", { desc }) : bt("awaitingBgBare") };
      }
      return { head: it.detail ?? bt("thinking") };
    case "done":
      if (it.failed) return { head: bt("failedLine"), ...(it.detail ? { text: it.detail } : {}) };
      if (it.asked) return { head: bt("askedLine"), ...(it.detail ? { text: it.detail } : {}) };
      return { head: it.turnMs !== undefined && it.turnMs >= 1000 ? bt("doneIn", { t: duration(it.turnMs) }) : bt("doneLine") };
    default:
      return { head: bt(it.worked ? "readyAgain" : "ready") };
  }
}

/** Thời gian bên phải: chờ bao lâu / chạy bao lâu / xong bao lâu trước. */
export function timeText(it: BoardItem, now: number, bt: Bt): string {
  const since = Math.max(0, now - it.since);
  if (it.status === "needs") return bt("waited", { t: duration(since) });
  if (it.status === "running") return duration(since);
  if (it.status === "done") return since < 60_000 ? bt("justNow") : bt("ago", { t: agoText(since) });
  return "";
}

/** "3 phút", "2 giờ", "1 ngày" gọn cho "… trước". */
export function agoText(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

export function filterItems(b: AgentBoard, f: BoardFilter): BoardItem[] {
  return f === "all" ? b.items : b.items.filter((i) => i.status === f);
}

/** Câu đọc tổng (aria) cho thanh lọc. */
export const summaryAria = (b: AgentBoard, bt: Bt) => bt("summaryAria", { total: b.items.length, needs: b.counts.needs, running: b.counts.running, done: b.counts.done });

/** Giờ:phút theo ngôn ngữ ("14:05" / "2:05 PM"), cho "nhắc lại lúc …". */
export const clockText = (ms: number, lang: Lang): string => formatTime(lang, ms);

/** Phiên đã mở bao lâu ("12m", "3h", "2d"); rỗng khi dưới 1 phút hoặc không có mốc thật. Chỉ từ `startedAt` có thật. */
export function uptimeText(startedAt: number | undefined, now: number): string {
  if (!startedAt || startedAt <= 0 || now - startedAt < 60_000) return "";
  return agoText(now - startedAt);
}
