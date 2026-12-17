import type { RmdAddOptions, RmdAddResult, RmdChangedEvent, RmdFiredEvent, RmdListResult, RmdNewReminder, StoredReminder } from "../../core/rmd-types";
import type { ParseResult } from "../../core/rmd-parse";

/** Cầu IPC `rmd:*` (window.island.rmd). Tiêm bản giả khi test. */
export interface RmdApi {
  list(): Promise<RmdListResult>;
  add(input: string | RmdNewReminder, opts?: RmdAddOptions): Promise<RmdAddResult>;
  cancel(id: string): Promise<{ ok: boolean }>;
  snooze(id: string, minutes?: number): Promise<{ ok: boolean; reminder?: StoredReminder }>;
  parse(text: string): Promise<ParseResult>;
  onChanged(cb: (e: RmdChangedEvent) => void): () => void;
  onFired(cb: (e: RmdFiredEvent) => void): () => void;
}

export function createRmdApi(): RmdApi {
  const ns = () => window.island.rmd;
  return {
    list: () => ns().invoke<RmdListResult>("list"),
    add: (input, opts) => ns().invoke<RmdAddResult>("add", input, opts),
    cancel: (id) => ns().invoke<{ ok: boolean }>("cancel", id),
    snooze: (id, minutes) => ns().invoke<{ ok: boolean; reminder?: StoredReminder }>("snooze", id, minutes),
    parse: (text) => ns().invoke<ParseResult>("parse", text),
    onChanged: (cb) => ns().on("changed", cb),
    onFired: (cb) => ns().on("fired", cb),
  };
}
