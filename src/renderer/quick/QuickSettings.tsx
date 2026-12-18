import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { QUICK_TOOLS, type QuickGroup, type QuickToolId, type QuickToolInfo } from "../../core/m8-types";
import { QUICK_GROUPS, toolsForGroups } from "../../core/quick-registry";
import { validAbsDir } from "../../core/quick-shot";
import type { QuickSettingsX } from "../../core/quick-types";
import { Banner, Button, Chip, Section, SettingRow, Toggle } from "../design";
import { createQuickApi, type QuickApi } from "./api";
import { makeTq, type Tq, type TqKey } from "./i18n";
import { reasonText, toolKey } from "./model";
import { isRealKey } from "../i18n/ime";

const Clocks = lazy(() => import("./Clocks"));

export interface QuickSettingsProps {
  vi: boolean;
  /** settings.features.quick (đã gộp mặc định). */
  settings: QuickSettingsX;
  /** Lưu: setFeature("quick", next). Luôn nhận bản đầy đủ. */
  onSettings(next: QuickSettingsX): void;
  /** Tiêm cầu IPC (mặc định window.island.qt). */
  api?: QuickApi;
}

export interface QuickSettingsViewProps {
  t: Tq;
  settings: QuickSettingsX;
  /** Công cụ nào dùng được (từ main). Chưa biết = coi là dùng được. */
  tools: Partial<Record<QuickToolId, QuickToolInfo>>;
  dirDraft: string;
  dirError: boolean;
  onGroup(g: QuickGroup, on: boolean): void;
  onTool(id: QuickToolId, on: boolean): void;
  onSuggest(): void;
  onDirDraft(v: string): void;
  onDirCommit(): void;
  onDirChoose(): void;
  onDirClear(): void;
  clocks: ReactNode;
}

export function QuickSettingsView({ t, settings, tools, dirDraft, dirError, onGroup, onTool, onSuggest, onDirDraft, onDirCommit, onDirChoose, onDirClear, clocks }: QuickSettingsViewProps) {
  const suggested = toolsForGroups(settings.groups).filter((id) => !settings.enabled.includes(id) && tools[id]?.available !== false);
  const emptyGroups = settings.groups.filter((g) => toolsForGroups([g]).length === 0);
  return (
    <div className="qkt-settings">
      <h3 className="qkt-title">{t("s_title")}</h3>
      <p className="qkt-note">{t("s_intro")}</p>
      <Banner tone="info">{t("s_privacy")}</Banner>

      <Section title={t("s_groups")} description={t("s_groupsDesc")}>
        <div className="qkt-chips" role="group" aria-label={t("s_groups")}>
          {QUICK_GROUPS.map((g) => <Chip key={g} pressed={settings.groups.includes(g)} onClick={() => onGroup(g, !settings.groups.includes(g))}>{t(`group_${g}` as TqKey)}</Chip>)}
        </div>
        {emptyGroups.length > 0 && <p className="qkt-note">{emptyGroups.map((g) => t(`group_${g}` as TqKey)).join(", ")}: {t("groupNone")}</p>}
        {settings.groups.length > 0 && (
          <div className="qkt-suggest">
            <p className="qkt-note">{suggested.length ? `${t("s_suggest")}: ${suggested.map((id) => t(toolKey(id))).join(", ")}` : t("s_suggestNone")}</p>
            {suggested.length > 0 && <Button size="sm" onClick={onSuggest}>{t("s_suggestBtn")}</Button>}
          </div>
        )}
      </Section>

      <Section title={t("s_tools")} description={t("s_toolsDesc")}>
        {QUICK_TOOLS.map((id) => {
          const info = tools[id];
          const off = info?.available === false;
          const name = t(toolKey(id));
          const on = settings.enabled.includes(id);
          return (
            <SettingRow key={id} label={name} description={off ? t("unavailable", { reason: reasonText(t, info?.reason) }) : t(toolKey(id, "_d"))} disabled={off && !on}
              control={<Toggle checked={on} disabled={off && !on} label={off ? t("s_toolOff", { name, reason: reasonText(t, info?.reason) }) : t("s_toolOn", { name })} onChange={(v) => onTool(id, v)} />} />
          );
        })}
      </Section>

      <Section title={t("s_clocks")} description={t("s_clocksDesc")}>{clocks}</Section>

      <Section title={t("s_shotDir")} description={t("s_shotDirDesc")}>
        <div className="qkt-add-row">
          <label className="qkt-label qkt-sr" htmlFor="qkt-shotdir">{t("s_shotDir")}</label>
          <input id="qkt-shotdir" className="qkt-input" value={dirDraft} placeholder={t("shotFolderDefault")} autoComplete="off" spellCheck={false} maxLength={400}
            aria-invalid={dirError ? true : undefined} aria-describedby={dirError ? "qkt-shotdir-err" : undefined}
            onChange={(e) => onDirDraft(e.target.value)} onBlur={onDirCommit} onKeyDown={(e) => { if (isRealKey(e)) onDirCommit(); }} />
          <Button size="sm" icon="shelf" onClick={onDirChoose} disabled={!settings.enabled.includes("screenshot")}>{t("s_shotDirChoose")}</Button>
          <Button size="sm" variant="ghost" onClick={onDirClear} disabled={!settings.shotDir && !dirDraft}>{t("s_shotDirClear")}</Button>
        </div>
        <p id="qkt-shotdir-err" className="qkt-note qkt-warn" role="alert">{dirError ? t("s_shotDirBad") : ""}</p>
      </Section>
    </div>
  );
}

/** Cài đặt › Công cụ › Công cụ nhanh. Mọi thay đổi lưu ngay qua onSettings (bản đầy đủ). */
export function QuickSettings({ vi, settings, onSettings, api }: QuickSettingsProps) {
  const t = useMemo(() => makeTq(vi ? "vi" : "en"), [vi]);
  const a = useMemo(() => api ?? createQuickApi(), [api]);
  const [tools, setTools] = useState<QuickSettingsViewProps["tools"]>({});
  const [dirDraft, setDirDraft] = useState(settings.shotDir ?? "");
  const [dirError, setDirError] = useState(false);
  useEffect(() => { setDirDraft(settings.shotDir ?? ""); setDirError(false); }, [settings.shotDir]);
  useEffect(() => {
    let off = false;
    a.list().then((l) => { if (!off) setTools(Object.fromEntries(l.map((x) => [x.id, x]))); }).catch(() => {});
    return () => { off = true; };
  }, [a]);

  const save = (patch: Partial<QuickSettingsX>) => onSettings({ ...settings, ...patch });
  const commitDir = () => {
    const v = dirDraft.trim();
    if (v === (settings.shotDir ?? "")) { setDirError(false); return; }
    if (v !== "" && !validAbsDir(v, "win32")) { setDirError(true); return; }
    setDirError(false); save({ shotDir: v });
  };
  const view: QuickSettingsViewProps = {
    t, settings, tools, dirDraft, dirError,
    onGroup: (g, on) => save({ groups: on ? [...new Set([...settings.groups, g])] : settings.groups.filter((x) => x !== g) }),
    onTool: (id, on) => save({ enabled: on ? [...new Set([...settings.enabled, id])] : settings.enabled.filter((x) => x !== id) }),
    // Người dùng chủ động bấm: thêm công cụ gợi ý vào danh sách đã bật (không tắt cái nào).
    onSuggest: () => save({ enabled: [...new Set([...settings.enabled, ...toolsForGroups(settings.groups).filter((id) => tools[id]?.available !== false)])] }),
    onDirDraft: (v) => { setDirDraft(v); setDirError(false); },
    onDirCommit: commitDir,
    onDirChoose: () => { a.run("screenshot", { chooseDir: true }).then((r) => { if (r.ok && r.action.kind === "dir") save({ shotDir: r.action.dir }); }).catch(() => {}); },
    onDirClear: () => { setDirDraft(""); setDirError(false); save({ shotDir: "" }); },
    clocks: <Suspense fallback={null}><Clocks zones={settings.clocks} onZones={(clocks) => save({ clocks })} /></Suspense>,
  };
  return <QuickSettingsView {...view} />;
}
export default QuickSettings;
