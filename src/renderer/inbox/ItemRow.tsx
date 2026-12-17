import { memo } from "react";
import { relTime } from "../media-extras/notif-view";
import type { InboxKey } from "./i18n";
import { displayPreview, displayTitle, priorityTone, stateKey, type FlatRow } from "./model";

/** Chiều cao cố định của một hàng (px): khớp .inb-row trong styles/inbox.css; list ảo hóa tính theo số này. */
export const ROW_HEIGHT = 68;

export const rowDomId = (rowKey: string) => `inb-r-${rowKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/**
 * Một hàng (role="option"): 3 dòng cố định (nguồn · người gửi · giờ / tiêu đề / xem trước). Không chứa nút
 * (hành động của hàng đang chọn nằm ở thanh hành động dưới danh sách) để listbox đúng chuẩn truy cập.
 * Tin nhạy cảm: "Tin từ <nguồn>", không có dòng xem trước.
 */
export const ItemRow = memo(function ItemRow({ row, index, setSize, selected, expanded, now, style, t, onPick }: {
  row: FlatRow; index: number; setSize: number; selected: boolean; expanded: boolean; now: number; style: React.CSSProperties;
  t(k: InboxKey, vars?: Record<string, string | number>): string;
  onPick(index: number, row: FlatRow): void;
}) {
  const x = row.item;
  const g = row.group;
  const tone = priorityTone(row.type === "group" ? g.topPriority : x.priority);
  const title = displayTitle(x, (source) => t("fromSource", { source }));
  const preview = displayPreview(x);
  const r = relTime(x.receivedAt, now);
  const ago = r.n === undefined ? t("now") : t(r.unit === "min" ? "minAgo" : r.unit === "hour" ? "hourAgo" : "dayAgo", { n: r.n });
  const who = x.sensitive ? "" : x.conversationTitle && x.senderName && x.conversationTitle !== x.senderName ? `${x.senderName} · ${x.conversationTitle}` : x.senderName ?? x.conversationTitle ?? "";
  const unread = x.state === "new" || x.state === "seen";
  const many = row.type === "group" && g.items.length > 1;
  const cls = ["inb-row", tone, row.type === "child" && "child", selected && "sel", unread && "unread", x.vip && "vip", x.state === "handled" && "done"].filter(Boolean).join(" ");

  return (
    <div id={rowDomId(row.rowKey)} role="option" aria-selected={selected} aria-setsize={setSize} aria-posinset={index + 1}
      aria-expanded={many ? expanded : undefined} className={cls} style={style}
      onClick={() => onPick(index, row)}>
      <span className="inb-avatar" aria-hidden="true">{(x.sourceLabel || "?").slice(0, 1).toUpperCase()}</span>
      <span className="inb-body">
        <span className="inb-meta">
          <span className="inb-src">{x.sourceLabel}</span>
          {who && <span className="inb-who sens">{who}</span>}
          {x.vip && <em className="inb-tag vip">{t("vip")}</em>}
          {tone === "critical" || tone === "urgent" ? <em className={`inb-tag ${tone}`}>{t(tone === "critical" ? "p_critical" : "p_urgent")}</em> : null}
          {x.silenced && <em className="inb-tag">{t("stateSilenced")}</em>}
          {x.state === "handled" || x.state === "snoozed" ? <em className="inb-tag">{t(stateKey(x))}</em> : null}
          <span className="grow" />
          {many && <em className="inb-count" title={t("unreadN", { n: g.unread })}>{g.items.length}</em>}
          <time className="inb-time" dateTime={Number.isFinite(x.receivedAt) ? new Date(x.receivedAt).toISOString() : undefined}>{ago}</time>
        </span>
        <b className={`inb-title${x.sensitive ? "" : " sens"}`}>{title}</b>
        {preview ? <span className="inb-preview sens">{preview}</span> : x.sensitive ? <span className="inb-preview muted">{t("sensitiveHint")}</span> : null}
      </span>
      {unread && <><i className="inb-unread-dot" aria-hidden="true" /><span className="inb-sr">{t("stateNew")}</span></>}
    </div>
  );
});
