import type React from "react";
import type { AudioState, ControlsCommand } from "../../main/modules/controls-win/types";
import { useT } from "../i18n";
import { reasonKey } from "./format";
import { MicIcon, MicOffIcon, SpeakerIcon, SpeakerMuteIcon, SunIcon } from "./icons";
import type { Overrides } from "./optimistic";
import { view } from "./optimistic";
import { LevelSlider } from "./Slider";

type Run = (cmd: ControlsCommand, key?: string, value?: unknown) => void;

const speakerLevel = (v: number): 0 | 1 | 2 => (v === 0 ? 0 : v < 50 ? 1 : 2);

/** Thẻ "Màn hình & âm thanh": `lead` (độ sáng, nếu máy có) nằm trong CÙNG thẻ để các hàng thanh trượt thẳng hàng và không có hai thẻ đổ bóng chồng nhau. */
export function SoundCard({ audio, ov, run, showApps, lead }: { audio: AudioState; ov: Overrides; run: Run; showApps: boolean; lead?: React.ReactNode }) {
  const t = useT();
  if (audio.status !== "ok" || !audio.master) {
    return (
      <section className="card ctl-sound" aria-label={t("controls.sound")}>
        {lead}
        <div className="card-head"><span>{t("controls.sound")}</span></div>
        {audio.status === "loading"
          ? <div className="ctl-skel" role="status" aria-busy="true" aria-label={t("controls.loading")}><i /><i /></div>
          : <p className="ctl-note warn" role="status">{t(reasonKey(audio.reason))}</p>}
      </section>
    );
  }
  const level = view(audio.master.level, ov, "vol");
  const muted = view(audio.master.muted, ov, "mute");
  const current = view(audio.outputs.find((o) => o.isDefault)?.id ?? "", ov, "out");
  return (
    <section className="card ctl-sound" aria-label={t("controls.sound")}>
      {lead}
      <div className="ctl-master">
        <button type="button" className={`ctl-mute ${muted ? "on" : ""}`} aria-pressed={muted} title={`${muted ? t("controls.unmute") : t("controls.mute")} (M)`} aria-label={t("controls.mute")}
          onClick={() => run({ type: "mute", muted: !muted }, "mute", !muted)}>
          {muted ? <SpeakerMuteIcon /> : <SpeakerIcon level={speakerLevel(level)} />}
        </button>
        <LevelSlider value={level} muted={muted} label={t("controls.volume")} onSend={(v) => run({ type: "volume", level: v }, "vol", v)} />
      </div>
      {audio.mic && <MicRow muted={view(audio.mic.muted, ov, "mic")} run={run} />}
      {audio.outputs.length > 1 && (
        <div className="ctl-outputs" role="radiogroup" aria-label={t("controls.output")}>
          {audio.outputs.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={o.id === current} className={`chip ctl-out ${o.id === current ? "on" : ""}`} title={o.name}
              onClick={() => { if (o.id !== current) run({ type: "output", id: o.id }, "out", o.id); }}>
              {o.name}
            </button>
          ))}
        </div>
      )}
      {showApps && (
        <div className="ctl-apps">
          <h3 className="ctl-sub">{t("controls.apps")}</h3>
          {audio.appsError ? <p className="ctl-note warn">{t("controls.appsReadError")}</p>
            : !audio.apps.length ? <p className="ctl-note">{t("controls.noApps")}</p>
            : (
              <ul className="ctl-list ctl-applist">
                {audio.apps.map((a) => {
                  const name = a.key === "system" ? t("controls.systemSounds") : a.name;
                  const lv = view(a.level, ov, `app:${a.key}`);
                  const mu = view(a.muted, ov, `appmute:${a.key}`);
                  return (
                    <li key={a.key} className="ctl-app">
                      <span className="ctl-row-txt"><b title={name}>{name}</b>{a.active && <small>{t("controls.playing")}</small>}</span>
                      <button type="button" className={`ctl-mute sm ${mu ? "on" : ""}`} aria-pressed={mu} disabled={!a.canMute}
                        title={a.canMute ? (mu ? t("controls.unmute") : t("controls.mute")) : t("controls.appMuteUnsupported")} aria-label={`${t("controls.mute")} ${name}`}
                        onClick={() => run({ type: "app-mute", key: a.key, muted: !mu }, `appmute:${a.key}`, !mu)}>
                        {mu ? <SpeakerMuteIcon size={14} /> : <SpeakerIcon size={14} level={speakerLevel(lv)} />}
                      </button>
                      <LevelSlider value={lv} muted={mu} label={`${t("controls.volume")} ${name}`} onSend={(v) => run({ type: "app-volume", key: a.key, level: v }, `app:${a.key}`, v)} />
                    </li>
                  );
                })}
              </ul>
            )}
        </div>
      )}
    </section>
  );
}

/** Micro mặc định của hệ thống: nút tắt/bật tiếng (đọc lại từ Core Audio mỗi giây cùng âm lượng). */
function MicRow({ muted, run }: { muted: boolean; run: Run }) {
  const t = useT();
  const label = muted ? t("controls.micUnmute") : t("controls.micMute");
  return (
    <div className="ctl-master ctl-mic">
      <button type="button" className={`ctl-mute ${muted ? "on" : ""}`} aria-pressed={muted} title={`${label} (C)`} aria-label={t("controls.micMute")}
        onClick={() => run({ type: "mic-mute", muted: !muted }, "mic", !muted)}>
        {muted ? <MicOffIcon /> : <MicIcon />}
      </button>
      <span className="ctl-row-txt"><b>{t("controls.mic")}</b><small>{muted ? t("controls.micMuted") : t("controls.micOn")}</small></span>
    </div>
  );
}

/** Độ sáng màn hình trong của laptop (WMI). Chỉ vẽ khi máy có; kéo thanh trượt có điều tiết như âm lượng. */
export function BrightnessRow({ value, ov, run }: { value: number; ov: Overrides; run: Run }) {
  const t = useT();
  const level = view(value, ov, "bright");
  return (
    <div className="ctl-master ctl-bright">
      <span className="ctl-mute static" aria-hidden="true"><SunIcon /></span>
      <LevelSlider value={level} label={t("controls.brightness")} onSend={(v) => run({ type: "brightness", level: v }, "bright", v)} />
    </div>
  );
}
