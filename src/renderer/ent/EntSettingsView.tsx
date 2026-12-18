import { useMemo, useState } from "react";
import type { EntSettings, StudySubject } from "../../core/ent-types";
import type { Lang } from "../i18n";
import { ConfirmButton, Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import { makeTe } from "./i18n";
import { MAX_SUBJECTS } from "./settings-model";
import { isRealKey } from "../i18n/ime";

export const SUBJECT_COLORS = ["#7b8cff", "#3ddc84", "#ffb347", "#ff7ab8", "#2ec4d6", "#b07cff", "#ff6b6b", "#9aa5b8"] as const;

export interface EntSettingsViewProps {
  lang: Lang;
  /** Cài đặt đã gộp với mặc định (mergeEnt). */
  settings: EntSettings;
  /** Lưu MỘT nhóm: gửi cả nhóm (main gộp nông theo namespace "ent"). */
  save<K extends keyof EntSettings>(group: K, value: EntSettings[K]): void;
  clearHistory(): Promise<unknown>;
}

function SubjectsEditor({ lang, subjects, onChange }: { lang: Lang; subjects: StudySubject[]; onChange(s: StudySubject[]): void }) {
  const t = makeTe(lang);
  const [name, setName] = useState("");
  const add = () => {
    const n = name.trim();
    if (!n || subjects.length >= MAX_SUBJECTS) return;
    onChange([...subjects, { id: `s-${Date.now().toString(36)}${subjects.length}`, name: n, color: SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]! }]);
    setName("");
  };
  return (
    <div className="ent-subj-ed">
      {subjects.length === 0 && <div className="ent-hint">{t("s_subjectsEmpty")}</div>}
      {subjects.map((s) => (
        <div key={s.id} className="ent-subj-row">
          <input type="color" className="ent-color" value={s.color} aria-label={t("s_subjectColor", { name: s.name })} onChange={(e) => onChange(subjects.map((x) => (x.id === s.id ? { ...x, color: e.target.value } : x)))} />
          <TextIn v={s.name} label={t("s_subjectName")} onCommit={(v) => { if (v) onChange(subjects.map((x) => (x.id === s.id ? { ...x, name: v } : x))); }} />
          <button type="button" aria-label={t("s_subjectRemoveAria", { name: s.name })} onClick={() => onChange(subjects.filter((x) => x.id !== s.id))}>{t("s_remove")}</button>
        </div>
      ))}
      {subjects.length < MAX_SUBJECTS && (
        <div className="ent-subj-row">
          <input className="ent-subj-new" aria-label={t("s_subjectNew")} placeholder={t("s_subjectNew")} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); add(); } }} />
          <button type="button" disabled={!name.trim()} onClick={add}>{t("s_subjectAdd")}</button>
        </div>
      )}
    </div>
  );
}

/** Trang Cài đặt › Giải trí (thuần). Mỗi nhóm có chú thích trung thực về giới hạn kỹ thuật. */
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
        <Row title={t("s_visualizer")} desc={t("s_visualizerD")}><Toggle on={f.media.visualizer} onChange={(v) => set("media", { visualizer: v })} label={t("s_visualizer")} /></Row>
        <Row note title={t("s_lyricsNote")} />
      </Group>

      <Group title={t("s_audio")}>
        <Row title={t("s_deviceSwitch")} desc={<span className="ent-s-warn">{t("s_deviceSwitchD")}</span>}><Toggle on={f.audio.allowDeviceSwitch} onChange={(v) => set("audio", { allowDeviceSwitch: v })} label={t("s_deviceSwitch")} /></Row>
        <Row note title={t("s_audioNote")} />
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

      <Group title={t("s_chips")}>
        <Row title={t("s_chipDownloads")} desc={t("s_chipDownloadsD")}><Toggle on={f.chips.downloads} onChange={(v) => set("chips", { downloads: v })} label={t("s_chipDownloads")} /></Row>
        <Row title={t("s_chipDir")} desc={t("s_chipDirD")} stack><TextIn v={f.chips.downloadsDir} placeholder={t("s_chipDirPh")} label={t("s_chipDir")} onCommit={(v) => set("chips", { downloadsDir: v })} /></Row>
        <Row title={t("s_chipCopies")} desc={t("s_chipCopiesD")}><Toggle on={f.chips.copies} onChange={(v) => set("chips", { copies: v })} label={t("s_chipCopies")} /></Row>
        <Row note title={t("s_chipNote")} />
      </Group>

      <Group title={t("s_study")}>
        <Row title={t("s_subjects")} desc={t("s_subjectsD")} stack><SubjectsEditor lang={lang} subjects={f.study.subjects} onChange={(s) => set("study", { subjects: s })} /></Row>
        <Row title={t("s_deadlineCal")} desc={t("s_deadlineCalD")}><Toggle on={f.study.deadlinesFromCalendar} onChange={(v) => set("study", { deadlinesFromCalendar: v })} label={t("s_deadlineCal")} /></Row>
      </Group>
    </>
  );
}
