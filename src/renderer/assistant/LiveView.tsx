import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { stickAfterScroll } from "./scroll";
import { describeAction } from "../../core/actions";
import type { ChatMessage } from "../../core/chat-types";
import { useT, type Lang } from "../i18n";
import { Icon } from "../icons";
import { orbModeOf } from "../../core/orb-model";
import { runtimeText, type RuntimeStatus } from "../../core/voice-runtime";
import { VoiceSphere } from "./VoiceSphere";
import { fmt } from "./hooks";

export interface VoiceStatus { ready: boolean; runtime?: RuntimeStatus; installing: boolean; progress?: { step: string; pct: number }; error?: string; info?: { items: Array<{ name: string; size: string; from: string }> } }
export type LivePhase = "listening" | "transcribing" | "thinking" | "speaking" | "waiting";

/** Kho mức mic (voiceClient.LevelStore). */
interface LevelSource { get(): number; subscribe(cb: () => void): () => void }
const NO_LEVEL: LevelSource = { get: () => 0, subscribe: () => () => {} };

/** Nút quả cầu: phần DUY NHẤT của màn Live render lại theo mức mic (~12 lần/giây); lời thoại và hộp quyền đứng yên. */
function LiveSphere({ phase, micFailed, fixed, source = NO_LEVEL, stateText, onOrb }: { phase: LivePhase; micFailed: boolean; fixed?: number; source?: LevelSource; stateText: string; onOrb(): void }) {
  const heard = useSyncExternalStore(source.subscribe, source.get, source.get), level = fixed ?? heard;
  return <button type="button" className={`aix-sphere ${phase}${micFailed ? " failed" : ""}`} style={{ ["--lv" as string]: String(1 + level * 0.5) }} onClick={onOrb} aria-label={stateText}><VoiceSphere mode={orbModeOf(phase, micFailed)} level={level} /></button>;
}

/** Màn "nói trực tiếp" (giữ nguyên hành vi cũ, chỉ tách khỏi khung chat). */
export function LiveView({ idleSeconds = null, hint, perms = null, voice, phase, level, levelSource, micFailed = false, caption, canSpeak, ttsLoading, barge, last, lang, onOrb, onEnd, onDecide }: {
  /** Còn bao nhiêu giây nữa Live tự kết thúc vì im lặng (null = chưa gần hạn). */
  idleSeconds?: number | null;
  /** Nhắc kiểm tra micro sau vài lượt không nghe ra gì. */
  hint?: string;
  /** Hộp quyền đang chờ (PermQueue): vẫn hiện ngay trên màn Live, KHÔNG ngắt âm thanh, không bao giờ tự duyệt. */
  perms?: ReactNode;
  voice: VoiceStatus | null; phase: LivePhase; /** Mức mic cố định (harness); app dùng `levelSource`. */ level?: number; levelSource?: LevelSource; micFailed?: boolean; caption: { you: string; ai: string; md?: string }; canSpeak: boolean; ttsLoading: number | null; barge: boolean;
  last: ChatMessage | undefined; lang: Lang; onOrb(): void; onEnd(): void; onDecide(m: ChatMessage, i: number, d: "confirm" | "dismiss"): void;
}) {
  const t = useT();
  const pending = last?.actions?.some((a) => a.state === "pending");
  const feedRef = useRef<HTMLDivElement>(null);
  const warn = !canSpeak;
  // Chỉ có dòng cảnh báo "chưa có giọng đọc" thì chưa tính là có lời thoại: orb vẫn lớn ở giữa thay vì dồn xuống đáy dưới một khoảng trống.
  const talk = !!(caption.you || caption.ai || pending || perms);
  const hasFeed = talk || warn;
  // Lời thoại mới / thẻ xác nhận mới: cuộn xuống cuối khung lời thoại (orb + nút luôn ghim ở đáy).
  // Đang cuộn lên đọc lại thì để yên; câu mới của bạn hoặc thẻ xác nhận mới thì về đáy.
  const stick = useRef(true);
  const lastTop = useRef(0);
  useLayoutEffect(() => { stick.current = true; }, [caption.you, pending]);
  useLayoutEffect(() => { const el = feedRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [caption.you, caption.ai, pending, ttsLoading]);
  const onFeedScroll = () => { const el = feedRef.current; if (!el) return; stick.current = stickAfterScroll(stick.current, lastTop.current, el); lastTop.current = el.scrollTop; };
  const stateText = micFailed ? t("assistant.micDenied") : phase === "listening" ? t("assistant.listening") : phase === "transcribing" ? t("assistant.transcribing") : phase === "thinking" ? t("assistant.thinking") : phase === "speaking" ? (barge ? t("assistant.speaking") : t("assistant.speakingTap")) : t("assistant.waiting");
  // Bộ nhận dạng không chạy được (thiếu Visual C++…): phải nói rõ và có nút, không được đứng ở "Đang chuẩn bị…".
  const broken = runtimeText(voice?.runtime, lang);
  return (
    <div className={`ai-live aix-live ${talk ? "has-feed" : ""}`}>
      {voice && !voice.ready ? (
        <div className="ai-setup">
          {broken ? <>
            <div className="banner warn" role="alert">{broken.text}</div>
            {broken.busy
              ? <div className="sub wrap" role="status">{broken.busy}</div>
              : <button type="button" className="btn primary small" onClick={() => void window.island.invoke("voice:repair")}>{broken.button}</button>}
          </> : <>
          <div className="sub wrap">{t("assistant.voiceNotReady")}</div>
          {voice.installing
            ? <div><div className="m-bar"><i style={{ transform: `scaleX(${Math.min(100, Math.max(0, voice.progress?.pct ?? 0)) / 100})` }} /></div><div className="sub">{t("assistant.installing")}: {voice.progress?.step} {voice.progress?.pct ?? 0}%</div></div>
            : voice.error
              ? <button type="button" className="btn primary small" onClick={() => void window.island.invoke("voice:ensure")}><Icon name="download" size={14} /> {t("assistant.act_retry")}</button>
              : <><div className="sub">{t("assistant.preparing")}</div><button type="button" className="btn small" onClick={() => void window.island.invoke("voice:ensure")}>{t("assistant.install")}</button></>}
          {voice.error && <div className="banner warn">{voice.error}</div>}
          </>}
          {perms && <div className="aix-live-perms" role="region" aria-label={t("assistant.livePerm")}><div className="sub">{t("assistant.livePerm")}</div>{perms}</div>}
        </div>
      ) : (
        <>
          <div className="aix-live-feed sens" ref={feedRef} onScroll={onFeedScroll} hidden={!hasFeed}>
            {perms && <div className="aix-live-perms" role="region" aria-label={t("assistant.livePerm")}><div className="sub">{t("assistant.livePerm")}</div>{perms}</div>}
            {caption.you && <div className="aix-lv-you">{caption.you}</div>}
            {caption.ai && <div className="aix-lv-ai" data-md={caption.md ?? caption.ai}>{caption.ai}</div>}
            {warn && ttsLoading !== null && <div className="ai-warn">{t("assistant.ttsLoading")} {ttsLoading}%</div>}
            {warn && ttsLoading === null && <div className="ai-warn">{t("assistant.noTts")} <button type="button" className="link" onClick={() => void window.island.invoke("app:settings", "#voice")}>{t("assistant.getVoice")}</button></div>}
            {pending && last && (
              <div className="ai-live-acts">
                <div className="sub">{t("assistant.sayConfirm")}</div>
                {last.actions!.map((a, j) => a.state === "pending" && (
                  <div key={j} className="action-card pending">
                    <div className="act-text">{describeAction(a.action, lang)}</div>
                    {a.preview && <div className="sub wrap">{a.preview}</div>}
                    {last.actions![j]!.needsEnable && <div className="sub wrap">{t(a.action.type === "computer" ? "assistant.needsEnableCu" : "assistant.needsEnable")}</div>}
                    <div className="actions"><button type="button" className="btn primary small" onClick={() => onDecide(last, j, "confirm")}>{t("assistant.confirm")}</button><button type="button" className="btn small" onClick={() => onDecide(last, j, "dismiss")}>{t("assistant.skip")}</button></div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="aix-live-dock">
            <LiveSphere phase={phase} micFailed={micFailed} fixed={level} source={levelSource} stateText={stateText} onOrb={onOrb} />
            <div className="aix-live-state" aria-live="polite">{stateText}</div>
            {idleSeconds !== null && <div className="aix-live-idle sub" role="status">{fmt(t("assistant.idleWarn"), { s: idleSeconds })}</div>}
            {hint && idleSeconds === null && <div className="aix-live-idle sub" role="status">{hint}</div>}
          </div>
        </>
      )}
      <div className="ai-live-foot aix-live-foot"><button type="button" className="aix-live-end" onClick={onEnd} title={t("assistant.end")}><Icon name="x" size={16} /><span>{t("assistant.end")}</span></button></div>
    </div>
  );
}
