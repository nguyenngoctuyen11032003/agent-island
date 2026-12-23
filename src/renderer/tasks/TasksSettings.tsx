import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TasksSettings as TasksCfg } from "../../core/m8-types";
import type { SourceStatus } from "../../core/task-source";
import { Banner, Button, Section, SettingRow, Toggle } from "../design";
import { createTaskApi, type TaskApi } from "./api";
import { makeTk, type Tk } from "./i18n";
import { SOURCE_NAME_KEY, statusLine } from "./model";

export interface TasksSettingsProps {
  /** Ngôn ngữ giao diện: true = tiếng Việt. */
  vi: boolean;
  /** settings.features.tasks (đã gộp với mặc định). */
  settings: TasksCfg;
  /** Lưu: setFeature("tasks", next). Truyền đủ đối tượng TasksSettings. */
  onSettings(next: TasksCfg): void;
  /** Tiêm cầu IPC (mặc định window.island.task). */
  api?: TaskApi;
}

/** Cài đặt › Công cụ › Việc cần làm: bật/tắt tính năng, từng nguồn ngoài (kèm trạng thái và chỉ dẫn đăng nhập/đồng ý quyền), hiện ở tab Hôm nay. */
export function TasksSettings({ vi, settings, onSettings, api }: TasksSettingsProps) {
  const t = useMemo(() => makeTk(vi ? "vi" : "en"), [vi]);
  const a = useMemo(() => api ?? createTaskApi(), [api]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => { a.sources().then((s) => { if (alive.current) setSources(s); }).catch(() => {}); }, [a]);
  useEffect(() => { load(); return a.onChanged(load); }, [a, load]);
  // Cài đặt đổi (bật/tắt nguồn) thì main cần chút thời gian áp dụng: đọc lại trạng thái.
  useEffect(() => { const h = setTimeout(load, 400); return () => clearTimeout(h); }, [settings.enabled, settings.google, settings.microsoft, load]);

  const set = (patch: Partial<TasksCfg>): void => onSettings({ ...settings, ...patch });
  const sync = (): void => {
    setBusy(true);
    a.sync().then((s) => { if (alive.current) setSources(s); }).catch(() => {}).finally(() => { if (alive.current) setBusy(false); });
  };
  const anySource = settings.enabled && (settings.google || settings.microsoft);

  return (
    <Section title={t("setTitle")} description={t("setIntro")} level={3}>
      <SettingRow label={t("setEnabled")} description={t("setEnabledDesc")} control={(ids) => <Toggle checked={settings.enabled} onChange={(v) => set({ enabled: v })} label={t("setEnabled")} id={ids.labelId + "-t"} />} />
      <SourceRow t={t} name="google" checked={settings.google} disabled={!settings.enabled} onChange={(v) => set({ google: v })} status={sources.find((s) => s.source === "google")} vi={vi} />
      <SourceRow t={t} name="microsoft" checked={settings.microsoft} disabled={!settings.enabled} onChange={(v) => set({ microsoft: v })} status={sources.find((s) => s.source === "microsoft")} vi={vi} />
      <SettingRow label={t("setShowInToday")} description={t("setShowInTodayDesc")} disabled={!settings.enabled}
        control={<Toggle checked={settings.showInToday} onChange={(v) => set({ showInToday: v })} label={t("setShowInToday")} disabled={!settings.enabled} />} />
      {anySource && <div className="tsk-set-actions"><Button size="sm" icon="refresh" loading={busy} onClick={sync}>{busy ? t("syncing") : t("syncNow")}</Button></div>}
      <Banner tone="info" title={t("scopeTitle")}>{t("scopeBody")}</Banner>
      <p className="tsk-hint">{t("setNetwork")}</p>
    </Section>
  );
}

function SourceRow({ t, name, checked, disabled, onChange, status, vi }: { t: Tk; name: "google" | "microsoft"; checked: boolean; disabled: boolean; onChange(v: boolean): void; status?: SourceStatus; vi: boolean }) {
  const label = t(name === "google" ? "setGoogle" : "setMicrosoft");
  const line = checked && !disabled && status ? statusLine(status, t, vi ? "vi" : "en") : null;
  return (
    <SettingRow label={label} description={t(name === "google" ? "setGoogleDesc" : "setMicrosoftDesc")} disabled={disabled}
      control={<Toggle checked={checked} onChange={onChange} label={label} disabled={disabled} />}>
      {line && (
        <div className={`tsk-status is-${line.tone}`} role="status" data-source={name} aria-label={`${t(SOURCE_NAME_KEY[name])}: ${line.text}`}>
          <span className="tsk-status-text">{line.text}</span>
          {line.fix && <span className="tsk-status-fix">{line.fix}</span>}
        </div>
      )}
    </SettingRow>
  );
}
