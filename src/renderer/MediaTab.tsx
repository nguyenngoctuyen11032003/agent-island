import { useRef, useState, type CSSProperties } from "react";
import { useArtColor } from "./art";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { Wave } from "./Wave";

/** Kiểu đồng hồ trình phát: 0:02, 17:52, 1:02:03. */
const clock = (sec: number) => { const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`; };

export interface MediaState { app: string; title: string; artist: string; status: string; pos: number; dur: number; at: number; art?: string }

/** Ảnh bìa: ảnh thật nếu trình phát cung cấp; không có thì chữ cái đầu trên nền gradient. */
export function Cover({ m, size, radius }: { m: Pick<MediaState, "title" | "art">; size: number; radius: number }) {
  const initial = (m.title.match(/\p{L}|\p{N}/u)?.[0] ?? "♪").toUpperCase();
  const style: CSSProperties = { width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.42) };
  return m.art
    ? <img key={m.art.length + m.title} className="cover art" style={style} src={m.art} alt="" draggable={false} />
    : <span className="cover" style={style} aria-hidden="true">{initial}</span>;
}

const Skip = ({ back }: { back?: boolean }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {back ? <><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4h4" /></> : <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4h-4" /></>}
    <text x="12" y="15.2" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="currentColor" stroke="none">10</text>
  </svg>
);

/** Ghi đè tạm thời phía giao diện (phản hồi ngay khi bấm), hết hiệu lực khi trình phát gửi trạng thái mới hoặc sau 3 s. */
interface Optimistic { playing?: boolean; pos?: number; setAt: number; baseAt: number }

/** Thẻ nhạc kiểu iPhone: ảnh bìa, tên bài, sóng âm theo màu ảnh, thanh tua kéo được, lùi/tới 10 giây, nút phản hồi tức thì. */
export function MediaCard({ m, now }: { m: MediaState; now: number }) {
  const t = useT();
  const col = useArtColor(m.art);
  const [opt, setOpt] = useState<Optimistic | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // Trình phát đã gửi trạng thái mới (m.at đổi) hoặc quá 3 s: bỏ ghi đè.
  const live = opt && opt.baseAt === m.at && Date.now() - opt.setAt < 3000 ? opt : null;
  const playing = live?.playing ?? m.status === "Playing";
  const basePos = live?.pos ?? m.pos;
  const baseAt = live?.pos !== undefined ? live.setAt : m.at;
  const pos = Math.max(0, Math.min(m.dur || Infinity, basePos + (playing ? (Math.max(now, Date.now()) - baseAt) / 1000 : 0)));
  const shown = scrub ?? pos;
  const pct = m.dur ? Math.min(100, (shown / m.dur) * 100) : 0;
  const cmd = (c: "toggle" | "next" | "prev") => () => {
    if (c === "toggle") setOpt({ playing: !playing, pos, setAt: Date.now(), baseAt: m.at });
    void window.island.invoke("media:cmd", c);
  };
  const seekTo = (sec: number) => {
    const v = Math.max(0, Math.min(m.dur ? m.dur - 0.5 : sec, sec));
    setOpt({ playing, pos: v, setAt: Date.now(), baseAt: m.at });
    void window.island.invoke("media:seek", v);
  };
  const secAt = (clientX: number) => { const r = trackRef.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * m.dur; };
  const vars = col ? { ["--art" as string]: col.accent, ["--art-deep" as string]: col.deep, ["--art-glow" as string]: col.glow } : {};
  return (
    <section className={`card media-card ${col ? "tinted" : ""}`} style={vars}>
      <div className="media-top">
        <Cover m={m} size={58} radius={14} />
        <div className="grow">
          <div className="title big sens">{m.title}</div>
          <div className="sub sens">{m.artist && <span className="artist">{m.artist}</span>}<span className="app-tag" title={m.app}>{m.app}</span></div>
        </div>
        <Wave active={playing} bars={5} size={22} color={col ? "var(--art)" : "var(--accent)"} />
      </div>
      {m.dur > 0 && (
        <div className="seek-row">
          <span className="mono">{clock(shown)}</span>
          <div ref={trackRef} className={`seek scrub ${scrub !== null ? "active" : ""}`} role="slider" tabIndex={0} aria-label={t("seek")} aria-valuemin={0} aria-valuemax={Math.round(m.dur)} aria-valuenow={Math.round(shown)}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setScrub(secAt(e.clientX)); }}
            onPointerMove={(e) => { if (scrub !== null) setScrub(secAt(e.clientX)); }}
            onPointerUp={(e) => { if (scrub === null) return; const v = secAt(e.clientX); setScrub(null); seekTo(v); }}
            onPointerCancel={() => setScrub(null)}
            onKeyDown={(e) => { if (e.key === "ArrowRight") seekTo(pos + 5); if (e.key === "ArrowLeft") seekTo(pos - 5); }}>
            <i style={{ width: `${pct}%` }} /><b style={{ left: `${pct}%` }} />
          </div>
          <span className="mono">-{clock(m.dur - shown)}</span>
        </div>
      )}
      <div className="ctrls">
        {m.dur > 0 ? <button className="ctl sm" onClick={() => seekTo(pos - 10)} aria-label={t("back10")}><Skip back /></button> : <span />}
        <button className="ctl" onClick={cmd("prev")} aria-label={t("prev")}><Icon name="prev" size={26} /></button>
        <button className="ctl main" onClick={cmd("toggle")} aria-label={t("play")}><Icon name={playing ? "pause" : "play"} size={30} /></button>
        <button className="ctl" onClick={cmd("next")} aria-label={t("next")}><Icon name="next" size={26} /></button>
        {m.dur > 0 ? <button className="ctl sm" onClick={() => seekTo(pos + 10)} aria-label={t("fwd10")}><Skip /></button> : <span />}
      </div>
    </section>
  );
}
