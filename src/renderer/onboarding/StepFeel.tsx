import { useRef, useState } from "react";
import type { Scheme } from "../../core/m7-types";
import { Button, Card, Toggle } from "../design";
import { LangContext } from "../i18n";
import { PlacementSettings, type UiPlacement } from "../placement";
import { errorText } from "./call";
import type { StepCtx } from "./ctx";
import { DELAY_CHOICES, uiPatchFromFeel, type DelayChoice, type FeelState } from "./model";
import type { OnbKey } from "./i18n";
import { CallStatus, ChoiceGroup } from "./parts";

const DELAY_KEY: Record<DelayChoice, OnbKey> = { 60: "d60", 120: "d120", 250: "d250", 400: "d400" };
const SCHEME_KEY: Record<Scheme, OnbKey> = { system: "scSystem", dark: "scDark", light: "scLight" };

/**
 * Bước 4: vị trí và độ nhạy. Mỗi lựa chọn áp NGAY (không chờ Tiếp tục) vào mảnh cài đặt `ui`:
 * độ trễ rê chuột (ui.hotzone.delayMs), âm thanh (settings.sound), sáng/tối (ui.scheme).
 * Vị trí island: dùng ĐÚNG thành phần của Cài đặt › Giao diện (PlacementSettings: màn hình, căn lề, độ lệch, xem trước), áp trực tiếp qua `place:apply`. "Khởi động cùng Windows" nằm ở bước Kết nối nhanh (một chỗ duy nhất).
 */
export function StepFeel({ ctx }: { ctx: StepCtx }) {
  const { t, state, dispatch, view } = ctx;
  // Lưu theo hàng đợi gộp: bấm nhanh nhiều lựa chọn thì không mất lựa chọn nào; lỗi thì giữ lại để "Thử lại".
  const pending = useRef<Partial<FeelState>>({});
  const running = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const flush = async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (Object.keys(pending.current).length > 0) {
        const p = pending.current;
        pending.current = {};
        try { await ctx.save({ ...(p.sound === undefined ? {} : { sound: p.sound }), features: { ui: uiPatchFromFeel(p, view.ui) } }); setErr(null); }
        catch (e) { pending.current = { ...p, ...pending.current }; setErr(errorText(e, t("fSaveErr"))); break; }
      }
    } finally { running.current = false; }
  };
  const change = (patch: Partial<FeelState>) => {
    pending.current = { ...pending.current, ...patch };
    dispatch({ type: "setFeel", patch });
    void flush();
  };
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("fLead")}</p>

      <div className="ob-place">
        {/* Hướng dẫn vẽ ngoài LangContext của Cài đặt: không cấp ngôn ngữ thì khối này luôn là tiếng Việt. */}
        <LangContext.Provider value={ctx.lang}>
          <PlacementSettings placement={view.ui.placement as UiPlacement} display={view.display}
            onPlacement={(placement) => { void ctx.save({ features: { ui: { placement } } }).catch((e) => setErr(errorText(e, t("fSaveErr")))); }}
            onDisplay={(display) => { void ctx.save({ display }).catch((e) => setErr(errorText(e, t("fSaveErr")))); }} />
        </LangContext.Provider>
      </div>

      <Card as="section" className="ob-card" aria-label={t("delayTitle")}>
        <h3 className="ob-h3">{t("delayTitle")}</h3>
        <p className="ob-note">{t("delayHint")}</p>
        <ChoiceGroup<DelayChoice> label={t("delayGroup")} value={state.feel.delayMs} onChange={(v) => change({ delayMs: v })}
          options={DELAY_CHOICES.map((d) => ({ value: d, label: t(DELAY_KEY[d]) }))} />
      </Card>

      <Card as="section" className="ob-card" aria-label={t("soundTitle")}>
        <div className="ob-row">
          <div className="ob-row-text"><h3 className="ob-h3">{t("soundTitle")}</h3><p className="ob-note">{t("soundHint")}</p></div>
          <Toggle checked={state.feel.sound} label={t("soundLabel")} onChange={(v) => change({ sound: v })} />
        </div>
      </Card>

      <Card as="section" className="ob-card" aria-label={t("schemeTitle")}>
        <h3 className="ob-h3">{t("schemeTitle")}</h3>
        <p className="ob-note">{t("schemeHint")}</p>
        <ChoiceGroup<Scheme> label={t("schemeGroup")} value={state.feel.scheme} onChange={(v) => change({ scheme: v })}
          options={(["system", "dark", "light"] as const).map((v) => ({ value: v, label: t(SCHEME_KEY[v]) }))} />
      </Card>

      {err && (
        <div className="ob-actions">
          <CallStatus state={{ status: "error", message: `${t("fSaveErr")}: ${err}` }} />
          <Button size="sm" variant="ghost" icon="refresh" onClick={() => void flush()}>{t("retry")}</Button>
        </div>
      )}
    </div>
  );
}
