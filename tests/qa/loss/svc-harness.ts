// Khung dựng dịch vụ hộp thư đầy đủ (kho + 3 nguồn thật + dịch vụ) với ĐỒNG HỒ GIẢ, cho các test gạch 2–4. KHÔNG phải file test.
// Mô phỏng Windows: Action Center giữ toast; resync() phát lại toàn bộ (replay: true) như tiến trình đọc thật.
import { vi } from "vitest";
import { createInboxService, type QuietContext, type ServiceDeps } from "../../../src/main/inbox/service";
import { InboxStore } from "../../../src/main/inbox/store";
import { createAgentSource } from "../../../src/main/inbox/sources/agent";
import { createCalendarSource, type CalendarReminder } from "../../../src/main/inbox/sources/calendar";
import { createWindowsToastSource, type ToastAdd, type ToastHooks } from "../../../src/main/inbox/sources/windows-toast";
import type { Source } from "../../../src/main/inbox/source";
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from "../../../src/core/inbox-ipc";
import type { InboxCounts, InboxView } from "../../../src/core/inbox-ipc";

export type Hooks = Parameters<ToastHooks["attach"]>[0];
export const MIN = 60_000, HOUR = 3_600_000;
export const BASE = Date.UTC(2026, 11, 17, 22, 0, 0); // 22:00 UTC

export interface Rig {
  svc: ReturnType<typeof createInboxService>;
  store: InboxStore;
  clock: { now(): number; set(n: number): void; advance(ms: number): void };
  ctx: QuietContext;
  settings: InboxSettings;
  /** Action Center giả: toast Windows đang giữ. */
  actionCenter: ToastAdd[];
  hooks(): Hooks;
  /** Windows hiện một toast: vào Action Center và (nếu helper sống) tới nguồn. */
  toast(a: ToastAdd): void;
  agent: ReturnType<typeof createAgentSource>;
  cal: ReturnType<typeof createCalendarSource>;
  sources: Source[];
  changed: ReturnType<typeof vi.fn>;
  reminded: Array<{ at: number; view: InboxView }>;
  logs: string[];
  /** helperAlive=false: tiến trình đọc thông báo đã chết (toast không tới nguồn; resync() trả false). */
  state: { resyncCalls: number; helperAlive: boolean };
  close(): void;
}

export interface RigOptions {
  settings?: Partial<InboxSettings>;
  ctx?: Partial<QuietContext>;
  extraSources?: Source[];
  start?: number;
  rand?: () => number;
  /** Kho do người gọi mở (kho đĩa). */
  store?: InboxStore;
  noStart?: boolean;
}

export async function makeRig(o: RigOptions = {}): Promise<Rig> {
  let t = o.start ?? BASE;
  const clock = { now: () => t, set: (n: number) => { t = n; }, advance: (ms: number) => { t += ms; } };
  const store = o.store ?? (await InboxStore.open({ persist: false, now: clock.now, maxItems: 100_000 }));
  let hooks: Hooks | undefined;
  const actionCenter: ToastAdd[] = [];
  const state = { resyncCalls: 0, helperAlive: true };
  const th: ToastHooks = {
    platform: "win32",
    attach: (h) => { hooks = h; return () => { hooks = undefined; }; },
    resync: () => {
      state.resyncCalls++;
      if (!state.helperAlive) return false;
      for (const a of actionCenter.slice()) hooks?.add({ ...a, replay: true });
      return true;
    },
    showTestToast: async () => true,
  };
  const toast = createWindowsToastSource(th, () => true);
  const agent = createAgentSource();
  const cal = createCalendarSource();
  const sources: Source[] = [toast, agent, cal, ...(o.extraSources ?? [])];
  const settings: InboxSettings = { ...DEFAULT_INBOX_SETTINGS, ...o.settings };
  const ctx: QuietContext = { dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, ...o.ctx };
  const changed = vi.fn((_c: InboxCounts, _p: number) => {});
  const reminded: Rig["reminded"] = [];
  const logs: string[] = [];
  const deps: ServiceDeps = {
    store, sources, now: clock.now, rand: o.rand ?? (() => 0.5), log: (m) => logs.push(m),
    settings: () => settings, saveSettings: (p) => Object.assign(settings, p),
    context: () => ctx, onChanged: changed, remind: (view) => reminded.push({ at: clock.now(), view }), openLink: () => true, openFix: () => {},
  };
  const svc = createInboxService(deps);
  if (!o.noStart) await svc.start();
  return {
    svc, store, clock, ctx, settings, actionCenter, state, hooks: () => hooks!, agent, cal, sources, changed, reminded, logs,
    toast: (a) => { actionCenter.push(a); if (state.helperAlive) hooks?.add(a); },
    close: () => { try { store.close(); } catch { /* */ } },
  };
}

export const toastAt = (i: number, at: number, o: Partial<ToastAdd> = {}): ToastAdd =>
  ({ winId: i, app: "Zalo", aumid: "Zalo.App", title: `Người ${i % 11}`, body: `tin số ${i} lúc ${at}`, at, ...o });

export const reminderAt = (i: number, at: number, start: number): CalendarReminder =>
  ({ key: `cal-${i}|${start}`, title: `Họp ${i}`, start, end: start + 30 * MIN, allDay: false, location: "Phòng 3", joinable: false, at });
