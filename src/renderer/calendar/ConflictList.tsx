import { Icon } from "../icons";
import { useTc } from "./i18n";
import { timeOf } from "./format";
import type { ConflictLine } from "./m3-model";

/** Cảnh báo trùng giờ. `soon` = các dòng sắp diễn ra (trong 10 phút tới) được nhấn mạnh bằng chữ, không chỉ màu. */
export function ConflictList({ lines, soon }: { lines: readonly ConflictLine[]; soon?: ReadonlySet<string> }) {
  const { t, lang } = useTc();
  if (!lines.length) return null;
  return (
    <section className="cal-conflicts" aria-label={t("conflictsTitle")}>
      <h3><Icon name="warn" size={14} />{t("conflictsTitle")}</h3>
      <ul>
        {lines.map((l) => (
          <li key={l.id}>
            <span>{t("conflictLine", { a: l.aTitle || t("untitled"), b: l.bTitle || t("untitled"), range: `${timeOf(l.start, lang)} – ${timeOf(l.end, lang)}` })}</span>
            {soon?.has(l.id) && <em className="cal-conflict-soon">{t("conflictSoon")}</em>}
          </li>
        ))}
      </ul>
    </section>
  );
}
