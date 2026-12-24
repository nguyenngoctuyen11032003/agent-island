import { focusWindow } from "../../platform";
import type { FocusResult } from "../../platform";
import { placeOf } from "../../core/agent-identity";
import { pickNextNeeds } from "../../core/next-needs";
import { safeSend } from "../integrate";
import { openExternalChecked } from "../security/install";
import type { AgentEvent } from "../../core/types";
import { WindowMemory } from "../../platform/window-memory";
import { foregroundWindowNow } from "../profiles/foreground-shared";
import { ctx, store } from "./context";
import { markSessionSeen } from "./notice-state";
import { agentBoard, pushState, views } from "./snapshot";

const memory = new WindowMemory();
/** Người dùng vừa gửi lệnh cho phiên: cửa sổ đang ở trước mặt là cửa sổ của phiên đó. Không gọi tiến trình nào (dùng mẫu sẵn có của bộ dò cửa sổ). */
export function learnSessionWindow(ev: Pick<AgentEvent, "type" | "sessionId" | "envLabel">): void {
  if (ev.type === "prompt" && !ev.envLabel) memory.observe(ev.sessionId, foregroundWindowNow());
}

/**
 * Đưa cửa sổ của một phiên lên trước (nút "Mở cửa sổ" và phím tắt toàn cục "phiên cần tôi kế tiếp").
 * "Đã xem" chỉ được đánh dấu khi CHẮC chắn đã tới đúng nơi (audit A13): chọn đại một cửa sổ trong nhiều cửa sổ giống nhau (`ambiguous`), hoặc tới đúng cửa sổ Windows Terminal nhưng không chắc tab (`tab-unknown`)
 * thì không đánh dấu, để câu hỏi/kết quả chưa thấy không bị giấu đi.
 */
export async function focusSession(id: string): Promise<FocusResult> {
  const s = store.get(id);
  if (!s) return { ok: false, message: "Phiên không còn tồn tại" };
  // Phiên đám mây không có cửa sổ/tiến trình riêng: mở đúng hội thoại trong app Claude (dò theo dự án sẽ nhảy nhầm sang VS Code cùng thư mục).
  if (s.id.startsWith("cloud-")) {
    const chat = /^cloud-([0-9a-f-]{36})$/.exec(s.id);
    const url = chat ? `claude://claude.ai/chat/${chat[1]}` : "claude://claude.ai/";
    if (!(await openExternalChecked(url, { schemes: ["claude:"] }))) return { ok: false, message: "Không mở được app Claude", reason: "error" };
    markSessionSeen(id); pushState();
    return { ok: true, message: "" };
  }
  const place = placeOf(s);
  const r = await focusWindow({ id, learned: memory.of(id), pid: s.pid, cwd: s.cwd, projectName: s.projectName, vscode: s.source === "vscode" || place === "vscode" || place === "vscodeTerminal", title: s.title, envLabel: s.envLabel });
  if (r?.ok && r.reason !== "ambiguous" && r.reason !== "tab-unknown") { markSessionSeen(id); pushState(); }
  return r;
}

/** Mã ngắn trong bảng agent_status (phần đầu của id) → id đầy đủ. Mơ hồ hoặc không có thì undefined. */
export function findSessionId(short: string, sessions: ReadonlyArray<{ id: string }>): string | undefined {
  const q = short.toLowerCase();
  const hits = sessions.filter((s) => s.id.toLowerCase().startsWith(q));
  return hits.find((s) => s.id.toLowerCase() === q)?.id ?? (hits.length === 1 ? hits[0]!.id : undefined);
}

/** Con trỏ vòng của phím tắt "phiên cần tôi kế tiếp" (RAM). */
let cursor: string | undefined;

const MSG = {
  vi: { none: "Không có phiên nào cần bạn.", fail: "Không mở được cửa sổ của phiên cần bạn." },
  en: { none: "No session needs you.", fail: "Could not open the window of the session that needs you." },
} as const;

/** Nhảy tới phiên Cần bạn kế tiếp theo thứ tự ưu tiên (chặn → lỗi → hỏi-tiếp), mỗi lần bấm một phiên, quay vòng. */
export async function jumpToNextNeeds(): Promise<string | null> {
  const vs = views();
  const board = agentBoard(Date.now(), vs);
  const snoozed = new Set(vs.filter((v) => v.snoozedUntil !== undefined).map((v) => v.id));
  const id = pickNextNeeds(board.items, { ...(cursor !== undefined ? { cursor } : {}), skip: snoozed });
  const m = MSG[ctx.settings.language === "en" ? "en" : "vi"];
  if (!id) { cursor = undefined; safeSend(ctx.island, "toast", m.none); return null; }
  cursor = id;
  const r = await focusSession(id);
  if (!r.ok) safeSend(ctx.island, "toast", r.message || m.fail);
  return id;
}
/** Chỉ cho test. */
export const _resetNextCursor = (): void => { cursor = undefined; };
