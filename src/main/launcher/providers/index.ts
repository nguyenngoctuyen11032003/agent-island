import type { LauncherProvider } from "../types";
import { agentProvider, calcProvider, timerProvider, unitsProvider, webProvider, zonesProvider } from "./answers";
import { eventDraftProvider, mailDraftProvider, noteProvider, taskProvider } from "./compose";
import { calendarProvider, clipboardProvider, inboxProvider, notesProvider, tasksProvider } from "./sources";
import { appsProvider, commandsProvider, filesProvider, recentProvider } from "./system";

/** Bộ nguồn mặc định (mỗi engine một bản: một số nguồn giữ bộ nhớ đệm riêng). */
export function defaultProviders(): LauncherProvider[] {
  return [
    calcProvider, unitsProvider, zonesProvider, timerProvider, agentProvider,
    commandsProvider(), appsProvider(), filesProvider(), recentProvider(),
    inboxProvider(), calendarProvider(), notesProvider(), clipboardProvider(), tasksProvider(),
    taskProvider, noteProvider, mailDraftProvider, eventDraftProvider,
    webProvider,
  ];
}
