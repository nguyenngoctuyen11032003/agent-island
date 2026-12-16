import { useEffect, useState } from "react";
import type { Key } from "../i18n";
import { api } from "../ipc-ns";
import { Group, Row, TextIn, Toggle } from "../settings-ui";
import { parseList, setModule } from "./peeks";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Phần "Trung tâm thông báo" (Agent F), chèn vào cuối trang có sẵn "Thông báo & tập trung" (id "notify"): bật module, chép thông báo Windows (có đồng ý), nội dung, app bỏ qua, gửi thử. */
interface NotifF { mirrorWindows: boolean; mirrorConsent: boolean; showBody: boolean; mutedApps: string[] }
const DEF: NotifF = { mirrorWindows: false, mirrorConsent: false, showBody: true, mutedApps: [] };

function NotificationsSettings({ settings, t: tr, setFeature, setMsg, reload }: SettingsTabProps) {
  const t = (k: string) => tr(k as Key);
  const f: NotifF = { ...DEF, ...(settings.features.notifications as Partial<NotifF> | undefined) };
  const on = (settings.modules as Record<string, boolean> | undefined)?.notifications === true;
  const [asking, setAsking] = useState(false);
  const [access, setAccess] = useState<NotifAccessStatus | null>(null);
  const n = api("notif");
  useEffect(() => {
    let live = true;
    const poll = () => void n.access().then((a) => { if (live) setAccess(a.status); }, () => { if (live) setAccess(null); });
    poll();
    const id = setInterval(poll, 2000);
    return () => { live = false; clearInterval(id); };
  }, [on, f.mirrorWindows]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleModule = async (v: boolean) => { await setModule("notifications", v); reload(); };
  const mirror = async (v: boolean) => {
    if (v && !f.mirrorConsent) { setAsking(true); return; }
    await setFeature("notifications", { mirrorWindows: v });
  };
  const agree = async () => { await setFeature("notifications", { mirrorConsent: true, mirrorWindows: true }); setAsking(false); };
  const revoke = async () => { await setFeature("notifications", { mirrorConsent: false, mirrorWindows: false }); };
  const test = async () => setMsg((await n.test()) ? t("notifications.sent") : t("notifications.moduleOff"));
  const accessText = access === "Allowed" ? t("notifications.accessAllowed") : access === "Denied" ? t("notifications.accessDenied")
    : access === "starting" ? t("notifications.starting") : access === "error" ? t("notifications.error") : access === "unsupported" ? t("notifications.unsupported") : t("notifications.accessOther");

  return (
    <>
      <Group title={t("notifications.center")}>
        <Row title={t("notifications.enable")} desc={on ? undefined : t("notifications.moduleOff")}>
          <Toggle on={on} onChange={(v) => void toggleModule(v)} label={t("notifications.enable")} />
        </Row>
        <Row title={t("notifications.test")}>
          <button onClick={() => void test()} disabled={!on}>{t("notifications.test")}</button>
        </Row>
      </Group>

      <Group title={t("notifications.groupMirror")}>
        <Row title={t("notifications.mirror")} desc={t("notifications.mirrorDesc")}>
          <Toggle on={f.mirrorWindows} onChange={(v) => void mirror(v)} label={t("notifications.mirror")} />
        </Row>
        {asking && (
          <Row title={t("notifications.consentTitle")} desc={t("notifications.consentBody")} stack>
            <div className="pk-actions">
              <button className="primary" onClick={() => void agree()}>{t("notifications.agree")}</button>
              <button onClick={() => setAsking(false)}>{t("notifications.cancel")}</button>
            </div>
          </Row>
        )}
        {f.mirrorWindows && on && (
          <Row title={t("notifications.access")} desc={accessText}>
            {access === "Denied" && <button onClick={() => void n["open-settings"]()}>{t("notifications.openWinSettings")}</button>}
          </Row>
        )}
        {f.mirrorConsent && <Row title={t("notifications.consentTitle")}><button className="danger" onClick={() => void revoke()}>{t("notifications.revoke")}</button></Row>}
        <Row title={t("notifications.showBody")} desc={t("notifications.showBodyDesc")}>
          <Toggle on={f.showBody} onChange={(v) => void setFeature("notifications", { showBody: v })} label={t("notifications.showBody")} />
        </Row>
        <Row title={t("notifications.muted")} desc={t("notifications.mutedDesc")} stack>
          <TextIn v={f.mutedApps.join(", ")} placeholder="Discord, Zalo" onCommit={(s) => void setFeature("notifications", { mutedApps: parseList(s, false) })} />
        </Row>
        <Row title={t("notifications.tip")} />
      </Group>
    </>
  );
}

// id "notify": gộp vào trang có sẵn "Thông báo & tập trung" thay vì thêm một trang "Thông báo" thứ hai dễ nhầm.
export const tab: SettingsTabDef | null = { id: "notify", label: "notifications.page", icon: "bell", c1: "#ff7a59", c2: "#ff4d7e", Component: NotificationsSettings };
