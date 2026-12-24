// Phần nhạc của island thu gọn (ô sóng / ⏯ ⏭, cuộn chỉnh âm lượng, phản hồi bấm): dùng chung cho viên thuốc gộp và bong bóng tách đôi.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wave } from "./Wave";
import { useArtColor } from "./art";
import type { MediaState } from "./MediaTab";
import { Icon } from "./icons";
import { useT } from "./i18n";
import { isRealKey } from "./i18n/ime";
import { api, onEvent } from "./ipc-ns";
import { claimMediaPill, coalesceTicks, MEDIA_HOVER_MS, releaseHold, setHold, wheelTicks, wheelVolume } from "./live-motion";

/** Âm lượng tổng qua module Điều khiển (controls:state / controls:cmd). null = module tắt hoặc không đọc được. */
async function readMasterVolume(): Promise<number | null> {
  const ctl = api("controls");
  try {
    const st = await ctl.state();
    if (st.audio.master) return st.audio.master.level;
    // Chưa từng đọc (tab Điều khiển chưa mở): xin một lượt đọc rồi chờ sự kiện trạng thái.
    if (!(await ctl.watch(true))) return null;
    const lv = await new Promise<number | null>((res) => {
      const off = onEvent("controls", "state", (s) => {
        if (s.audio.master) { off(); clearTimeout(t); res(s.audio.master.level); }
      });
      const t = setTimeout(() => { off(); res(null); }, 2500);
    });
    void ctl.watch(false);
    return lv;
  } catch { return null; }
}

/** Nút nhạc trên viên thuốc: ⏯ và ⏭. span role=button vì nằm trong nút viên thuốc (không lồng <button>). */
function MediaCtrls({ playing, busy, onToggle, onNext }: { playing: boolean; /** Vừa bấm "bài kế", đang chờ trình phát đổi bài. */ busy: boolean; onToggle(): void; onNext(): void }) {
  const t = useT();
  const act = (fn: () => void) => (e: React.SyntheticEvent) => { e.stopPropagation(); e.preventDefault(); fn(); };
  // Nhấn xuống không được lọt tới viên thuốc / cử chỉ của island (nếu không, cú nhấn bị nuốt và nút không nhận).
  const stop = (e: React.SyntheticEvent) => { e.stopPropagation(); };
  const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (isRealKey(e) || e.key === " ") act(fn)(e); };
  return (
    <span className="pm-ctrls">
      <span role="button" tabIndex={0} className="pm-btn" aria-label={t("play")} onPointerDown={stop} onClick={act(onToggle)} onKeyDown={key(onToggle)}><Icon name={playing ? "pause" : "play"} size={16} /></span>
      <span role="button" tabIndex={0} className={`pm-btn${busy ? " is-busy" : ""}`} aria-label={t("next")} onPointerDown={stop} onClick={act(onNext)} onKeyDown={key(onNext)}><Icon name="next" size={16} /></span>
    </span>
  );
}

/**
 * Ô nhạc. Bình thường chỉ rộng đúng bằng sóng âm (không chừa chỗ trống); trỏ chuột vào sóng thì ⏯ ⏭ trượt ra (`open`, giữ tới khi
 * chuột rời viên thuốc). Cuộn chuột hiện mức âm lượng. Bấm vào khe giữa hai nút không mở island; chuột còn trong ô thì không tự bung.
 * Đổi nội dung bằng cách gắn/gỡ phần tử để App (theo dõi cây con) đo lại bề rộng viên thuốc.
 */
export function MediaSlot({ m, open, playing, busy, vol, onPeek, onToggle, onNext }: { m: MediaState; open: boolean; playing: boolean; busy: boolean; vol: ReactNode; onPeek(): void; onToggle(): void; onNext(): void }) {
  const col = useArtColor(m.art);
  const stop = (e: React.SyntheticEvent) => { e.stopPropagation(); };
  // Trình phát đóng lúc chuột đang trên ô: ô bị gỡ mà không có pointerleave, phải tự nhả lệnh giữ "đừng bung".
  useEffect(() => () => releaseHold(), []);
  return (
    <span className={`pm-slot${open ? " is-open" : ""}${vol ? " has-vol" : ""}`} data-slot="media" data-open={open || undefined} onPointerDown={stop} onPointerEnter={() => { setHold(Infinity); onPeek(); }} onPointerLeave={() => releaseHold()}>
      {open ? <MediaCtrls playing={playing} busy={busy} onToggle={onToggle} onNext={onNext} />
        : !vol && <span className="pm-idle" aria-hidden="true"><Wave active={playing} color={col?.accent ?? "var(--accent)"} bars={4} size={16} /></span>}
      {vol}
    </span>
  );
}

/** Hiện tên bài ~6 s mỗi khi đổi bài / bắt đầu phát, rồi báo thu gọn (chỉ còn ảnh bìa). Dùng chung cho viên thuốc và bong bóng tách đôi. */
const TITLE_MS = 6000;
function useMediaCompact(media: MediaState | undefined, active: boolean): boolean {
  const key = media ? `${media.title}|${media.artist ?? ""}` : "";
  const [compact, setCompact] = useState(false);
  useEffect(() => { setCompact(false); if (!active) return; const tm = setTimeout(() => setCompact(true), TITLE_MS); return () => clearTimeout(tm); }, [key, active]);
  return compact;
}

export interface MusicUi {
  /** Trạng thái phát đang vẽ (đổi ngay khi bấm, trước khi trình phát trả lời). */
  playing: boolean;
  /** Tên bài đã thu: chỉ còn ảnh bìa (trỏ vào ảnh bìa thì hiện lại). */
  compact: boolean;
  /** Ô sóng / nút; null khi không có nhạc. */
  slot: ReactNode;
  onPointerMove(e: React.PointerEvent): void;
  onWheel(e: React.WheelEvent): void;
}

/**
 * @param active nhạc đang được vẽ (kể cả đang giữ sau khi tạm dừng)
 * @param hovered chuột đang trên viên thuốc / cụm bong bóng
 */
export function useMusicControls(media: MediaState | undefined, active: boolean, hovered: boolean): MusicUi {
  const t = useT();
  const on = active && !!media;
  const mediaCompact = useMediaCompact(media, on);
  // Đã trỏ vào sóng âm: hiện ⏯ ⏭ cho tới khi chuột rời viên thuốc.
  const [peek, setPeek] = useState(false);
  // Tên bài đang thu chỉ hiện lại khi trỏ vào ẢNH BÌA: hiện cùng lúc với nút thì ô nhạc bị đẩy khỏi con trỏ, không bấm được.
  const [titlePeek, setTitlePeek] = useState(false);
  useEffect(() => { if (!hovered) { setPeek(false); setTitlePeek(false); } }, [hovered]);
  // Phản hồi ngay khi bấm: đổi icon ⏯ / đánh dấu "bài kế đang chờ" trước khi trình phát trả lời; quá hạn thì về đúng trạng thái thật.
  const [optPlaying, setOptPlaying] = useState<boolean | null>(null);
  const playing = optPlaying ?? media?.status === "Playing";
  useEffect(() => { if (optPlaying === null) return; if (optPlaying === (media?.status === "Playing")) { setOptPlaying(null); return; } const tm = setTimeout(() => setOptPlaying(null), 2500); return () => clearTimeout(tm); }, [optPlaying, media?.status]);
  const [skipping, setSkipping] = useState<string | null>(null);
  useEffect(() => { if (skipping === null) return; if (skipping !== media?.title) { setSkipping(null); return; } const tm = setTimeout(() => setSkipping(null), 1500); return () => clearTimeout(tm); }, [skipping, media?.title]);
  const lastMove = useRef(0);
  // Còn đang di chuột trên chỗ có nhạc nghĩa là còn đang nhắm: tính lại thời gian chờ tự bung.
  const onPointerMove = (e: React.PointerEvent) => { if (on && mediaCompact && (e.target as Element).closest(".cover")) setTitlePeek(true); if (!on || Date.now() - lastMove.current < 100) return; lastMove.current = Date.now(); setHold(MEDIA_HOVER_MS); };
  useEffect(() => (on ? claimMediaPill() : undefined), [on]);
  useEffect(() => () => releaseHold(), []);

  // Cuộn chuột: chỉnh âm lượng tổng (cần module Điều khiển). Hiện mức mới trong ~1,2 s.
  const vol = useRef<{ level: number; at: number } | null>(null);
  const acc = useRef(0);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [volFlash, setVolFlash] = useState<{ level: number | null; at: number } | null>(null);
  useEffect(() => { if (!volFlash) return; const tm = setTimeout(() => setVolFlash(null), 1200); return () => clearTimeout(tm); }, [volFlash]);
  useEffect(() => () => clearTimeout(sendTimer.current), []);
  const applyVolume = (base: number | null, ticks: number) => {
    if (base === null) { setVolFlash({ level: null, at: Date.now() }); return; }
    const next = wheelVolume(base, ticks);
    vol.current = { level: next, at: Date.now() };
    setVolFlash({ level: next, at: Date.now() });
    // Gộp các nấc cuộn liên tiếp: chỉ gửi mức cuối sau 120 ms.
    clearTimeout(sendTimer.current);
    sendTimer.current = setTimeout(() => { void api("controls").cmd({ type: "volume", level: next }).catch(() => undefined); }, 120);
  };
  // apply chỉ đụng ref và setState (ổn định) nên giữ bản đầu tiên là đủ.
  const [readAndApply] = useState(() => coalesceTicks(readMasterVolume, applyVolume));
  const onWheel = (e: React.WheelEvent) => {
    if (!on) return;
    setHold(1500);
    const w = wheelTicks(acc.current, e.deltaY, e.deltaMode);
    acc.current = w.rest;
    if (!w.ticks) return;
    const cached = vol.current && Date.now() - vol.current.at < 5000 ? vol.current.level : undefined;
    if (cached !== undefined) applyVolume(cached, w.ticks); else readAndApply(w.ticks);
  };
  const cmd = (c: "toggle" | "next") => {
    if (c === "toggle") setOptPlaying(!playing); else setSkipping(media?.title ?? "");
    void window.island.invoke("media:cmd", c);
  };

  const volNode = volFlash && (
    <span className="pm-vol" role="status" title={volFlash.level === null ? t("media.volOff") : undefined}>
      <Icon name="speaker" size={14} />
      {volFlash.level === null ? <em>{t("media.volOffShort")}</em> : <b>{volFlash.level}</b>}
    </span>
  );
  const slot = on ? <MediaSlot m={media!} open={peek} onPeek={() => setPeek(true)} playing={playing} busy={skipping !== null} vol={volNode} onToggle={() => cmd("toggle")} onNext={() => cmd("next")} /> : null;
  return { playing, compact: mediaCompact && !titlePeek, slot, onPointerMove, onWheel };
}
