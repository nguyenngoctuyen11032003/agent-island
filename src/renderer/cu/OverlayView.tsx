// Overlay "Trợ lý đang điều khiển máy" — thành phần THUẦN (props → giao diện), để test bằng render tĩnh.
// Cửa sổ do main dựng (luôn trên cùng, không lọt vào ảnh chụp); trang này chỉ gọi approve/session-stop qua props.
import { prettyAccelerator } from "../../core/hotkey";
import { Button, Chip } from "../design";
import { Icon } from "../icons";
import type { CuT } from "./i18n";
import { clip, fill, fmtClock, overlayMode, promptOf, promptSecondsLeft, reasonKeys, remainingOf, riskKey, riskTone, stopKey, type CuOverlayStatus } from "./model";

export interface OverlayViewProps {
  t: CuT;
  status: CuOverlayStatus | null;
  /** Đồng hồ cục bộ (ms epoch) cho đếm ngược. */
  now: number;
  /** Đã qua độ trễ chống bấm nhầm của thẻ hiện tại? */
  allowReady: boolean;
  onApprove(id: string, decision: "allow" | "deny"): void;
  onStop(): void;
}

const isMac = false;

/** "Ứng dụng: Zalo · Cửa sổ: Thắng": người dùng phải thấy ngay trợ lý sắp thao tác ở đâu. Tên cửa sổ trùng tên ứng dụng thì không lặp lại. */
function appLine(t: CuT, app: { name: string; window: string }): string {
  const name = app.name || app.window, w = app.window && app.window.toLowerCase() !== name.toLowerCase() ? app.window : "";
  return w ? fill(t("cu.ovAppWindow"), { a: name, w: clip(w, 60) }) : fill(t("cu.ovApp"), { a: name });
}

export function OverlayView({ t, status, now, allowReady, onApprove, onStop }: OverlayViewProps) {
  const mode = overlayMode(status);
  if (mode === "hidden" || !status) return <div className="cuo" data-mode="hidden" />;
  const s = status.session;
  const p = promptOf(status);
  const hotkey = status.hotkey ? prettyAccelerator(status.hotkey, isMac) : "";

  if (mode === "stopped" && s) {
    return (
      <div className="cuo" data-mode="stopped">
        <div className="cuo-card cuo-pill" role="status">
          <span className="cuo-glyph" aria-hidden="true"><Icon name="stop" size={16} /></span>
          <div className="cuo-main">
            <div className="cuo-title">{t("cu.ovStoppedTitle")}</div>
            <div className="cuo-sub">{s.stopReason ? t(stopKey(s.stopReason)) : ""}</div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "propose" && p) {
    const mins = p.minutes ?? 30;
    return (
      <div className="cuo" data-mode="propose">
        <div className="cuo-card cuo-sheet" role="alertdialog" aria-labelledby="cuo-h" aria-describedby="cuo-d">
          <div className="cuo-head"><span className="cuo-glyph" aria-hidden="true"><Icon name="shield" size={16} /></span><div id="cuo-h" className="cuo-title cuo-wrap">{fill(t("cu.ovProposeTitle"), { n: mins })}</div></div>
          <p id="cuo-d" className="cuo-body">{t("cu.ovProposeBody")}</p>
          <div className="cuo-foot">
            <Button size="sm" variant="secondary" autoFocus onClick={() => onApprove(p.id, "deny")}>{t("cu.ovDecline")}</Button>
            <Button size="sm" variant="primary" disabled={!allowReady} onClick={() => onApprove(p.id, "allow")}>{t("cu.ovStart")}</Button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "paused" && s) {
    const rid = p?.kind === "resume" ? p.id : null;
    return (
      <div className="cuo" data-mode="paused">
        <div className="cuo-card cuo-sheet" role="alertdialog" aria-labelledby="cuo-h" aria-describedby="cuo-d">
          <div className="cuo-head"><span className="cuo-glyph cuo-warn" aria-hidden="true"><Icon name="pause" size={16} /></span><div id="cuo-h" className="cuo-title cuo-wrap">{t("cu.ovPausedTitle")}</div></div>
          <p id="cuo-d" className="cuo-body">{t("cu.ovPausedBody")}</p>
          <div className="cuo-foot">
            <Button size="sm" variant="danger" autoFocus onClick={() => (rid ? onApprove(rid, "deny") : onStop())}>{t("cu.ovStop")}</Button>
            <Button size="sm" variant="primary" disabled={!rid || !allowReady} onClick={() => rid && onApprove(rid, "allow")}>{t("cu.ovContinue")}</Button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "ask" && p) {
    const secs = promptSecondsLeft(p, now);
    const reasons = reasonKeys(p.reasons);
    return (
      <div className="cuo" data-mode="ask">
        <div className="cuo-card cuo-sheet" role="alertdialog" aria-labelledby="cuo-h" aria-describedby="cuo-d">
          <div className="cuo-head">
            <div id="cuo-h" className="cuo-cap">{t("cu.ovAskTitle")}</div>
            <Chip tone={riskTone(p.risk)}>{t(riskKey(p.risk))}</Chip>
          </div>
          <div id="cuo-d" className="cuo-ask">
            <div className="cuo-act" title={p.title}>{clip(p.title, 200)}</div>
            {p.app && <div className="cuo-app" title={p.app.window || p.app.name}>{appLine(t, p.app)}</div>}
            {p.to !== undefined && <div className="cuo-app cuo-to" title={p.to || undefined}>{p.to ? fill(t("cu.ovTo"), { f: p.to }) : t("cu.ovToUnknown")}</div>}
            <div className="cuo-why">{reasons.map((k) => t(k)).join(" ")}</div>
            {p.steps && p.steps.length > 0 && (
              <ol className="cuo-steps" aria-label={t("cu.ovSteps")}>
                {p.steps.map((st, i) => <li key={i}>{clip(st, 260)}</li>)}
                {(p.moreSteps ?? 0) > 0 && <li className="cuo-more">{fill(t("cu.ovMoreSteps"), { n: p.moreSteps ?? 0 })}</li>}
              </ol>
            )}
            {p.preview !== null && p.preview !== "" && <div className={p.preview.length > 200 ? "cuo-pre cuo-long" : "cuo-pre"}><span className="cuo-cap">{t(p.previewOf === "send" ? "cu.ovPreviewSend" : p.previewOf === "delete" ? "cu.ovPreviewDelete" : "cu.ovPreview")}</span> <code>{clip(p.preview, 600)}</code></div>}
            {p.preview === null && p.previewOf === "send" && <div className="cuo-pre">{t("cu.ovNoPreview")}</div>}
            {p.preview === null && p.textLength !== null && <div className="cuo-pre">{fill(t("cu.ovHidden"), { n: p.textLength })}</div>}
          </div>
          <div className="cuo-foot cuo-foot-between">
            <span className="cuo-cap" role="timer" aria-live="off">{fill(t("cu.ovAutoDeny"), { s: secs })}</span>
            <span className="cuo-btns">
              <Button size="sm" variant="secondary" autoFocus onClick={() => onApprove(p.id, "deny")}>{t("cu.ovDeny")}</Button>
              <Button size="sm" variant="primary" disabled={!allowReady} onClick={() => onApprove(p.id, "allow")}>{t("cu.ovAllow")}</Button>
            </span>
          </div>
        </div>
      </div>
    );
  }

  // pill: armed | running
  const left = remainingOf(s, now);
  const current = s?.current ?? null;
  return (
    <div className="cuo" data-mode="pill">
      <div className="cuo-card cuo-pill" role="status" aria-label={t("cu.ovTitle")}>
        <span className="cuo-dot" data-state={s?.state ?? "armed"} aria-hidden="true" />
        <div className="cuo-main">
          <div className="cuo-row">
            <div className="cuo-title">{s?.state === "armed" ? t("cu.ovArmedTitle") : t("cu.ovTitle")}</div>
            <span className="cuo-time" aria-label={fill(t("cu.ovLeft"), { t: fmtClock(left) })}>{fmtClock(left)}</span>
          </div>
          <div className="cuo-sub" title={current ?? undefined}>{current ? clip(current, 160) : t(s && s.actionCount > 0 ? "cu.ovNext" : "cu.ovWaiting")}</div>
          {hotkey && <div className="cuo-hk">{t("cu.ovStopHotkey")}: <kbd>{hotkey}</kbd> {t("cu.ovStopEsc")}</div>}
        </div>
        <Button size="sm" variant="danger" className="cuo-stop" icon="stop" onClick={onStop} title={hotkey ? `${t("cu.ovStop")} (${hotkey})` : t("cu.ovStop")}>{t("cu.ovStop")}</Button>
      </div>
    </div>
  );
}
