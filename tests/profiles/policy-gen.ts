/** Bộ sinh ngẫu nhiên có seed cho test thuộc tính của trọng tài (không thêm thư viện). */
import type { Activity, Priority } from "../../src/core/activity";
import type {
  ActivityClass, ArbiterOverrides, ArbiterRule, DisplayPolicy, NormalPolicy, ProfilePolicy, ProfileView, UrgentPolicy,
} from "../../src/core/profile-types";

/** mulberry32. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
  const chance = (p: number) => next() < p;
  const shuffle = <T>(xs: readonly T[]): T[] => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1); [a[i], a[j]] = [a[j] as T, a[i] as T]; }
    return a;
  };
  return { next, int, pick, chance, shuffle };
}
export type Rng = ReturnType<typeof rng>;

export const NOW = 1_000_000;
const MODULES = ["agents", "codex", "calls", "inbox", "notifications", "calendar", "system", "media", "pomodoro", "schedule", "alarm", "controls", "timer", "lyrics"];
const CLASSES: ActivityClass[] = ["vip-call", "vip-message", "alarm", "system-critical", "agent-permission", "meeting-soon", "normal"];
const APPS = ["teams", "vlc", "chrome", "slack"];
const PEOPLE = ["an", "binh", "chi"];
export const DISPLAYS: DisplayPolicy[] = ["full", "meeting-tools", "timer-only", "hidden", "edge-reveal", "hud-optional"];
export const URGENTS: UrgentPolicy[] = ["show", "name-only", "brief", "flag-only", "chip", "sound-chip", "alarm-only", "per-settings"];
export const NORMALS: NormalPolicy[] = ["show", "inbox-silent", "inbox"];

export function genActivity(r: Rng, i: number): Activity {
  const priority = r.int(5) as Priority;
  const cls = r.chance(0.4) ? r.pick(CLASSES) : undefined;
  // việc không được bỏ rơi luôn có mức >= 1 (mức 0 là số liệu nền, chỉ hiện khi bung thủ công)
  const p: Priority = cls === "system-critical" || cls === "agent-permission" ? (Math.max(1, priority) as Priority) : priority;
  const persistent = r.chance(0.5) || p >= 3;
  return {
    moduleId: r.pick(MODULES), key: `k${i}`, priority: p, persistent, createdAt: NOW - r.int(20_000),
    ...(persistent ? {} : { expiresAt: NOW + r.int(40_000) - 10_000 }),
    summary: { icon: "x", text: `t${i}` },
    ...(cls ? { class: cls } : {}),
    ...(r.chance(0.2) ? { breakThrough: true } : {}),
    ...(r.chance(0.4) ? { app: r.pick(APPS) } : {}),
    ...(r.chance(0.4) ? { person: r.pick(PEOPLE) } : {}),
    ...(r.chance(0.1) ? { data: { percent: r.int(10) } } : {}),
  };
}
export const genActivities = (r: Rng, max = 9): Activity[] => Array.from({ length: r.int(max + 1) }, (_, i) => genActivity(r, i));

export function genPolicy(r: Rng): ProfilePolicy {
  return {
    display: r.pick(DISPLAYS), urgent: r.pick(URGENTS), normal: r.pick(NORMALS), aftercare: "none",
    permission: r.pick(["auto-expand", "chip"] as const), hidePrivate: r.chance(0.5), sound: r.pick(["normal", "minimal", "off"] as const),
  };
}
export const viewFromPolicy = (policy: ProfilePolicy): ProfileView => ({ primary: "custom:test0001", overlays: [], policy, overridden: false });
export const genView = (r: Rng): ProfileView => viewFromPolicy(genPolicy(r));

export function genRules(r: Rng): ArbiterRule[] {
  return Array.from({ length: r.int(3) }, () => {
    const kind = r.pick(["person", "app", "source"] as const);
    return { kind, value: kind === "person" ? r.pick(PEOPLE) : kind === "app" ? r.pick(APPS) : r.pick(MODULES) };
  });
}
export const genOverrides = (r: Rng): ArbiterOverrides => ({ allow: genRules(r), deny: genRules(r) });

/** Đóng băng sâu để mọi lần ghi vào đầu vào ném lỗi (module ESM chạy strict mode). */
export function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x as Record<string, unknown>)) deepFreeze(v);
  }
  return x;
}
