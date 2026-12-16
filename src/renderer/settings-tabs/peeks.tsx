import { useEffect, useState } from "react";
import type { PeekKind } from "../../core/peek-rules";
import type { Key } from "../i18n";
import { api } from "../ipc-ns";
import { Group, Row, Slider, TextIn, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt "Peeks, toàn màn hình & lời bài hát" (Agent F).
 * Công tắc module (peeks, lyrics) lưu qua settings:set { modules }, phần còn lại qua setFeature("peeks" | "media").
 */
interface PeeksF { power: boolean; audio: boolean; locks: boolean; volume: boolean; showMs: number; avoidFullscreen: boolean; fullscreenExceptions: string[] }
interface MediaF { lyricsConsent: boolean; lyricsCacheDays: number }
const PEEKS_DEF: PeeksF = { power: true, audio: true, locks: true, volume: true, showMs: 2500, avoidFullscreen: true, fullscreenExceptions: [] };
const MEDIA_DEF: MediaF = { lyricsConsent: false, lyricsCacheDays: 30 };

export async function setModule(id: string, on: boolean): Promise<void> {
  await window.island.invoke("settings:set", { modules: { [id]: on } });
}

/** "vlc.exe, OBS64 ,  " → ["vlc.exe", "obs64"] (main kiểm lại). */
export function parseList(s: string, lower = true): string[] {
  return s.split(",").map((x) => (lower ? x.trim().toLowerCase() : x.trim())).filter(Boolean);
}

function PeeksSettings({ settings, t: tr, setFeature, setMsg, reload }: SettingsTabProps) {
  const t = (k: string) => tr(k as Key);
  const f: PeeksF = { ...PEEKS_DEF, ...(settings.features.peeks as Partial<PeeksF> | undefined) };
  const m: MediaF = { ...MEDIA_DEF, ...(settings.features.media as Partial<MediaF> | undefined) };
  const mods = (settings.modules as Record<string, boolean> | undefined) ?? {};
  const peeksOn = mods.peeks === true, lyricsOn = mods.lyrics === true;
  const toggleMod = async (id: string, on: boolean) => { await setModule(id, on); reload(); };
  const test = async (k: PeekKind) => { if (!(await api("peeks").test(k))) setMsg(t("peeks.testFail")); };
  const kinds: Array<{ k: PeekKind; field: "power" | "audio" | "locks" | "volume"; title: string; desc?: string }> = [
    { k: "power", field: "power", title: t("peeks.power"), desc: t("peeks.powerDesc") },
    { k: "audio", field: "audio", title: t("peeks.audio"), desc: t("peeks.audioDesc") },
    { k: "lock", field: "locks", title: t("peeks.locks") },
    { k: "volume", field: "volume", title: t("peeks.volume") },
  ];

  return (
    <>
      <Group title={t("peeks.groupKinds")}>
        <Row title={t("peeks.enable")} desc={peeksOn ? t("peeks.moduleOn") : t("peeks.moduleOff")}>
          <Toggle on={peeksOn} onChange={(v) => void toggleMod("peeks", v)} label={t("peeks.enable")} />
        </Row>
        {kinds.map((x) => (
          <Row key={x.k} title={x.title} desc={x.desc}>
            <button onClick={() => void test(x.k)} disabled={!peeksOn || !f[x.field]}>{t("peeks.test")}</button>
            <Toggle on={f[x.field]} onChange={(v) => void setFeature("peeks", { [x.field]: v })} label={x.title} />
          </Row>
        ))}
        <Row title={t("peeks.showMs")} desc={t("peeks.quietNote")}>
          <Slider v={Math.round(f.showMs / 1000)} min={1} max={8} unit="s" label={t("peeks.showMs")} onCommit={(n) => void setFeature("peeks", { showMs: Math.round(n * 1000) })} />
        </Row>
      </Group>

      <Group title={t("peeks.groupFs")}>
        <Row title={t("peeks.avoidFs")} desc={t("peeks.avoidFsDesc")}>
          <Toggle on={f.avoidFullscreen} onChange={(v) => void setFeature("peeks", { avoidFullscreen: v })} label={t("peeks.avoidFs")} />
        </Row>
        <Row title={t("peeks.fsExceptions")} desc={t("peeks.fsExceptionsDesc")} stack>
          <TextIn v={f.fullscreenExceptions.join(", ")} placeholder="vlc.exe, obs64" onCommit={(s) => void setFeature("peeks", { fullscreenExceptions: parseList(s) })} />
        </Row>
        <Row title={t("peeks.fsPending")} />
      </Group>

      <LyricsGroup t={t} on={lyricsOn} m={m} toggleMod={toggleMod} setFeature={setFeature} setMsg={setMsg} />
    </>
  );
}

function LyricsGroup({ t, on, m, toggleMod, setFeature, setMsg }: { t(k: string): string; on: boolean; m: MediaF; toggleMod(id: string, on: boolean): Promise<void>; setFeature: SettingsTabProps["setFeature"]; setMsg(s: string): void }) {
  const [asking, setAsking] = useState(false);
  const [info, setInfo] = useState<{ files: number; bytes: number } | null>(null);
  const loadInfo = () => void api("media")["lyrics-info"]().then(setInfo, () => setInfo(null));
  useEffect(loadInfo, []);
  const active = on && m.lyricsConsent;
  const enable = async () => { await setFeature("media", { lyricsConsent: true }); await toggleMod("lyrics", true); setAsking(false); };
  const revoke = async () => { await setFeature("media", { lyricsConsent: false }); await toggleMod("lyrics", false); };
  const clear = async () => { await api("media")["lyrics-clear"](); setMsg(t("media.cleared")); loadInfo(); };
  return (
    <Group title={t("media.groupLyrics")}>
      {!active && !asking && (
        <Row title={t("media.moduleOff")}><button className="primary" onClick={() => setAsking(true)}>{t("media.enable")}</button></Row>
      )}
      {!active && asking && (
        <Row title={t("media.consentTitle")} desc={t("media.consentBody")} stack>
          <div className="pk-actions">
            <button className="primary" onClick={() => void enable()}>{t("media.agree")}</button>
            <button onClick={() => setAsking(false)}>{t("notifications.cancel")}</button>
          </div>
        </Row>
      )}
      {active && <Row title={t("media.source")}><button className="danger" onClick={() => void revoke()}>{t("media.revoke")}</button></Row>}
      <Row title={t("media.cacheDays")}>
        <Slider v={m.lyricsCacheDays} min={1} max={365} unit={` ${t("media.days")}`} label={t("media.cacheDays")} onCommit={(n) => void setFeature("media", { lyricsCacheDays: Math.round(n) })} />
      </Row>
      <Row title={t("media.cacheInfo")} desc={info ? `${info.files} ${t("media.files")} · ${(info.bytes / 1024).toFixed(0)} KB` : undefined}>
        <button onClick={() => void clear()} disabled={!info?.files}>{t("media.clearCache")}</button>
      </Row>
    </Group>
  );
}

export const tab: SettingsTabDef | null = { id: "peeks", label: "peeks.page", icon: "sparkle", c1: "#7c5cff", c2: "#c35cff", Component: PeeksSettings };
