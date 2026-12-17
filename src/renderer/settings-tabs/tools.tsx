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
import { Group } from "../settings-ui";
import { defineNs } from "../i18n/define";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Trang Cài đặt › Công cụ (M8, Prompt 12): ghép phần cài đặt của từng vùng. Mỗi vùng tự giữ chuỗi và kiểm tra của mình. */
const dict = defineNs({
  vi: { launcher: "Tìm nhanh (Launcher)", focus: "Tập trung", tasks: "Việc cần làm", remind: "Lời nhắc", notes: "Ghi chú", clip: "Lịch sử clipboard", shelf: "Kệ tệp (Shelf)", quick: "Công cụ nhanh", saveFail: "Không lưu được cài đặt công cụ." },
  en: { launcher: "Quick search (Launcher)", focus: "Focus", tasks: "Tasks", remind: "Reminders", notes: "Notes", clip: "Clipboard history", shelf: "Shelf", quick: "Quick tools", saveFail: "Could not save the tools settings." },
});

type Raw = Record<string, unknown> | undefined;
const mix = <T extends object>(d: T, raw: Raw): T => ({ ...d, ...(raw as Partial<T> | undefined) });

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
      <Group title={k.launcher}><LauncherSettings vi={vi} settings={lnc} onSettings={save("lnc")} /></Group>
      <Group title={k.focus}><FocusSettings vi={vi} settings={focus} onSettings={save("focus")} /></Group>
      <Group title={k.tasks}><TasksSettings vi={vi} settings={tasks} onSettings={save("tasks")} /></Group>
      <Group title={k.remind}><RemindSettings vi={vi} settings={tasks} onSettings={save("tasks")} /></Group>
      <Group title={k.notes}><NotesSettings vi={vi} settings={notes} onSettings={save("notes")} /></Group>
      <Group title={k.clip}><ClipSettings vi={vi} settings={clip} onSettings={save("clip")} /></Group>
      <Group title={k.shelf}><ShelfSettings vi={vi} settings={shelf} onSettings={save("shelf")} /></Group>
      <Group title={k.quick}><QuickSettings vi={vi} settings={quick} onSettings={save("quick")} /></Group>
    </>
  );
}

export const tab: SettingsTabDef = {
  id: "tools",
  label: "page.tools" as Key,
  icon: ({ size }) => <Icon name="tools" size={size} />,
  c1: "var(--ai-accent)", c2: "var(--ai-accent)",
  Component: ToolsSettingsPage,
};
