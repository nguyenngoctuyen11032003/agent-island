import { useEffect, useRef, useState } from "react";
import type { FocusSettings as FocusSettingsValue } from "../../core/m8-types";
import { Card, SettingRow, Toggle } from "../design";
import { isRealKey } from "../i18n/ime";
import { makeTl, type Tl } from "./i18n";
import { MAX_APPS, appsToText, parseAppsText } from "./model";

export interface FocusSettingsProps {
  /** true = tiếng Việt, false = tiếng Anh. */
  vi: boolean;
  /** settings.features.focus (đã gộp với mặc định). */
  settings: FocusSettingsValue;
  /** Lưu toàn bộ mảnh cài đặt mới (setFeature("focus", next)). */
  onSettings(next: FocusSettingsValue): void;
}

const GOAL_MAX = 1440;

/** Thuần (test được bằng renderToStaticMarkup): nhận `t` đã dựng. */
export function FocusSettingsView({ t, settings, onSettings }: { t: Tl; settings: FocusSettingsValue; onSettings(next: FocusSettingsValue): void }) {
  const [text, setText] = useState(() => appsToText(settings.blockApps));
  const [goal, setGoal] = useState(() => String(settings.dailyGoalMin));
  // Hai ô gõ chỉ lưu khi rời ô / Enter / đóng trang: lưu mỗi phím là một lần ghi đĩa đồng bộ ở main, gõ bị khựng.
  const dirty = useRef({ text: false, goal: false });
  // Đồng bộ khi cài đặt đổi từ nơi khác (nhập xong ở đây thì parse lại cho cùng kết quả, không ghi đè khi đang gõ).
  useEffect(() => { if (!dirty.current.text) setText((cur) => (parseAppsText(cur).join("\n") === settings.blockApps.join("\n") ? cur : appsToText(settings.blockApps))); }, [settings.blockApps]);
  useEffect(() => { if (!dirty.current.goal) setGoal(String(settings.dailyGoalMin)); }, [settings.dailyGoalMin]);
  const set = (patch: Partial<FocusSettingsValue>) => onSettings({ ...settings, ...patch });
  /** Lưu phần đang gõ dở, gộp cả hai ô vào một lần lưu (ô trống hoặc không phải số: trả lại giá trị cũ). */
  const commit = () => {
    const patch: Partial<FocusSettingsValue> = {};
    if (dirty.current.goal) {
      const n = goal.trim() ? Number(goal) : NaN;
      const next = Number.isFinite(n) ? Math.max(0, Math.min(GOAL_MAX, Math.round(n))) : settings.dailyGoalMin;
      setGoal(String(next));
      if (next !== settings.dailyGoalMin) patch.dailyGoalMin = next;
    }
    if (dirty.current.text) {
      const next = parseAppsText(text);
      if (next.join("\n") !== settings.blockApps.join("\n")) patch.blockApps = next;
    }
    dirty.current = { text: false, goal: false };
    if (Object.keys(patch).length) set(patch);
  };
  const flush = useRef(commit);
  flush.current = commit;
  useEffect(() => {
    const on = () => flush.current();
    window.addEventListener("beforeunload", on);
    return () => { window.removeEventListener("beforeunload", on); on(); };
  }, []);
  const apps = parseAppsText(text);
  return (
    <section className="fcs-settings" aria-labelledby="fcs-s-title">
      <h3 id="fcs-s-title" className="fcs-title">{t("sTitle")}</h3>
      <p className="fcs-note">{t("sIntro")}</p>
      <Card as="section">
        <SettingRow label={t("sEnabled")} description={t("sEnabledDesc")} control={<Toggle label={t("sEnabled")} checked={settings.enabled} onChange={(v) => set({ enabled: v })} />} />
        <SettingRow label={t("sMute")} description={t("sMuteDesc")} disabled={!settings.enabled} control={<Toggle label={t("sMute")} checked={settings.muteNotifications} disabled={!settings.enabled} onChange={(v) => set({ muteNotifications: v })} />} />
        <SettingRow label={t("sAuto")} description={t("sAutoDesc")} disabled={!settings.enabled} control={<Toggle label={t("sAuto")} checked={settings.autoBreak} disabled={!settings.enabled} onChange={(v) => set({ autoBreak: v })} />} />
        <SettingRow label={t("sAsk")} description={t("sAskDesc")} disabled={!settings.enabled} control={<Toggle label={t("sAsk")} checked={settings.askTask} disabled={!settings.enabled} onChange={(v) => set({ askTask: v })} />} />
        <SettingRow label={t("sWeekly")} description={t("sWeeklyDesc")} disabled={!settings.enabled} control={<Toggle label={t("sWeekly")} checked={settings.weeklyStats} disabled={!settings.enabled} onChange={(v) => set({ weeklyStats: v })} />} />
        <SettingRow label={t("sGoal")} description={t("sGoalDesc")} disabled={!settings.enabled} controlId="fcs-goal"
          control={<span className="fcs-goal-ctl"><input id="fcs-goal" aria-label={t("sGoal")} className="fcs-input fcs-input-num" type="number" inputMode="numeric" min={0} max={GOAL_MAX} step={5} value={goal} disabled={!settings.enabled}
            onChange={(e) => { dirty.current.goal = true; setGoal(e.target.value); }} onBlur={commit} onKeyDown={(e) => { if (isRealKey(e)) e.currentTarget.blur(); }} /><span className="fcs-unit">{t("sGoalUnit")}</span></span>} />
        <SettingRow label={t("sBlock")} description={t("sBlockDesc")} disabled={!settings.enabled} controlId="fcs-block" control={<span className="fcs-note">{t("sBlockCount", { n: apps.length, max: MAX_APPS })}</span>}>
          <textarea id="fcs-block" aria-label={t("sBlock")} className="fcs-input fcs-textarea" rows={4} value={text} placeholder={t("sBlockPlaceholder")} spellCheck={false} autoComplete="off" disabled={!settings.enabled}
            onChange={(e) => { dirty.current.text = true; setText(e.target.value); }} onBlur={commit} />
          <span className="fcs-note">{t("sBlockNote")}</span>
        </SettingRow>
      </Card>
      <p className="fcs-note">{t("sPrivacy")}</p>
    </section>
  );
}

/** Cài đặt › Công cụ › Tập trung. Người tích hợp ráp: <FocusSettings vi settings={features.focus} onSettings={(n) => setFeature("focus", n)} /> và nạp focus.css. */
export function FocusSettings({ vi, settings, onSettings }: FocusSettingsProps) {
  return <FocusSettingsView t={makeTl(vi ? "vi" : "en")} settings={settings} onSettings={onSettings} />;
}
