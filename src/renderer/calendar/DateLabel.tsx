import type { Lang } from "../i18n";
import { dayLabel } from "./format";

/** Thứ và ngày của hôm nay. Tách hai phần để CSS bỏ gọn phần thứ khi hàng đầu tab không đủ chỗ (island-compact.css). */
export function DateLabel({ ms, lang }: { ms: number; lang: Lang }) {
  const label = dayLabel(ms, lang), cut = label.lastIndexOf(" ") + 1;
  return <span className="cal-date" title={label}><span className="cal-wd">{label.slice(0, cut)}</span><span>{label.slice(cut)}</span></span>;
}
