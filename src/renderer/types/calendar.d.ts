// Kiểu IPC renderer cho "calendar" (Agent D). Kênh main: src/main/features/calendar.ts.
import type { AddError, CalendarState, UpcomingEvent } from "../../core/calendar-model";

export {};
declare global {
  interface IslandApi {
    calendar: {
      methods: {
        state(): Promise<CalendarState>;
        add(input: { url: string; name?: string; color?: string }): Promise<{ ok: true; id: string } | { ok: false; error: AddError | "invalid" }>;
        update(id: string, patch: { name?: string; color?: string; enabled?: boolean }): Promise<boolean>;
        remove(id: string): Promise<boolean>;
        refresh(id?: string): Promise<boolean>;
        /** Mở link họp của sự kiện theo khóa (main kiểm whitelist). */
        join(key: string): Promise<boolean>;
        dismiss(key: string): Promise<boolean>;
        upcoming(hours?: number): Promise<UpcomingEvent[]>;
      };
      events: { changed: CalendarState };
    };
  }
}
