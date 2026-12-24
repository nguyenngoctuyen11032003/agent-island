/**
 * Rê chuột lên thông báo = xem CHI TIẾT của chính thông báo đó tại chỗ, không bung island; nhấp = mở đúng trang/đúng phiên của nó.
 * Phần thuần (không DOM) để test được; App.tsx giữ trạng thái.
 */
import type { Activity } from "./activity";

/**
 * Thông báo đang giữ dưới con trỏ. Loại thoáng qua được giữ tới khi chuột rời, dù đã hết hạn hay có tin mới hơn: thẻ không biến mất
 * hoặc đổi nội dung ngay dưới con trỏ. Loại chờ người (persistent) theo sát trạng thái thật: đã trả lời ở nơi khác thì phải đóng.
 */
export function heldNotice(held: Activity | null, live: Activity | undefined, peeking: boolean): Activity | null {
  if (!peeking) return null;
  if (held && !held.persistent) return live && live.moduleId === held.moduleId && live.key === held.key && live.createdAt === held.createdAt ? live : held;
  return live ?? null;
}

/**
 * AG-05: thẻ chờ người đang nằm dưới con trỏ không nhường chỗ cho phiên khác (vừa "đã xem" làm đổi thứ tự) chừng nào việc đó còn sống.
 * Trả bản mới nhất của `held`, hoặc undefined nếu nó đã hết.
 */
export function stillLive(held: Activity | null, live: readonly (Activity | undefined)[]): Activity | undefined {
  return held ? live.find((a): a is Activity => !!a && a.moduleId === held.moduleId && a.key === held.key && a.createdAt === held.createdAt) : undefined;
}

/** Module có trang riêng mang tên khác. */
const VIEW_OF: Record<string, string> = { pomodoro: "timer", clipboard: "clip", voice: "assistant" };
const CORE = new Set(["assistant", "agents", "timer", "notes", "clip", "system", "shelf"]);

/** Trang cần mở khi nhấp một hoạt động; `sessionId` = mở thẳng chi tiết phiên đó. null = không có trang riêng. */
export function noticeTarget(a: Activity | undefined, o: { hasTab(id: string): boolean; pendingPerms?: readonly { sessionId: string }[] }): { view: string; sessionId?: string } | null {
  if (!a) return null;
  if (a.summary.icon === "calendar" && o.hasTab("calendar")) return { view: "calendar" };
  if (a.moduleId === "agents") {
    const sid = (a.data as { sessionId?: unknown } | undefined)?.sessionId;
    if (typeof sid !== "string") return a.key === "needs-you" ? { view: "agents" } : null;
    // Còn thẻ quyền chưa duyệt: mở danh sách agent, nơi có thẻ duyệt; màn chi tiết không có nút Cho phép/Từ chối.
    return o.pendingPerms?.some((p) => p.sessionId === sid) ? { view: "agents" } : { view: "agents", sessionId: sid };
  }
  const v = VIEW_OF[a.moduleId] ?? a.moduleId;
  return CORE.has(v) || o.hasTab(v) ? { view: v } : null;
}
