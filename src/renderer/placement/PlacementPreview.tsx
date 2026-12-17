import type { DisplayInfo } from "../../core/m7-types";
import type { PlaceResult } from "../../core/placement";
import type { Tl } from "./i18n";
import { buildPreview } from "./model";

export const PREVIEW_BOX = { width: 320, height: 150 } as const;

/** Hình xem trước: các màn hình đặt đúng vị trí tương đối + island (và vùng nóng) ở chỗ sẽ xuất hiện. Thuần, không hook. Màu qua lớp CSS (token --ai-*). */
export function PlacementPreview({ t, displays, result }: { t: Tl; displays: readonly DisplayInfo[]; result: PlaceResult | null }) {
  const m = buildPreview(displays, result, PREVIEW_BOX);
  if (!m.screens.length || !result) return <p className="plc-note">{t("previewNone")}</p>;
  const sel = m.screens.find((s) => s.selected);
  const alignWord = result.contentAlign === "start" ? t("alignLeft") : result.contentAlign === "end" ? t("alignRight") : t("alignCenter");
  const aria = t("previewAria", { n: sel?.index ?? 1, align: alignWord.toLowerCase(), y: Math.round(result.bounds.y - (displays.find((d) => d.id === result.displayId)?.bounds.y ?? 0)) });
  return (
    <figure className="plc-preview">
      <svg className="plc-svg" viewBox={`0 0 ${m.width} ${m.height}`} role="img" aria-label={aria}>
        {m.screens.map((s) => (
          <g key={s.id}>
            <rect className={`plc-screen${s.selected ? " is-selected" : ""}`} x={s.x} y={s.y} width={s.w} height={s.h} rx={3} />
            <text className="plc-screen-n" x={s.x + s.w / 2} y={s.y + s.h / 2 + 4} textAnchor="middle" aria-hidden="true">{s.index}</text>
          </g>
        ))}
        {m.hot && <rect className="plc-hot" x={m.hot.x} y={m.hot.y} width={m.hot.w} height={m.hot.h} />}
        {m.island && <rect className="plc-island" x={m.island.x} y={m.island.y} width={m.island.w} height={m.island.h} rx={Math.min(m.island.h / 2, 6)} />}
      </svg>
      <figcaption className="plc-legend">
        <span className="plc-key"><i className="plc-sw plc-sw-island" aria-hidden="true" />{t("legendIsland")}</span>
        <span className="plc-key"><i className="plc-sw plc-sw-hot" aria-hidden="true" />{t("legendHot")}</span>
      </figcaption>
    </figure>
  );
}
