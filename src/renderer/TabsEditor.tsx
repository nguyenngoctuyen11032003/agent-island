import { moveTab, orderTabs } from "../core/prefs";
import { allDockTabs } from "./dock-tabs";
import { t as tr, type Lang } from "./i18n";
import { Icon } from "./icons";
import { Toggle } from "./settings-ui";

/**
 * Cài đặt › Chung › Tab trên island: đổi thứ tự (↑/↓) và ẩn từng nút tab của dock.
 * Tab chỉ hiện khi có dữ liệu (Agent, Clipboard, Kệ…) vẫn theo quy tắc đó; ẩn ở đây thì không bao giờ hiện,
 * trừ khi chính island mở tab đó (thông báo, phím tắt).
 */
export function TabsEditor({ lang, order, hidden, onChange }: {
  lang: Lang; order: string[]; hidden: string[];
  onChange(patch: { tabOrder?: string[]; hiddenTabs?: string[] }): void;
}) {
  const vi = lang === "vi";
  const tabs = orderTabs(allDockTabs(), order);
  const ids = tabs.map((x) => x.id);
  return (
    <ul className="tabs-editor" aria-label={vi ? "Tab trên island" : "Island tabs"}>
      {tabs.map((x, i) => {
        const label = tr(lang, x.label);
        const shown = !hidden.includes(x.id);
        return (
          <li key={x.id} className={shown ? "" : "off"}>
            <span className="te-ic" aria-hidden="true">{typeof x.icon === "string" ? <Icon name={x.icon} size={16} /> : <x.icon size={16} />}</span>
            <span className="te-name">{label}</span>
            <button className="te-move" disabled={i === 0} onClick={() => onChange({ tabOrder: moveTab(ids, x.id, -1) })} aria-label={vi ? `Đưa ${label} lên` : `Move ${label} up`} title={vi ? "Lên" : "Up"}>↑</button>
            <button className="te-move" disabled={i === tabs.length - 1} onClick={() => onChange({ tabOrder: moveTab(ids, x.id, 1) })} aria-label={vi ? `Đưa ${label} xuống` : `Move ${label} down`} title={vi ? "Xuống" : "Down"}>↓</button>
            <Toggle on={shown} onChange={(v) => onChange({ hiddenTabs: v ? hidden.filter((h) => h !== x.id) : [...hidden, x.id] })} label={vi ? `Hiện ${label}` : `Show ${label}`} />
          </li>
        );
      })}
    </ul>
  );
}
