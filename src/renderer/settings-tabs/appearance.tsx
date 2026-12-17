import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_UI_SETTINGS, type Scheme, type UiSettings } from "../../core/m7-types";
import { Segmented, Slider } from "../design";
import { InputSettings } from "../input";
import { PlacementSettings } from "../placement";
import type { UiPlacement } from "../placement";
import { Group, Row, Toggle } from "../settings-ui";
import type { Key } from "../i18n";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Giao diện (M7, 11 + 14.x): màu trang Cài đặt, cỡ chữ, bong bóng, âm thanh/rung, cử chỉ + phím tắt tập trung, vị trí island.
 * Chèn vào CUỐI trang "appearance" có sẵn. Lưu qua settings:set { features: { ui: { … } } }; main gộp NÔNG theo namespace,
 * nên nhóm lồng nhau (hotzone/gestures/placement) luôn gửi CẢ nhóm.
 */
const T = {
  vi: {
    group: "Màu sắc & chữ", scheme: "Màu giao diện", schemeD: "Áp cho trang Cài đặt và hộp tìm kiếm. Island luôn tối để dễ nhìn trên mọi nền.",
    system: "Theo Windows", dark: "Tối", light: "Sáng", textScale: "Cỡ chữ", textScaleD: "Phóng chữ trong app (100–200%). Dùng khi bạn đọc chữ nhỏ khó.",
    motionGroup: "Island", bubbles: "Hai bong bóng", bubblesD: "Khi có hai hoạt động cùng lúc và đủ chỗ, hiện thành hai bong bóng thay vì một viên thuốc.",
    sound: "Âm thanh cho việc khẩn", soundD: "Chỉ phát tiếng rất nhẹ cho yêu cầu cần bạn quyết (quyền, câu hỏi). Mặc định tắt.",
    haptics: "Rung nhẹ", hapticsD: "Chỉ có trên thiết bị hỗ trợ (màn cảm ứng). Mặc định tắt.",
    placeGroup: "Vị trí island", saveFail: "Không lưu được cài đặt giao diện.",
  },
  en: {
    group: "Colour & text", scheme: "Colour scheme", schemeD: "Applies to Settings and the launcher. The island stays dark so it reads on any background.",
    system: "Follow Windows", dark: "Dark", light: "Light", textScale: "Text size", textScaleD: "Scales text across the app (100–200%). Use it if small text is hard to read.",
    motionGroup: "Island", bubbles: "Two bubbles", bubblesD: "When two activities run at once and there is room, show two bubbles instead of one pill.",
    sound: "Sound for urgent items", soundD: "Plays a very soft sound only for requests that need you (permissions, questions). Off by default.",
    haptics: "Gentle haptics", hapticsD: "Only on devices that support it (touch screens). Off by default.",
    placeGroup: "Island position", saveFail: "Could not save the appearance settings.",
  },
} as const;

const norm = (raw: unknown): UiSettings => {
  const r = (raw ?? {}) as Partial<UiSettings>;
  const d = DEFAULT_UI_SETTINGS;
  return { ...d, ...r, hotzone: { ...d.hotzone, ...r.hotzone }, gestures: { ...d.gestures, ...r.gestures }, placement: { ...d.placement, ...r.placement } };
};

function AppearancePage(p: SettingsTabProps) {
  const { settings, lang, setFeature, setMsg } = p;
  const k = T[lang];
  const ui = useMemo(() => norm(settings.features?.ui), [settings.features?.ui]);
  const save = (patch: Record<string, unknown>) => { void setFeature("ui", patch).catch(() => setMsg(k.saveFail)); };
  // Thanh trượt cỡ chữ: hiện ngay, nhưng chỉ lưu khi dừng kéo (tránh ghi file cài đặt mỗi bước).
  const [scale, setScale] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { setScale(null); }, [ui.textScale]);
  const onScale = (v: number) => { setScale(v); clearTimeout(timer.current); timer.current = setTimeout(() => save({ textScale: v }), 250); };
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

export const tab: SettingsTabDef = { id: "appearance", label: "page.appearance" as Key, icon: "palette", c1: "#ff7ab6", c2: "#b05bff", Component: AppearancePage };
