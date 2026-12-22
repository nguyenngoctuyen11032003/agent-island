import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_UI_SETTINGS, type Scheme, type UiSettings } from "../../core/m7-types";
import { Segmented, Slider } from "../design";
import { InputSettings } from "../input";
import { PlacementSettings } from "../placement";
import type { UiPlacement } from "../placement";
import { Group, Row, Toggle, useFlushOnUnload } from "../settings-ui";
import type { Key } from "../i18n";
import { applySchemeNow } from "../settings-model";
import dict from "./appearance-i18n";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Giao diện (M7, 11 + 14.x): màu trang Cài đặt, cỡ chữ, bong bóng, âm thanh/rung, cử chỉ + phím tắt tập trung, vị trí island.
 * Chèn vào CUỐI trang "appearance" có sẵn. Lưu qua settings:set { features: { ui: { … } } }; main gộp NÔNG theo namespace,
 * nên nhóm lồng nhau (hotzone/gestures/placement) luôn gửi CẢ nhóm.
 */

const norm = (raw: unknown): UiSettings => {
  const r = (raw ?? {}) as Partial<UiSettings>;
  const d = DEFAULT_UI_SETTINGS;
  return { ...d, ...r, hotzone: { ...d.hotzone, ...r.hotzone }, gestures: { ...d.gestures, ...r.gestures }, placement: { ...d.placement, ...r.placement } };
};

function AppearancePage(p: SettingsTabProps) {
  const { settings, lang, setFeature, setMsg } = p;
  const k = dict[lang];
  const ui = useMemo(() => norm(settings.features?.ui), [settings.features?.ui]);
  const save = (patch: Record<string, unknown>) => {
    if (patch.scheme !== undefined && typeof document !== "undefined") applySchemeNow(document.documentElement, patch.scheme, !!window.matchMedia?.("(prefers-color-scheme: light)").matches);
    void setFeature("ui", patch).catch(() => setMsg(k.saveFail)); };
  // Thanh trượt cỡ chữ: hiện ngay, nhưng chỉ lưu khi dừng kéo (tránh ghi file cài đặt mỗi bước).
  const [scale, setScale] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Giá trị còn chờ lưu: rời trang hoặc đóng cửa sổ trong 250 ms thì lưu nốt, không bỏ.
  const pending = useRef<number | null>(null);
  const flushScale = () => { clearTimeout(timer.current); const v = pending.current; pending.current = null; if (v !== null) save({ textScale: v }); };
  const flushRef = useRef(flushScale);
  flushRef.current = flushScale;
  useEffect(() => () => flushRef.current(), []);
  useFlushOnUnload(flushScale);
  useEffect(() => { setScale(null); }, [ui.textScale]);
  const onScale = (v: number) => { setScale(v); pending.current = v; clearTimeout(timer.current); timer.current = setTimeout(flushScale, 250); };
  const display = (settings.display ?? "primary") as "primary" | "cursor" | number;
  return (
    <>
      <Group title={k.group}>
        <Row title={k.scheme} desc={k.schemeD}>
          <Segmented<Scheme> label={k.scheme} value={ui.scheme} onChange={(v) => save({ scheme: v })}
            options={[{ value: "system", label: k.system }, { value: "dark", label: k.dark }, { value: "light", label: k.light }]} />
        </Row>
        <Row title={k.textScale} desc={k.textScaleD}>
          <Slider label={k.textScale} value={scale ?? ui.textScale} min={100} max={200} step={10} format={(v) => `${v}%`} onChange={onScale} />
        </Row>
      </Group>
      <Group title={k.motionGroup}>
        <Row title={k.bubbles} desc={k.bubblesD}><Toggle on={ui.bubbles} onChange={(v) => save({ bubbles: v })} label={k.bubbles} /></Row>
        <Row title={k.sound} desc={k.soundD}><Toggle on={ui.urgentSound} onChange={(v) => save({ urgentSound: v })} label={k.sound} /></Row>
        <Row title={k.haptics} desc={k.hapticsD}><Toggle on={ui.haptics} onChange={(v) => save({ haptics: v })} label={k.haptics} /></Row>
      </Group>
      <InputSettings lang={lang} settings={settings} setFeature={setFeature} setMsg={setMsg} />
      <PlacementSettings placement={ui.placement as UiPlacement} display={display}
        onPlacement={(placement) => save({ placement })}
        onDisplay={(d) => { void window.island.invoke("settings:set", { display: d }).then(() => p.reload(), () => setMsg(k.saveFail)); }} />
    </>
  );
}

export const tab: SettingsTabDef = { id: "appearance", label: "page.appearance" as Key, icon: "palette", c1: "var(--ai-accent)", c2: "var(--ai-accent)", Component: AppearancePage };
