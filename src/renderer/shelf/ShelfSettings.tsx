import { useMemo } from "react";
import type { ShelfMode, ShelfSettings as ShelfCfg } from "../../core/m8-types";
import { Card, Segmented, SettingRow, Toggle } from "../design";
import { makeSh, type ShT } from "./i18n";

export interface ShelfSettingsProps {
  vi: boolean;
  /** settings.features.shelf đã gộp với mặc định. */
  settings: ShelfCfg;
  /** Lưu: nhận bản đầy đủ mới (người tích hợp gọi setFeature("shelf", next); bản vá một trường cũng hợp lệ vì mảnh cài đặt tự gộp + validate). */
  onSettings(next: ShelfCfg): void;
}

const CLEAN_PRESETS = [0, 30, 60, 240, 720, 1440, 10080] as const;
const COPY_PRESETS = [5, 10, 25, 50, 100, 250, 500, 1024, 2048] as const;

function minutesLabel(t: ShT, m: number): string {
  if (m === 0) return t("sNever");
  if (m % 1440 === 0) return t("sDays", { n: m / 1440 });
  if (m % 60 === 0) return t("sHours", { n: m / 60 });
  return t("sMinutes", { n: m });
}
const mbLabel = (t: ShT, mb: number) => (mb >= 1024 && mb % 1024 === 0 ? t("sGb", { n: mb / 1024 }) : t("sMb", { n: mb }));
/** Mức đang lưu nếu không nằm trong danh sách gợi ý vẫn phải hiện đúng (không âm thầm đổi giá trị). */
const withCurrent = (presets: readonly number[], cur: number) => (presets.includes(cur) ? [...presets] : [...presets, cur].sort((a, b) => a - b));

/**
 * Cài đặt › Công cụ › Shelf: bật, chế độ mặc định (giữ đường dẫn / sao chép), tự dọn, giới hạn MB không sao chép, hiện dung lượng.
 * Nhãn tiếng Việt/Anh tự chứa (makeSh). CSS: styles/shelf.css (tiền tố shf-).
 */
export function ShelfSettings({ vi, settings, onSettings }: ShelfSettingsProps) {
  const t = useMemo(() => makeSh(vi ? "vi" : "en"), [vi]);
  const set = (patch: Partial<ShelfCfg>) => onSettings({ ...settings, ...patch });
  return (
    <Card as="section" aria-labelledby="shf-set-title" className="shf-settings">
      <h3 id="shf-set-title" className="shf-set-title">{t("sTitle")}</h3>
      <p className="shf-set-note">{t("sIntro")}</p>
      <SettingRow label={t("sEnabled")} description={t("sEnabledDesc")} control={<Toggle checked={settings.enabled} onChange={(v) => set({ enabled: v })} label={t("sEnabled")} />} />
      <SettingRow label={t("sMode")} description={t("sModeDesc")} disabled={!settings.enabled}
        control={<Segmented<ShelfMode> label={t("sMode")} size="sm" disabled={!settings.enabled} value={settings.mode} onChange={(v) => set({ mode: v })}
          options={[{ value: "path", label: t("modePath") }, { value: "copy", label: t("modeCopy") }]} />} />
      <SettingRow label={t("sAutoClean")} description={t("sAutoCleanDesc")} controlId="shf-set-clean" disabled={!settings.enabled}
        control={<select id="shf-set-clean" aria-label={t("sAutoClean")} className="shf-select" disabled={!settings.enabled} value={settings.autoCleanMinutes} onChange={(e) => set({ autoCleanMinutes: Number(e.currentTarget.value) })}>
          {withCurrent(CLEAN_PRESETS, settings.autoCleanMinutes).map((m) => <option key={m} value={m}>{minutesLabel(t, m)}</option>)}
        </select>} />
      <SettingRow label={t("sMaxCopy")} description={t("sMaxCopyDesc")} controlId="shf-set-max" disabled={!settings.enabled}
        control={<select id="shf-set-max" aria-label={t("sMaxCopy")} className="shf-select" disabled={!settings.enabled} value={settings.maxCopyMB} onChange={(e) => set({ maxCopyMB: Number(e.currentTarget.value) })}>
          {withCurrent(COPY_PRESETS, settings.maxCopyMB).map((m) => <option key={m} value={m}>{mbLabel(t, m)}</option>)}
        </select>} />
      <SettingRow label={t("sShowSize")} description={t("sShowSizeDesc")} control={<Toggle checked={settings.showSize} onChange={(v) => set({ showSize: v })} label={t("sShowSize")} />} />
    </Card>
  );
}
