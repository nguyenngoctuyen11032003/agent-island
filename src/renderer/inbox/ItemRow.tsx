import { memo } from "react";
import { isBareDomain } from "../../core/web-sites";
import { AppIconImg, AppIconWait, useAppIconUrl } from "../AppIcon";
import { relTime } from "../media-extras/notif-view";
import type { InboxKey } from "./i18n";
import { Icon } from "../icons";
import { MailIcon } from "./icons";
import { avatarGlyph, displayPreview, displayTitle, priorityTone, sameText, stateKey, whoOf, type FlatRow } from "./model";

/** Chiều cao cơ sở của một hàng (px, chữ 100%): khớp .inb-row trong styles/inbox.css; list ảo hóa tính theo số này × hệ số phóng chữ (rowHeightFor). */
export const ROW_HEIGHT = 56;
/** Hàng 2 dòng cao ROW_HEIGHT ở chữ 100%; phóng chữ 200% thì cao gấp đôi để chữ không bị cắt. Hệ số kẹp 1–2. */
export const rowHeightFor = (scale: number): number => Math.round(ROW_HEIGHT * Math.min(2, Math.max(1, Number.isFinite(scale) ? scale : 1)));

export const rowDomId = (rowKey: string) => `inb-r-${rowKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/**
 * Một hàng (role="option"): 2 dòng cố định (nguồn · người gửi · nhãn · giờ / tiêu đề + xem trước cùng dòng). Không chứa nút
 * (hành động của hàng đang chọn nằm ở thanh hành động dưới danh sách) để listbox đúng chuẩn truy cập.
 * Tin nhạy cảm: "Tin từ <nguồn>", không có dòng xem trước.
 */
interface ItemRowProps {
  row: FlatRow; index: number; setSize: number; selected: boolean; expanded: boolean; now: number; style: React.CSSProperties;
  t(k: InboxKey, vars?: Record<string, string | number>): string;
  onPick(index: number, row: FlatRow): void;
}

/** VirtualList tạo đối tượng `style` mới ở mỗi lần cuộn: so theo vị trí/chiều cao, các prop khác so theo tham chiếu. */
function sameRow(a: ItemRowProps, b: ItemRowProps): boolean {
  return (Object.keys(b) as (keyof ItemRowProps)[]).every((k) => (k === "style" ? a.style.top === b.style.top && a.style.height === b.style.height : Object.is(a[k], b[k])));
}

export const ItemRow = memo(function ItemRow({ row, index, setSize, selected, expanded, now, style, t, onPick }: ItemRowProps) {
  const x = row.item;
  const appIcon = useAppIconUrl(x.iconKey);
  const g = row.group;
  const tone = priorityTone(row.type === "group" ? g.topPriority : x.priority);
  const title = displayTitle(x, (source) => t("fromSource", { source }), (n) => (n ? t("otpFrom", { n }) : t("otp")));
  // Xem trước lặp y tiêu đề thì bỏ.
  const preview = sameText(displayPreview(x), title) ? "" : displayPreview(x);
  const r = relTime(x.receivedAt, now);
  const ago = r.n === undefined ? t("now") : t(r.unit === "min" ? "minAgo" : r.unit === "hour" ? "hourAgo" : "dayAgo", { n: r.n });
  const hidden = x.sensitive && !x.revealed;
  // Nhãn là miền của trang lạ: chế độ riêng tư làm mờ như nội dung (cả tiêu đề "Tin từ <miền>").
  const domain = isBareDomain(x.sourceLabel);
  const who = hidden ? "" : whoOf(x, [title, x.sourceLabel, preview]);
  const unread = x.state === "new" || x.state === "seen";
  const many = row.type === "group" && g.items.length > 1;
  const cls = ["inb-row", tone, row.type === "child" && "child", selected && "sel", unread && "unread", x.vip && "vip", x.state === "handled" && "done"].filter(Boolean).join(" ");

  return (
    <div id={rowDomId(row.rowKey)} role="option" aria-selected={selected} aria-setsize={setSize} aria-posinset={index + 1}
      aria-expanded={many ? expanded : undefined} className={cls} style={style}
      onClick={() => onPick(index, row)}>
      <span className={appIcon !== undefined ? "inb-avatar has-icon" : "inb-avatar"} aria-hidden="true">{appIcon ? <AppIconImg url={appIcon} /> : appIcon === null ? <AppIconWait /> : avatarGlyph(x.kind) === "mail" ? <MailIcon size={row.type === "child" ? 12 : 16} /> : <Icon name={avatarGlyph(x.kind)} size={row.type === "child" ? 12 : 16} />}</span>
      <span className="inb-body">
        <span className="inb-meta">
          <span className={domain ? "inb-src sens" : "inb-src"}>{x.sourceLabel}</span>
          {who && <span className="inb-who sens">{who}</span>}
          {x.vip && <em className="inb-tag vip">{t("vip")}</em>}
          {x.sensitive && <em className="inb-tag sensitive">{t("tagSensitive")}</em>}
          {tone === "critical" || tone === "urgent" ? <em className={`inb-tag ${tone}`}>{t(tone === "critical" ? "p_critical" : "p_urgent")}</em> : null}
          {x.silenced && <em className="inb-tag">{t("stateSilenced")}</em>}
          {x.state === "handled" || x.state === "snoozed" ? <em className="inb-tag">{t(stateKey(x))}</em> : null}
          <span className="grow" />
          {many && <em className="inb-count" title={t("unreadN", { n: g.unread })}>{g.items.length}</em>}
          <time className="inb-time" dateTime={Number.isFinite(x.receivedAt) ? new Date(x.receivedAt).toISOString() : undefined}>{ago}</time>
        </span>
        <span className="inb-line">
          <b className={`inb-title${hidden && !domain ? "" : " sens"}`}>{title}</b>
          {preview ? <span className="inb-preview sens">{preview}</span> : hidden ? <span className="inb-preview muted">{t("sensitiveHint")}</span> : null}
        </span>
      </span>
      {unread && <><i className="inb-unread-dot" aria-hidden="true" /><span className="inb-sr">{t("stateNew")}</span></>}
    </div>
  );
}, sameRow);
