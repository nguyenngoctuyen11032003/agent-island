import { useContext } from "react";
import { Button } from "../design";
import { LangContext } from "../i18n";
import { Icon } from "../icons";
import { timeOf } from "./format";
import { useTc } from "./i18n";
import type { OfflineInfo } from "./m3-model";

/** Báo tài khoản lịch đang dùng bản lưu / cần đăng nhập lại. Dùng chung cho tab Hôm nay và tab Lịch để hai nơi nói như nhau. */
export function AccountNotes({ info, onOpenSettings }: { info: OfflineInfo; onOpenSettings(): void }) {
  const { t } = useTc();
  const lang = useContext(LangContext);
  return (
    <>
      {info.offline && <p className="cal-note warn"><Icon name="warn" size={12} /><span>{t("offlineNote")}{info.since !== undefined ? ` ${t("offlineSince", { time: timeOf(info.since, lang) })}` : ""}</span></p>}
      {info.needsAuth.map((a) => (
        <p key={a.id} className="cal-note warn"><Icon name="warn" size={12} /><span>{t("needsAuthNote", { name: a.label })}</span>
          <Button size="sm" onClick={onOpenSettings}>{t("fixInSettings")}</Button></p>
      ))}
    </>
  );
}
