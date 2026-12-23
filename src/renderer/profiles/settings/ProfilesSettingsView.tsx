import { useEffect, useState } from "react";
import { type Profile, type ProfileId, type ProfileSettings } from "../../../core/profile-types";
import { builtinPatchOf } from "../../../core/profile-detect";
import type { Lang } from "../../i18n";
import { HotkeyInput } from "../../HotkeyInput";
import { ConfirmButton, Group, Num, Row, Toggle } from "../../settings-ui";
import type { SaveResult } from "../client";
import { makeTp, type ProfKey, type Tp } from "../i18n";
import { ALL_DAYS, canMove, effectivePriority, hhmmToMin, minToHHMM, movePriority, orderProfiles, toggleDay, resetAllProfiles } from "../model";
import { AppList } from "./AppList";
import { Learned } from "./Learned";
import { NewProfile } from "./NewProfile";
import { ProfileRow } from "./ProfileRow";

export interface ProfilesPageActions {
  setSettings(patch: Partial<ProfileSettings>): Promise<ProfileSettings>;
  save(p: Profile): Promise<SaveResult>;
  duplicate(id: ProfileId): Promise<SaveResult>;
  remove(id: ProfileId): Promise<boolean>;
  reset(id: ProfileId): Promise<boolean>;
  setPriority(order: ProfileId[]): Promise<boolean>;
}

export interface ProfilesSettingsViewProps {
  lang: Lang;
  settings: ProfileSettings;
  profiles: readonly Profile[];
  actions: ProfilesPageActions;
  /** Sau mỗi thay đổi thành công: tải lại danh sách; nếu có `next` thì dùng luôn cài đặt main trả về. */
  onChanged(next?: ProfileSettings): void;
  setMsg(m: string): void;
  /** Mở sẵn khung sửa của hồ sơ này (test). */
  openId?: ProfileId;
  /** Phím tắt đã dùng ở nơi khác (phát hiện trùng khi ghi phím Hồ sơ). */
  otherHotkeys?: Array<{ label: string; v: string }>;
  /** Phím không đăng ký được (settings:get): ô ghi phím báo ngay thay vì im lặng. */
  hotkeyFailed?: string[];
}

/** Ô giờ: gõ tự do, chỉ lưu khi rời ô (giờ sai định dạng bị bỏ, quay về giá trị cũ). */
function TimeIn({ v, label, onCommit }: { v: number; label: string; onCommit(min: number): void }) {
  const [x, setX] = useState(minToHHMM(v));
  useEffect(() => { setX(minToHHMM(v)); }, [v]);
  return <input type="time" className="prf-in" aria-label={label} value={x} onChange={(e) => setX(e.target.value)} onBlur={() => { const m = hhmmToMin(x); if (m === null) setX(minToHHMM(v)); else if (m !== v) onCommit(m); }} />;
}

const DEFAULT_SLEEP = { startMin: 23 * 60, endMin: 7 * 60, days: [...ALL_DAYS] };

/** Nội dung trang Cài đặt › Hồ sơ (thuần: dữ liệu và hành động qua props). Trang nối sẵn: settings-tabs/profiles.tsx. */
export function ProfilesSettingsView({ lang, settings: s, profiles, actions, onChanged, setMsg, openId, otherHotkeys = [], hotkeyFailed }: ProfilesSettingsViewProps) {
  const t: Tp = makeTp(lang);
  const [live, setLive] = useState("");
  const primary = orderProfiles(profiles, s.priority);
  const order = effectivePriority(profiles, s.priority);
  const overlays = profiles.filter((p) => p.kind === "overlay");
  const byId = (id: ProfileId) => profiles.find((p) => p.id === id);
  const sleep = byId("sleep");
  const away = byId("away");
  const lowBat = byId("low-battery");
  const hasPatch = (id: ProfileId) => { const p = byId(id); return !!p && !!s.builtinPatch[id] && Object.keys(builtinPatchOf(p)).length > 0; };

  const fail = (m: string) => setMsg(m);
  const apply = async (patch: Partial<ProfileSettings>) => {
    try { onChanged(await actions.setSettings(patch)); } catch { fail(t("s_saveFail")); }
  };
  const done = () => onChanged();
  const saveProfile = async (p: Profile) => {
    try { const r = await actions.save(p); if (r.ok) onChanged(); else fail(t("err_save", { error: r.error })); } catch { fail(t("s_saveFail")); }
  };
  const move = async (id: ProfileId, dir: -1 | 1) => {
    const next = movePriority(order, id, dir);
    if (next === order) return;
    try { if (await actions.setPriority(next)) { onChanged(); setLive(t("s_moved")); } else fail(t("s_saveFail")); } catch { fail(t("s_saveFail")); }
  };
  const resetAll = async () => {
    try {
      const ok = await resetAllProfiles(actions, Object.keys(s.builtinPatch) as ProfileId[]);
      onChanged(); setMsg(t(ok ? "s_resetDone" : "s_saveFail"));
    } catch { fail(t("s_saveFail")); }
  };

  const sched = sleep?.rule.schedule ?? DEFAULT_SLEEP;
  const setSleep = (patch: Partial<typeof DEFAULT_SLEEP>) => sleep && void saveProfile({ ...sleep, rule: { ...sleep.rule, schedule: { ...sched, ...patch } } });
  const rowActions = { save: actions.save, duplicate: actions.duplicate, remove: actions.remove, reset: actions.reset };

  return (
    <div className="prf-s">
      <p className="prf-sr" role="status" aria-live="polite">{live}</p>
      <Group title={t("s_master")}>
        <Row title={t("s_master")} desc={t("s_masterDesc")}><Toggle on={s.enabled} onChange={(v) => void apply({ enabled: v })} label={t("s_master")} /></Row>
      </Group>

      <Group title={t("s_profiles")}>
        <Row note title={t("s_profilesHint")} />
        <ul className="prf-s-profs" role="list">
          {primary.map((p) => (
            <ProfileRow key={p.id} p={p} t={t} all={profiles} customized={hasPatch(p.id)} actions={rowActions} done={done} fail={fail} defaultOpen={openId === p.id}
              move={{ canUp: canMove(order, p.id, -1), canDown: canMove(order, p.id, 1), onUp: () => void move(p.id, -1), onDown: () => void move(p.id, 1) }} />
          ))}
        </ul>
      </Group>

      {overlays.length > 0 && (
        <Group title={t("s_overlays")}>
          <Row note title={t("s_overlaysHint")} />
          <ul className="prf-s-profs" role="list">
            {overlays.map((p) => <ProfileRow key={p.id} p={p} t={t} all={profiles} customized={hasPatch(p.id)} actions={rowActions} done={done} fail={fail} defaultOpen={openId === p.id} />)}
          </ul>
        </Group>
      )}

      <Group title={t("s_newTitle")}>
        <NewProfile t={t} all={profiles} save={actions.save} done={(m) => { onChanged(); setMsg(m); }} fail={fail} />
      </Group>

      <Group title={t("s_lists")}>
        <Row note title={t("s_listsHint")} />
        <AppList title={t("s_gameApps")} desc={t("s_gameAppsDesc")} list={s.gameApps} t={t} onChange={(gameApps) => void apply({ gameApps })} />
        <AppList title={t("s_playerApps")} desc={t("s_playerAppsDesc")} list={s.playerApps} t={t} onChange={(playerApps) => void apply({ playerApps })} />
        <AppList title={t("s_meetingApps")} desc={t("s_meetingAppsDesc")} list={s.meetingApps} t={t} onChange={(meetingApps) => void apply({ meetingApps })} />
      </Group>

      <Group title={t("s_rules")}>
        {sleep && (
          <>
            <Row title={t("s_sleep")} desc={t("s_sleepDesc")}>
              <span className="prf-s-time">
                <TimeIn v={sched.startMin} label={t("s_sleepStart")} onCommit={(m) => setSleep({ startMin: m })} />
                <span aria-hidden="true">–</span>
                <TimeIn v={sched.endMin} label={t("s_sleepEnd")} onCommit={(m) => setSleep({ endMin: m })} />
              </span>
            </Row>
            <Row title={t("s_sleepDays")} stack>
              <div className="prf-s-days" role="group" aria-label={t("s_sleepDays")}>
                {ALL_DAYS.map((d) => {
                  const on = sched.days.includes(d);
                  const last = on && sched.days.length === 1; // danh sách rỗng bị main đọc là "mọi ngày": bỏ ngày cuối sẽ bật lại cả tuần
                  return <button key={d} type="button" className={`prf-b day${on ? " on" : ""}`} aria-pressed={on} aria-disabled={last || undefined} title={last ? t("s_sleepLastDay") : undefined} aria-label={t(`dayFull_${d}` as ProfKey)} onClick={() => !last && setSleep({ days: toggleDay(sched.days, d) })}>{t(`day_${d}` as ProfKey)}</button>;
                })}
              </div>
            </Row>
          </>
        )}
        {away && <Row title={t("s_away")} desc={t("s_awayDesc")}><Num v={away.rule.idleMinutes ?? 10} min={1} max={240} unit={t("s_minutes")} set={(n) => void saveProfile({ ...away, rule: { ...away.rule, idleMinutes: n } })} /></Row>}
        {lowBat && <Row title={t("s_battery")} desc={t("s_batteryDesc")}><Num v={lowBat.rule.batteryBelow ?? 15} min={3} max={50} unit={t("s_percent")} set={(n) => void saveProfile({ ...lowBat, rule: { ...lowBat.rule, batteryBelow: n } })} /></Row>}
        <Row title={t("s_hotkey")} desc={t("s_hotkeyDesc")}><HotkeyInput v={s.hotkey} onChange={(hotkey) => void apply({ hotkey })} vi={lang === "vi"} others={otherHotkeys} failed={hotkeyFailed} /></Row>
        <Row title={t("s_scan")} desc={t("s_scanDesc")}><Toggle on={s.scanLibraries} onChange={(v) => void apply({ scanLibraries: v })} label={t("s_scan")} /></Row>
        <Row title={t("s_aftercare")} desc={t("s_aftercareDesc")}><Toggle on={s.aftercare} onChange={(v) => void apply({ aftercare: v })} label={t("s_aftercare")} /></Row>
        <Row note title={t("s_shareNote")} />
      </Group>

      <Group title={t("s_learned")}>
        <Learned s={s} profiles={profiles} t={t} apply={(p) => void apply(p)} />
      </Group>

      <Group title={t("s_resetAll")}>
        <Row title={t("s_resetAllBtn")} desc={t("s_resetAllDesc")}>
          <ConfirmButton className="danger" label={t("s_resetAllBtn")} confirm={t("s_resetAllConfirm")} onConfirm={resetAll} />
        </Row>
      </Group>
    </div>
  );
}
