import { useEffect, useState } from "react";
import { Icon } from "../icons";
import type { MediaState } from "../MediaTab";
import { useProfile } from "../profiles/useProfile";
import { sendMediaCmd } from "./client";
import { clipText } from "./format";
import { useTe } from "./i18n";
import { controlsFor } from "./media-model";
import { shouldShowPauseSummary, summaryRows, type SummaryItem } from "./movie-model";

export interface MovieEdgeViewProps {
  /** Phiên phim/video đang phát (MediaState). Thiếu: chỉ hiện số tin chờ. */
  media?: Pick<MediaState, "title" | "status" | "caps"> | null;
  /** Số tin đang chờ (ProfileSnapshot.hiddenCount). */
  hiddenCount: number;
  onCmd?(c: "toggle" | "next" | "prev"): void;
  /** Có thì số tin chờ là nút mở hộp thư. */
  onOpenInbox?(): void;
}

/**
 * Điều khiển gọn khi chạm mép trên lúc xem phim (hồ sơ Xem phim, edge-reveal): tên phim, phát/tạm dừng/trước/sau (chỉ nút có trong `caps`)
 * và số tin đang chờ. Không tự bung, không chiếm phím tắt (chỉ Tab/Enter trên từng nút). Không có gì để hiện → không dựng.
 */
export function MovieEdgeView({ media, hiddenCount, onCmd, onOpenInbox }: MovieEdgeViewProps) {
  const { t } = useTe();
  const n = Math.max(0, Math.floor(Number(hiddenCount) || 0));
  if (!media && n === 0) return null;
  const playing = media?.status === "Playing";
  const ctl = media ? controlsFor(media.caps, playing, false) : null;
  const countText = t("edgePending", { n });
  return (
    <div className="ent-edge" role="toolbar" aria-label={t("edgeTitle")}>
      {media && <span className="ent-edge-t sens" title={media.title}>{clipText(media.title || t("edgeUnknown"), 40)}</span>}
      {media && ctl && onCmd && (ctl.prev || ctl.toggle || ctl.next) && (
        <span className="ent-edge-c">
          {ctl.prev && <button type="button" className="ent-b ent-b-sq" aria-label={t("edgePrev")} title={t("edgePrev")} onClick={() => onCmd("prev")}><Icon name="prev" size={16} /></button>}
          {ctl.toggle && <button type="button" className="ent-b ent-b-sq" aria-label={t(playing ? "edgePause" : "edgePlay")} title={t(playing ? "edgePause" : "edgePlay")} onClick={() => onCmd("toggle")}><Icon name={playing ? "pause" : "play"} size={16} /></button>}
          {ctl.next && <button type="button" className="ent-b ent-b-sq" aria-label={t("edgeNext")} title={t("edgeNext")} onClick={() => onCmd("next")}><Icon name="next" size={16} /></button>}
        </span>
      )}
      {n > 0 && (onOpenInbox
        ? <button type="button" className="ent-b ent-edge-n" aria-label={t("edgePendingOpen", { n })} onClick={onOpenInbox}>{countText}</button>
        : <span className="ent-edge-n" role="status">{countText}</span>)}
    </div>
  );
}

function FromProfile(p: Omit<MovieEdgeViewProps, "hiddenCount">) {
  const prof = useProfile();
  return <MovieEdgeView {...p} hiddenCount={prof.snap?.hiddenCount ?? 0} />;
}

/** Điều khiển mép trên khi xem phim có lệnh thật (media:cmd). `hiddenCount` thiếu thì tự lấy từ profile:state/profile:changed. */
export function MovieEdge({ media, hiddenCount, onOpenInbox }: { media?: MovieEdgeViewProps["media"]; hiddenCount?: number; onOpenInbox?(): void }) {
  const common = { media, onCmd: sendMediaCmd, ...(onOpenInbox ? { onOpenInbox } : {}) };
  return hiddenCount !== undefined ? <MovieEdgeView {...common} hiddenCount={hiddenCount} /> : <FromProfile {...common} />;
}

export interface PauseSummaryCardProps {
  /** EntSettings.movie.summaryOnPause. */
  enabled: boolean;
  /** Phim đang tạm dừng. */
  paused: boolean;
  /** Đã tạm dừng bao lâu (ms) — người tích hợp tính. Chỉ hiện khi > 2 phút. */
  pausedMs: number;
  /** Số tin đã nhận trong lúc xem. */
  count: number;
  /** Vài tin tiêu biểu (không bắt buộc); thiếu thì chỉ hiện số. */
  items?: readonly SummaryItem[];
  onOpenInbox?(): void;
  onDismiss?(): void;
}

/** Thẻ tóm tắt tin đã nhận khi phim tạm dừng quá 2 phút (chỉ khi người dùng bật). Bỏ qua thì ẩn tới lần tạm dừng sau. */
export function PauseSummaryCard({ enabled, paused, pausedMs, count, items, onOpenInbox, onDismiss }: PauseSummaryCardProps) {
  const { t } = useTe();
  const show = shouldShowPauseSummary({ enabled, paused, pausedMs, count });
  const [gone, setGone] = useState(false);
  useEffect(() => { if (!show) setGone(false); }, [show]);
  if (!show || gone) return null;
  const n = Math.floor(count);
  const { shown, more } = summaryRows(items, n);
  return (
    <section className="ent-pause" role="region" aria-label={t("pauseTitle")}>
      <header className="ent-h"><b>{t("pauseHead", { n })}</b></header>
      {shown.length > 0 && (
        <ul className="ent-pause-list">
          {shown.map((it) => <li key={it.id}><span className="ent-pause-t sens">{clipText(it.title, 70)}</span>{it.sub && <span className="ent-pause-s sens">{clipText(it.sub, 40)}</span>}</li>)}
        </ul>
      )}
      {more > 0 && <div className="ent-hint">{t("pauseMore", { n: more })}</div>}
      <div className="ent-pause-a">
        {onOpenInbox && <button type="button" className="ent-b ent-b-ok" onClick={onOpenInbox}>{t("pauseOpen")}</button>}
        <button type="button" className="ent-b" onClick={() => { setGone(true); onDismiss?.(); }}>{t("pauseDismiss")}</button>
      </div>
    </section>
  );
}
