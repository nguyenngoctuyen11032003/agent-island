/** Nguồn dữ liệu của các vùng khác (hộp thư, lịch, ghi chú, clipboard, việc cần làm): nhận qua LauncherDeps; thiếu thì bỏ qua êm. */
import type { LauncherGroupId } from "../../../core/m8-types";
import type { LauncherDeps, LauncherHit, LauncherProvider, LauncherSource } from "../types";
import { msg, toResult } from "./util";

const ICON: Partial<Record<LauncherGroupId, string>> = { inbox: "inbox", calendar: "calendar", notes: "note", clipboard: "clip", tasks: "check" };

export function sourceProvider(group: Extract<LauncherGroupId, "inbox" | "calendar" | "notes" | "clipboard" | "tasks">, pick: (d: LauncherDeps) => LauncherSource | undefined): LauncherProvider {
  return {
    id: group, group, modes: ["search"],
    async search(ctx) {
      const src = pick(ctx.deps);
      const q = ctx.text.trim();
      if (!src || q.length < 2) return [];
      const found = await src.search(q, 4);
      return found.slice(0, 4).map((h, i): LauncherHit => ({
        title: String(h.title).slice(0, 200), sub: h.sub ? String(h.sub).slice(0, 200) : undefined, icon: h.icon ?? ICON[group],
        hint: src.open ? msg(ctx.vi, "Mở", "Open") : undefined, altHint: undefined,
        score: 45 + Math.max(0, Math.min(1, h.score ?? 0.5)) * 40 - i * 0.01, key: `${group}:${h.id}`,
        run: async (o) => (src.open ? toResult(await src.open(h.id, o.alt)) : { ok: false, message: msg(ctx.vi, "Nguồn này chưa hỗ trợ mở.", "This source cannot open items yet.") }),
      }));
    },
  };
}

export const inboxProvider = () => sourceProvider("inbox", (d) => d.inbox);
export const calendarProvider = () => sourceProvider("calendar", (d) => d.calendar);
export const notesProvider = () => sourceProvider("notes", (d) => d.notes);
export const clipboardProvider = () => sourceProvider("clipboard", (d) => d.clipboard);
export const tasksProvider = () => sourceProvider("tasks", (d) => d.tasks);
