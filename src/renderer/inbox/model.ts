// Logic thuần của tab Hộp thư (không React, không DOM): lọc, nhóm theo cuộc trò chuyện, hành động chính, huy hiệu.
// Test: tests/inbox-ui/model.test.ts.
import type { InboxCounts, InboxFilter, InboxView } from "../../core/inbox-ipc";

export type Category = "people" | "work" | "other";
export type Tone = "critical" | "urgent" | "normal" | "low";

/** Mức "Khẩn" (bộ lọc, màu huy hiệu): priority ≥ 3 trên thang 0..4 của activity.ts. */
export const URGENT_PRIORITY = 3;

/** Nhóm loại cho bộ lọc Người / Công việc / Khác. */
export function classify(x: Pick<InboxView, "kind">): Category {
  switch (x.kind) {
    case "message": case "mention": case "missed-call": return "people";
    case "email": case "invite": case "reminder": case "agent": return "work";
    default: return "other";
  }
}

/**
 * Lọc phía renderer (main cũng lọc theo InboxQuery; lọc lại ở đây để đổi bộ lọc thấy ngay và để
 * main gửi thừa cũng không lẫn). Tin im lặng chỉ nằm ở "Đã im lặng".
 */
export function matchesFilter(x: InboxView, f: InboxFilter): boolean {
  if (f === "silenced") return x.silenced;
  if (x.silenced) return false;
  if (f === "all") return true;
  if (f === "urgent") return x.priority >= URGENT_PRIORITY;
  return classify(x) === f;
}

export interface Group {
  /** "c:<conversationId>" hoặc "i:<id>" (tin không thuộc cuộc trò chuyện nào). */
  key: string;
  /** Mới nhất trước. */
  items: InboxView[];
  /** Tin đại diện (mới nhất). */
  lead: InboxView;
  unread: number;
  topPriority: number;
}

const isUnread = (x: InboxView) => x.state === "new" || x.state === "seen";

/** Gộp theo conversationId; sắp nhóm theo mức khẩn cao nhất rồi tin mới nhất. O(n log n). */
export function groupByConversation(items: readonly InboxView[]): Group[] {
  const map = new Map<string, Group>();
  for (const x of items) {
    const key = x.conversationId ? `c:${x.conversationId}` : `i:${x.id}`;
    let g = map.get(key);
    if (!g) { g = { key, items: [], lead: x, unread: 0, topPriority: x.priority }; map.set(key, g); }
    g.items.push(x);
    if (isUnread(x)) g.unread++;
    if (x.priority > g.topPriority) g.topPriority = x.priority;
    if (x.receivedAt > g.lead.receivedAt) g.lead = x;
  }
  const out = [...map.values()];
  for (const g of out) if (g.items.length > 1) g.items.sort((a, b) => b.receivedAt - a.receivedAt);
  out.sort((a, b) => b.topPriority - a.topPriority || b.lead.receivedAt - a.lead.receivedAt);
  return out;
}

export type FlatRow =
  | { type: "group"; rowKey: string; group: Group; item: InboxView }
  | { type: "child"; rowKey: string; group: Group; item: InboxView };

/** Danh sách phẳng cho list ảo hóa: mỗi nhóm một dòng; nhóm đang mở thêm các tin còn lại (trừ tin đại diện). */
export function flattenGroups(groups: readonly Group[], expanded: ReadonlySet<string>): FlatRow[] {
  const out: FlatRow[] = [];
  for (const g of groups) {
    out.push({ type: "group", rowKey: g.key, group: g, item: g.lead });
    if (g.items.length > 1 && expanded.has(g.key)) {
      for (const x of g.items) if (x !== g.lead) out.push({ type: "child", rowKey: `${g.key}/${x.id}`, group: g, item: x });
    }
  }
  return out;
}

export type PrimaryAction = "reply" | "openConversation" | "open";

/**
 * Nút chính của một tin. Trả lời CHỈ khi main báo có kênh chính thức (actions chứa "reply").
 * Nguồn chỉ có toast: "Mở cuộc trò chuyện" (tin nhắn) hoặc "Mở" (loại khác).
 */
export function primaryAction(x: Pick<InboxView, "actions" | "kind">): PrimaryAction | null {
  if (x.actions.includes("reply")) return "reply";
  if (!x.actions.includes("open")) return null;
  return classify(x) === "people" ? "openConversation" : "open";
}

export const canSnooze = (x: Pick<InboxView, "actions">) => x.actions.includes("snooze");

/** Tiêu đề hiển thị: tin nhạy cảm chỉ "Tin từ <nguồn>" (trừ khi `revealed`: chủ máy đã bật "hiện đầy đủ" và chữ còn trong RAM); tiêu đề rỗng thì lấy người gửi / tên cuộc trò chuyện / nguồn. */
export function displayTitle(x: InboxView, fromSource: (label: string) => string, otpTitle?: (issuer: string | undefined) => string): string {
  // Tin có mã xác thực còn hạn: "Mã xác thực từ <Nơi gửi>" (hoặc "Mã xác thực" nếu không biết). Không bao giờ có chính mã ở đây.
  if (x.sensitive && x.revealed) return x.title || x.senderName || x.conversationTitle || fromSource(x.sourceLabel);
  if (x.sensitive && x.otp && otpTitle) return otpTitle(x.otp.issuer);
  if (x.sensitive) return fromSource(x.sourceLabel);
  return x.title || x.senderName || x.conversationTitle || fromSource(x.sourceLabel);
}
export const displayPreview = (x: InboxView): string => (x.sensitive && !x.revealed ? "" : x.preview);

/** So chữ không kể hoa thường và khoảng trắng thừa. */
export const sameText = (a: string | undefined, b: string | undefined): boolean => norm(a) === norm(b);
const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
/**
 * Người gửi · cuộc trò chuyện, BỎ phần đã hiện ở chỗ khác trên cùng hàng (`shown`: tiêu đề, nguồn, xem trước). Toast Windows đặt cả ba bằng tên
 * ứng dụng, tin agent đặt cuộc trò chuyện bằng tên dự án đã nằm ở dòng xem trước. Làm lúc vẽ nên tin đã lưu cũng hết lặp.
 */
export function whoOf(x: Pick<InboxView, "senderName" | "conversationTitle">, shown: readonly (string | undefined)[]): string {
  const skip = new Set(shown.map(norm));
  const out: string[] = [];
  for (const p of [x.senderName, x.conversationTitle]) {
    if (!p || skip.has(norm(p))) continue;
    out.push(p); skip.add(norm(p));
  }
  return out.join(" · ");
}

/** Phút còn lại (làm tròn lên, ≥ 1) tới hạn của mã; 0 khi đã hết hạn. */
export const otpMinutesLeft = (expiresAt: number, now: number): number => (expiresAt <= now ? 0 : Math.max(1, Math.ceil((expiresAt - now) / 60_000)));

export type StateKey = "stateNew" | "stateSeen" | "stateRead" | "stateHandled" | "stateDismissed" | "stateSnoozed" | "stateSilenced";
export function stateKey(x: Pick<InboxView, "state" | "silenced">): StateKey {
  if (x.silenced) return "stateSilenced";
  switch (x.state) {
    case "new": return "stateNew";
    case "seen": return "stateSeen";
    case "read": return "stateRead";
    case "handled": return "stateHandled";
    case "dismissed": return "stateDismissed";
    default: return "stateSnoozed";
  }
}

export function priorityTone(p: number): Tone {
  return p >= 4 ? "critical" : p >= URGENT_PRIORITY ? "urgent" : p >= 1 ? "normal" : "low";
}

/** Chữ huy hiệu: "" khi không có tin, tối đa "99+". */
export function badgeText(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  return n > 99 ? "99+" : String(Math.floor(n));
}

/** Huy hiệu viên thuốc từ InboxCounts. topPriority (nếu main gửi) cho phép phân biệt "critical". */
export function badgeFromCounts(c: InboxCounts | undefined, topPriority?: number): { count: number; tone: Tone } {
  const count = Math.max(0, c?.unread ?? 0);
  if (topPriority !== undefined && count > 0) {
    const t = priorityTone(topPriority);
    if (t === "critical" || t === "urgent") return { count, tone: t };
  }
  return { count, tone: (c?.urgentUnread ?? 0) > 0 ? "urgent" : "normal" };
}

/** Biểu tượng avatar theo LOẠI tin (không dùng chữ cái đầu của tên nguồn): tên icon trong bộ chung, hoặc "mail" (icon riêng của Hộp thư). */
export type AvatarGlyph = "agent" | "mail" | "calendar" | "bell" | "system" | "phone" | "chat";
export function avatarGlyph(kind: string): AvatarGlyph {
  switch (kind) {
    case "agent": return "agent";
    case "email": return "mail";
    case "invite": return "calendar";
    case "reminder": return "bell";
    case "system": return "system";
    case "missed-call": return "phone";
    case "message": case "mention": return "chat";
    default: return "bell";
  }
}
