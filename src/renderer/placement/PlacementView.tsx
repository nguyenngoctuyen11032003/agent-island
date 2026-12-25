import type { DisplayInfo, UiSettings } from "../../core/m7-types";
import { OFFSET_X_MAX, OFFSET_Y_MAX, type DisplayChoice, type PlaceAlign, type PlaceResult } from "../../core/placement";
import { Button, Card, Slider, Toggle } from "../design";
import type { Tl } from "./i18n";
import { choiceOptions, decodeChoice, encodeChoice, isMissing, notchApplies } from "./model";
import { PlacementPreview } from "./PlacementPreview";

export type UiPlacement = UiSettings["placement"];
export type LoadState = "loading" | "ready" | "error";

export interface PlacementViewProps {
  t: Tl;
  status: LoadState;
  displays: readonly DisplayInfo[];
  choice: DisplayChoice;
  placement: UiPlacement;
  result: PlaceResult | null;
  onChoice(c: DisplayChoice): void;
  onPlacement(p: UiPlacement): void;
  onReset(): void;
  onRetry(): void;
  /** Trang Cài đặt đã có hàng "Màn hình hiển thị" ở Chung nên không lặp lại; Onboarding thì cần. */
  hideDisplay?: boolean;
}

const ALIGNS: readonly PlaceAlign[] = ["left", "center", "right"];
const ALIGN_KEY = { left: "alignLeft", center: "alignCenter", right: "alignRight" } as const;

function Row({ id, title, desc, children }: { id: string; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="plc-row" role="group" aria-labelledby={`${id}-t`} aria-describedby={desc ? `${id}-d` : undefined}>
      <div className="plc-row-text"><div id={`${id}-t`} className="plc-row-title">{title}</div>{desc && <div id={`${id}-d`} className="plc-row-desc">{desc}</div>}</div>
      <div className="plc-row-ctl">{children}</div>
    </div>
  );
}

/** Giao diện thuần (không hook) của Cài đặt › Vị trí island: dễ test, dùng lại. Dùng Card/Toggle/Slider của design system. */
export function PlacementView(p: PlacementViewProps) {
  const { t } = p;
  const selected = p.displays.find((d) => d.id === (p.result?.displayId ?? -1));
  const missing = isMissing(p.choice, p.displays);
  const set = (patch: Partial<UiPlacement>) => p.onPlacement({ ...p.placement, ...patch });
  const notchOk = notchApplies(selected, p.placement);
  // Thanh trượt ngang chỉ trải trong miền island thật sự nhúc nhích được (tròn vào trong theo bước 4).
  const range = p.result?.offsetXRange;
  const oxMin = range ? Math.ceil(range.min / 4) * 4 : -OFFSET_X_MAX, oxMax = range ? Math.floor(range.max / 4) * 4 : OFFSET_X_MAX;
  return (
    <Card as="section" aria-labelledby="plc-title" className="plc">
      <h3 id="plc-title" className="plc-title">{t("title")}</h3>
      <p className="plc-note">{t("intro")}</p>
      {p.status === "loading" && <p className="plc-note" role="status">{t("loading")}</p>}
      {p.status === "error" && (
        <div className="plc-err" role="alert"><span>{t("loadError")}</span><Button size="sm" onClick={p.onRetry}>{t("retry")}</Button></div>
      )}
      {!p.hideDisplay && (
        <Row id="plc-display" title={t("display")} desc={t("displayDesc")}>
          <select className="plc-select" aria-label={t("display")} value={encodeChoice(p.choice)} onChange={(e) => { const c = decodeChoice(e.currentTarget.value); if (c !== null) p.onChoice(c); }}>
            {choiceOptions(p.displays, t).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            {missing && <option value={encodeChoice(p.choice)}>{t("screenN", { n: String(p.choice) })}</option>}
          </select>
        </Row>
      )}
      {missing && <p className="plc-note plc-warn" role="status">{t("missing")}</p>}
      <Row id="plc-align" title={t("align")} desc={t("alignDesc")}>
        <div className="plc-seg" role="radiogroup" aria-label={t("align")}>
          {ALIGNS.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={p.placement.align === a} className={`plc-seg-btn${p.placement.align === a ? " is-on" : ""}`} onClick={() => set({ align: a })}>{t(ALIGN_KEY[a])}</button>
          ))}
        </div>
      </Row>
      <Row id="plc-ox" title={t("offsetX")} desc={t("offsetXDesc")}>
        <Slider value={Math.min(oxMax, Math.max(oxMin, p.placement.offsetX))} min={oxMin} max={oxMax} step={4} label={t("offsetX")} format={(v) => t("px", { n: v })} onChange={(v) => set({ offsetX: v })} />
      </Row>
      <Row id="plc-oy" title={t("offsetY")} desc={t("offsetYDesc")}>
        <Slider value={p.placement.offsetY} min={0} max={OFFSET_Y_MAX} step={2} label={t("offsetY")} format={(v) => t("px", { n: v })} onChange={(v) => set({ offsetY: v })} />
      </Row>
      <Row id="plc-notch" title={t("avoidNotch")} desc={t("avoidNotchDesc")}>
        <Toggle checked={p.placement.avoidNotch} onChange={(v) => set({ avoidNotch: v })} label={t("avoidNotch")} />
      </Row>
      {p.placement.avoidNotch && !notchOk && <p className="plc-note" role="status">{t("avoidNotchIdle")}</p>}
      <div className="plc-pre">
        <h4 className="plc-sub">{t("previewTitle")}</h4>
        <PlacementPreview t={t} displays={p.displays} result={p.result} />
      </div>
      <div className="plc-actions"><Button size="sm" onClick={p.onReset}>{t("reset")}</Button></div>
    </Card>
  );
}
