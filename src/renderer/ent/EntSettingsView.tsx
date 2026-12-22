import { useMemo } from "react";
import type { EntSettings } from "../../core/ent-types";
import type { Lang } from "../i18n";
import { Group, Row, Toggle } from "../settings-ui";
import { makeTe } from "./i18n";


export interface EntSettingsViewProps {
  lang: Lang;
  /** Cài đặt đã gộp với mặc định (mergeEnt). */
  settings: EntSettings;
  /** Lưu MỘT nhóm: gửi cả nhóm (main gộp nông theo namespace "ent"). */
  save<K extends keyof EntSettings>(group: K, value: EntSettings[K]): void;
}

export function EntSettingsView({ lang, settings: f, save }: EntSettingsViewProps) {
  const t = useMemo(() => makeTe(lang), [lang]);
  const set = <K extends keyof EntSettings>(g: K, patch: Partial<EntSettings[K]>) => save(g, { ...f[g], ...patch });

  return (
    <>
      <Group title={t("s_music")}>
        <Row title={t("s_autoPrimary")} desc={t("s_autoPrimaryD")}><Toggle on={f.media.autoPrimary} onChange={(v) => set("media", { autoPrimary: v })} label={t("s_autoPrimary")} /></Row>
        <Row title={t("s_tint")} desc={t("s_tintD")}><Toggle on={f.media.tintFromCover} onChange={(v) => set("media", { tintFromCover: v })} label={t("s_tint")} /></Row>
        <Row note title={t("s_lyricsNote")} />
      </Group>

      <Group title={t("s_movie")}>
        <Row title={t("s_pauseSummary")} desc={t("s_pauseSummaryD")}><Toggle on={f.movie.summaryOnPause} onChange={(v) => set("movie", { summaryOnPause: v })} label={t("s_pauseSummary")} /></Row>
      </Group>

    </>
  );
}
