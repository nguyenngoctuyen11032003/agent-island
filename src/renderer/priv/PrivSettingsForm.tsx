import { Section, SettingRow, Slider, Toggle } from "../design";
import { OTP_TTL_MAX_MIN, type PrivSettings } from "../../core/m10-types";
import type { Tp } from "./i18n";

/** Cài đặt riêng tư: thời gian giữ OTP (1..OTP_TTL_MAX_MIN phút) và che số/mã khi chia sẻ màn hình. */
export function PrivSettingsForm({ t, settings, onSettings }: { t: Tp; settings: PrivSettings; onSettings(next: PrivSettings): void }) {
  return (
    <Section title={t("setTitle")}>
      <SettingRow label={t("setOtp")} description={t("setOtpDesc")}
        control={<Slider value={settings.otpTtlMin} min={1} max={OTP_TTL_MAX_MIN} step={1} label={t("setOtpAria")} format={(v) => t("setOtpUnit", { n: v })} onChange={(v) => onSettings({ ...settings, otpTtlMin: v })} />} />
      <SettingRow label={t("setMask")} description={t("setMaskDesc")}
        control={<Toggle checked={settings.maskOnShare} label={t("setMask")} onChange={(v) => onSettings({ ...settings, maskOnShare: v })} />} />
    </Section>
  );
}
