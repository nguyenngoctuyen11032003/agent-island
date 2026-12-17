// Client IPC "profile" (M4-ui). Dùng cầu window.island.profile trực tiếp (thay vì api("profile") của ipc-ns.ts) vì "profile" chưa có trong
// IslandNsName (global.d.ts, file chung); khi người tích hợp thêm, đổi sang api("profile") không đổi chỗ gọi (cùng chữ ký).
// Thiếu cầu (preload chưa có ns "profile") → mọi lời gọi reject, giao diện hiện trạng thái lỗi thay vì vỡ.
import type { AftercareCard, Profile, ProfileId, ProfileSettings, ProfileSnapshot } from "../../core/profile-types";

export type SaveResult = { ok: true; id: ProfileId } | { ok: false; error: string };

/** Chữ ký khớp PROFILE_CHANNELS trong src/core/profile-types.ts. */
export interface ProfileApi {
  state(): Promise<ProfileSnapshot>;
  list(): Promise<Profile[]>;
  setOverride(id: ProfileId, minutes: number): Promise<boolean>;
  clearOverride(): Promise<boolean>;
  excludeApp(id: ProfileId, exe: string): Promise<boolean>;
  wrong(): Promise<boolean>;
  save(p: Profile): Promise<SaveResult>;
  duplicate(id: ProfileId): Promise<SaveResult>;
  remove(id: ProfileId): Promise<boolean>;
  reset(id: ProfileId): Promise<boolean>;
  setPriority(order: ProfileId[]): Promise<boolean>;
  aftercare(): Promise<AftercareCard[]>;
  dismissAftercare(id: string): Promise<boolean>;
  settings(): Promise<ProfileSettings>;
  setSettings(patch: Partial<ProfileSettings>): Promise<ProfileSettings>;
  cycle(): Promise<ProfileSnapshot>;
}

function bridge(): IslandNsBridge | undefined {
  return (globalThis as unknown as { window?: { island?: { profile?: IslandNsBridge } } }).window?.island?.profile;
}

export const profile: ProfileApi = new Proxy({} as ProfileApi, {
  get: (_t, name) => (typeof name === "string" && name !== "then"
    ? (...args: unknown[]) => { const b = bridge(); return b ? b.invoke(name, ...args) : Promise.reject(new Error("profile bridge missing")); }
    : undefined),
});

/** Đăng ký nhận "profile:changed" (ProfileSnapshot). Thiếu cầu → hàm hủy rỗng. */
export function onProfileChanged(cb: (s: ProfileSnapshot) => void): () => void {
  const b = bridge();
  return b ? b.on("changed", cb) : () => {};
}
