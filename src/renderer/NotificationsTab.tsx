import { useEffect, useRef, useState } from "react";
import { isBareDomain } from "../core/web-sites";
import { AppIconSlot } from "./AppIcon";
import { Button, EmptyState, IconButton, Skeleton, useListMotion } from "./design";
import { ConfirmButton } from "./settings-ui";
import { useT, type Key } from "./i18n";
import { navigateFocus } from "./inbox/keys";
import { MoreMenu, type MoreMenuItem } from "./inbox/MoreMenu";
import { Icon } from "./icons";
import { api } from "./ipc-ns";
import type { IslandTabProps } from "./tabs-registry";
import { accessNote, relTime } from "./media-extras/notif-view";

interface NotifData { items: IslandNotificationItem[]; access: NotifAccessStatus; pending?: number }

/** Icon thật của app trước tên app. Có khóa icon thì luôn giữ đúng một ô (đang chờ: trống; không có ảnh: chuông) để tên không nhảy ngang. */
function FromIcon({ iconKey }: { iconKey?: string }) {
  if (!iconKey) return null;
  return <AppIconSlot iconKey={iconKey}><span className="app-icon app-icon-glyph" aria-hidden="true"><Icon name="bell" size={14} /></span></AppIconSlot>;
}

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
  const root = useRef<HTMLDivElement>(null);
  useListMotion(root, (data?.items ?? []).map((i) => i.id).join());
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
        {failed ? (
          <div className="ai-state ai-error" role="alert">
            <span className="ai-state-icon ai-tone-danger" aria-hidden="true"><Icon name="warn" size={24} /></span>
            <p className="ai-state-title">{tk("notifications.failed")}</p>
            <Button size="sm" onClick={() => void window.island.invoke("app:settings", "#notify")}>{tk("notifications.openSettings")}</Button>
          </div>
        ) : (
          <EmptyState icon="bell" title={tk("notifications.tabOff")} hint={tk("notifications.tabOffHint")}
            action={{ label: tk("notifications.turnOn"), onClick: () => void window.island.invoke("settings:set", { modules: { notifications: true } }).catch(() => setToast(tk("notifications.actionFailed"))) }} />
        )}
      </div>
    );
  }
  if (!data) return <div className="ntf"><Skeleton rows={3} label={tk("notifications.loading")} /></div>;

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
    <div ref={root} className="ntf" onKeyDown={(e) => { navigateFocus(e, root.current, ".ntf-main"); }}>
      <span className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{items.length > 0 ? `${items.length} ${tk("notifications.countLive")}` : ""}</span>
      {(items.length > 0 || (data.pending ?? 0) > 0) && (
        <header className="ntf-head">
          {(data.pending ?? 0) > 0 ? <span className="ntf-pending" role="status"><Icon name="moon" size={12} /><b>{data.pending}</b> {tk("notifications.pending")}</span> : <span />}
          {items.length > 0 && <ConfirmButton className="link" label={tk("notifications.clearAll")} confirm={tk("notifications.clearConfirm")} onConfirm={() => n.clear().catch(fail)} />}
        </header>
      )}
      {note && (
        <p className={`ntf-note ${note.tone}`} role={note.tone === "warn" ? "alert" : "status"}>
          {note.tone === "warn" && <Icon name="warn" size={14} />}
          <span>{tk(`notifications.${note.key}`)}</span>
          {note.key === "denied" && <Button size="sm" onClick={() => void n["open-settings"]().catch(fail)}>{tk("notifications.openWinSettings")}</Button>}
        </p>
      )}
      {items.length === 0 ? (
        <EmptyState icon="bell" title={tk("notifications.empty")} />
      ) : (
        <ul className="ntf-list" aria-label={tk("notifications.listLabel")}>
          {items.map((x) => {
            const win = x.source === "windows";
            // MỘT hành động chính hiện sẵn: chép mã (nếu có) hoặc mở ứng dụng; "Nhắc lại" (và "Mở" khi đã có nút Chép mã) nằm trong menu "…".
            const more: MoreMenuItem[] = [];
            if (x.hasCode && win) more.push({ id: "open", label: tk("notifications.openApp"), icon: "link", onSelect: () => open(x) });
            more.push({ id: "snooze", label: tk("notifications.snooze"), icon: "snooze", onSelect: () => snooze(x) });
            return (
              <li key={x.id} data-lm={x.id} className={`ntf-item ${x.tone ?? ""} ${x.vip ? "vip" : ""}`}>
                <button type="button" className="ntf-main" onClick={() => open(x)} disabled={!win} title={win ? tk("notifications.openHint") : undefined}
                  aria-label={win ? [`${tk("notifications.open")}: ${x.app}`, x.title, x.body].filter(Boolean).join(" — ") : undefined}>
                  <span className="ntf-app">
                    <span className="ntf-from"><FromIcon iconKey={x.iconKey} /><span className={isBareDomain(x.app) ? "ntf-name sens" : "ntf-name"} title={x.app}>{x.app}</span>{x.vip && <em className="ntf-vip">{tk("notifications.vipTag")}</em>}</span>
                    <i>{ago(x.at)}</i>
                  </span>
                  <b className="ntf-title sens" title={x.title}>{x.title}</b>
                  {x.body && <span className="ntf-body sens" title={x.body}>{x.body}</span>}
                </button>
                <div className="ntf-acts">
                  {x.hasCode ? <Button variant="primary" size="sm" icon="clip" onClick={() => copy(x)}>{tk("notifications.copyCode")}</Button>
                    : win && <Button size="sm" icon="link" onClick={() => open(x)}>{tk("notifications.openApp")}</Button>}
                  <MoreMenu label={tk("notifications.moreActions")} items={more} align="end" />
                  <IconButton icon="x" label={tk("notifications.dismiss")} onClick={() => void n.dismiss(x.id).catch(fail)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
