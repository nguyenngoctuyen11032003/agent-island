import { useState } from "react";
import type { Profile, ProfileId } from "../../../core/profile-types";
import { Icon } from "../../icons";
import { ConfirmButton, Toggle } from "../../settings-ui";
import type { SaveResult } from "../client";
import { profileName, type ProfKey, type Tp } from "../i18n";
import {
  canRemove, draftErrorTexts, isDraftDirty, parseExeList, policyFieldKey, policyOptions, PROFILE_ICONS, SELECT_FIELDS, validateDraft, withPolicy, type SelectField,
} from "../model";

export interface RowActions {
  save(p: Profile): Promise<SaveResult>;
  duplicate(id: ProfileId): Promise<SaveResult>;
  remove(id: ProfileId): Promise<boolean>;
  reset(id: ProfileId): Promise<boolean>;
}

export interface ProfileRowProps {
  p: Profile;
  t: Tp;
  /** Mọi hồ sơ (để kiểm tên trùng). */
  all: readonly Profile[];
  /** Có bản vá của người dùng (hồ sơ dựng sẵn) → hiện "Đã chỉnh" và nút khôi phục. */
  customized: boolean;
  /** Chỉ hồ sơ chính mới có nút lên/xuống. */
  move?: { canUp: boolean; canDown: boolean; onUp(): void; onDown(): void };
  actions: RowActions;
  done(msg?: string): void;
  fail(msg: string): void;
  defaultOpen?: boolean;
}

/** Một hồ sơ trong danh sách: bật/tắt, lên/xuống (nút có aria-disabled để giữ focus), Sửa mở khung chỉnh tên, icon, ứng dụng, chính sách. */
export function ProfileRow({ p, t, all, customized, move, actions, done, fail, defaultOpen = false }: ProfileRowProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState<Profile>(p);
  const [apps, setApps] = useState(p.rule.apps.join(", "));
  const [errs, setErrs] = useState<string[]>([]);
  const custom = canRemove(p);
  const name = profileName(p, t);
  const dirty = open && isDraftDirty(draft, p, apps, custom);

  const call = async (fn: () => Promise<SaveResult | boolean>, okMsg: string) => {
    try { const r = await fn(); const ok = typeof r === "boolean" ? r : r.ok; if (ok) done(okMsg); else fail(typeof r === "object" && !r.ok ? t("err_save", { error: r.error }) : t("s_saveFail")); }
    catch { fail(t("s_saveFail")); }
  };

  const save = async () => {
    const v = validateDraft({ id: undefined, name: draft.name, apps: custom ? apps : draft.rule.apps }, all.filter((o) => o.id !== p.id));
    if (v.errors.length > 0) { setErrs(draftErrorTexts(v, t)); return; }
    setErrs([]);
    const rule = custom ? { ...draft.rule, apps: parseExeList(apps).ok } : draft.rule;
    await call(() => actions.save({ ...draft, enabled: p.enabled, name: draft.name.trim().replace(/\s+/g, " "), rule }), t("s_saved"));
  };
  const toggle = (enabled: boolean) => void call(() => actions.save({ ...p, enabled }), t("s_saved"));

  return (
    <li className={`prf-s-prof${p.enabled ? "" : " off"}`}>
      <div className="prf-s-head">
        {move && (
          <span className="prf-s-move">
            <button type="button" className="prf-s-mv" aria-disabled={!move.canUp} aria-label={t("s_moveUp", { name })} title={t("s_moveUp", { name })} onClick={() => move.canUp && move.onUp()}><Icon name="chev" size={12} /></button>
            <button type="button" className="prf-s-mv down" aria-disabled={!move.canDown} aria-label={t("s_moveDown", { name })} title={t("s_moveDown", { name })} onClick={() => move.canDown && move.onDown()}><Icon name="chev" size={12} /></button>
          </span>
        )}
        <span className="prf-s-ic" aria-hidden="true"><Icon name={p.icon || "agent"} size={16} /></span>
        <span className="prf-s-nm">
          <b className="prf-clip">{name}</b>
          <span className="prf-s-tags">
            <em>{custom ? t("s_customTag") : t("s_builtinTag")}</em>
            {customized && <em className="prf-mod">{t("s_customized")}</em>}
          </span>
        </span>
        {/* "Bình thường" là hồ sơ dự phòng, main luôn giữ bật: không vẽ công tắc bấm không ăn. */}
        {p.id !== "normal" && <Toggle on={p.enabled} onChange={toggle} label={t("s_enabled", { name })} />}
        <button type="button" className="prf-b" aria-expanded={open} aria-label={t("s_editAria", { name })} onClick={() => { setOpen((v) => !v); setDraft(p); setApps(p.rule.apps.join(", ")); setErrs([]); }}>{open ? t("s_editClose") : t("s_edit")}</button>
      </div>

      {open && (
        <div className="prf-s-edit">
          <div className="prf-s-grid">
            <label className="prf-s-f"><span>{t("s_name")}</span>
              <input className="prf-in" value={profileName(draft, t)} maxLength={80} aria-invalid={errs.length > 0 || undefined} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {custom && (
              <label className="prf-s-f"><span>{t("s_icon")}</span>
                <select className="prf-in" value={PROFILE_ICONS.includes(draft.icon) ? draft.icon : "agent"} onChange={(e) => setDraft({ ...draft, icon: e.target.value })}>
                  {PROFILE_ICONS.map((i) => <option key={i} value={i}>{t(`ic_${i}` as ProfKey)}</option>)}
                </select>
              </label>
            )}
            {custom && (
              <label className="prf-s-f wide"><span>{t("s_apps")}</span>
                <input className="prf-in" value={apps} placeholder={t("s_newAppsPh")} spellCheck={false} onChange={(e) => setApps(e.target.value)} />
                <small>{t("s_appsHint")}</small>
              </label>
            )}
          </div>

          <p className="prf-s-sub">{t("s_policyHeading")}</p>
          <div className="prf-s-grid">
            {SELECT_FIELDS.map((f: SelectField) => (
              <label key={f} className="prf-s-f"><span>{t(policyFieldKey(f))}</span>
                <select className="prf-in" value={draft.policy[f]} onChange={(e) => setDraft(withPolicy(draft, f, e.target.value))}>
                  {policyOptions(f, t).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            ))}
            <div className="prf-s-f check"><span>{t("pf_hidePrivate")}</span><Toggle on={draft.policy.hidePrivate} onChange={(v) => setDraft(withPolicy(draft, "hidePrivate", v))} label={t("pf_hidePrivate")} /></div>
          </div>

          {errs.length > 0 && <ul className="prf-s-errs" role="alert">{errs.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="prf-s-btns">
            <button type="button" className="prf-b ok" disabled={!dirty} onClick={() => void save()}>{t("s_save")}</button>
            <button type="button" className="prf-b" aria-label={t("s_duplicateAria", { name })} onClick={() => void call(() => actions.duplicate(p.id), t("s_saved"))}>{t("s_duplicate")}</button>
            {custom
              ? <ConfirmButton className="prf-b danger" label={t("s_remove")} confirm={t("s_removeConfirm")} onConfirm={() => call(() => actions.remove(p.id), t("s_saved"))} />
              : customized && <ConfirmButton className="prf-b" label={t("s_reset")} confirm={t("s_resetConfirm")} onConfirm={() => call(() => actions.reset(p.id), t("s_resetDone"))} />}
          </div>
        </div>
      )}
    </li>
  );
}
