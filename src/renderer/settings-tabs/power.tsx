import { useEffect, useState } from "react";
import { POWER_MODES, powerOf, sanitizePowerMode, type PowerMode, type PowerState } from "../../core/power";
import type { Key } from "../i18n";
import { trySave } from "../settings-model";
import { st as sst } from "../settings-i18n";
import { Group, Row } from "../settings-ui";
import { setVisibleInterval } from "../visible-interval";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Chung › Pin & hiệu năng: chế độ tiết kiệm pin (Tự động / Luôn bật / Tắt) + trạng thái hiện tại.
 * Lưu vào settings.powerSaver (main kiểm lại bằng sanitizePowerMode). Trạng thái đọc từ snapshot (data.power).
 */
const LABEL: Record<PowerMode, string> = { auto: "peeks.saverAuto", on: "peeks.saverOn", off: "peeks.saverOff" };

function PowerSettings({ settings, lang, t: tr, setMsg, reload }: SettingsTabProps) {
  const t = (k: string) => tr(k as Key);
  const mode = sanitizePowerMode(settings.powerSaver);
  const [st, setSt] = useState<PowerState | undefined>();
  useEffect(() => {
    let alive = true;
    const load = () => void window.island.invoke<{ data?: Record<string, unknown> }>("state:get").then((s) => { if (alive) setSt(powerOf(s?.data?.power)); }, () => undefined);
    const stop = setVisibleInterval(load, 5000);
    return () => { alive = false; stop(); };
  }, [mode]);
  const set = (m: PowerMode) => trySave(() => window.island.invoke("settings:set", { powerSaver: m }), setMsg, sst(lang, "save.failed"), reload);
  const facts = st ? [st.onBattery ? t("peeks.saverOnBattery") : t("peeks.saverOnAc"), st.pct !== undefined ? `${t("peeks.saverBattery")} ${st.pct}%` : ""].filter(Boolean).join(" · ") : "";
  return (
    <Group title={t("peeks.saverGroup")}>
      <Row title={t("peeks.saverMode")} desc={t("peeks.saverDesc")}>
        <select value={mode} onChange={(e) => void set(sanitizePowerMode(e.target.value, mode))} aria-label={t("peeks.saverMode")}>
          {POWER_MODES.map((m) => <option key={m} value={m}>{t(LABEL[m])}</option>)}
        </select>
      </Row>
      {st && <Row title={st.saving ? t("peeks.saverStatusOn") : t("peeks.saverStatusOff")} desc={facts || undefined} />}
    </Group>
  );
}

export const tab: SettingsTabDef | null = { id: "general", label: "peeks.saverGroup", icon: "battery", c1: "#3ddc84", c2: "#1f9d55", Component: PowerSettings };
