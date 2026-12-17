/**
 * M4 (hồ sơ ngữ cảnh, Prompt mục 8.2 và 8.5): bộ máy trạng thái THUẦN chọn hồ sơ chính và lớp phủ.
 * Dạng hàm `step(prev, signals, settings, libraries)`: trạng thái `EngineState` là JSON thuần (lưu/khôi phục được), không đồng hồ ẩn
 * (thời gian lấy từ `signals.now`), không Electron/I/O, không đổi đầu vào, cùng đầu vào cùng đầu ra.
 *
 * Luồng: mỗi lần tín hiệu đổi (hoặc đến `wakeAt`) người tích hợp gọi `step` và giữ `next` cho lần sau; `state` là `ProfileState` của hợp đồng.
 * Chống chập chờn: vào hồ sơ chỉ sau khi khớp liên tục ≥ enterMs; rời chỉ sau khi hết khớp liên tục ≥ exitMs; hồ sơ ưu tiên cao hơn đã ổn định
 * thì chiếm chỗ ngay. Ghi đè thủ công chỉ che đầu ra; bộ máy tự động vẫn chạy ngầm nên hết hạn là về đúng trạng thái tự động.
 */
import {
  BUILTIN_OVERLAYS, BUILTIN_PRIMARY, DEFAULT_PROFILE_SETTINGS,
  type BuiltinOverlayId, type Evidence, type EvidenceKind, type Profile, type ProfileCorrection, type ProfileId, type ProfileOverride,
  type ProfilePolicy, type ProfileSettings, type ProfileState, type ProfileView, type Signals,
} from "./profile-types";
import { builtinProfiles, enabledProfiles, evidenceFor, mergeProfiles, normApp, orderedPrimaries } from "./profile-detect";

const MIN_MS = 60_000;
/** Giới hạn "Đặt hồ sơ trong N phút" (kênh profile:setOverride: 1..720). */
export const OVERRIDE_MIN_MINUTES = 1;
export const OVERRIDE_MAX_MINUTES = 720;

export interface EngineState {
  v: 1;
  /** Hồ sơ chính do bộ máy tự động chọn (chạy ngầm kể cả khi có ghi đè). */
  auto: { id: ProfileId; since: number; reasons: Evidence[]; /** Từ khi hồ sơ này hết khớp (đang chờ rời). */ lostSince?: number };
  /** Hồ sơ → thời điểm bắt đầu khớp liên tục (chỉ hồ sơ đang khớp; "normal" không cần). */
  matchSince: Record<string, number>;
  /** Lớp phủ đang bật (theo thứ tự BUILTIN_OVERLAYS). */
  overlays: BuiltinOverlayId[];
  overlayMatchSince: Record<string, number>;
  overlayLostSince: Record<string, number>;
  overlayReasons: Record<string, Evidence[]>;
  override?: ProfileOverride;
  /** Hồ sơ chính đang hiển thị (sau ghi đè) và từ khi nào. */
  visible: { id: ProfileId; since: number };
  /** Hồ sơ chính vừa kết thúc (không phải "normal"); giữ tới khi có cái mới hơn, người tích hợp khử trùng theo `to`. */
  ended?: { id: ProfileId; from: number; to: number };
}

export interface StepResult {
  state: ProfileState;
  next: EngineState;
  /** Thời điểm sớm nhất (epoch ms, > now) cần gọi lại `step` dù tín hiệu không đổi: hết trễ vào/ra, hết ghi đè, hết trễ lớp phủ. Thiếu = không cần. */
  wakeAt?: number;
}

export function initialEngineState(now: number): EngineState {
  return {
    v: 1, auto: { id: "normal", since: now, reasons: [{ kind: "default" }] }, matchSince: {}, overlays: [],
    overlayMatchSince: {}, overlayLostSince: {}, overlayReasons: {}, visible: { id: "normal", since: now },
  };
}

const copyEv = (e: Evidence[]): Evidence[] => e.map((x) => ({ ...x }));
const minDef = (a: number | undefined, b: number): number => (a === undefined || b < a ? b : a);

// ---------------------------------------------------------------- Bước chính

export function step(prev: EngineState, signals: Signals, settings: ProfileSettings, libraries: string[] = []): StepResult {
  const now = signals.now;
  const active = settings.enabled !== false;
  const profiles: Profile[] = active ? enabledProfiles(settings) : builtinProfiles(settings).filter((p) => p.id === "normal");
  const primaries = orderedPrimaries(settings, profiles);
  const idx = new Map(primaries.map((p, i) => [p.id as string, i]));
  const byId = new Map(primaries.map((p) => [p.id as string, p]));
  const normalIdx = idx.get("normal") ?? primaries.length - 1;
  const normalP = primaries[normalIdx] as Profile; // orderedPrimaries luôn có "normal"

  // 1) Bằng chứng và thời điểm bắt đầu khớp liên tục.
  const evs = new Map<string, Evidence[]>();
  const matchSince: Record<string, number> = {};
  for (const p of primaries) {
    if (p.id === "normal") { evs.set(p.id, [{ kind: "default" }]); continue; }
    const e = evidenceFor(p, signals, settings, libraries);
    evs.set(p.id, e);
    if (e.length > 0) matchSince[p.id] = prev.matchSince?.[p.id] ?? now;
  }
  const stable = (p: Profile): boolean => p.id === "normal" || ((matchSince[p.id] ?? Infinity) <= now - p.enterMs);
  const best = primaries.find(stable) ?? normalP;
  const bestIdx = idx.get(best.id) ?? normalIdx;

  // 2) Hồ sơ hiện tại: còn khớp, hoặc đang trong thời gian chờ rời.
  const curP = byId.get(prev.auto.id);
  const curMatching = !!curP && (curP.id === "normal" || (evs.get(curP.id)?.length ?? 0) > 0);
  const lostSince = curMatching ? undefined : (prev.auto.lostSince ?? now);
  const held = !!curP && (curMatching || now - (lostSince as number) < curP.exitMs);
  const curIdx = curP ? (idx.get(curP.id) as number) : -1;

  let auto: EngineState["auto"];
  if (curP && held && curIdx <= bestIdx) {
    auto = curMatching
      ? { id: curP.id, since: prev.auto.since, reasons: copyEv(evs.get(curP.id) as Evidence[]) }
      : { id: curP.id, since: prev.auto.since, reasons: copyEv(prev.auto.reasons), lostSince };
  } else {
    auto = { id: best.id, since: now, reasons: copyEv(evs.get(best.id) as Evidence[]) };
  }

  // 3) Đang chờ gì (pending) và khi nào cần tính lại.
  const finalIdx = idx.get(auto.id) as number;
  const inExitWait = auto.lostSince !== undefined;
  let autoPending: ProfileState["pending"];
  let autoWake: number | undefined;
  let overlayWake: number | undefined;
  const wake = (t: number): void => { if (t > now) autoWake = minDef(autoWake, t); };
  const wakeOv = (t: number): void => { if (t > now) overlayWake = minDef(overlayWake, t); };
  if (inExitWait) {
    const cp = byId.get(auto.id) as Profile;
    const at = (auto.lostSince as number) + cp.exitMs;
    const to = primaries.find((p) => p.id !== auto.id && stable(p)) ?? normalP;
    autoPending = { to: to.id, at, mode: "exit" };
    wake(at);
  }
  for (const p of primaries) {
    if (p.id === "normal" || stable(p) || matchSince[p.id] === undefined) continue;
    const pi = idx.get(p.id) as number;
    if (pi >= finalIdx && !inExitWait) continue; // hạng thấp hơn hồ sơ đang giữ: không ảnh hưởng
    const at = (matchSince[p.id] as number) + p.enterMs;
    if (!inExitWait && !autoPending) autoPending = { to: p.id, at, mode: "enter" }; // primaries đã theo thứ tự ưu tiên nên cái đầu là cái quan trọng nhất
    wake(at);
  }

  // 4) Lớp phủ: độc lập với hồ sơ chính (và với ghi đè), có trễ riêng nếu hồ sơ khai báo (mặc định chỉ "Riêng tư khi chia sẻ" rời sau 10 s).
  const overlays: BuiltinOverlayId[] = [];
  const overlayMatchSince: Record<string, number> = {};
  const overlayLostSince: Record<string, number> = {};
  const overlayReasons: Record<string, Evidence[]> = {};
  if (active) {
    for (const oid of BUILTIN_OVERLAYS) {
      const o = profiles.find((p) => p.id === oid && p.kind === "overlay");
      if (!o) continue;
      const e = evidenceFor(o, signals, settings, libraries);
      const matching = e.length > 0;
      const wasOn = (prev.overlays ?? []).includes(oid);
      if (matching) overlayMatchSince[oid] = prev.overlayMatchSince?.[oid] ?? now;
      let on: boolean;
      if (wasOn) {
        if (matching) on = true;
        else {
          const ls = prev.overlayLostSince?.[oid] ?? now;
          on = now - ls < o.exitMs;
          if (on) { overlayLostSince[oid] = ls; wakeOv(ls + o.exitMs); }
        }
      } else {
        on = matching && now - (overlayMatchSince[oid] as number) >= o.enterMs;
        if (matching && !on) wakeOv((overlayMatchSince[oid] as number) + o.enterMs);
      }
      if (on) {
        overlays.push(oid);
        overlayReasons[oid] = matching ? e : copyEv(prev.overlayReasons?.[oid] ?? []);
      }
    }
  }

  // 5) Ghi đè thủ công: thắng mọi thứ cho tới `until`.
  const override = prev.override && now < prev.override.until ? { ...prev.override } : undefined;
  const overrideUsable = !!override && active && byId.has(override.profile);
  const visibleId: ProfileId = overrideUsable ? (override as ProfileOverride).profile : auto.id;
  const reasons: Evidence[] = overrideUsable ? [{ kind: "override", detail: visibleId.slice(0, 60) }] : copyEv(auto.reasons);
  const pending = overrideUsable ? undefined : autoPending;
  // Đang bị ghi đè: bộ máy tự động chạy ngầm, chỉ cần đánh thức khi hết ghi đè (cộng trễ lớp phủ); không thì dùng hạn của bộ máy tự động.
  let wakeAt = overlayWake;
  if (overrideUsable) wakeAt = minDef(wakeAt, (override as ProfileOverride).until);
  else if (autoWake !== undefined) wakeAt = minDef(wakeAt, autoWake);

  // 6) Chuyển hồ sơ hiển thị: ghi `ended` khi rời hồ sơ chính không phải "normal".
  let visible = prev.visible ?? { id: "normal" as ProfileId, since: now };
  let ended = prev.ended ? { ...prev.ended } : undefined;
  if (visible.id !== visibleId) {
    if (visible.id !== "normal") ended = { id: visible.id, from: visible.since, to: now };
    visible = { id: visibleId, since: now };
  } else visible = { ...visible };

  const next: EngineState = {
    v: 1, auto, matchSince, overlays, overlayMatchSince, overlayLostSince, overlayReasons, visible,
    ...(override ? { override } : {}), ...(ended ? { ended } : {}),
  };
  const state: ProfileState = {
    primary: visibleId, overlays: [...overlays], since: visible.since, reasons,
    ...(pending ? { pending: { ...pending } } : {}), ...(overrideUsable && override ? { override: { ...override } } : {}), ...(ended ? { ended: { ...ended } } : {}),
  };
  return { state, next, ...(wakeAt !== undefined ? { wakeAt } : {}) };
}

// ---------------------------------------------------------------- Ghi đè thủ công (thuần)

/** "Đặt hồ sơ trong N phút" (kẹp 1..720). Chỉ hồ sơ chính mới có tác dụng; id lớp phủ/không rõ sẽ bị `step` bỏ qua. */
export function setOverride(prev: EngineState, profile: ProfileId, minutes: number, now: number): EngineState {
  const m = Number.isFinite(minutes) ? Math.min(OVERRIDE_MAX_MINUTES, Math.max(OVERRIDE_MIN_MINUTES, Math.round(minutes))) : 60;
  return { ...prev, override: { profile, until: now + m * MIN_MS, setAt: now } };
}
/** Nạp lại ghi đè đã lưu (qua khởi động lại): chỉ nhận nếu đúng kiểu, hồ sơ chính còn tồn tại và còn hạn (tối đa OVERRIDE_MAX_MINUTES). */
export function restoreOverride(raw: unknown, profiles: Profile[], now: number): ProfileOverride | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.profile !== "string" || typeof r.until !== "number" || !Number.isFinite(r.until)) return undefined;
  if (r.until <= now || r.until > now + OVERRIDE_MAX_MINUTES * MIN_MS) return undefined;
  if (!profiles.some((p) => p.id === r.profile && p.kind === "primary")) return undefined;
  const setAt = typeof r.setAt === "number" && Number.isFinite(r.setAt) ? r.setAt : now;
  return { profile: r.profile as ProfileId, until: r.until, setAt };
}
export function clearOverride(prev: EngineState): EngineState {
  const { override: _drop, ...rest } = prev;
  void _drop;
  return { ...rest };
}
/**
 * Phím tắt: tự động → hồ sơ chính đầu danh sách → ... → hồ sơ chính cuối → tự động. Danh sách theo thứ tự cố định
 * (BUILTIN_PRIMARY đang bật, rồi hồ sơ riêng theo id), mỗi lần đặt `minutes` phút (mặc định 60).
 */
export function cycleOverride(prev: EngineState, settings: ProfileSettings, now: number, minutes = 60): EngineState {
  const enabled = mergeProfiles(settings).filter((p) => p.enabled && p.kind === "primary");
  const seq: ProfileId[] = [
    ...BUILTIN_PRIMARY.filter((id) => enabled.some((p) => p.id === id)),
    ...enabled.filter((p) => !p.builtin).map((p) => p.id).sort(),
  ];
  const cur = prev.override && now < prev.override.until ? seq.indexOf(prev.override.profile) : -1;
  const hasOverride = !!prev.override && now < prev.override.until;
  const nextIdx = hasOverride ? cur + 1 : 0; // ghi đè lạ (không có trong danh sách) coi như vị trí -1 → về đầu
  if (seq.length === 0 || nextIdx >= seq.length) return clearOverride(prev);
  return setOverride(prev, seq[nextIdx] as ProfileId, minutes, now);
}

// ---------------------------------------------------------------- Giải thích và học

export interface BecauseLine {
  /** Khóa i18n: "profile.because.<kind>"; người tích hợp ghép với `profile` và `detail`. */
  key: string;
  kind: EvidenceKind;
  detail?: string;
  profile: ProfileId;
}
/** Cho dòng "Bật vì: đang họp Teams (lịch và mic)": chỉ trả cấu trúc, không có chuỗi cứng. */
export function explainBecause(state: ProfileState): BecauseLine[] {
  return state.reasons.map((r) => ({ key: `profile.because.${r.kind}`, kind: r.kind, ...(r.detail !== undefined ? { detail: r.detail } : {}), profile: state.primary }));
}
/** Giải thích lớp phủ đang bật (cho chip "Riêng tư khi chia sẻ: đang chia sẻ màn hình"). */
export function explainOverlays(next: EngineState): Array<{ overlay: BuiltinOverlayId; lines: BecauseLine[] }> {
  return next.overlays.map((o) => ({
    overlay: o,
    lines: (next.overlayReasons[o] ?? []).map((r) => ({ key: `profile.because.${r.kind}`, kind: r.kind, ...(r.detail !== undefined ? { detail: r.detail } : {}), profile: o })),
  }));
}

/**
 * Nút "Sai rồi": trả danh sách `corrections` mới (không đổi bản cũ) với mục (hồ sơ hiện tại, exe tiền cảnh, bằng chứng chính, instead="normal")
 * được thêm hoặc tăng `count`. Không học khi hồ sơ là "normal", đang bị ghi đè thủ công, hoặc không có bằng chứng chính.
 * "Không áp hồ sơ này cho ứng dụng này nữa" là `excludeApp` (riêng).
 */
export function learnWrong(settings: ProfileSettings, state: ProfileState, fgExe: string, now: number): ProfileCorrection[] {
  const list = (settings.corrections ?? []).map((c) => ({ ...c }));
  const primary = state.reasons[0]?.kind;
  if (state.primary === "normal" || !primary || primary === "default" || primary === "override" || state.override) return list;
  const exe = normApp(fgExe);
  const found = list.find((c) => c.profile === state.primary && normApp(c.exe) === exe && c.evidence === primary && c.instead === "normal");
  if (found) { found.count += 1; found.at = now; } else list.push({ profile: state.primary, exe, instead: "normal", count: 1, evidence: primary, at: now });
  return list;
}

/** "Không áp hồ sơ này cho ứng dụng này nữa": trả `excludedApps` mới (không đổi bản cũ, không trùng, đã chuẩn hóa tên). */
export function excludeApp(settings: ProfileSettings, profile: ProfileId, exe: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(settings.excludedApps ?? {})) out[k] = [...v];
  const e = normApp(exe);
  if (!e) return out;
  const cur = out[profile] ?? [];
  if (!cur.map(normApp).includes(e)) cur.push(e);
  out[profile] = cur;
  return out;
}

// ---------------------------------------------------------------- Chính sách hợp

const SOUND_RANK: Record<ProfilePolicy["sound"], number> = { off: 0, minimal: 1, normal: 2 };

/**
 * Chính sách đang áp: của hồ sơ chính, lớp phủ chỉ siết thêm (hidePrivate OR, sound lấy mức nhỏ hơn, permission "chip" nếu bất kỳ bên nào là chip).
 * `profiles` là danh sách từ `mergeProfiles` (không có thì rơi về "normal" dựng sẵn).
 */
export function resolvePolicy(state: ProfileState, profiles: Profile[]): ProfilePolicy {
  const get = (id: ProfileId): Profile | undefined => profiles.find((p) => p.id === id);
  const base = (get(state.primary) ?? get("normal") ?? builtinProfiles(DEFAULT_PROFILE_SETTINGS).find((p) => p.id === "normal")) as Profile;
  const out: ProfilePolicy = { ...base.policy };
  for (const oid of state.overlays) {
    const o = get(oid);
    if (!o) continue;
    out.hidePrivate = out.hidePrivate || o.policy.hidePrivate;
    if (SOUND_RANK[o.policy.sound] < SOUND_RANK[out.sound]) out.sound = o.policy.sound;
    if (o.policy.permission === "chip") out.permission = "chip";
  }
  return out;
}

/** Phần hồ sơ mà arbitrate() cần. */
export function profileView(state: ProfileState, profiles: Profile[]): ProfileView {
  return { primary: state.primary, overlays: [...state.overlays], policy: resolvePolicy(state, profiles), overridden: !!state.override };
}
