// Thẻ duyệt MỘT việc rủi ro cao (gửi, xóa, trả tiền, mật khẩu…), hiện ngay trong bong bóng chat. CuApprovalCard THUẦN (props → giao diện),
// CuApproval giữ đồng hồ và IPC. Nội dung đang được duyệt không bao giờ bị cắt dòng: dài quá thì phần giữa cuộn, hàng nút đứng yên.
import { useContext, useEffect, useMemo, useState } from "react";
import type { CuPromptView } from "../../core/cu/types";
import { askCategory } from "../../core/voice-approval";
import { LangContext } from "../i18n";
import { cuClient } from "./client";
import { makeCuT, type CuT } from "./i18n";
import { APPROVE_DELAY_MS, clip, fill, promptSecondsLeft, reasonKeys, riskKey } from "./model";

/** "Ứng dụng: Zalo · Cửa sổ: Thắng": người dùng phải thấy ngay trợ lý sắp thao tác ở đâu. Tên cửa sổ trùng tên ứng dụng thì không lặp lại. */
function appLine(t: CuT, app: { name: string; window: string }): string {
  const name = app.name || app.window, w = app.window && app.window.toLowerCase() !== name.toLowerCase() ? app.window : "";
  return w ? fill(t("cu.askAppWindow"), { a: name, w: clip(w, 200) }) : fill(t("cu.askApp"), { a: name });
}

export interface CuApprovalCardProps {
  t: CuT;
  prompt: CuPromptView;
  /** Đồng hồ cục bộ (ms epoch) cho đếm ngược. */
  now: number;
  /** Đã qua độ trễ chống bấm nhầm của thẻ này? */
  allowReady: boolean;
  onApprove(id: string, decision: "allow" | "deny"): void;
}

export function CuApprovalCard({ t, prompt: p, now, allowReady, onApprove }: CuApprovalCardProps) {
  const cat = p.voiceHint ? askCategory(p.reasons) : null;
  const say = p.voiceHint ? t(cat ? `cu.askSay_${cat}` : "cu.askSay") : "";
  return (
    <div className="ocb-perm ocb-ask" data-hit="" role="alertdialog" aria-labelledby="ocb-ask-h" aria-describedby="ocb-ask-d">
      <div className="ocb-ask-head">
        <span id="ocb-ask-h">{t("cu.askTitle")}</span>
        <span className="ocb-ask-risk" data-risk={p.risk}>{t(riskKey(p.risk))}</span>
      </div>
      <div id="ocb-ask-d" className="ocb-ask-body sens" tabIndex={0}>
        <p className="ocb-ask-act">{clip(p.title, 600)}</p>
        {p.app && <p className="ocb-ask-app" title={p.app.window || p.app.name}>{appLine(t, p.app)}</p>}
        {p.to !== undefined && <p className="ocb-ask-app ocb-ask-to" title={p.to || undefined}>{p.to ? fill(t("cu.askTo"), { f: p.to }) : t("cu.askToUnknown")}</p>}
        {p.steps && p.steps.length > 0 && (
          <ol className="ocb-ask-steps" aria-label={t("cu.askSteps")}>
            {p.steps.map((st, i) => <li key={i}>{clip(st, 600)}</li>)}
            {(p.moreSteps ?? 0) > 0 && <li className="ocb-ask-more">{fill(t("cu.askMoreSteps"), { n: p.moreSteps ?? 0 })}</li>}
          </ol>
        )}
        {p.preview !== null && p.preview !== "" && <div className="ocb-ask-pre"><span className="ocb-ask-cap">{t(p.previewOf === "send" ? "cu.askPreviewSend" : p.previewOf === "delete" ? "cu.askPreviewDelete" : "cu.askPreview")}</span> <code>{clip(p.preview, 600)}</code></div>}
        {p.preview === null && p.previewOf === "send" && <p className="ocb-ask-pre">{t("cu.askNoPreview")}</p>}
        {p.preview === null && p.textLength !== null && <p className="ocb-ask-pre">{fill(t("cu.askHidden"), { n: p.textLength })}</p>}
        <p className="ocb-ask-why">{reasonKeys(p.reasons).map((k) => t(k)).join(" ")}</p>
      </div>
      {say && <p className="ocb-ask-say">{say}</p>}
      <p className="ocb-ask-cap" role="timer" aria-live="off">{fill(t("cu.askAutoDeny"), { s: promptSecondsLeft(p, now) })}</p>
      <div className="ocb-perm-b">
        <button type="button" className="ocb-btn ocb-deny" autoFocus onClick={() => onApprove(p.id, "deny")}>{t("cu.askDeny")}</button>
        <button type="button" className="ocb-btn on ocb-allow" disabled={!allowReady} onClick={() => onApprove(p.id, "allow")}>{t("cu.askAllow")}</button>
      </div>
    </div>
  );
}

/** true sau APPROVE_DELAY_MS kể từ lúc `id` (thẻ mới) xuất hiện; về false ngay khi id đổi. */
export function useApproveReady(id: string): boolean {
  const [ready, setReady] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setReady(id), APPROVE_DELAY_MS);
    return () => clearTimeout(h);
  }, [id]);
  return ready === id;
}

export function CuApproval({ prompt }: { prompt: CuPromptView }) {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeCuT(lang), [lang]);
  const ready = useApproveReady(prompt.id);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [prompt.id]);
  return <CuApprovalCard t={t} prompt={prompt} now={now} allowReady={ready} onApprove={(id, decision) => { void cuClient.approve(id, decision); }} />;
}
