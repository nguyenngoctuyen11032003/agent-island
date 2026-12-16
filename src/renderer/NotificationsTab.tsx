import { useEffect, useState } from "react";
import { useT, type Key } from "./i18n";
import { Icon } from "./icons";
import { api } from "./ipc-ns";
import type { IslandTabProps } from "./tabs-registry";
import { accessNote, relTime } from "./media-extras/notif-view";

interface NotifData { items: IslandNotificationItem[]; access: NotifAccessStatus; pending?: number }

/**
 * Tab "Thông báo" (Agent F): thông báo trong phiên (của Agent Island và, nếu bật, chép từ Windows).
 * Hành động nhanh: Mở app (Windows không cho trả lời / bấm nút thay), Chép mã OTP, Nhắc lại sau 15 phút.
 * Không lưu gì sau khi tắt app. Tiêu đề trang do thanh đầu dock hiện (không lặp lại ở đây).
 */
export function NotificationsTab({ snap, now, setToast }: IslandTabProps) {
  const t = useT();
  const tk = (k: string) => t(k as Key);
  const data = snap.data.notifications as NotifData | undefined;
  const [mirror, setMirror] = useState<boolean | null>(null);
  const n = api("notif");
  const access = data?.access ?? "off";
  const moduleOn = snap.settings.modules.notifications === true;
  const status = snap.moduleInfo?.notifications?.status;
  // Trả lời thiếu (feature chưa sẵn sàng) coi như chưa bật chép: không ném lỗi trong .then.
  useEffect(() => { if (moduleOn) void Promise.resolve().then(() => n.access()).then((a) => setMirror(a?.mirror === true), () => setMirror(false)); }, [access, moduleOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Module tắt / lỗi: nói rõ thay vì quay mãi (giống tab Điều khiển).
  if (!moduleOn || status === "error" || (!data && status === "off")) {
    const failed = moduleOn && status === "error";
    return (
      <div className="ntf">
        <div className="ntf-empty" role="status">
          <Icon name="bell" size={22} />
          <span>{tk(failed ? "notifications.failed" : "notifications.tabOff")}</span>
          {failed
            ? <button className="btn small" onClick={() => void window.island.invoke("app:settings", "#notify")}>{tk("notifications.openSettings")}</button>
            : <button className="btn small primary" onClick={() => void window.island.invoke("settings:set", { modules: { notifications: true } }).catch(() => setToast(tk("notifications.actionFailed")))}>{tk("notifications.turnOn")}</button>}
        </div>
      </div>
    );
  }
  if (!data) return <div className="ntf"><div className="ntf-empty" role="status" aria-busy="true"><span className="fx-spin" /></div></div>;

  const items = [...(data.items ?? [])].sort((a, b) => b.at - a.at);
  // Chưa biết công tắc chép (đang hỏi main): chưa hiện dòng trạng thái, tránh chớp "chưa bật chép" rồi biến mất.
  const note = mirror === null ? null : accessNote(mirror, access);
  const fail = () => setToast(tk("notifications.actionFailed"));
  const ago = (at: number) => { const r = relTime(at, now); return r.n === undefined ? tk("notifications.now") : `${r.n} ${tk(`notifications.${r.unit}Ago`)}`; };
  const open = (x: IslandNotificationItem) => {
    if (x.source !== "windows") return;
    void n.open(x.id).then((ok) => { if (!ok) fail(); }, fail);
  };
  const copy = (x: IslandNotificationItem) => void n["copy-code"](x.id).then((ok) => setToast(tk(ok ? "notifications.codeCopied" : "notifications.codeGone")), fail);
  const snooze = (x: IslandNotificationItem) => void n.snooze(x.id).then((ok) => setToast(tk(ok ? "notifications.snoozed" : "notifications.actionFailed")), fail);

  return (
    <div className="ntf">
      {(items.length > 0 || (data.pending ?? 0) > 0) && (
        <header className="ntf-head">
          {(data.pending ?? 0) > 0 ? <span className="ntf-pending" role="status"><Icon name="moon" size={12} /><b>{data.pending}</b> {tk("notifications.pending")}</span> : <span />}
          {items.length > 0 && <button className="btn small" onClick={() => void n.clear().catch(fail)}>{tk("notifications.clearAll")}</button>}
        </header>
      )}
      {note && (
        <p className={`ntf-note ${note.tone}`} role={note.tone === "warn" ? "alert" : "status"}>
          {note.tone === "warn" && <Icon name="warn" size={13} />}
          <span>{tk(`notifications.${note.key}`)}</span>
          {note.key === "denied" && <button className="btn small" onClick={() => void n["open-settings"]().catch(fail)}>{tk("notifications.openWinSettings")}</button>}
        </p>
      )}
      {items.length === 0 ? (
        <div className="ntf-empty">
          <Icon name="bell" size={22} />
          <b>{tk("notifications.empty")}</b>
          <span>{tk("notifications.emptyHint")}</span>
        </div>
      ) : (
        <ul className="ntf-list">
          {items.map((x) => {
            return (
              <li key={x.id} className={`ntf-item ${x.tone ?? ""} ${x.vip ? "vip" : ""}`}>
                <div className="ntf-col">
                  <button className="ntf-main" onClick={() => open(x)} disabled={x.source !== "windows"} title={x.source === "windows" ? tk("notifications.openHint") : undefined}
                    aria-label={x.source === "windows" ? `${tk("notifications.open")}: ${x.app}` : undefined}>
                    <span className="ntf-app">
                      <span className="ntf-from"><span className="ntf-name" title={x.app}>{x.app}</span>{x.vip && <em className="ntf-vip">{tk("notifications.vipTag")}</em>}</span>
                      <i>{ago(x.at)}</i>
                    </span>
                    <b className="ntf-title sens" title={x.title}>{x.title}</b>
                    {x.body && <span className="ntf-body sens" title={x.body}>{x.body}</span>}
                  </button>
                  <div className="ntf-acts">
                    {x.hasCode && <button className="btn small primary" onClick={() => copy(x)}><Icon name="clip" size={12} />{tk("notifications.copyCode")}</button>}
                    {x.source === "windows" && <button className="btn small" onClick={() => open(x)}><Icon name="link" size={12} />{tk("notifications.openApp")}</button>}
                    <button className="btn small" onClick={() => snooze(x)}><Icon name="timer" size={12} />{tk("notifications.snooze")}</button>
                  </div>
                </div>
                <button className="icon-btn round ntf-x" onClick={() => void n.dismiss(x.id).catch(fail)} aria-label={tk("notifications.dismiss")} title={tk("notifications.dismiss")}>
                  <Icon name="x" size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
