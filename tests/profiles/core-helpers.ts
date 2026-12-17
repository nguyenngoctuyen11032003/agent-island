/** Tiện ích cho test lõi hồ sơ M4 (không phải test): dựng Signals/Settings và đồng hồ giả cho bộ máy trạng thái. */
import { DEFAULT_PROFILE_SETTINGS, type ForegroundFacts, type ProfileId, type ProfileSettings, type Signals } from "../../src/core/profile-types";
import { initialEngineState, step, type EngineState, type StepResult } from "../../src/core/profile-engine";

export const T0 = Date.UTC(2026, 5, 1, 9, 0, 0); // Thứ Hai 01/06/2026 09:00 UTC

export function fg(exe: string, over: Partial<ForegroundFacts> = {}): ForegroundFacts {
  return { exe, path: "", cls: "", covers: false, zoomed: false, onIslandMonitor: true, ignored: false, ...over };
}

export function sig(over: Partial<Signals> = {}): Signals {
  return {
    now: T0, minuteOfDay: 9 * 60, weekday: 1, calendarMeeting: "none", callApps: [], foreground: fg("code"), qns: 5, media: null,
    focusSession: false, screenShare: "no", captureApps: [], idleSec: 0, locked: false, battery: { percent: 80, charging: false }, manualPrivacy: false,
    ...over,
  };
}

export function settings(over: Partial<ProfileSettings> = {}): ProfileSettings {
  return { ...structuredClone(DEFAULT_PROFILE_SETTINGS), gameApps: ["eldenring", "valorant-win64-shipping"], ...over };
}

/** Đệ quy đóng băng để bắt mọi đột biến đầu vào (strict mode của ES module ném TypeError khi ghi). */
export function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

/** Đồng hồ giả: giữ EngineState và gọi step với thời gian tăng dần. */
export class Sim {
  eng: EngineState;
  last: StepResult;
  constructor(public st: ProfileSettings = settings(), public libs: string[] = [], start = T0) {
    this.eng = initialEngineState(start);
    this.last = step(this.eng, sig({ now: start }), st, libs);
    this.eng = this.last.next;
  }
  /** Chạy một bước tại `now` = T0 + ms với tín hiệu đã cho. */
  at(ms: number, over: Partial<Signals> = {}): StepResult {
    this.last = step(this.eng, sig({ ...over, now: T0 + ms }), this.st, this.libs);
    this.eng = this.last.next;
    return this.last;
  }
  get primary(): ProfileId { return this.last.state.primary; }
}
