import { useMemo, useState } from "react";
import type { EntSettings } from "../../core/ent-types";
import type { Lang } from "../i18n";
import { ConfirmButton, Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import { makeTe } from "./i18n";


export interface EntSettingsViewProps {
  lang: Lang;
  /** Cài đặt đã gộp với mặc định (mergeEnt). */
  settings: EntSettings;
  /** Lưu MỘT nhóm: gửi cả nhóm (main gộp nông theo namespace "ent"). */
  save<K extends keyof EntSettings>(group: K, value: EntSettings[K]): void;
  clearHistory(): Promise<unknown>;
}

export function EntSettingsView({ lang, settings: f, save, clearHistory }: EntSettingsViewProps) {
  const t = useMemo(() => makeTe(lang), [lang]);
  const [cleared, setCleared] = useState(false);
  const set = <K extends keyof EntSettings>(g: K, patch: Partial<EntSettings[K]>) => save(g, { ...f[g], ...patch });
  const brk = f.game.breaks;
  const setBreak = (k: "water" | "eyes", patch: Partial<EntSettings["game"]["breaks"]["water"]>) => set("game", { breaks: { ...brk, [k]: { ...brk[k], ...patch } } });

  return (
    <>
      <Group title={t("s_music")}>
        <Row title={t("s_autoPrimary")} desc={t("s_autoPrimaryD")}><Toggle on={f.media.autoPrimary} onChange={(v) => set("media", { autoPrimary: v })} label={t("s_autoPrimary")} /></Row>
        <Row title={t("s_tint")} desc={t("s_tintD")}><Toggle on={f.media.tintFromCover} onChange={(v) => set("media", { tintFromCover: v })} label={t("s_tint")} /></Row>
        <Row note title={t("s_lyricsNote")} />
      </Group>

      <Group title={t("s_game")}>
        <Row title={t("s_hud")} desc={t("s_hudD")}><Toggle on={f.game.hud} onChange={(v) => set("game", { hud: v })} label={t("s_hud")} /></Row>
        <Row title={t("s_urgentSound")} desc={t("s_urgentSoundD")}><Toggle on={f.game.urgentSound} onChange={(v) => set("game", { urgentSound: v })} label={t("s_urgentSound")} /></Row>
        <Row title={t("s_breakWater")} desc={t("s_breakWaterD")}>
          <Toggle on={brk.water.enabled} onChange={(v) => setBreak("water", { enabled: v })} label={t("s_breakWater")} />
          {brk.water.enabled && <Num v={brk.water.everyMin} min={5} max={480} unit={t("s_min")} label={t("s_breakWaterEvery")} set={(n) => setBreak("water", { everyMin: n })} />}
        </Row>
        <Row title={t("s_breakEyes")} desc={t("s_breakEyesD")}>
          <Toggle on={brk.eyes.enabled} onChange={(v) => setBreak("eyes", { enabled: v })} label={t("s_breakEyes")} />
          {brk.eyes.enabled && <Num v={brk.eyes.everyMin} min={5} max={480} unit={t("s_min")} label={t("s_breakEyesEvery")} set={(n) => setBreak("eyes", { everyMin: n })} />}
        </Row>
        <Row title={t("s_breakRest")} desc={t("s_breakRestD")}>
          <Toggle on={brk.rest.enabled} onChange={(v) => set("game", { breaks: { ...brk, rest: { ...brk.rest, enabled: v } } })} label={t("s_breakRest")} />
          {brk.rest.enabled && <Num v={brk.rest.afterMin} min={15} max={720} unit={t("s_min")} label={t("s_breakRestAfter")} set={(n) => set("game", { breaks: { ...brk, rest: { ...brk.rest, afterMin: n } } })} />}
        </Row>
        <Row title={t("s_gamepad")} desc={t("s_gamepadD")}><Toggle on={f.game.gamepad} onChange={(v) => set("game", { gamepad: v })} label={t("s_gamepad")} /></Row>
        <Row title={t("s_handheld")} desc={t("s_handheldD")}><Toggle on={f.game.handheld} onChange={(v) => set("game", { handheld: v })} label={t("s_handheld")} /></Row>
        <Row title={t("s_history")} desc={t("s_historyD")}>
          <Toggle on={f.game.keepHistory} onChange={(v) => set("game", { keepHistory: v })} label={t("s_history")} />
          <ConfirmButton label={t("s_historyClear")} confirm={t("s_historyConfirm")} onConfirm={async () => { await clearHistory(); setCleared(true); }} />
        </Row>
        {cleared && <Row note title={t("s_historyCleared")} />}
        <Row note title={t("s_gameNote1")} />
        <Row note title={t("s_gameNote2")} />
        <Row note title={t("s_gameNote3")} />
      </Group>

      <Group title={t("s_movie")}>
        <Row title={t("s_pauseSummary")} desc={t("s_pauseSummaryD")}><Toggle on={f.movie.summaryOnPause} onChange={(v) => set("movie", { summaryOnPause: v })} label={t("s_pauseSummary")} /></Row>
      </Group>

    </>
  );
}
