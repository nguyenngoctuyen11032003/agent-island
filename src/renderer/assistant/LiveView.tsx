import { describeAction } from "../../core/actions";
import type { ChatMessage } from "../../core/chat-types";
import { useT, type Lang } from "../i18n";
import { Icon } from "../icons";

export interface VoiceStatus { ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string; info?: { items: Array<{ name: string; size: string; from: string }> } }
export type LivePhase = "listening" | "transcribing" | "thinking" | "speaking" | "waiting";

/** Màn "nói trực tiếp" (giữ nguyên hành vi cũ, chỉ tách khỏi khung chat). */
export function LiveView({ voice, phase, level, caption, canSpeak, ttsLoading, barge, last, lang, onOrb, onEnd, onDecide }: {
  voice: VoiceStatus | null; phase: LivePhase; level: number; caption: { you: string; ai: string }; canSpeak: boolean; ttsLoading: number | null; barge: boolean;
  last: ChatMessage | undefined; lang: Lang; onOrb(): void; onEnd(): void; onDecide(m: ChatMessage, i: number, d: "confirm" | "dismiss"): void;
}) {
  const t = useT();
  const pending = last?.actions?.some((a) => a.state === "pending");
  const stateText = phase === "listening" ? t("assistant.listening") : phase === "transcribing" ? t("assistant.transcribing") : phase === "thinking" ? t("assistant.thinking") : phase === "speaking" ? (barge ? t("assistant.speaking") : t("assistant.speakingTap")) : t("assistant.waiting");
  return (
    <div className="ai-live">
      {voice && !voice.ready ? (
        <div className="ai-setup">
          <div className="sub wrap">{t("assistant.voiceNotReady")}</div>
          {voice.installing
            ? <div><div className="m-bar"><i style={{ width: `${voice.progress?.pct ?? 0}%` }} /></div><div className="sub">{t("assistant.installing")}: {voice.progress?.step} {voice.progress?.pct ?? 0}%</div></div>
            : voice.error
              ? <button type="button" className="btn primary small" onClick={() => void window.island.invoke("voice:ensure")}><Icon name="download" size={14} /> {t("assistant.act_retry")}</button>
              : <div className="sub">{t("assistant.preparing")}</div>}
          {voice.error && <div className="banner warn">{voice.error}</div>}
        </div>
      ) : (
        <>
          <button type="button" className={`ai-orb ${phase}`} style={{ ["--lv" as string]: String(1 + level * 0.5) }} onClick={onOrb} aria-label={stateText}><span /><span /><span /></button>
          <div className="ai-state" aria-live="polite">{stateText}</div>
          <div className="ai-cap sens">
            {caption.you && <div className="ai-you">{caption.you}</div>}
            {caption.ai && <div className="ai-said">{caption.ai}</div>}
          </div>
          {!canSpeak && ttsLoading !== null && <div className="ai-warn">{t("assistant.ttsLoading")} {ttsLoading}%</div>}
          {!canSpeak && ttsLoading === null && <div className="ai-warn">{t("assistant.noTts")} <button type="button" className="link" onClick={() => void window.island.invoke("app:settings", "#voice")}>{t("assistant.getVoice")}</button></div>}
          {pending && last && (
            <div className="ai-live-acts">
              <div className="sub">{t("assistant.sayConfirm")}</div>
              {last.actions!.map((a, j) => a.state === "pending" && (
                <div key={j} className="action-card pending">
                  <div className="act-text">{describeAction(a.action, lang)}</div>
                  {a.preview && <div className="sub wrap">{a.preview}</div>}
                  <div className="actions"><button type="button" className="btn primary small" onClick={() => onDecide(last, j, "confirm")}>{t("assistant.confirm")}</button><button type="button" className="btn small" onClick={() => onDecide(last, j, "dismiss")}>{t("assistant.skip")}</button></div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <div className="ai-live-foot"><button type="button" className="btn small ai-end" onClick={onEnd}>{t("assistant.end")}</button></div>
    </div>
  );
}
