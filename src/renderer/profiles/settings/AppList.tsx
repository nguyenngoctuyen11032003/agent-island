import { useId, useState } from "react";
import { Icon } from "../../icons";
import { addApps, parseExeList, prettyApp, removeApp } from "../model";
import type { Tp } from "../i18n";
import { isRealKey } from "../../i18n/ime";

/** Danh sách tên tiến trình (game, trình phát, app họp): chip có nút bỏ + ô thêm (Enter hoặc nút Thêm; dán nhiều tên cách nhau dấu phẩy). */
export function AppList({ title, desc, list, t, onChange, placeholder }: { title: string; desc?: string; list: readonly string[]; t: Tp; onChange(next: string[]): void; placeholder?: string }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState<string[]>([]);
  const id = useId();
  const add = () => {
    const r = parseExeList(text);
    setBad(r.bad);
    if (r.ok.length > 0) { const next = addApps(list, r.ok); if (next.length !== list.length) onChange(next); }
    if (r.bad.length === 0) setText("");
  };
  return (
    <div className="prf-s-list" role="group" aria-labelledby={`${id}-t`}>
      <div className="prf-s-list-h"><b id={`${id}-t`}>{title}</b>{desc && <span>{desc}</span>}</div>
      {list.length === 0 ? <p className="prf-s-mut">{t("s_listEmpty")}</p> : (
        <ul className="prf-s-chips" role="list">
          {list.map((e) => (
            <li key={e} className="prf-s-chip">
              <span className="prf-clip" title={e}>{prettyApp(e) === e ? e : `${prettyApp(e)} (${e})`}</span>
              <button type="button" className="prf-s-x" aria-label={t("s_removeApp", { app: e })} title={t("s_removeApp", { app: e })} onClick={() => onChange(removeApp(list, e))}><Icon name="x" size={11} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="prf-s-add">
        <input className="prf-in" value={text} placeholder={placeholder ?? t("s_addAppPh")} aria-label={`${t("s_addApp")}: ${title}`} aria-invalid={bad.length > 0 || undefined} spellCheck={false}
          onChange={(e) => { setText(e.target.value); if (bad.length) setBad([]); }} onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); add(); } }} />
        <button type="button" className="prf-b" onClick={add}>{t("s_add")}</button>
      </div>
      {bad.length > 0 && <p className="prf-s-err" role="alert">{t("err_exe_invalid", { bad: bad.join(", ") })}</p>}
    </div>
  );
}
