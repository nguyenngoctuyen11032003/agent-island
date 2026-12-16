import { useEffect, useState } from "react";
import { useT, type Key } from "./i18n";
import { Icon } from "./icons";
import { api } from "./ipc-ns";
import type { IslandTabProps } from "./tabs-registry";
import { accessNote, relTime } from "./media-extras/notif-view";

interface NotifData { items: IslandNotificationItem[]; access: NotifAccessStatus }

/**
 * Tab "Thông báo" (Agent F): thông báo trong phiên (của Agent Island và, nếu bật, chép từ Windows).
 * Bấm thông báo Windows → mở app gửi (Windows không cho trả lời / bấm nút thay). Không lưu gì sau khi tắt app.
 */
export function NotificationsTab({ snap, now, setToast }: IslandTabProps) {
  const t = useT();
  const tk = (k: string) => t(k as Key);
  const data = snap.data.notifications as NotifData | undefined;
  const [mirror, setMirror] = useState<boolean | null>(null);
  const n = api("notif");
  const access = data?.access ?? "off";
  useEffect(() => { void n.access().then((a) => setMirror(a.mirror), () => setMirror(false)); }, [access]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div className="ntf-empty" role="status"><span className="fx-spin" /></div>;
  const items = [...data.items].sort((a, b) => b.at - a.at);
  const note = accessNote(mirror ?? false, access);
  const open = (x: IslandNotificationItem) => {
    if (x.source !== "windows") return;
    void n.open(x.id).then((ok) => { if (!ok) setToast(tk("notifications.error")); });
  };

  return (
    <div className="ntf">
      <header className="ntf-head">
        <h2>{tk("notifications.title")}</h2>
        {items.length > 0 && <button className="btn small" onClick={() => void n.clear()}>{tk("notifications.clearAll")}</button>}
      </header>
      {note && (
        <p className={`ntf-note ${note.tone}`} role={note.tone === "warn" ? "alert" : "status"}>
          {note.tone === "warn" && <Icon name="warn" size={13} />}
          <span>{tk(`notifications.${note.key}`)}</span>
          {note.key === "denied" && <button className="btn small" onClick={() => void n["open-settings"]()}>{tk("notifications.openWinSettings")}</button>}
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
            const rt = relTime(x.at, now);
            return (
              <li key={x.id} className={`ntf-item ${x.tone ?? ""}`}>
                <button className="ntf-main" onClick={() => open(x)} disabled={x.source !== "windows"} title={x.source === "windows" ? tk("notifications.openHint") : undefined}
                  aria-label={x.source === "windows" ? `${tk("notifications.open")}: ${x.app}` : undefined}>
                  <span className="ntf-app">{x.app}<i>{rt.n === undefined ? tk("notifications.now") : `${rt.n} ${tk("notifications.minAgo")}`}</i></span>
                  <b className="ntf-title">{x.title}</b>
                  {x.body && <span className="ntf-body">{x.body}</span>}
                </button>
                <button className="icon-btn ntf-x" onClick={() => void n.dismiss(x.id)} aria-label={tk("notifications.dismiss")} title={tk("notifications.dismiss")}>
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
