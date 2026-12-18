import { useEffect, useRef } from "react";
import { moveTab, orderTabs } from "../core/prefs";
import { allDockTabs } from "./dock-tabs";
import { t as tr, type Lang } from "./i18n";
import { Icon } from "./icons";
import { st } from "./settings-i18n";
import { RowTitleReset, Toggle } from "./settings-ui";

/**
 * Cài đặt › Chung › Tab trên island: đổi thứ tự (↑/↓) và ẩn từng nút tab của dock.
 * Tab chỉ hiện khi có dữ liệu (Agent, Clipboard, Kệ…) vẫn theo quy tắc đó; ẩn ở đây thì không bao giờ hiện,
 * trừ khi chính island mở tab đó (thông báo, phím tắt).
 */
export function TabsEditor({ lang, order, hidden, onChange, skip = [] }: {
  lang: Lang; order: string[]; hidden: string[];
  /** Nút không liệt kê (ví dụ "agents" khi chức năng Agent đang tắt). */
  skip?: readonly string[];
  onChange(patch: { tabOrder?: string[]; hiddenTabs?: string[] }): void;
}) {
  const vi = lang === "vi";
  const tabs = orderTabs(allDockTabs().filter((x) => !skip.includes(x.id)), order);
  const ids = tabs.map((x) => x.id);
  // Sau khi đổi chỗ, tiêu điểm đi theo tab vừa chuyển (trước đây ở lại vị trí cũ, tức là nhảy sang tab khác).
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef<{ id: string; dir: -1 | 1 } | null>(null);
  const key = ids.join("|");
  useEffect(() => {
    const m = moved.current;
    if (!m) return;
    moved.current = null;
    const row = list.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(m.id)}"]`);
    const btns = row ? [...row.querySelectorAll<HTMLButtonElement>(".te-move")] : [];
    const want = btns[m.dir === -1 ? 0 : 1];
    (want && !want.disabled ? want : btns.find((b) => !b.disabled))?.focus();
  }, [key]);
  const move = (id: string, dir: -1 | 1) => { moved.current = { id, dir }; onChange({ tabOrder: moveTab(ids, id, dir) }); };
  return (
    <ul className="tabs-editor" ref={list} aria-label={vi ? "Tab trên island" : "Island tabs"}>
      {tabs.map((x, i) => {
        const label = tr(lang, x.label);
        const shown = !hidden.includes(x.id);
        return (
          <li key={x.id} data-tab={x.id} className={shown ? "" : "off"}>
            <span className="te-ic" aria-hidden="true">{typeof x.icon === "string" ? <Icon name={x.icon} size={16} /> : <x.icon size={16} />}</span>
            <span className="te-name">{label}</span>
            <button type="button" className="te-move te-up" disabled={i === 0} onClick={() => move(x.id, -1)} aria-label={st(lang, "tabs.up", { n: label })} title={st(lang, "tabs.upTip")}><Icon name="chev" size={14} /></button>
            <button type="button" className="te-move te-down" disabled={i === tabs.length - 1} onClick={() => move(x.id, 1)} aria-label={st(lang, "tabs.down", { n: label })} title={st(lang, "tabs.downTip")}><Icon name="chev" size={14} /></button>
            <RowTitleReset><Toggle on={shown} onChange={(v) => onChange({ hiddenTabs: v ? hidden.filter((h) => h !== x.id) : [...hidden, x.id] })} label={vi ? `Hiện ${label}` : `Show ${label}`} /></RowTitleReset>
          </li>
        );
      })}
    </ul>
  );
}
