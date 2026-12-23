import { useEffect, useState } from "react";
import { VIP_SUGGESTIONS } from "../../core/notif-rules";
import type { Key } from "../i18n";
import { api } from "../ipc-ns";
import { trySave } from "../settings-model";
import { st as sst } from "../settings-i18n";
import { setVisibleInterval } from "../visible-interval";
import { Icon } from "../icons";
import { Group, Row, TextIn, Toggle } from "../settings-ui";
import { parseList, setModule } from "./peeks";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Phần "Trung tâm thông báo" (Agent F), chèn vào cuối trang có sẵn "Thông báo & tập trung" (id "notify"): bật module, chép thông báo Windows (có đồng ý), nội dung, app bỏ qua, gửi thử. */
interface NotifF { mirrorWindows: boolean; mirrorConsent: boolean; showBody: boolean; mutedApps: string[]; vipList: string[]; vipBreakDnd: boolean; missedSummary: boolean; remindersBreakDnd: boolean }
const DEF: NotifF = { mirrorWindows: false, mirrorConsent: false, showBody: true, mutedApps: [], vipList: [], vipBreakDnd: true, missedSummary: true, remindersBreakDnd: true };

function NotificationsSettings({ settings, lang, t: tr, setFeature, setMsg, reload }: SettingsTabProps) {
  const t = (k: string) => tr(k as Key);
  const f: NotifF = { ...DEF, ...(settings.features.notifications as Partial<NotifF> | undefined) };
  const on = (settings.modules as Record<string, boolean> | undefined)?.notifications === true;
  const [asking, setAsking] = useState(false);
  const [access, setAccess] = useState<NotifAccessStatus | null>(null);
  const n = api("notif");
  useEffect(() => {
    let live = true;
    const poll = () => void n.access().then((a) => { if (live) setAccess(a.status); }, () => { if (live) setAccess(null); });
    // setVisibleInterval chạy poll ngay rồi mỗi 2 s, và dừng hẳn khi cửa sổ Cài đặt bị ẩn/thu nhỏ.
    const stop = setVisibleInterval(poll, 2000);
    return () => { live = false; stop(); };
  }, [on, f.mirrorWindows]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleModule = (v: boolean) => trySave(() => setModule("notifications", v), setMsg, sst(lang, "save.failed"), reload);
  const mirror = async (v: boolean) => {
    if (v && !f.mirrorConsent) { setAsking(true); return; }
    await setFeature("notifications", { mirrorWindows: v });
  };
  const agree = async () => { await setFeature("notifications", { mirrorConsent: true, mirrorWindows: true }); setAsking(false); };
  const revoke = async () => { await setFeature("notifications", { mirrorConsent: false, mirrorWindows: false }); };
  const has = (v: string) => f.vipList.some((x) => x.toLowerCase() === v.toLowerCase());
  const toggleVip = (v: string) => void setFeature("notifications", { vipList: has(v) ? f.vipList.filter((x) => x.toLowerCase() !== v.toLowerCase()) : [...f.vipList, v] });
  const test = async () => setMsg((await n.test().catch(() => false)) ? t("notifications.sent") : t("notifications.moduleOff"));
  const accessText = access === "Allowed" ? t("notifications.accessAllowed") : access === "Denied" ? t("notifications.accessDenied")
    : access === "starting" ? t("notifications.starting") : access === "error" ? t("notifications.error") : access === "unsupported" ? t("notifications.unsupported") : t("notifications.accessOther");

  return (
    <>
      <Group title={t("notifications.center")}>
        <Row title={t("notifications.enable")}>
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
        <Row note title={t("notifications.tip")} />
      </Group>

      <Group title={t("notifications.groupVip")}>
        <Row title={t("notifications.vipList")} desc={t("notifications.vipListDesc")} stack>
          <TextIn v={f.vipList.join(", ")} placeholder="Teams, Outlook, Alex" onCommit={(s) => void setFeature("notifications", { vipList: parseList(s, false) })} />
          <div className="pk-actions ntf-sugg" role="group" aria-label={t("notifications.vipSuggest")}>
            <span className="muted">{t("notifications.vipSuggest")}:</span>
            {VIP_SUGGESTIONS.map((v) => (
              <button key={v} className={has(v) ? "primary" : ""} aria-pressed={has(v)} onClick={() => toggleVip(v)}><Icon name={has(v) ? "tick" : "plus"} size={12} /> {v}</button>
            ))}
          </div>
        </Row>
        <Row title={t("notifications.vipBreak")} desc={t("notifications.vipBreakDesc")}>
          <Toggle on={f.vipBreakDnd} onChange={(v) => void setFeature("notifications", { vipBreakDnd: v })} label={t("notifications.vipBreak")} />
        </Row>
        <Row title={t("notifications.missed")} desc={t("notifications.missedDesc")}>
          <Toggle on={f.missedSummary} onChange={(v) => void setFeature("notifications", { missedSummary: v })} label={t("notifications.missed")} />
        </Row>
        <Row title={t("notifications.remindBreak")} desc={t("notifications.remindBreakDesc")}>
          <Toggle on={f.remindersBreakDnd} onChange={(v) => void setFeature("notifications", { remindersBreakDnd: v })} label={t("notifications.remindBreak")} />
        </Row>
        <Row note title={t("notifications.otpNote")} />
      </Group>
    </>
  );
}

// id "notify": gộp vào trang có sẵn "Thông báo & tập trung" thay vì thêm một trang "Thông báo" thứ hai dễ nhầm.
export const tab: SettingsTabDef | null = { id: "notify", label: "notifications.page", icon: "bell", c1: "#ff7a59", c2: "#ff4d7e", Component: NotificationsSettings };
