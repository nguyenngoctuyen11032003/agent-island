import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PROFILE_SETTINGS, type Profile, type ProfileSettings } from "../../../core/profile-types";
import { profile } from "../client";
import type { LoadStatus } from "../useProfile";

/** Hợp cài đặt nhận từ main với mặc định (trường thiếu/sai kiểu không làm vỡ trang). */
export function mergeSettings(s: Partial<ProfileSettings> | null | undefined): ProfileSettings {
  const d = DEFAULT_PROFILE_SETTINGS;
  const x = s ?? {};
  const arr = <T,>(v: unknown, fb: T[]): T[] => (Array.isArray(v) ? (v as T[]) : fb);
  return {
    enabled: typeof x.enabled === "boolean" ? x.enabled : d.enabled,
    priority: arr(x.priority, [...d.priority]),
    custom: arr(x.custom, []),
    builtinPatch: x.builtinPatch && typeof x.builtinPatch === "object" ? x.builtinPatch : {},
    gameApps: arr(x.gameApps, []), playerApps: arr(x.playerApps, [...d.playerApps]), meetingApps: arr(x.meetingApps, [...d.meetingApps]),
    scanLibraries: typeof x.scanLibraries === "boolean" ? x.scanLibraries : d.scanLibraries,
    excludedApps: x.excludedApps && typeof x.excludedApps === "object" ? x.excludedApps : {},
    corrections: arr(x.corrections, []),
    hotkey: typeof x.hotkey === "string" ? x.hotkey : "",
    aftercare: typeof x.aftercare === "boolean" ? x.aftercare : d.aftercare,
  };
}

export interface PrefsData {
  status: LoadStatus;
  settings: ProfileSettings;
  profiles: Profile[];
  reload(): void;
  /** Dùng ngay cài đặt main trả về sau setSettings (khỏi tải lại). */
  accept(s: ProfileSettings): void;
}

// Lần tải gần nhất: mở lại trang là có nội dung ngay, không chớp khung chờ.
let cache: { settings: ProfileSettings; profiles: Profile[] } | null = null;

/** Tải profile:settings + profile:list cho trang Cài đặt. Lỗi → status "error" (có nút Thử lại); làm mới nền lỗi thì giữ dữ liệu cũ. */
export function usePrefs(): PrefsData {
  const [status, setStatus] = useState<LoadStatus>(cache ? "ready" : "loading");
  const [settings, setSettings] = useState<ProfileSettings>(() => cache?.settings ?? mergeSettings(null));
  const [profiles, setProfiles] = useState<Profile[]>(cache?.profiles ?? []);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.all([profile.settings(), profile.list()]).then(([s, l]) => {
      if (!live) return;
      cache = { settings: mergeSettings(s), profiles: Array.isArray(l) ? l : [] };
      setSettings(cache.settings); setProfiles(cache.profiles); setStatus("ready");
    }, () => { if (live) setStatus((x) => (x === "ready" ? x : "error")); });
    return () => { live = false; };
  }, [tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const accept = useCallback((s: ProfileSettings) => setSettings(mergeSettings(s)), []);
  return { status, settings, profiles, reload, accept };
}
