import { useState } from "react";
import type { Profile, ProfileId } from "../../../core/profile-types";
import type { SaveResult } from "../client";
import type { ProfKey, Tp } from "../i18n";
import { draftErrorTexts, newCustomId, newCustomProfile, parseExeList, PROFILE_ICONS, validateDraft } from "../model";

/** Biểu mẫu "Tạo hồ sơ riêng": tên, icon, ứng dụng nhận diện. Kiểm hợp lệ trước khi gửi (tên rỗng/dài/trùng, id trùng, tên exe hỏng). */
export function NewProfile({ t, all, save, done, fail, rand }: {
  t: Tp; all: readonly Profile[]; save(p: Profile): Promise<SaveResult>; done(msg: string): void; fail(msg: string): void; rand?: () => number;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("agent");
  const [apps, setApps] = useState("");
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const taken = new Set<ProfileId>(all.map((p) => p.id));
    let id = newCustomId(rand);
    for (let i = 0; i < 5 && taken.has(id); i++) id = newCustomId(rand);
    const v = validateDraft({ id: taken.has(id) ? id : undefined, name, apps }, all);
    if (v.errors.length > 0) { setErrs(draftErrorTexts(v, t)); return; }
    setErrs([]); setBusy(true);
    const p = newCustomProfile({ name, icon, apps: parseExeList(apps).ok }, id);
    try {
      const r = await save(p);
      if (r.ok) { setName(""); setApps(""); setIcon("agent"); done(t("s_created", { name: p.name })); }
      else setErrs([t("err_save", { error: r.error })]);
    } catch { fail(t("s_saveFail")); }
    setBusy(false);
  };

  return (
    <form className="prf-s-new" onSubmit={(e) => { e.preventDefault(); void create(); }} aria-label={t("s_newTitle")}>
      <p className="prf-s-mut">{t("s_newDesc")}</p>
      <div className="prf-s-grid">
        <label className="prf-s-f"><span>{t("s_newName")}</span>
          <input className="prf-in" value={name} placeholder={t("s_newNamePh")} maxLength={80} aria-invalid={errs.length > 0 || undefined} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="prf-s-f"><span>{t("s_icon")}</span>
          <select className="prf-in" value={icon} onChange={(e) => setIcon(e.target.value)}>{PROFILE_ICONS.map((i) => <option key={i} value={i}>{t(`ic_${i}` as ProfKey)}</option>)}</select>
        </label>
        <label className="prf-s-f wide"><span>{t("s_newApps")}</span>
          <input className="prf-in" value={apps} placeholder={t("s_newAppsPh")} spellCheck={false} onChange={(e) => setApps(e.target.value)} />
          <small>{t("s_appsHint")}</small>
        </label>
      </div>
      {errs.length > 0 && <ul className="prf-s-errs" role="alert">{errs.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="prf-s-btns"><button type="submit" className="prf-b ok" disabled={busy}>{t("s_create")}</button></div>
    </form>
  );
}
