import type { TimezoneChange } from "../../core/calendar-types";
import { Button } from "../design";
import { Icon } from "../icons";
import { useTc } from "./i18n";

/** "Múi giờ đã đổi": giờ nhắc đã theo múi giờ mới của máy; bấm "Đã hiểu" để ẩn. */
export function TzBanner({ change, onDismiss }: { change: TimezoneChange; onDismiss(): void }) {
  const { t } = useTc();
  return (
    <div className="cal-banner" role="status">
      <span className="cal-ic" aria-hidden="true"><Icon name="history" size={16} /></span>
      <p className="cal-banner-tx">
        <b>{t("tzTitle")}</b>
        <span className="cal-tz-zones">{change.from} → {change.to}</span>
        <span>{t("tzBody")}</span>
      </p>
      <Button size="sm" onClick={onDismiss}>{t("tzDismiss")}</Button>
    </div>
  );
}
