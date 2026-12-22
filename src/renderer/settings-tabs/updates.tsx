import { useCallback, useEffect, useState } from "react";
import { api, onEvent } from "../ipc-ns";
import { trySave } from "../settings-model";
import { st as sst } from "../settings-i18n";
import { Group, Num, Row, Toggle } from "../settings-ui";
import { UpdateNotice, type ActionId } from "../UpdateNotice";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Trang Cài đặt "Cập nhật" (Agent G): trạng thái + hành động cập nhật, đồng ý kiểm tra định kỳ, thông tin app/tự khởi động/log. */
function UpdatesPage({ settings, lang, t, setFeature, setMsg, reload }: SettingsTabProps) {
  const [st, setSt] = useState<UpdateStatusView | null>(null);
  const [info, setInfo] = useState<PlatformInfo | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const f = (settings.features.updates ?? {}) as { intervalHours?: number; allowPrerelease?: boolean };
  const auto = (settings.modules as Record<string, boolean> | undefined)?.updater === true;

  const refreshInfo = useCallback(() => { api("platform").info().then(setInfo).catch((e: Error) => setLoadErr(e.message)); }, []);
  useEffect(() => {
    api("update").status().then(setSt).catch((e: Error) => setLoadErr(e.message));
    refreshInfo();
    return onEvent("update", "status", setSt);
  }, [refreshInfo]);
  // Trạng thái tự khởi động có thể đổi ở trang Chung: đọc lại khi cài đặt đổi.
  useEffect(refreshInfo, [settings.autostart, refreshInfo]);

  const act = async (id: ActionId) => {
    const u = api("update");
    try {
      const next = id === "check" ? await u.check() : id === "download" || id === "retry" ? await u.download() : id === "install" ? await u.install() : id === "openRelease" ? await u["open-release"]() : await u.dismiss();
      setSt(next);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const setAuto = (on: boolean) => trySave(() => window.island.invoke("settings:set", { modules: { updater: on } }), setMsg, sst(lang, "save.failed"), reload);
  const openLogs = async () => {
    const r = await api("platform")["open-logs"]();
    if (!r.ok && r.error) setMsg(r.error);
  };

  const as = info?.autostart;
  const asText = !as ? t("platform.loading") : as.actual === null ? `${t("platform.autostartUnknown")}${as.error ? `: ${as.error}` : ""}`
    : !as.inSync ? t("platform.autostartMismatch") : t(as.actual ? "platform.autostartOn" : "platform.autostartOff");

  return (
    <>
      <Group title={t("updates.groupStatus")}>
        <div className="upd-wrap">
          {loadErr ? <div className="upd-card upd-error" role="alert"><div className="upd-title">{t("updates.errOther")}</div><div className="upd-sub">{loadErr}</div></div>
            : st ? <UpdateNotice status={st} t={t} lang={lang} onAction={(id) => void act(id)} />
            : <div className="upd-card upd-skeleton" aria-busy="true">{t("platform.loading")}</div>}
        </div>
      </Group>
      <Group title={t("updates.groupAuto")}>
        <Row title={t("updates.autoTitle")} desc={t("updates.autoDesc")}><Toggle on={auto} onChange={(v) => void setAuto(v)} label="updater" /></Row>
        <Row title={t("updates.interval")}><Num v={f.intervalHours ?? 24} min={6} max={168} unit={t("updates.hours")} set={(n) => void setFeature("updates", { intervalHours: n })} /></Row>
        <Row title={t("updates.prerelease")} desc={t("updates.prereleaseDesc")}><Toggle on={!!f.allowPrerelease} onChange={(v) => void setFeature("updates", { allowPrerelease: v })} label="prerelease" /></Row>
        <Row title={t(info?.portable ? "updates.privacyPortable" : "updates.privacy")} desc={info?.feedHost || "github.com"} />
      </Group>
      <Group title={t("platform.group")}>
        <Row title={t("platform.version")} desc={info ? `${info.version} · ${t(info.packaged ? (info.portable ? "platform.portable" : "platform.packaged") : "platform.dev")} · Electron ${info.electron} · ${info.platform}-${info.arch}` : t("platform.loading")} />
        <Row title={t("platform.autostart")} desc={<span className={as && !as.inSync ? "err" : undefined}>{asText}</span>} />
        <Row title={t("platform.logs")} desc={t("platform.logsDesc")}><button type="button" onClick={() => void openLogs()}>{t("platform.openLogs")}</button></Row>
      </Group>
    </>
  );
}

export const tab: SettingsTabDef = { id: "updates", label: "updates.page", icon: "download", c1: "#7ee0a1", c2: "#26a85a", Component: UpdatesPage };
