import { useEffect, useMemo, useState } from "react";
import type { EntSettings } from "../../core/ent-types";
import { game } from "../ent/client";
import { EntSettingsView } from "../ent/EntSettingsView";
import { makeTe } from "../ent/i18n";
import { mergeEnt } from "../ent/settings-model";
import { Icon } from "../icons";
import type { Key } from "../i18n";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt › Giải trí (vùng M5-ui, id "ent"). Mọi thay đổi gửi qua settings:set { features: { ent: { <nhóm>: … } } } (setFeature).
 * main gộp NÔNG theo namespace nên mỗi lần gửi CẢ nhóm (media/audio/game/movie/chips/study) đã gộp với giá trị hiện tại.
 * Hiển thị lạc quan: thay ngay, main từ chối thì quay về giá trị lưu.
 */
function EntSettingsPage({ settings, lang, setFeature, setMsg }: SettingsTabProps) {
  const t = useMemo(() => makeTe(lang), [lang]);
  const raw = settings.features?.ent;
  const saved = useMemo(() => mergeEnt(raw), [raw]);
  const [local, setLocal] = useState<EntSettings | null>(null);
  useEffect(() => { setLocal(null); }, [saved]);
  const f = local ?? saved;
  const save = <K extends keyof EntSettings>(group: K, value: EntSettings[K]) => {
    setLocal({ ...f, [group]: value });
    void setFeature("ent", { [group]: value }).catch(() => { setLocal(null); setMsg(t("s_saveFail")); });
  };
  return <EntSettingsView lang={lang} settings={f} save={save} clearHistory={() => game.clearHistory().catch(() => { setMsg(t("actionFail")); })} />;
}

// Trang mới "Giải trí" (id không trùng trang có sẵn). Màu ô icon theo tông các trang có sẵn.
export const tab: SettingsTabDef | null = {
  id: "ent",
  label: "ent.page" as Key,
  icon: ({ size }) => <Icon name="music" size={size} />,
  c1: "#ff7ab8", c2: "#b07cff",
  Component: EntSettingsPage,
};
