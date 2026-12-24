import { useEffect, useMemo, useRef, useState, type CSSProperties, type WheelEventHandler } from "react";
import { cacheKey, positionAt } from "../core/lyrics-lrc";
import type { LyricsSourceInfo, MediaStateExt } from "../core/ent-types";
import { useArtColor } from "./art";
import { EmptyState, IconButton } from "./design";
import { artTheme } from "./ent/contrast";
import { mediaM5, sendMediaCmd } from "./ent/client";
import { useReducedMotion, useEntSettings } from "./ent/hooks";
import { useTe } from "./ent/i18n";
import { controlsFor, seekKeyStep, sessionChips } from "./ent/media-model";
import { emitLyricsOffset } from "./media-extras/lyrics-view";
import { LyricsOffsetRow, LyricsSourcesList, SessionSwitcher } from "./ent/MediaParts";
import { sanitizeSources } from "./ent/sanitize";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { setVisibleInterval } from "./visible-interval";
import { Wave } from "./Wave";

/** Kiểu đồng hồ trình phát: 0:02, 17:52, 1:02:03. */
const clock = (sec: number) => { const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`; };

/** Trạng thái media (host.dataOf("media")). Các trường của MediaStateExt (M5) đều tùy chọn: thiếu = module cũ, giao diện như trước. */
export interface MediaState extends MediaStateExt { app: string; title: string; artist: string; status: string; pos: number; dur: number; at: number; art?: string }

/** Ảnh bìa: ảnh thật nếu trình phát cung cấp; không có thì chữ cái đầu trên nền gradient. */
export function Cover({ m, size, radius }: { m: Pick<MediaState, "title" | "art">; size: number; radius: number }) {
  const letter = m.title.match(/\p{L}|\p{N}/u)?.[0]?.toUpperCase();
  const initial = letter ?? <Icon name="music" size={Math.round(size * 0.42)} />;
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
interface Optimistic { playing?: boolean; pos?: number; shuffle?: boolean; repeat?: RepeatMode; setAt: number; baseAt: number }
type RepeatMode = "off" | "all" | "one";
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "all", all: "one", one: "off" };

/** Cài đặt/nguồn tùy chọn cho MediaCard (test hoặc người tích hợp đã có sẵn). Không truyền thì thẻ tự đọc cài đặt "ent" một lần. */
export interface MediaCardEnt {
  tint?: boolean;
  /** Lệch lời theo bài (ms), khóa = cacheKey(title, artist, dur). */
  offsets?: Record<string, number>;
  /** Danh sách nguồn lời; null = đang tải. Không truyền thì tải khi mở mục "Lời bài hát". */
  sources?: LyricsSourceInfo[] | null;
}

/** Trạng thái trống của khối nhạc (ba trạng thái 11.6): ai dựng màn hình nhạc mà chưa có bài thì dùng cái này thay cho khoảng trắng. */
export function MediaEmpty() {
  const t = useT();
  return <EmptyState icon="music" title={t("nothingPlaying")} hint={t("media.nothingHint")} />;
}

/**
 * Thẻ nhạc kiểu iPhone: ảnh bìa, tên bài, sóng âm theo màu ảnh, thanh tua kéo được, lùi/tới 10 giây, nút phản hồi tức thì.
 * M5: chỉ hiện nút trình phát hỗ trợ (`caps`), chuyển phiên khi có nhiều phiên, màu theo bìa luôn đạt WCAG AA,
 * chỉnh lệch lời ±0,5 s và danh sách nguồn lời.
 */
export function MediaCard({ m, now, ent, onWheel }: { m: MediaState; now: number; ent?: MediaCardEnt; /** Cử chỉ cuộn chuột trên khối nhạc (đổi âm lượng) do lớp nhập liệu cài; thẻ chỉ chuyển tiếp, không tự xử lý. */ onWheel?: WheelEventHandler<HTMLElement> }) {
  const t = useT();
  const { t: te } = useTe();
  const cfg = useEntSettings(!ent).settings.media;
  const tint = ent?.tint ?? cfg.tintFromCover;
  const artCol = useArtColor(m.art);
  const col = tint ? artCol : null;
  // Bảng màu theo bìa tính bằng lõi core/art-contrast (qua ent/contrast): chữ, thanh, chip luôn đạt WCAG AA.
  const theme = useMemo(() => (col ? artTheme(col) : null), [col]);
  const [opt, setOpt] = useState<Optimistic | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [selFailed, setSelFailed] = useState(false);
  const [offLocal, setOffLocal] = useState<Record<string, number>>({});
  const [srcLoaded, setSrcLoaded] = useState<{ list: LyricsSourceInfo[] | null; failed: boolean }>({ list: null, failed: false });
  const trackRef = useRef<HTMLDivElement>(null);
  // Trình phát đã gửi trạng thái mới (m.at đổi) hoặc quá 3 s: bỏ ghi đè.
  const live = opt && opt.baseAt === m.at && Date.now() - opt.setAt < 3000 ? opt : null;
  const playing = live?.playing ?? m.status === "Playing";
  const basePos = live?.pos ?? m.pos;
  const baseAt = live?.pos !== undefined ? live.setAt : m.at;
  // Windows chưa cho vị trí (posKnown=false) thì không bịa 0:00; vừa tự tua thì biết mình đang ở đâu.
  const known = live?.pos !== undefined || m.posKnown !== false;
  const posNow = (t: number) => positionAt({ pos: basePos, at: baseAt, dur: m.dur, status: playing ? "Playing" : "Paused", rate: m.rate }, t);
  const pos = posNow(Math.max(now, Date.now()));
  // Đồng hồ riêng của thẻ: đổi số ngay khi sang giây mới (đồng hồ chung 1 s có thể trễ hoặc bỏ một nhịp). Cùng giây thì không vẽ lại.
  const [, setSecond] = useState(0);
  useEffect(() => {
    if (!playing || !known) return;
    return setVisibleInterval(() => setSecond(Math.floor(posNow(Date.now()))), 250);
  }, [playing, known, basePos, baseAt, m.dur, m.rate]);
  const shown = scrub ?? (known ? pos : 0);
  const timed = known || scrub !== null;
  const pct = m.dur ? Math.min(100, (shown / m.dur) * 100) : 0;
  // Số còn lại tính từ số đã trôi đã làm tròn xuống: hai số luôn cộng đúng bằng thời lượng.
  const elapsedText = timed ? clock(shown) : "--:--";
  const rightText = timed ? `-${clock(m.dur - Math.floor(shown))}` : clock(m.dur);
  const valueText = timed ? `${clock(shown)} / ${clock(m.dur)}` : t("media.posUnknown");
  const valueNow = timed ? Math.round(shown) : undefined;
  const shuffleOn = live?.shuffle ?? m.shuffle ?? false;
  const repeatMode: RepeatMode = live?.repeat ?? m.repeat ?? "off";
  const ctl = controlsFor(m.caps, playing, m.dur > 0);
  const chips = sessionChips(m.sessions, m.id);
  const reduced = useReducedMotion();

  const cmd = (c: "toggle" | "next" | "prev") => () => {
    if (c === "toggle") setOpt({ playing: !playing, pos: known ? pos : undefined, shuffle: shuffleOn, repeat: repeatMode, setAt: Date.now(), baseAt: m.at });
    sendMediaCmd(c);
  };
  const toggleShuffle = () => {
    const on = !shuffleOn;
    setOpt({ playing, pos: known ? pos : undefined, shuffle: on, repeat: repeatMode, setAt: Date.now(), baseAt: m.at });
    void window.island.invoke("media:shuffle", on);
  };
  const cycleRepeat = () => {
    const mode = NEXT_REPEAT[repeatMode];
    setOpt({ playing, pos: known ? pos : undefined, shuffle: shuffleOn, repeat: mode, setAt: Date.now(), baseAt: m.at });
    void window.island.invoke("media:repeat", mode);
  };
  // Space phát/tạm dừng ở bất cứ đâu trong thẻ trừ khi đang ở nút/ô nhập (nút tự xử lý Space) và thanh tua (có phím riêng bên dưới).
  const onCardKey = (e: React.KeyboardEvent) => {
    if (e.key !== " " || e.defaultPrevented || !ctl.toggle) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "SUMMARY") return;
    e.preventDefault();
    cmd("toggle")();
  };
  const seekTo = (sec: number) => {
    if (!ctl.seek) return;
    const v = Math.max(0, Math.min(m.dur ? m.dur - 0.5 : sec, sec));
    setOpt({ playing, pos: v, shuffle: shuffleOn, repeat: repeatMode, setAt: Date.now(), baseAt: m.at });
    void window.island.invoke("media:seek", v);
  };
  const secAt = (clientX: number) => { const r = trackRef.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * m.dur; };
  const select = (id: string | null) => {
    setSelFailed(false);
    void Promise.resolve().then(() => mediaM5.select(id)).then((ok) => { if (!ok) setSelFailed(true); }, () => setSelFailed(true));
  };

  const trackId = cacheKey(m.title, m.artist, m.dur);
  const offset = offLocal[trackId] ?? (ent?.offsets ?? cfg.lyricsOffsets)[trackId] ?? 0;
  const setOffset = (ms: number) => {
    const prev = offset;
    setOffLocal((o) => ({ ...o, [trackId]: ms }));
    void Promise.resolve().then(() => mediaM5.lyricsOffset(trackId, ms)).then((ok) => { if (!ok) setOffLocal((o) => ({ ...o, [trackId]: prev })); else emitLyricsOffset(trackId, ms); }, () => setOffLocal((o) => ({ ...o, [trackId]: prev })));
  };
  const loadSources = () => {
    if (ent?.sources !== undefined || srcLoaded.list) return;
    setSrcLoaded({ list: null, failed: false });
    void Promise.resolve().then(() => mediaM5.lyricsSources()).then((l) => setSrcLoaded({ list: sanitizeSources(l), failed: false }), () => setSrcLoaded({ list: null, failed: true }));
  };
  const sources = ent?.sources !== undefined ? ent.sources : srcLoaded.list;

  const vars: Record<string, string> = col ? { "--art": col.accent, "--art-deep": col.deep, "--art-glow": col.glow } : {};
  if (theme) { vars["--ent-txt"] = theme.text; vars["--ent-sub"] = theme.sub; vars["--ent-bar"] = theme.bar; vars["--ent-track"] = theme.track; vars["--ent-on-bar"] = theme.onBar; }
  const barLabel = t("seek");
  return (
    <section className={`card media-card ent-mc ${col ? "tinted" : ""}`} style={vars as CSSProperties} onKeyDown={onCardKey} onWheel={onWheel}>
      <div className="media-top">
        <Cover m={m} size={58} radius={14} />
        <div className="grow">
          <div className="title big sens" title={m.title}>{m.title}</div>
          <div className="sub sens">{m.artist && <span className="artist">{m.artist}</span>}<span className="app-tag" title={m.app}>{m.app}</span></div>
        </div>
        <Wave active={playing} bars={5} size={22} color={col ? "var(--ent-bar, var(--art))" : "var(--accent)"} />
      </div>
      <SessionSwitcher chips={chips} pinned={m.pinned === true} failed={selFailed} onSelect={select} />
      {m.dur > 0 && (
        <div className="seek-row">
          <span className="mono">{elapsedText}</span>
          {ctl.seek ? (
            <div ref={trackRef} className={`seek scrub ${scrub !== null ? "active" : ""}`} role="slider" tabIndex={0} aria-label={barLabel} aria-valuemin={0} aria-valuemax={Math.round(m.dur)} aria-valuenow={valueNow} aria-valuetext={valueText} title={timed ? undefined : valueText}
              onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setScrub(secAt(e.clientX)); }}
              onPointerMove={(e) => { if (scrub !== null) setScrub(secAt(e.clientX)); }}
              onPointerUp={(e) => { if (scrub === null) return; const v = secAt(e.clientX); setScrub(null); seekTo(v); }}
              onPointerCancel={() => setScrub(null)}
              onKeyDown={(e) => {
                const k = seekKeyStep(e.key);
                if (k === null || (!known && typeof k === "number")) return;
                e.preventDefault();
                seekTo(k === "start" ? 0 : k === "end" ? m.dur : pos + k);
              }}>
              {/* Tiến độ chỉ đổi transform (scaleX), không đổi width: không buộc bố cục lại mỗi giây. */}
              <i style={{ transform: `scaleX(${pct / 100})` }} />{timed && <b style={{ left: `${pct}%` }} />}
            </div>
          ) : (
            <div className="seek" role="progressbar" aria-label={barLabel} aria-valuemin={0} aria-valuemax={Math.round(m.dur)} aria-valuenow={valueNow} aria-valuetext={valueText} title={timed ? undefined : valueText}><i style={{ transform: `scaleX(${pct / 100})` }} /></div>
          )}
          <span className="mono">{rightText}</span>
        </div>
      )}
      <div className="ctrls">
        {ctl.seek && known ? <button className="ctl sm" onClick={() => seekTo(pos - 10)} aria-label={t("back10")} title={t("back10")}><Skip back /></button> : <span />}
        {ctl.prev ? <button className="ctl" onClick={cmd("prev")} aria-label={t("prev")} title={t("prev")}><Icon name="prev" size={20} /></button> : <span />}
        {ctl.toggle ? <button className="ctl main" onClick={cmd("toggle")} aria-label={playing ? t("media.pauseAria") : t("media.playAria")} title={playing ? t("media.pauseAria") : t("media.playAria")}><Icon name={playing ? "pause" : "play"} size={24} /></button> : <span />}
        {ctl.next ? <button className="ctl" onClick={cmd("next")} aria-label={t("next")} title={t("next")}><Icon name="next" size={20} /></button> : <span />}
        {ctl.seek && known ? <button className="ctl sm" onClick={() => seekTo(pos + 10)} aria-label={t("fwd10")} title={t("fwd10")}><Skip /></button> : <span />}
      </div>
      {(ctl.shuffle || ctl.repeat) && (
        <div className="ent-mc-modes" role="group" aria-label={t("media.modes")}>
          {ctl.shuffle && <IconButton icon="shuffle" label={t("media.shuffle")} active={shuffleOn} onClick={toggleShuffle} />}
          {ctl.repeat && <IconButton icon={repeatMode === "one" ? "repeat1" : "repeat"} label={t(repeatMode === "one" ? "media.repeatOne" : repeatMode === "all" ? "media.repeatAll" : "media.repeatOff")} active={repeatMode !== "off"} onClick={cycleRepeat} />}
        </div>
      )}
      <details className="ent-mc-more" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) loadSources(); }}>
        <summary>{te("lyricsMore")}</summary>
        <LyricsOffsetRow valueMs={offset} onChange={setOffset} />
        <LyricsSourcesList sources={sources} failed={ent?.sources === undefined && srcLoaded.failed} onRetry={() => { setSrcLoaded({ list: null, failed: false }); loadSources(); }} />
      </details>
    </section>
  );
}
