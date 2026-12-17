import type { Profile, ProfileCorrection, ProfileSettings } from "../../../core/profile-types";
import { ConfirmButton } from "../../settings-ui";
import type { Tp } from "../i18n";
import { correctionLine, excludedRows, withoutExcluded } from "../model";

/** "Ứng dụng đã loại" và "Điều đã học từ Sai rồi", mỗi dòng có nút xóa; có "Quên tất cả". */
export function Learned({ s, profiles, t, apply }: { s: ProfileSettings; profiles: readonly Profile[]; t: Tp; apply(patch: Partial<ProfileSettings>): void }) {
  const ex = excludedRows(s.excludedApps, profiles, t);
  const cs: ProfileCorrection[] = s.corrections;
  return (
    <>
      <div className="prf-s-list" role="group" aria-label={t("s_excluded")}>
        <div className="prf-s-list-h"><b>{t("s_excluded")}</b><span>{t("s_excludedDesc")}</span></div>
        {ex.length === 0 ? <p className="prf-s-mut">{t("s_excludedNone")}</p> : (
          <ul className="prf-s-rows" role="list">
            {ex.map((r) => (
              <li key={r.key} className="prf-s-learn">
                <span className="prf-s-learn-tx">{r.line}</span>
                <button type="button" className="prf-b" aria-label={t("s_unexcludeAria", { app: r.exe, profile: profiles.find((p) => p.id === r.profile)?.name ?? r.profile })} onClick={() => apply({ excludedApps: withoutExcluded(s.excludedApps, r.profile, r.exe) })}>{t("s_unexclude")}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="prf-s-list" role="group" aria-label={t("s_corrections")}>
        <div className="prf-s-list-h"><b>{t("s_corrections")}</b><span>{t("s_correctionsDesc")}</span></div>
        {cs.length === 0 ? <p className="prf-s-mut">{t("s_correctionsNone")}</p> : (
          <>
            <ul className="prf-s-rows" role="list">
              {cs.map((c, i) => {
                const line = correctionLine(c, profiles, t);
                return (
                  <li key={`${c.profile}|${c.exe}|${c.instead}|${i}`} className="prf-s-learn">
                    <span className="prf-s-learn-tx">{line}</span>
                    <button type="button" className="prf-b" aria-label={t("s_forgetAria", { line })} onClick={() => apply({ corrections: cs.filter((_, j) => j !== i) })}>{t("s_forget")}</button>
                  </li>
                );
              })}
            </ul>
            <div className="prf-s-btns"><ConfirmButton className="prf-b danger" label={t("s_forgetAll")} confirm={t("s_forgetAllConfirm")} onConfirm={() => apply({ corrections: [] })} /></div>
          </>
        )}
      </div>
    </>
  );
}
