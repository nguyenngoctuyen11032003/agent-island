import { useMemo } from "react";
import { DEFAULT_CLIP_SETTINGS, DEFAULT_FOCUS_SETTINGS, DEFAULT_LAUNCHER_SETTINGS, DEFAULT_NOTES_SETTINGS, DEFAULT_SHELF_SETTINGS, DEFAULT_TASKS_SETTINGS, type ClipSettings as ClipCfg, type FocusSettings as FocusCfg, type LauncherSettings as LncCfg, type NotesSettings as NotesCfg, type ShelfSettings as ShelfCfg, type TasksSettings as TasksCfg } from "../../core/m8-types";
import { ClipSettings } from "../clip";
import { FocusSettings } from "../focus";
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

export type ToolId = "launcher" | "focus" | "tasks" | "notes" | "clip" | "shelf" | "quick";

/** Tùy chọn của MỘT công cụ (nằm dưới công tắc/hàng của nó ở trang Tính năng). "tasks" gồm cả Lời nhắc (cùng mảnh cài đặt). */
export function ToolSettings({ which, settings, lang, setFeature, setMsg }: SettingsTabProps & { which: ToolId }) {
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
    <div className="tls-sec">
      {which === "launcher" && <LauncherSettings vi={vi} settings={lnc} onSettings={save("lnc")} />}
      {which === "focus" && <FocusSettings vi={vi} settings={focus} onSettings={save("focus")} />}
      {which === "tasks" && <><TasksSettings vi={vi} settings={tasks} onSettings={save("tasks")} /><RemindSettings vi={vi} settings={tasks} onSettings={save("tasks")} /></>}
      {which === "notes" && <NotesSettings vi={vi} settings={notes} onSettings={save("notes")} />}
      {which === "clip" && <ClipSettings vi={vi} settings={clip} onSettings={save("clip")} />}
      {which === "shelf" && <ShelfSettings vi={vi} settings={shelf} onSettings={save("shelf")} />}
      {which === "quick" && <QuickSettings vi={vi} settings={quick} onSettings={save("quick")} />}
    </div>
  );
}

/** Không còn trang "Công cụ" riêng (mỗi công cụ nằm ở trang Tính năng). */
export const tab: SettingsTabDef | null = null;
