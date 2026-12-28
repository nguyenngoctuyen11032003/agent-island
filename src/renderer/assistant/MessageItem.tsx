import { memo, useEffect, useRef, useState } from "react";
import { describeAction, visibleText } from "../../core/actions";
import type { ChatAction } from "../../core/chat-types";
import type { ProviderId } from "../../core/provider-types";
import { useT, type Lang } from "../i18n";
import { Icon } from "../icons";
import type { ProviderState } from "./models";
import { copyText } from "./copy";
import { CopyIcon, RegenerateIcon } from "./icons";
import { Markdown } from "../Markdown";
import type { UiMessage } from "./chat-state";
import { errorActions, type ErrorAction } from "./errors";
import { fmt } from "./hooks";
import { LOGIN_CMD } from "./errors";
import { ErrorSteps } from "./ErrorSteps";

export interface MessageHandlers {
  onCopy(text: string): void;
  onRegenerate(): void;
  onEdit(m: UiMessage): void;
  onDecide(m: UiMessage, index: number, d: "confirm" | "dismiss"): void;
  onErrorAction(a: ErrorAction, m: UiMessage): void;
}

const fmtTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

function CopyBtn({ text, label, doneLabel }: { text: string; label: string; doneLabel: string }) {
  const [done, setDone] = useState(false);
  const tm = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tm.current), []);
  return (
    <button type="button" className="aix-act" onClick={() => void copyText(text).then((ok) => { if (!ok) return; setDone(true); clearTimeout(tm.current); tm.current = setTimeout(() => setDone(false), 1400); })}
      title={done ? doneLabel : label} aria-label={done ? doneLabel : label}>
      {done ? <Icon name="check" size={14} /> : <CopyIcon />}<span className="aix-act-tx" aria-live="polite">{done ? doneLabel : ""}</span>
    </button>
  );
}

/** Khối "đang suy nghĩ": tự mở khi đang suy nghĩ mà chưa có chữ trả lời, thu gọn được. */
function Thinking({ text, live }: { text: string; live: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const shown = open;
  return (
    <div className={`aix-think ${live ? "live" : ""}`}>
      <button type="button" className="aix-think-btn" aria-expanded={shown} onClick={() => setOpen(!open)}>
        <span className="aix-think-ic" aria-hidden="true"><Icon name="sparkle" size={12} /></span>
        <span>{live ? t("assistant.thinkingNow") : t("assistant.thoughts")}</span>
        <span className={`aix-chev ${shown ? "up" : ""}`} aria-hidden="true"><Icon name="chev" size={12} /></span>
      </button>
      {shown && <div className="aix-think-body sens">{text}</div>}
    </div>
  );
}

/** Đề xuất mô hình phát nhưng bị loại khi kiểm tra: nói rõ lý do (không nuốt im lặng). */
const DROP_KEYS: Record<string, "assistant.drop_other" | "assistant.drop_bad-json" | "assistant.drop_unknown-type" | "assistant.drop_empty" | "assistant.drop_time" | "assistant.drop_range" | "assistant.drop_flag-like" | "assistant.drop_bad-agent" | "assistant.drop_bad-project" | "assistant.drop_unknown-project" | "assistant.drop_too-many" | "assistant.drop_bad-url"> = {
  "bad-json": "assistant.drop_bad-json", "unknown-type": "assistant.drop_unknown-type", empty: "assistant.drop_empty", time: "assistant.drop_time", range: "assistant.drop_range",
  "flag-like": "assistant.drop_flag-like", "bad-agent": "assistant.drop_bad-agent", "bad-project": "assistant.drop_bad-project", "unknown-project": "assistant.drop_unknown-project", "too-many": "assistant.drop_too-many", "bad-url": "assistant.drop_bad-url",
};

function DroppedNote({ type, reason }: { type: string; reason: string }) {
  const t = useT();
  const known = t(DROP_KEYS[reason] ?? "assistant.drop_other");
  return <div className="sub wrap aix-dropped" role="note">{t("assistant.dropped")}: {known}{type && type !== "?" ? ` (${type})` : ""}</div>;
}

function ActionCard({ a, lang, onDecide }: { a: ChatAction; lang: Lang; onDecide(d: "confirm" | "dismiss"): void }) {
  const t = useT();
  const icon = a.state === "done" ? "check" : a.state === "dismissed" ? "x" : a.state === "failed" ? "warn" : "bell";
  const status = a.state === "pending" ? t(a.needsEnable ? (a.action.type === "computer" ? "assistant.needsEnableCu" : "assistant.needsEnable") : "assistant.pending") : a.state === "done" ? a.note || t("assistant.done") : a.state === "dismissed" ? t("assistant.dismissed") : a.note || t("assistant.failed");
  return (
    <div className={`action-card aix-card ${a.state}`} role="group" aria-label={t("assistant.proposed")}>
      <div className="aix-card-top">
        <span className="aix-card-ic" aria-hidden="true"><Icon name={icon} size={14} /></span>
        <span className="aix-card-kind">{t("assistant.proposed")}</span>
        <span className="aix-card-st" aria-live="polite">{status}</span>
      </div>
      <div className="act-text">{describeAction(a.action, lang)}</div>
      {a.preview && <div className="sub wrap">{a.preview}</div>}
      {(a.state === "pending" || a.state === "failed") && (
        <div className="actions">
          <button type="button" className="btn primary small" onClick={() => onDecide("confirm")}>{a.state === "failed" ? t("assistant.retry") : a.needsEnable ? t("assistant.enableAndRun") : t("assistant.confirm")}</button>
          {a.state === "pending" && <button type="button" className="btn small" onClick={() => onDecide("dismiss")}>{t("assistant.skip")}</button>}
        </div>
      )}
    </div>
  );
}

function ErrorCard({ m, provider, other, check, onAction }: { m: UiMessage; provider: ProviderId; other: ProviderId | null; check?: CheckState; onAction(a: ErrorAction): void }) {
  const t = useT();
  // Đã bấm "Kiểm tra lại": báo đang kiểm tra rồi báo kết quả, không để bấm xong màn hình đứng yên.
  const [asked, setAsked] = useState(false);
  const checking = asked && check === "checking";
  const code = m.errorCode ?? "failed";
  const p = t(`models.${provider}`);
  const acts = errorActions(code, !!other);
  const label = (a: ErrorAction) => (a === "switch" ? fmt(t("assistant.act_switch"), { p: other ? t(`models.${other}`) : "" }) : t(`assistant.act_${a}`));
  return (
    <div className={`aix-err ${code}`}>{/* đọc khẩn qua vùng aria-live="assertive" của AssistantView (không đặt role="alert" ở đây để khỏi đọc hai lần) */}
      <div className="aix-err-top"><Icon name="warn" size={14} /><b>{fmt(t(`assistant.err_${code}`), { p })}</b></div>
      <div className="aix-err-hint">{fmt(t(`assistant.hint_${code}`), { p, cmd: m.hint ?? LOGIN_CMD[provider] })}</div>
      <ErrorSteps code={code} provider={provider} loginCmd={m.hint} />
      {m.content && <details className="aix-err-raw" onToggle={(e) => { if (e.currentTarget.open) e.currentTarget.closest(".aix-err")?.scrollIntoView({ block: "nearest" }); }}><summary>{t("assistant.errDetails")}</summary><span className="sens">{m.errorText ?? m.content}</span></details>}
      <div className="aix-err-acts">{acts.map((a, i) => <button key={a} type="button" className={`aix-mini ${i === 0 ? "pri" : ""}`} disabled={a === "recheck" && checking} onClick={() => { if (a === "recheck") setAsked(true); onAction(a); }}>{a === "recheck" && checking ? t("models.checking") : label(a)}</button>)}
        {asked && check && check !== "checking" && <span className="aix-err-check" role="status">{t(`models.st_${check}`)}</span>}</div>
    </div>
  );
}

/** Trạng thái nhà cung cấp sau lần kiểm tra gần nhất (chỉ truyền cho tin lỗi). */
export type CheckState = "checking" | ProviderState;

export const MessageItem = memo(function MessageItem({ m, lang, isLastUser, isLastAssistant, busy, showModel, modelLabel, showCost, provider, other, check, h, voiceHint }: {
  m: UiMessage; lang: Lang; isLastUser: boolean; isLastAssistant: boolean; busy: boolean;
  showModel: boolean; modelLabel: string | null; showCost: boolean; provider: ProviderId; other: ProviderId | null; check?: CheckState; h: MessageHandlers;
  /** Đang trả lời được đề xuất của tin này bằng giọng nói. */
  voiceHint?: boolean;
}) {
  const t = useT();
  if (m.role === "user") {
    return (
      <div className="aix-row user">
        <div className="bubble user sens">{m.content}</div>
        {/* Giữ chỗ khi đang trả lời (ẩn bằng visibility) để hàng nút không làm khung nhảy 28px lúc bắt đầu / kết thúc lượt. */}
        {isLastUser && (
          <div className={`aix-tools user ${busy ? "hold" : ""}`} aria-hidden={busy || undefined}>
            <CopyBtn text={m.content} label={t("assistant.copy")} doneLabel={t("assistant.copied")} />
            <button type="button" className="aix-act" onClick={() => h.onEdit(m)} title={t("assistant.edit")} aria-label={t("assistant.edit")}><Icon name="edit" size={14} /></button>
          </div>
        )}
      </div>
    );
  }
  const body = visibleText(m.content);
  const waitingFirst = m.streaming && !body && !m.error;
  return (
    <div className={`aix-row assistant ${m.streaming ? "streaming" : ""}`}>
      {showModel && modelLabel && <div className="aix-model-tag">{fmt(t("assistant.answeredBy"), { m: modelLabel })}</div>}
      {m.thinking && <Thinking text={m.thinking} live={!!m.streaming && !body} />}
      {m.error && m.errorText && body && (
        <div className="bubble assistant sens aix-partial" data-md={body}>
          <Markdown text={body} copyLabel={t("assistant.copy")} copiedLabel={t("assistant.copied")} />
          <div className="sub" role="note">{t("assistant.partialCut")}</div>
        </div>
      )}
      {m.error ? (
        <ErrorCard m={m} provider={m.provider ?? provider} other={other} check={check} onAction={(a) => h.onErrorAction(a, m)} />
      ) : waitingFirst ? (
        <div className="aix-skel" role="status" aria-label={t("assistant.waitingFirst")}><i /><i /><i /></div>
      ) : (
        <div className="bubble assistant sens" data-md={body}>
          {body && <Markdown text={body} copyLabel={t("assistant.copy")} copiedLabel={t("assistant.copied")} />}
          {m.streaming && <span className="aix-caret" aria-hidden="true" />}
        </div>
      )}
      {m.actions?.map((a, j) => <ActionCard key={j} a={a} lang={lang} onDecide={(d) => h.onDecide(m, j, d)} />)}
      {voiceHint && <div className="sub wrap">{t("assistant.sayHint")}</div>}
      {m.dropped?.map((d, j) => <DroppedNote key={`d${j}`} type={d.type} reason={d.reason} />)}
      {!m.error && body && (
        <div className={`aix-tools ${m.streaming ? "hold" : ""}`} aria-hidden={m.streaming || undefined}>
          <CopyBtn text={body} label={t("assistant.copy")} doneLabel={t("assistant.copied")} />
          {isLastAssistant && !busy && <button type="button" className="aix-act" onClick={h.onRegenerate} title={t("assistant.regenerate")} aria-label={t("assistant.regenerate")}><RegenerateIcon /></button>}
          {m.stopped && <span className="aix-meta">{t("assistant.stopped")}</span>}
          {showCost && m.usage && (m.usage.input || m.usage.output) ? (
            <span className="aix-meta">{fmt(t("assistant.tokens"), { n: fmtTokens((m.usage.input ?? 0) + (m.usage.output ?? 0)) })}{m.usage.costUsd ? ` · ${fmt(t("assistant.cost"), { c: m.usage.costUsd.toFixed(m.usage.costUsd < 0.01 ? 4 : 2) })}` : ""}</span>
          ) : null}
        </div>
      )}
    </div>
  );
});
