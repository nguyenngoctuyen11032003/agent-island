import type { Activity, ArbiterResult } from "../core/activity";
import type { AgentRoster } from "../core/agent-roster";
import type { AgentBoard } from "../core/agent-board";
import type { SessionView } from "../core/types";
import { RosterBadge, RunningRing } from "./agents/roster";
import { counts, STATE_COLOR } from "./format";
import { Icon, StateIcon } from "./icons";
import { useT } from "./i18n";
import { Countdown } from "./Chips";
import { Wave } from "./Wave";
import { Gauge } from "./viz";
import { useArtColor } from "./art";
import { Cover, type MediaState } from "./MediaTab";
import { useAppIcons } from "./appIcons";
import type { AgentSource } from "../core/types";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, onEvent } from "./ipc-ns";
import { coalesceTicks, releaseHold, setHold, setMediaPill, useLiveMotion, wheelTicks, wheelVolume } from "./live-motion";
import { isRealKey } from "./i18n/ime";

/** Dữ liệu nhạc (có ảnh bìa) lấy từ snapshot, không gửi kèm hoạt động để giảm dung lượng IPC. */
let currentMedia: MediaState | undefined;
/** Nhạc đã hiện tên đủ lâu: thu gọn viên thuốc về chỉ còn ảnh bìa (rê chuột thì hiện lại tên). */
let compactMedia = false;
const artOf = (a: Activity) => (a.moduleId === "media" ? currentMedia ?? (a.data as MediaState | undefined) : undefined);

const TONE: Record<string, string> = { run: "var(--ai-accent)", wait: "var(--ai-warning)", done: "var(--ai-success)", warn: "var(--ai-stale)", danger: "var(--ai-danger)", info: "var(--accent)" };
/** Chữ của hoạt động này có thể lộ nội dung riêng (chế độ riêng tư làm mờ). Chỉ báo mic/camera, giờ tập trung, hệ thống thì vẫn đọc được. */
const PLAIN_MODULES = new Set(["calls", "pomodoro", "system", "updater", "controls"]);
const sensCls = (a: Activity) => (PLAIN_MODULES.has(a.moduleId) || a.summary.countdownTo ? "" : " sens");
const LIVE_ICONS = new Set(["agent", "music", "mic", "camera", "focus"]);

/** Agent đang chạy: vòng xoay + vạch sóng, kèm số phiên — nhìn qua biết ngay bao nhiêu agent đang làm. */
function RunRing({ n, color }: { n: number; color: string }) {
  return (
    <span className="run-ring" style={{ color }} aria-label={`${n}`}>
      <span className="rr" data-overlap-ok="own:hai lớp của một biểu tượng">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="10" className="rr-track" /></svg>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="rr-arc"><circle cx="12" cy="12" r="10" /></svg>
        <i /><i /><i />
      </span>
      <b>{n}</b>
    </span>
  );
}

/** Icon thật của nơi agent chạy (VS Code / app Claude / terminal), nếu lấy được. */
function SourceBadge({ src, size = 20 }: { src?: AgentSource; size?: number }) {
  const icons = useAppIcons();
  const url = src ? icons[src] : undefined;
  return url ? <img className="src-ic" data-overlap-ok="own:các biểu tượng nơi chạy xếp chồng nhẹ (-6px) theo thiết kế" src={url} alt="" width={size} height={size} draggable={false} /> : null;
}

function Left({ a, now, roster, board }: { a: Activity; now: number; roster?: AgentRoster; board?: AgentBoard }) {
  const media = artOf(a);
  const col = useArtColor(media?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number; sources?: AgentSource[] } | undefined) : undefined;
  // M7: huy hiệu theo đơn vị (agent chính + subagent) và theo lý do cần bạn (quyền / câu hỏi / kế hoạch / thông tin / lỗi).
  if (roster && a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you")) {
    return (
      <span className="pl" style={{ color: c }}>
        <RosterBadge roster={roster} board={board} variant="pill" />
        {d?.sources?.map((s) => <SourceBadge key={s} src={s} size={16} />)}
      </span>
    );
  }
  if (a.moduleId === "agents" && a.key === "running") {
    return (
      <span className="pl" style={{ color: c }}>
        <RunRing n={d?.count ?? 1} color={c ?? "var(--ai-accent)"} />
        {d?.sources?.map((s) => <SourceBadge key={s} src={s} size={16} />)}
      </span>
    );
  }
  const app = d?.source ? <SourceBadge src={d.source} /> : null;
  return (
    <span className="pl" style={{ color: media ? "var(--fg)" : c }} title={media && compactMedia ? a.summary.text : undefined}>
      {media ? <Cover m={media} size={22} radius={6} /> : app ?? <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
      {!(media && compactMedia) && <span className={`chip-text${sensCls(a)}`}>{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>}
    </span>
  );
}
function Right({ a, now, alone, roster, board }: { a: Activity; now: number; alone: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  const icons = useAppIcons();
  const col = useArtColor(artOf(a)?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const media = artOf(a);
  // Đang đếm ngược: vòng nhỏ cho biết còn bao nhiêu phần, có ích hơn sóng trang trí.
  const total = (a.data as { totalMs?: number } | undefined)?.totalMs;
  if (alone && a.summary.countdownTo && total) return <span className="lz-left" style={{ color: c }}><Gauge full value={(a.summary.countdownTo - now) / total}>{null}</Gauge></span>;
  if (alone) return <Wave active={LIVE_ICONS.has(a.summary.icon)} color={c} bars={4} size={16} />;
  // Hoạt động phụ luôn gọn: chỉ icon (ảnh bìa / icon ứng dụng / vòng xoay + số), không chen tên dài vào chỗ hẹp.
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number } | undefined) : undefined;
  if (roster && a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you")) return <span className="pr compact" title={a.summary.text}><RosterBadge roster={roster} board={board} variant="pill" hideDone silent /></span>;
  if (a.moduleId === "agents" && a.key === "running") return <span className="pr compact" title={a.summary.text}><RunRing n={d?.count ?? 1} color={c ?? "var(--ai-accent)"} /></span>;
  if (!a.summary.countdownTo) {
    return (
      <span className="pr compact" style={{ color: media ? "var(--fg)" : c }} title={a.summary.text}>
        {media ? <Cover m={media} size={22} radius={6} /> : d?.source && icons[d.source] ? <SourceBadge src={d.source} /> : <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
      </span>
    );
  }
  return (
    <span className="pr" style={{ color: media ? "var(--fg)" : c }}>
      <span className="chip-text">{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>
      {media ? <Cover m={media} size={22} radius={6} /> : <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
    </span>
  );
}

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
function MediaCtrls({ playing, onToggle, onNext }: { playing: boolean; onToggle(): void; onNext(): void }) {
  const t = useT();
  const act = (fn: () => void) => (e: React.SyntheticEvent) => { e.stopPropagation(); e.preventDefault(); fn(); };
  // Nhấn xuống không được lọt tới viên thuốc / cử chỉ của island (nếu không, cú nhấn bị nuốt và nút không nhận).
  const stop = (e: React.SyntheticEvent) => { e.stopPropagation(); };
  const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (isRealKey(e) || e.key === " ") act(fn)(e); };
  return (
    <span className="pm-ctrls" onPointerEnter={() => setHold(Infinity)} onPointerLeave={() => releaseHold()}>
      <span role="button" tabIndex={0} className="pm-btn" aria-label={t("play")} title={t("play")} onPointerDown={stop} onClick={act(onToggle)} onKeyDown={key(onToggle)}><Icon name={playing ? "pause" : "play"} size={15} /></span>
      <span role="button" tabIndex={0} className="pm-btn" aria-label={t("next")} title={t("next")} onPointerDown={stop} onClick={act(onNext)} onKeyDown={key(onNext)}><Icon name="next" size={15} /></span>
    </span>
  );
}

/** Viên thuốc: trái = hoạt động chính, phải = hoạt động phụ hoặc sóng âm; không có gì thì chỉ còn vạch mờ (hoặc số agent). */
export function Pill({ arb, sessions, dnd, now, onOpen, media, saving = false, roster, board }: { arb: ArbiterResult; sessions: SessionView[]; dnd: boolean; now: number; onOpen(): void; media?: MediaState; saving?: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  currentMedia = media;
  const t = useT();
  const c = counts(sessions);
  const [hovered, setHovered] = useState(false);
  // Hoạt ảnh lặp chỉ chạy từng đợt: khi trạng thái đổi, khi rê chuột, và nhịp ngắn mỗi 30 s (xem live-motion.ts).
  const sig = [arb.primary?.moduleId, arb.primary?.key, arb.secondary?.moduleId, arb.secondary?.key, c.map(([st, n]) => `${st}${n}`).join(), board ? `${board.counts.running}.${board.counts.needs}.${board.counts.unseen}` : roster ? `${roster.totals.running}.${roster.totals.needsYou}.${roster.totals.done}` : ""].join("|");
  const burst = useLiveMotion(sig, hovered, saving);

  // Nhạc: rê chuột thì hiện ⏯ ⏭; vừa tạm dừng bằng nút vẫn giữ nút tới khi rời chuột (hoạt động nhạc biến mất khi dừng phát).
  const mediaActive = arb.primary?.moduleId === "media" || arb.secondary?.moduleId === "media";
  const [stickyMedia, setStickyMedia] = useState(false);
  useEffect(() => { if (!hovered) setStickyMedia(false); else if (mediaActive) setStickyMedia(true); }, [hovered, mediaActive]);
  const hasMedia = !!media && (mediaActive || (stickyMedia && hovered));
  // Hiện tên bài ~6 s mỗi khi đổi bài / bắt đầu phát, rồi thu gọn còn ảnh bìa; rê chuột thì hiện lại.
  const mediaKey = media ? `${media.title}|${media.artist ?? ""}` : "";
  const [mediaCompact, setMediaCompact] = useState(false);
  useEffect(() => { setMediaCompact(false); if (!mediaActive) return; const tm = setTimeout(() => setMediaCompact(true), 6000); return () => clearTimeout(tm); }, [mediaKey, mediaActive]);
  compactMedia = mediaCompact && !hovered;
  const [optPlaying, setOptPlaying] = useState<{ v: boolean; at: number } | null>(null);
  const mediaPlaying = optPlaying && Date.now() - optPlaying.at < 2500 ? optPlaying.v : media?.status === "Playing";
  // Nhạc đang phát: sóng chuyển động liên tục (không chỉ theo đợt như các hoạt động khác), trừ khi giảm chuyển động / tiết kiệm pin.
  // Agent đang chạy: vòng xoay quay liên tục (không chỉ trong đợt chuyển động), trừ khi tiết kiệm pin.
  const agentRunning = arb.primary?.moduleId === "agents" && arb.primary.key === "running";
  // Có phiên cần bạn: nhịp mờ cũng chạy liên tục (dừng giữa đợt có thể rơi đúng lúc icon đang mờ).
  const needsYou = sessions.some((s) => s.state === "waiting") || (roster?.totals.needsYou ?? 0) > 0;
  const playing = burst || ((agentRunning || needsYou || (mediaActive && !!mediaPlaying)) && !saving);
  useEffect(() => { setMediaPill(hasMedia); }, [hasMedia]);
  useEffect(() => () => { setMediaPill(false); releaseHold(); }, []);

  // Cuộn chuột: chỉnh âm lượng tổng (cần module Điều khiển). Hiện mức mới trong ~1,2 s.
  const vol = useRef<{ level: number; at: number } | null>(null);
  const acc = useRef(0);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [volFlash, setVolFlash] = useState<{ level: number | null; at: number } | null>(null);
  useEffect(() => { if (!volFlash) return; const tm = setTimeout(() => setVolFlash(null), 1200); return () => clearTimeout(tm); }, [volFlash]);
  useEffect(() => () => clearTimeout(sendTimer.current), []);
  const onWheel = (e: React.WheelEvent) => {
    if (!hasMedia) return;
    setHold(1500);
    const w = wheelTicks(acc.current, e.deltaY, e.deltaMode);
    acc.current = w.rest;
    if (!w.ticks) return;
    const cached = vol.current && Date.now() - vol.current.at < 5000 ? vol.current.level : undefined;
    if (cached !== undefined) applyVolume(cached, w.ticks); else readAndApply(w.ticks);
  };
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
  const cmd = (c: "toggle" | "next") => {
    if (c === "toggle") setOptPlaying({ v: !mediaPlaying, at: Date.now() });
    void window.island.invoke("media:cmd", c);
  };

  const showCtrls = hasMedia && hovered;
  const volNode = volFlash && (
    <span className="pm-vol" role="status" title={volFlash.level === null ? t("media.volOff") : undefined}>
      <Icon name="speaker" size={13} />
      {volFlash.level === null ? <em>{t("media.volOffShort")}</em> : <><span className="pm-vol-bar"><i style={{ transform: `scaleX(${volFlash.level / 100})` }} /></span><b>{volFlash.level}</b></>}
    </span>
  );
  const ctrls = showCtrls && <MediaCtrls playing={mediaPlaying} onToggle={() => cmd("toggle")} onNext={() => cmd("next")} />;
  // Nhạc vừa tạm dừng (không còn là hoạt động) nhưng chuột còn trên viên thuốc: vẽ viên thuốc nhạc từ dữ liệu media.
  const pausedMedia = hasMedia && !mediaActive && !arb.primary ? media : undefined;

  const label = arb.primary?.summary.text ? `Agent Island: ${arb.primary.summary.text}` : "Agent Island";
  return (
    <button className={`pill ${playing ? "" : "still"} ${showCtrls ? "has-ctrls" : ""}`} onClick={onOpen} aria-label={label} data-gesture-zone={hasMedia ? "music" : undefined}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => { setHovered(false); releaseHold(); }} onWheel={onWheel}>
      {pausedMedia ? (
        <>
          <span className="pl" style={{ color: "var(--fg)" }}><Cover m={pausedMedia} size={22} radius={6} /><span className="chip-text sens">{pausedMedia.title}</span></span>
          {volNode || ctrls}
        </>
      ) : arb.primary ? (
        <>
          <Left a={arb.primary} now={now} roster={roster} board={board} />
          {arb.secondary && !(roster && arb.primary.moduleId === "agents" && arb.secondary.moduleId === "agents") ? (
            <>
              <Right a={arb.secondary} now={now} alone={false} roster={roster} board={board} />
              {/* Nhạc là hoạt động chính hay phụ đều có nút ⏯ ⏭ và mức âm lượng khi cuộn (trước đây nhạc chính + hoạt động phụ thì cuộn đổi âm lượng mà không hiện gì). */}
              {mediaActive && (volNode || ctrls)}
            </>
          ) : (
            <>
              {/* Agent: ngoài việc đang chạy, luôn cho thấy cả số phiên chờ / đã xong */}
              {arb.primary.moduleId === "agents" && !roster && c.filter(([st]) => st !== "running").map(([st, n]) => (
                <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}><StateIcon state={st} size={12} /><b>{n}</b></span>
              ))}
              {(arb.primary.moduleId === "media" && (volNode || ctrls)) || <Right a={arb.primary} now={now} alone />}
            </>
          )}
          {hasMedia && !mediaActive && (volNode || ctrls)}
          {arb.overflow > 0 && <span className="more">+{arb.overflow}</span>}
        </>
      ) : c.length === 0 ? (
        <span className="pill-empty" aria-hidden="true" />
      ) : (
        c.map(([st, n]) => (
          <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}>
            <StateIcon state={st} size={12} />
            <b>{n}</b>
          </span>
        ))
      )}
      {dnd && <Icon name="moon" size={11} />}
    </button>
  );
}

/** Một agent: tên phiên; nhiều agent: "Agent" (số đã nằm trong vòng, không lặp lại). */
function AgentBubbleText({ n, name }: { n: number; name: string }) {
  const t = useT();
  return <span className={`iv-bubble-text${n === 1 ? " sens" : ""}`}>{n === 1 && name ? name : t("agents")}</span>;
}

/**
 * Nội dung một bong bóng (chế độ hai bong bóng) — cùng cách vẽ như viên thuốc: nhạc có ảnh bìa + sóng khi đang phát,
 * agent đang chạy có vòng xoay, còn lại là icon (bong bóng chính thêm chữ ngắn). Bong bóng phụ gọn: chỉ icon/ảnh.
 */
export function bubbleBody(a: Activity, role: "primary" | "secondary", media: MediaState | undefined, roster?: AgentRoster, board?: AgentBoard): ReactNode {
  const isMedia = a.moduleId === "media";
  const m = isMedia ? (media ?? (a.data as MediaState | undefined)) : undefined;
  const c = TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number } | undefined) : undefined;
  const size = role === "primary" ? 24 : 18;
  if (m) {
    const playing = m.status === "Playing";
    return (
      <>
        {/* Bong bóng tròn: ảnh bìa tròn gần đầy khung, đồng tâm với mép; bong bóng chính: ô vuông bo góc. */}
        <span className="iv-bubble-art"><Cover m={m} size={role === "primary" ? size : 28} radius={role === "primary" ? 7 : 14} /></span>
        {role === "primary" && <span className="iv-bubble-text sens">{a.summary.text || m.title}</span>}
        {role === "primary" && <span className="iv-bubble-end"><Wave active={playing} color="var(--fg)" bars={3} size={12} /></span>}
      </>
    );
  }
  if (a.moduleId === "agents" && a.key === "running") {
    const n = board?.counts.running ?? roster?.totals.running ?? d?.count ?? 1;
    return (
      <>
        <span className="iv-bubble-art"><RunningRing count={Math.max(1, n)} compact={role === "primary"} /></span>
        {role === "primary" && <AgentBubbleText n={n} name={a.summary.text} />}
      </>
    );
  }
  return (
    <>
      {d?.source ? <SourceBadge src={d.source} size={size} /> : <Icon name={a.summary.icon} size={role === "primary" ? 14 : 16} />}
      {role === "primary" && a.summary.text && <span className={`iv-bubble-text${sensCls(a)}`}>{a.summary.text}</span>}
    </>
  );
}
