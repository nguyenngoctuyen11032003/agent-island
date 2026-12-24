import { useEffect, useMemo, useRef, useState } from "react";
import type { MediaState } from "../MediaTab";
import { useArtColor } from "../art";
import { Button, EmptyState, ErrorState, Skeleton } from "../design";
import { artTheme } from "../ent/contrast";
import { useT, type Key } from "../i18n";
import { Icon } from "../icons";
import { api } from "../ipc-ns";
import type { IslandTabProps } from "../tabs-registry";
import { cacheKey } from "../../core/lyrics-lrc";
import { currentLines, listenLyricsOffset, trackKey, viewOf } from "./lyrics-view";
import { setVisibleInterval } from "../visible-interval";

type LyricsResult = Awaited<ReturnType<IslandApi["media"]["methods"]["lyrics"]>>;

/**
 * Tab "Lời bài hát" (Agent F): dòng đang hát + dòng kế, cuộn mượt theo vị trí phát (nội suy từ pos/at),
 * đúng khi tua/tạm dừng. Gọi mạng chỉ ở main (LRCLIB) và chỉ khi module bật + người dùng đã đồng ý.
 */
export function LyricsPanel({ snap, now, setToast }: IslandTabProps) {
  const t = useT();
  const tk = (k: string) => t(k as Key);
  const media = snap.data.media as MediaState | undefined;
  const key = trackKey(media);
  const [res, setRes] = useState<{ key: string; r: LyricsResult } | null>(null);
  const [nonce, setNonce] = useState(0);
  const color = useArtColor(media?.art);
  // Chỉnh lệch lời ở thẻ nhạc: main áp lệch khi trả lời, nên tải lại ngay để lời dịch theo (không đợi đổi bài).
  const track = media ? cacheKey(media.title, media.artist, media.dur) : "";
  useEffect(() => listenLyricsOffset((k) => { if (k === track) setNonce((n) => n + 1); }), [track]);

  useEffect(() => {
    if (!key || !media) return;
    let live = true;
    // Trả lời thiếu (kênh chưa sẵn sàng) cũng là lỗi có nút Thử lại, không để "Đang tìm lời…" mãi.
    void Promise.resolve().then(() => api("media").lyrics({ title: media.title, artist: media.artist, dur: media.dur }))
      .then((r) => { if (live) setRes({ key, r: r ?? { status: "error" } }); }, () => { if (live) setRes({ key, r: { status: "error" } }); });
    return () => { live = false; };
    // media.* đọc theo key: chỉ tra lại khi đổi bài hoặc bấm Thử lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);

  const view = viewOf(!!key, res?.key === key ? res.r : null);
  // Màu theo bìa đi qua artTheme (lõi art-contrast): chữ/tô dòng luôn đạt WCAG AA trên nền tô.
  const theme = color ? artTheme(color) : null;
  const style = theme ? ({ "--lyr-c": theme.sub, "--lyr-bg": theme.bg } as React.CSSProperties) : undefined;

  const [agreeing, setAgreeing] = useState(false);
  const agree = async () => {
    setAgreeing(true);
    try {
      await window.island.invoke("settings:set", { features: { media: { lyricsConsent: true } } });
      setRes(null); setNonce((n) => n + 1);
    } catch {
      setToast(tk("media.error"));
    } finally { setAgreeing(false); }
  };

  return (
    <div className="lyr" style={style}>
      {/* Trang đã có tiêu đề "Lời bài hát": chỉ hiện tên bài, không lặp tiêu đề khi chưa có bài. */}
      {media?.title && (
        <header className="lyr-head">
          <Icon name="music" size={16} />
          <div className="lyr-track">
            <b title={media.title}>{media.title}</b>
            {media.artist && <span title={media.artist}>{media.artist}</span>}
          </div>
        </header>
      )}
      {view.kind === "nothing" && <EmptyState icon="music" title={tk("media.nothing")} hint={tk("media.nothingHint")} />}
      {view.kind === "loading" && <Skeleton rows={4} label={tk("media.loading")} />}
      {view.kind === "off" && <EmptyState icon="music" title={tk("media.moduleOff")} action={{ label: tk("media.enable"), onClick: () => void window.island.invoke("app:settings", "#peeks") }} />}
      {view.kind === "consent" && (
        <div className="lyr-consent" role="dialog" aria-label={tk("media.consentTitle")}>
          <b>{tk("media.consentTitle")}</b>
          <p>{tk("media.consentBody")}</p>
          <Button variant="primary" size="sm" loading={agreeing} onClick={() => void agree()}>{tk("media.agree")}</Button>
        </div>
      )}
      {view.kind === "message" && (view.retry
        ? <ErrorState title={tk(`media.${view.key}`)} fix={tk(view.key === "busy" ? "media.busyFix" : "media.errorFix")} retryLabel={tk("media.retry")} onRetry={() => { setRes(null); setNonce((n) => n + 1); }} />
        : <EmptyState icon="music" title={tk(`media.${view.key}`)} />)}
      {view.kind === "plain" && <div className="lyr-plain"><small>{tk("media.plainOnly")}</small><pre>{view.text}</pre></div>}
      {view.kind === "synced" && media && <Synced lines={view.lines} media={media} now={now} />}
      {(view.kind === "synced" || view.kind === "plain") && <small className="lyr-src">{tk("media.source")}</small>}
    </div>
  );
}

/** Danh sách dòng dịch bằng transform để dòng đang hát luôn ở giữa; tự chạy theo rAF khi đang phát. */
function Synced({ lines, media, now: snapNow }: { lines: { t: number; text: string }[]; media: MediaState; now: number }) {
  const [tick, setTick] = useState(snapNow);
  useEffect(() => {
    setTick(Date.now());
    if (media.status !== "Playing") return;
    // Hẹn giờ 5 lần/giây (không dùng rAF 60 lần/giây chỉ để bỏ qua phần lớn khung hình); dừng khi cửa sổ ẩn.
    return setVisibleInterval(() => setTick(Date.now()), 200);
  }, [media.status, media.pos, media.at, media.rate]);
  const { index, progress } = useMemo(() => currentLines(lines, media, tick), [lines, media, tick]);
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLOListElement>(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const el = box.current?.children[Math.max(0, index)] as HTMLElement | undefined;
    if (el && wrap.current) setShift(wrap.current.clientHeight / 2 - (el.offsetTop + el.offsetHeight / 2));
  }, [index, lines]);
  return (
    <div ref={wrap} className="lyr-view" aria-live="polite">
      <ol ref={box} className="lyr-lines" style={{ transform: `translateY(${shift}px)` }}>
        {lines.map((l, i) => (
          <li key={i} aria-current={i === index ? "true" : undefined} className={i === index ? "cur" : i === index + 1 ? "next" : i < index ? "past" : ""} style={i === index ? ({ "--p": progress } as React.CSSProperties) : undefined}>
            {l.text || <Icon name="music" size={16} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

