import { useEffect, useMemo, useState } from "react";
import { HOTKEY_KEYS, type HotkeyKey } from "../../core/hotkey";
import { Card, Slider, Toggle } from "../design";
import { HotkeyInput } from "../HotkeyInput";
import { featureHotkeys } from "../profiles/settings/other-hotkeys";
import type { Lang } from "../i18n";
import { HOTZONE_LIMITS, gesturePatch, hotzonePatch, readInputPrefs, type InputPrefs } from "./model";
import { fetchInputStatus, type InputStatusView } from "./use-focus-mode";
import { useInputT } from "./use-input-t";
import type { InputKey } from "./i18n";

export interface InputSettingsProps {
  lang: Lang;
  /** Toàn bộ cài đặt (settings.features.ui được đọc ở đây; các phím tắt khác dùng để phát hiện trùng). */
  settings: { features?: Record<string, Record<string, unknown> | undefined> } & Record<string, unknown>;
  /** SettingsTabProps.setFeature: gửi CẢ nhóm (gestures / hotzone) hoặc focusHotkey. */
  setFeature(ns: string, patch: Record<string, unknown>): Promise<void>;
  setMsg(m: string): void;
  /** "pointer": cử chỉ + vùng nóng (trang Giao diện); "keyboard": phím tắt tập trung (trang Phím tắt). */
  part?: "pointer" | "keyboard";
}

const OTHER_LABELS: Record<HotkeyKey, InputKey> = { hotkey: "hkToggle", assistantHotkey: "hkAssistant", liveHotkey: "hkLive", voiceHotkey: "hkVoice", launcherHotkey: "hkLauncher" };

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="inp-row">
      <div className="inp-row-text"><div className="inp-row-title">{title}</div>{desc && <div className="inp-row-desc">{desc}</div>}</div>
      <div className="inp-row-ctl">{children}</div>
    </div>
  );
}

/**
 * Phần Cài đặt cho cử chỉ, vùng nóng và phím tắt "tập trung vào island" (UiSettings.gestures / hotzone / focusHotkey).
 * Người tích hợp đặt vào trang Giao diện hoặc Phím tắt: <InputSettings lang settings setFeature setMsg />.
 */
export function InputSettings({ lang, settings, setFeature, setMsg, part = "pointer" }: InputSettingsProps) {
  const t = useInputT();
  const prefs = useMemo(() => readInputPrefs(settings.features), [settings.features]);
  const [status, setStatus] = useState<InputStatusView | null>(null);
  useEffect(() => { let live = true; void fetchInputStatus().then((s) => { if (live) setStatus(s); }); return () => { live = false; }; }, [prefs.focusHotkey]);
  const save = (patch: Partial<InputPrefs>) => { void setFeature("ui", patch).catch(() => setMsg(t("saveFail"))); };
  const others = [...HOTKEY_KEYS.map((k) => ({ label: t(OTHER_LABELS[k]), v: typeof settings[k] === "string" ? (settings[k] as string) : "" })), ...featureHotkeys(settings as Record<string, unknown>, lang === "vi", "focus")];
  const L = HOTZONE_LIMITS;

  return (
    <section className="inp-settings" aria-label={t("title")}>
      {part === "pointer" && <>
      <Card as="section" aria-labelledby="inp-gestures-h">
        <h3 id="inp-gestures-h" className="inp-h">{t("gestures")}</h3>
        <p className="inp-note">{t("gesturesNote")}</p>
        <Row title={t("touchpad")} desc={t("touchpadDesc")}><Toggle label={t("touchpad")} checked={prefs.gestures.touchpad} onChange={(v) => save(gesturePatch(prefs, "touchpad", v))} /></Row>
        <Row title={t("wheelVolume")} desc={t("wheelVolumeDesc")}><Toggle label={t("wheelVolume")} checked={prefs.gestures.wheelVolume} onChange={(v) => save(gesturePatch(prefs, "wheelVolume", v))} /></Row>
        <Row title={t("touch")} desc={t("touchDesc")}><Toggle label={t("touch")} checked={prefs.gestures.touch} onChange={(v) => save(gesturePatch(prefs, "touch", v))} /></Row>
      </Card>

      <Card as="section" aria-labelledby="inp-hotzone-h">
        <h3 id="inp-hotzone-h" className="inp-h">{t("hotzone")}</h3>
        <p className="inp-note">{t("hotzoneNote")}</p>
        <Row title={t("hotzoneWidth")}>
          <Slider label={t("hotzoneWidth")} min={L.widthPx.min} max={L.widthPx.max} step={L.widthPx.step} value={prefs.hotzone.widthPx} format={(n) => t("px", { n })} onChange={(n) => save(hotzonePatch(prefs, "widthPx", n))} />
        </Row>
        <Row title={t("hotzoneHeight")}>
          <Slider label={t("hotzoneHeight")} min={L.heightPx.min} max={L.heightPx.max} step={L.heightPx.step} value={prefs.hotzone.heightPx} format={(n) => t("px", { n })} onChange={(n) => save(hotzonePatch(prefs, "heightPx", n))} />
        </Row>
        <Row title={t("hotzoneDelay")} desc={t("hotzoneDelayDesc")}>
          <Slider label={t("hotzoneDelay")} min={L.delayMs.min} max={L.delayMs.max} step={L.delayMs.step} value={prefs.hotzone.delayMs} format={(n) => t("ms", { n })} onChange={(n) => save(hotzonePatch(prefs, "delayMs", n))} />
        </Row>
      </Card>

      </>}

      {part === "keyboard" && <Card as="section" aria-labelledby="inp-kbd-h">
        <h3 id="inp-kbd-h" className="inp-h">{t("keyboard")}</h3>
        <Row title={t("focusHotkey")} desc={t("focusHotkeyDesc")}>
          {status && !status.supported
            ? <span className="inp-warn" role="status">{t("focusUnsupported")}</span>
            : <HotkeyInput v={prefs.focusHotkey} vi={lang === "vi"} others={others.filter((o) => o.v)} failed={status?.failed ? [prefs.focusHotkey] : []} onChange={(v) => save({ focusHotkey: v })} />}
        </Row>
        {status?.failed && prefs.focusHotkey && <p className="inp-warn" role="alert">{t("focusFailed")}</p>}
      </Card>}
    </section>
  );
}
