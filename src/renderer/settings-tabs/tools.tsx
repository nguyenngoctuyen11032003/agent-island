import { useMemo } from "react";
import { DEFAULT_CLIP_SETTINGS, DEFAULT_FOCUS_SETTINGS, DEFAULT_LAUNCHER_SETTINGS, DEFAULT_NOTES_SETTINGS, DEFAULT_SHELF_SETTINGS, DEFAULT_TASKS_SETTINGS, type ClipSettings as ClipCfg, type FocusSettings as FocusCfg, type LauncherSettings as LncCfg, type NotesSettings as NotesCfg, type ShelfSettings as ShelfCfg, type TasksSettings as TasksCfg } from "../../core/m8-types";
import { ClipSettings } from "../clip";
import { FocusSettings } from "../focus";
import type { Key } from "../i18n";
import { Icon } from "../icons";
import { LauncherSettings } from "../launcher/LauncherSettings";
import { NotesSettings } from "../notes";
import { QuickSettings } from "../quick";
import { RemindSettings } from "../remind";
import { ShelfSettings } from "../shelf/ShelfSettings";
import { TasksSettings } from "../tasks/TasksSettings";
import { dict } from "./tools-i18n";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Trang Cài đặt › Công cụ (M8, Prompt 12): ghép phần cài đặt của từng vùng. Mỗi vùng tự giữ chuỗi và kiểm tra của mình. */


type Raw = Record<string, unknown> | undefined;
const mix = <T extends object>(d: T, raw: Raw): T => ({ ...d, ...(raw as Partial<T> | undefined) });

/** Mỗi vùng công cụ tự dựng các khối cài đặt (design-system) của mình; trang chỉ thêm tiêu đề, không bọc thêm thẻ. */
function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="tls-sec"><h2 className="tls-h">{title}</h2>{children}</section>;
}

function ToolsSettingsPage({ settings, lang, setFeature, setMsg }: SettingsTabProps) {
  const vi = lang === "vi";
  const k = dict[lang];
  const f = settings.features ?? {};
  const save = (ns: string) => (next: object) => { void setFeature(ns, next as Record<string, unknown>).catch(() => setMsg(k.saveFail)); };
  const lnc = useMemo(() => mix<LncCfg>(DEFAULT_LAUNCHER_SETTINGS, f.lnc), [f.lnc]);
  const focus = useMemo(() => mix<FocusCfg>(DEFAULT_FOCUS_SETTINGS, f.focus), [f.focus]);
  const tasks = useMemo(() => mix<TasksCfg>(DEFAULT_TASKS_SETTINGS, f.tasks), [f.tasks]);
  const notes = useMemo(() => mix<NotesCfg>(DEFAULT_NOTES_SETTINGS, f.notes), [f.notes]);
  const clip = useMemo(() => mix<ClipCfg>(DEFAULT_CLIP_SETTINGS, f.clip), [f.clip]);
  const shelf = useMemo(() => mix<ShelfCfg>(DEFAULT_SHELF_SETTINGS, f.shelf), [f.shelf]);
  const quick = useMemo(() => ({ enabled: [], groups: [], clocks: [], shotDir: "", ...(f.quick ?? {}) }) as Parameters<typeof QuickSettings>[0]["settings"], [f.quick]);
  return (
    <>
      <Block title={k.launcher}><LauncherSettings vi={vi} settings={lnc} onSettings={save("lnc")} /></Block>
      <Block title={k.focus}><FocusSettings vi={vi} settings={focus} onSettings={save("focus")} /></Block>
      <Block title={k.tasks}><TasksSettings vi={vi} settings={tasks} onSettings={save("tasks")} /></Block>
      <Block title={k.remind}><RemindSettings vi={vi} settings={tasks} onSettings={save("tasks")} /></Block>
      <Block title={k.notes}><NotesSettings vi={vi} settings={notes} onSettings={save("notes")} /></Block>
      <Block title={k.clip}><ClipSettings vi={vi} settings={clip} onSettings={save("clip")} /></Block>
      <Block title={k.shelf}><ShelfSettings vi={vi} settings={shelf} onSettings={save("shelf")} /></Block>
      <Block title={k.quick}><QuickSettings vi={vi} settings={quick} onSettings={save("quick")} /></Block>
    </>
  );
}

export const tab: SettingsTabDef = {
  id: "tools",
  label: "tools.page" as Key,
  icon: ({ size }) => <Icon name="tools" size={size} />,
  c1: "var(--ai-accent)", c2: "var(--ai-accent)",
  Component: ToolsSettingsPage,
};
