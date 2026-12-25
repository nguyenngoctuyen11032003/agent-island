import type { Snapshot } from "../core/types";
import { isBackgroundSession } from "../core/agent-identity";
import { dockRule, MERGED_INTO, RULE_IDS, type DockCtx, type DockRule } from "../core/dock-smart";

/** Dựng ngữ cảnh quy tắc dock từ Snapshot (rẻ: chỉ đọc vài trường, không duyệt danh sách dài ngoài đếm phiên). */
export function dockCtx(snap: Snapshot): DockCtx {
  const d = snap.data ?? {};
  let sessionsVisible = 0, sessionsLive = 0;
  for (const s of snap.sessions ?? []) {
    // Phiên đã ẩn mà còn mở vẫn giữ tab Agent: nút hiện lại nằm trong đó.
    if (s.hidden) { if (s.state !== "ended") sessionsVisible++; continue; }
    sessionsVisible++;
    // Huy hiệu đếm đúng như tab Agent: phiên chạy nền bị ẩn ở đó thì không đếm, trừ khi nó đang xin quyền.
    if (s.state !== "ended" && (!isBackgroundSession(s) || !!snap.permissions?.some((p) => p.sessionId === s.id))) sessionsLive++;
  }
  const quick = snap.settings?.features?.quick as { enabled?: unknown[] } | undefined;
  return {
    modules: snap.settings?.modules ?? {},
    sessionsVisible,
    sessionsLive,
    clips: (d.clipboard as { items?: unknown[] } | undefined)?.items?.length ?? 0,
    shelf: snap.shelf?.length ?? 0,
    mediaPlaying: !!d.media,
    inboxUnread: (d.inbox as { counts?: { unread?: number } } | undefined)?.counts?.unread ?? 0,
    notifCount: (d.notifications as { items?: unknown[] } | undefined)?.items?.length ?? 0,
    reminders: (d.calendar as { reminders?: unknown[] } | undefined)?.reminders?.length ?? 0,
    quickEnabled: Array.isArray(quick?.enabled) ? quick.enabled.length : 0,
    pinned: snap.settings?.pinnedTabs ?? [],
  };
}

/** Quy tắc của một nút, an toàn khi dữ liệu lỗi (một nút hỏng không làm mất cả dock). */
export function ruleOf(id: string, snap: Snapshot): DockRule {
  try { return dockRule(id, dockCtx(snap)); } catch { return { show: false }; }
}

/**
 * Danh sách nút dock (chưa sắp thứ tự): nút lõi rồi tab tính năng, mỗi nút kèm `show`/`badge` theo quy tắc thông minh.
 * Nút đã gộp (calendar/notifications) luôn `show:false`. Tab lạ (chưa có quy tắc) dùng `show`/`badge` riêng của nó.
 */
export function buildDockButtons<T extends { id: string; icon: unknown; label: string; show?(s: Snapshot): boolean; badge?(s: Snapshot): number | undefined }>(
  snap: Snapshot, buttons: readonly T[],
): Array<Omit<T, "show" | "badge"> & DockRule> {
  const ctx = dockCtx(snap);
  return buttons.map((b) => {
    const { show, badge, ...rest } = b;
    let r: DockRule;
    try {
      if (RULE_IDS.includes(b.id)) r = dockRule(b.id, ctx);
      else if (b.id in MERGED_INTO) r = { show: false };
      else r = { show: show ? show(snap) : false, badge: badge?.(snap) };
    } catch { r = { show: false }; }
    return { ...rest, show: r.show, badge: r.badge };
  });
}
