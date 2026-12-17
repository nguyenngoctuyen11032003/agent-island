import { PROFILE_CHANNELS, type Profile, type ProfileId, type ProfileSettings } from "../../core/profile-types";
import { mergeProfiles } from "../../core/profile-detect";
import { applySettings } from "../app/settings-apply";
import { bindProfile, profileApi } from "../modules/profile";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import profilesFragment from "../settings-fragments/profiles";
import type { FeatureContext } from "../ipc-registry";

/**
 * IPC "profile:*" (M4). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi module ở modules/profile.ts; mọi thay đổi cài đặt đi qua
 * fragment `profiles` (validate lại toàn bộ). Module tắt/chưa chạy → trả giá trị rỗng, không ném.
 */
const CUSTOM = /^custom:[0-9a-f]{8}$/;
const BUILTIN = new Set<string>(["normal", "meeting", "focus", "presenting", "movie", "game", "sleep", "away", "low-battery", "private-share"]);
const isId = (v: unknown): v is ProfileId => typeof v === "string" && (BUILTIN.has(v) || CUSTOM.test(v));
const isExe = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._&-]{0,63}$/.test(v);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const newId = (taken: Set<string>): ProfileId => {
  for (;;) { const id = `custom:${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}`; if (!taken.has(id)) return id as ProfileId; }
};

export const CHANNELS = PROFILE_CHANNELS;

export function register(ctx: FeatureContext): void {
  const settings = (): ProfileSettings => fragmentOf(ctx.settings(), profilesFragment);
  const patch = (p: Partial<ProfileSettings>): ProfileSettings => {
    const cur = ctx.settings();
    const features = mergeFeatures(cur.features, { profiles: p });
    void applySettings({ ...cur, features });
    return fragmentOf({ features }, profilesFragment);
  };
  bindProfile({ broadcast: (ch, d) => ctx.broadcast(ch, d), patchSettings: patch });
  ctx.onSettings(() => profileApi.recompute());

  ctx.handle("profile:state", () => profileApi.state() ?? null);
  ctx.handle("profile:list", (): Profile[] => mergeProfiles(settings()));
  ctx.handle("profile:setOverride", (_e, id: unknown, minutes: unknown) => isId(id) && typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 1 && minutes <= 720 && profileApi.setOverride(id, Math.round(minutes)));
  ctx.handle("profile:clearOverride", () => profileApi.clearOverride());
  ctx.handle("profile:excludeApp", (_e, id: unknown, exe: unknown) => isId(id) && isExe(exe) && profileApi.excludeApp(id, exe));
  ctx.handle("profile:wrong", () => profileApi.wrong());
  ctx.handle("profile:save", (_e, p: unknown) => {
    const r = rec(p);
    const s = settings();
    const id = typeof r.id === "string" ? r.id : "";
    if (BUILTIN.has(id)) {
      // Sửa hồ sơ dựng sẵn: chỉ lưu phần vá.
      const { name, enabled, enterMs, exitMs, rule, policy } = r;
      const next = patch({ builtinPatch: { ...s.builtinPatch, [id]: { ...(name !== undefined ? { name } : {}), ...(enabled !== undefined ? { enabled } : {}), ...(enterMs !== undefined ? { enterMs } : {}), ...(exitMs !== undefined ? { exitMs } : {}), ...(rule !== undefined ? { rule } : {}), ...(policy !== undefined ? { policy } : {}) } } as ProfileSettings["builtinPatch"] });
      return next.builtinPatch[id as ProfileId] ? { ok: true, id } : { ok: false, error: "invalid" };
    }
    if (!CUSTOM.test(id) && id !== "") return { ok: false, error: "invalid" };
    if (s.custom.length >= 20 && !s.custom.some((c) => c.id === id)) return { ok: false, error: "limit" };
    const taken = new Set(s.custom.map((c) => c.id as string));
    const nid = id || newId(taken);
    const incoming = { ...r, id: nid, kind: "primary", builtin: false };
    const others = s.custom.filter((c) => c.id !== nid);
    const next = patch({ custom: [...others, incoming as unknown as Profile] });
    return next.custom.some((c) => c.id === nid) ? { ok: true, id: nid } : { ok: false, error: "invalid" };
  });
  ctx.handle("profile:duplicate", (_e, id: unknown) => {
    if (!isId(id)) return { ok: false, error: "invalid" };
    const s = settings();
    if (s.custom.length >= 20) return { ok: false, error: "limit" };
    const src = mergeProfiles(s).find((p) => p.id === id && p.kind === "primary");
    if (!src) return { ok: false, error: "invalid" };
    const nid = newId(new Set(s.custom.map((c) => c.id as string)));
    const copy: Profile = { ...structuredClone(src), id: nid, builtin: false, name: `${src.name} (2)`.slice(0, 40), enabled: true };
    const next = patch({ custom: [...s.custom, copy] });
    return next.custom.some((c) => c.id === nid) ? { ok: true, id: nid } : { ok: false, error: "invalid" };
  });
  ctx.handle("profile:remove", (_e, id: unknown) => {
    if (typeof id !== "string" || !CUSTOM.test(id)) return false;
    const s = settings();
    if (!s.custom.some((c) => c.id === id)) return false;
    patch({ custom: s.custom.filter((c) => c.id !== id), priority: s.priority.filter((p) => p !== id) });
    return true;
  });
  ctx.handle("profile:reset", (_e, id: unknown) => {
    if (!isId(id) || !BUILTIN.has(id)) return false;
    const s = settings();
    const { [id]: _drop, ...rest } = s.builtinPatch;
    patch({ builtinPatch: rest });
    return true;
  });
  ctx.handle("profile:setPriority", (_e, list: unknown) => {
    if (!Array.isArray(list) || list.length > 40 || !list.every(isId)) return false;
    patch({ priority: list as ProfileId[] });
    return true;
  });
  ctx.handle("profile:aftercare", () => profileApi.aftercare());
  ctx.handle("profile:dismissAftercare", (_e, id: unknown) => typeof id === "string" && id.length <= 80 && profileApi.dismissAftercare(id));
  ctx.handle("profile:settings", () => settings());
  ctx.handle("profile:setSettings", (_e, p: unknown) => patch(rec(p) as Partial<ProfileSettings>));
  ctx.handle("profile:foreground", () => profileApi.foregroundExe());
  ctx.handle("profile:cycle", () => profileApi.cycle() ?? null);
}
