import type { AftercareCard, Profile, ProfileSettings, ProfileSnapshot, ProfileState } from "../../src/core/profile-types";
import { DEFAULT_PROFILE_SETTINGS } from "../../src/core/profile-types";

export const MIN = 60_000;
export const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();

export const POLICY = { display: "full", urgent: "show", normal: "show", aftercare: "none", permission: "auto-expand", hidePrivate: false, sound: "normal" } as const;

export const prof = (p: Partial<Profile> & { id: Profile["id"] }): Profile => ({
  name: String(p.id), icon: "agent", kind: "primary", builtin: !String(p.id).startsWith("custom:"), enabled: true, rule: { apps: [] }, policy: { ...POLICY }, enterMs: 0, exitMs: 0, ...p,
});

export const PROFILES: Profile[] = [
  prof({ id: "presenting", name: "Trình chiếu", icon: "play" }),
  prof({ id: "meeting", name: "Họp", icon: "mic" }),
  prof({ id: "game", name: "Chơi game", icon: "play" }),
  prof({ id: "movie", name: "Xem phim", icon: "play", policy: { ...POLICY, display: "edge-reveal", normal: "inbox-silent", aftercare: "after-movie" } }),
  prof({ id: "focus", name: "Tập trung", icon: "focus" }),
  prof({ id: "sleep", name: "Ngủ", icon: "moon", rule: { apps: [], schedule: { startMin: 23 * 60, endMin: 7 * 60, days: [0, 1, 2, 3, 4, 5, 6] } } }),
  prof({ id: "away", name: "Vắng mặt", icon: "timer", rule: { apps: [], idleMinutes: 10 } }),
  prof({ id: "normal", name: "Bình thường", icon: "agent" }),
  prof({ id: "low-battery", name: "Pin yếu", icon: "battery", kind: "overlay", rule: { apps: [], batteryBelow: 15 } }),
  prof({ id: "private-share", name: "Chia sẻ riêng tư", icon: "shield", kind: "overlay" }),
];

export const state = (p: Partial<ProfileState> = {}): ProfileState => ({ primary: "meeting", overlays: [], since: NOW - 20 * MIN, reasons: [{ kind: "calendar" }, { kind: "call-app", detail: "teams" }], ...p });

export const snap = (p: Partial<ProfileSnapshot> & { state?: ProfileState } = {}): ProfileSnapshot => {
  const st = p.state ?? state();
  const primary = PROFILES.find((x) => x.id === st.primary)!;
  return {
    policy: { ...POLICY }, primary: { id: primary.id, name: primary.name, icon: primary.icon },
    overlays: st.overlays.map((id) => { const o = PROFILES.find((x) => x.id === id)!; return { id: o.id, name: o.name, icon: o.icon }; }),
    because: "", aftercare: [], hiddenCount: 0, ...p, state: st,
  };
};

export const card = (p: Partial<AftercareCard> = {}): AftercareCard => ({ id: "c1", profile: "movie", kind: "after-movie", from: NOW - 72 * MIN, to: NOW, total: 7, important: 2, dismissed: false, ...p });

export const settings = (p: Partial<ProfileSettings> = {}): ProfileSettings => ({ ...DEFAULT_PROFILE_SETTINGS, priority: [...DEFAULT_PROFILE_SETTINGS.priority], ...p });
