import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeClock, Scheduler } from "../../src/core/scheduler";
import { fixedZone } from "../../src/core/rmd-time";
import { createRemindService, type RemindNotification, type RemindService, type RemindSettingsView } from "../../src/main/remind/service";
import { createReminderStore, type ReminderStore } from "../../src/main/remind/store";

export const Z = fixedZone(420);
export const at = (y: number, mo: number, d: number, h: number, mi = 0) => Z.make(y, mo, d, h, mi);
/** Thứ năm 17/12/2026 10:00 (UTC+7). */
export const T0 = at(2026, 12, 17, 10, 0);
export const MIN = 60_000;

export const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

export interface Rig {
  dir: string;
  file: string;
  clock: FakeClock;
  sched: Scheduler;
  store: ReminderStore;
  svc: RemindService;
  fired: RemindNotification[];
  settings: RemindSettingsView;
  procs: { list: string[]; throwNext: boolean; calls: number };
  changes: { n: number };
  /** Chạy thời gian (ms) từng bước nhỏ để bộ hẹn và lời hứa kịp xử lý. */
  run(ms: number, step?: number): Promise<void>;
  cleanup(): void;
}

export interface RigOpts { dir?: string; startAt?: number; settings?: Partial<RemindSettingsView>; procs?: string[]; start?: boolean; lang?: "vi" | "en" }

export function makeRig(o: RigOpts = {}): Rig {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "rmd-"));
  const file = join(dir, "reminders.json");
  const clock = new FakeClock(o.startAt ?? T0);
  const sched = new Scheduler(clock);
  const now = () => clock.now();
  const store = createReminderStore({ file, now });
  const fired: RemindNotification[] = [];
  const settings: RemindSettingsView = { reminders: true, apps: true, ...o.settings };
  const procs = { list: o.procs ?? ["explorer.exe", "svchost.exe"], throwNext: false, calls: 0 };
  const changes = { n: 0 };
  let counter = 0;
  const svc = createRemindService({
    store, scheduler: sched, now, zone: Z, lang: () => o.lang ?? "vi",
    settings: () => settings,
    listProcessNames: async () => { procs.calls++; if (procs.throwNext) { procs.throwNext = false; throw new Error("tasklist hỏng"); } return [...procs.list]; },
    notify: (n) => { fired.push(n); },
    newId: () => `id${++counter}`,
    onChanged: () => { changes.n++; },
  });
  if (o.start !== false) svc.start();
  const rig: Rig = {
    dir, file, clock, sched, store, svc, fired, settings, procs, changes,
    async run(ms, step = 1000) {
      let left = ms;
      while (left > 0) { const d = Math.min(step, left); clock.advance(d); left -= d; await flush(); }
    },
    cleanup() { try { svc.stop(); sched.dispose(); rmSync(dir, { recursive: true, force: true }); } catch { /* bỏ qua */ } },
  };
  return rig;
}
