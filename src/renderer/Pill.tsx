import type { Activity, ArbiterResult } from "../core/activity";
import type { AgentRoster } from "../core/agent-roster";
import type { AgentBoard } from "../core/agent-board";
import type { SessionView } from "../core/types";
import { BOARD_NEEDS } from "../core/agent-board";
import { CountRing, RosterBadge, RunningRing } from "./agents/roster";
import { makeRt, useRt } from "./agents/roster/i18n";
import { RosterIcon } from "./agents/roster/icons";
import { BOARD_ICON, badgeFromBoard, badgeModel, type BadgeModel } from "./agents/roster/model";
import { RosterBadgeParts, RosterBadgeView } from "./agents/roster/RosterBadge";
import { countedSessions, counts, STATE_COLOR } from "./format";
import { Icon, StateIcon } from "./icons";
import { useT } from "./i18n";
import { Countdown } from "./Chips";
import { Wave } from "./Wave";
import { Gauge } from "./viz";
import { useArtColor } from "./art";
import { Cover, type MediaState } from "./MediaTab";
import { useAgentIcon, useAppIcons } from "./appIcons";
import { AppIconImg, AppIconSlot, AppIconWait, useAppIconUrl } from "./AppIcon";
import type { AgentSource } from "../core/types";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, onEvent } from "./ipc-ns";
import { coalesceTicks, MEDIA_HOVER_MS, releaseHold, setHold, setMediaPill, useLiveMotion, wheelTicks, wheelVolume } from "./live-motion";
import { isRealKey } from "./i18n/ime";

/** Dữ liệu nhạc (có ảnh bìa) lấy từ snapshot, không gửi kèm hoạt động để giảm dung lượng IPC. */
let currentMedia: MediaState | undefined;
/** Nhạc đã hiện tên đủ lâu: thu gọn viên thuốc về chỉ còn ảnh bìa (trỏ vào sóng âm thì hiện lại tên). */
let compactMedia = false;
const artOf = (a: Activity) => (a.moduleId === "media" ? currentMedia ?? (a.data as MediaState | undefined) : undefined);

const TONE: Record<string, string> = { run: "var(--ai-accent)", wait: "var(--ai-warning)", done: "var(--ai-success)", warn: "var(--ai-stale)", danger: "var(--ai-danger)", info: "var(--accent)" };
/** Chữ của hoạt động này có thể lộ nội dung riêng (chế độ riêng tư làm mờ). Chỉ báo mic/camera, giờ tập trung, hệ thống thì vẫn đọc được. */
const PLAIN_MODULES = new Set(["calls", "pomodoro", "system", "updater", "controls"]);
const sensCls = (a: Activity) => (PLAIN_MODULES.has(a.moduleId) || a.summary.countdownTo ? "" : " sens");
const LIVE_ICONS = new Set(["music", "mic", "camera", "timer"]);

/** Icon thật của nơi agent chạy (VS Code / app Claude / terminal), nếu lấy được. */
/** Mọi hình ở hai đầu viên (ảnh bìa, icon app, vòng đếm) cùng một cỡ: cách đầu viên đúng bằng lề trên dưới (styles/pill-slots.css). */
const PILL_ART = 24;
function SourceBadge({ src, size = 20 }: { src?: AgentSource; size?: number }) {
  const icons = useAppIcons();
  const url = src ? icons[src] : undefined;
  return url ? <img className="src-ic" data-overlap-ok="own:các biểu tượng nơi chạy xếp chồng nhẹ (-6px) theo thiết kế" src={url} alt="" width={size} height={size} draggable={false} /> : null;
}

/** Huy hiệu của một hoạt động: icon thật của app gửi (thông báo Windows) nếu có, không thì biểu tượng loại trên nền màu. Đang tra icon thì chừa ô trống. */
function Badge({ a, c }: { a: Activity; c?: string }) {
  return <AppIconSlot iconKey={a.summary.iconKey} className="app-icon-pill"><span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={14} /></span></AppIconSlot>;
}
function Glyph({ a, size }: { a: Activity; size: number }) {
  return <AppIconSlot iconKey={a.summary.iconKey} className="app-icon-bubble"><Icon name={a.summary.icon} size={size} /></AppIconSlot>;
}

/** Đầu trái khi viên chỉ có một vòng/chip: icon nơi agent chạy (không có thì hình agent), ô cố định nên icon tới sau không xê dịch. */
function Lead({ src }: { src?: AgentSource }) {
  const url = useAgentIcon(src);
  return <span className="pill-lead" aria-hidden="true">{url ? <AppIconImg url={url} className="app-icon-pill" /> : url === null ? <AppIconWait className="app-icon-pill" /> : <Icon name="agent" size={16} />}</span>;
}

/** Bong bóng agent: icon nơi chạy; đang tra thì chừa ô cùng cỡ; nơi không có icon (codex, không rõ) thì vẽ biểu tượng loại, không để trống. */
function BubbleSource({ a, src, size, glyph }: { a: Activity; src: AgentSource; size: number; glyph: number }) {
  const url = useAgentIcon(src);
  if (url) return <SourceBadge src={src} size={size} />;
  return url === null ? <span className="app-icon app-icon-wait" style={{ width: size, height: size }} aria-hidden="true" /> : <Glyph a={a} size={glyph} />;
}

/** Icon app của tin chưa đọc mới nhất: giữ ô trong lúc chờ ảnh; app không có icon thì chỉ còn chip số, nằm giữa. */
function SenderIcon({ iconKey }: { iconKey: string }) {
  const url = useAppIconUrl(iconKey);
  if (url === undefined) return null;
  return <span className="pill-sender" aria-hidden="true">{url && <AppIconImg url={url} className="app-icon-pill" />}</span>;
}

/** Nơi chạy chung của các phiên đứng sau vòng/chip duy nhất; nhiều nơi khác nhau thì không chọn. */
function leadSource(sessions: SessionView[], board: AgentBoard | undefined, idleShown: boolean): AgentSource | undefined {
  const ids = board && new Set(board.items.filter((i) => i.status === "needs" || i.status === "running" || (i.status === "done" && i.unseen) || (idleShown && i.status === "idle")).map((i) => i.sessionId));
  const found = new Set((ids ? sessions.filter((s) => ids.has(s.id)) : countedSessions(sessions)).map((s) => s.source));
  return found.size === 1 ? [...found][0] : undefined;
}

function Left({ a, now, roster, board }: { a: Activity; now: number; roster?: AgentRoster; board?: AgentBoard }) {
  const media = artOf(a);
  const col = useArtColor(media?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number; sources?: AgentSource[] } | undefined) : undefined;
  const place = useAgentIcon(d?.source); // trước mọi nhánh return: số hook không được đổi giữa các lần vẽ
  // M7: huy hiệu theo đơn vị (agent chính + subagent) và theo lý do cần bạn (quyền / câu hỏi / kế hoạch / thông tin / lỗi).
  if (roster && a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you")) {
    return <RosterBadge roster={roster} board={board} split />;
  }
  if (a.moduleId === "agents" && a.key === "running") {
    return (
      <span className="pl" style={{ color: c }}>
        <RunningRing count={d?.count ?? 1} compact />
      </span>
    );
  }
  // Nơi chạy không có icon (codex, không rõ): rơi về huy hiệu thường; icon đang tra thì chừa ô trống, không vẽ hình khác rồi đổi.
  const app = place ? <SourceBadge src={d!.source} size={PILL_ART} /> : place === null ? <AppIconWait className="app-icon-pill" /> : null;
  return (
    <span className="pl" style={{ color: media ? "var(--fg)" : c }} title={media && compactMedia ? a.summary.text : undefined}>
      {media ? <Cover m={media} size={PILL_ART} radius={7} /> : app ?? <Badge a={a} c={c} />}
      {!(media && compactMedia) && <span className={`chip-text${sensCls(a)}`}>{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>}
    </span>
  );
}
function Right({ a, now, alone, roster, board }: { a: Activity; now: number; alone: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  const source = a.moduleId === "agents" ? (a.data as { source?: AgentSource } | undefined)?.source : undefined;
  const place = useAgentIcon(source);
  const col = useArtColor(artOf(a)?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const media = artOf(a);
  // Đang đếm ngược: vòng nhỏ cho biết còn bao nhiêu phần, có ích hơn sóng trang trí.
  const total = (a.data as { totalMs?: number } | undefined)?.totalMs;
  if (alone && a.summary.countdownTo && total) return <span className="lz-left" style={{ color: c }}><Gauge full value={(a.summary.countdownTo - now) / total}>{null}</Gauge></span>;
  // Agent: vòng có số đã tự quay; sóng dành riêng cho âm thanh (nhạc, mic) nên không lặp lại ở đây.
  if (alone && a.moduleId === "agents") return null;
  if (alone) return <Wave active={LIVE_ICONS.has(a.summary.icon)} color={c} bars={4} size={16} />;
  // Hoạt động phụ luôn gọn: chỉ icon (ảnh bìa / icon ứng dụng / vòng xoay + số), không chen tên dài vào chỗ hẹp.
  const d = a.moduleId === "agents" ? (a.data as { count?: number } | undefined) : undefined;
  if (roster && a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you")) return <span className="pr compact" title={a.summary.text}><RosterBadge roster={roster} board={board} variant="pill" hideDone silent /></span>;
  if (a.moduleId === "agents" && a.key === "running") return <span className="pr compact" title={a.summary.text}><RunningRing count={d?.count ?? 1} compact /></span>;
  if (!a.summary.countdownTo) {
    return (
      <span className="pr compact" style={{ color: media ? "var(--fg)" : c }} title={a.summary.text}>
        {media ? <Cover m={media} size={PILL_ART} radius={7} /> : place ? <SourceBadge src={source} size={PILL_ART} /> : place === null ? <AppIconWait className="app-icon-pill" /> : <Badge a={a} c={c} />}
      </span>
    );
  }
  return (
    <span className="pr" style={{ color: media ? "var(--fg)" : c }}>
      <span className="chip-text">{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>
      {media ? <Cover m={media} size={PILL_ART} radius={7} /> : <Badge a={a} c={c} />}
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
 * Ô nhạc ở cuối viên thuốc. Bình thường chỉ rộng đúng bằng sóng âm (không chừa chỗ trống); trỏ chuột vào sóng thì ⏯ ⏭ trượt ra (`open`, giữ tới khi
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
        : !vol && <span className="pm-idle" aria-hidden="true"><Wave active={playing} color={col?.accent ?? TONE.info!} bars={4} size={16} /></span>}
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

/** Bong bóng nhạc chính: ảnh bìa + tên bài một lúc + sóng, rồi co lại. Không co tới cụt: có vòng đã xong / chưa giao việc thì nhường chỗ cho vòng, không thì giữ một đoạn tên ngắn. */
function MediaBubble({ m, text, rings }: { m: MediaState; text: string; rings: ReactNode }) {
  const playing = m.status === "Playing";
  const compact = useMediaCompact(m, playing);
  return (
    <>
      <span className="iv-bubble-art"><Cover m={m} size={24} radius={7} /></span>
      {/* key: gắn lại phần tử để khối đo bề rộng ở App (theo dõi cây con) đo lại lúc thu gọn. */}
      {(!compact || !rings) && <span key={compact ? "short" : "full"} className={`iv-bubble-text sens${compact ? " is-short" : ""}`}>{text}</span>}
      {rings}
      <span className="iv-bubble-end"><Wave active={playing} color="var(--fg)" bars={3} size={12} /></span>
    </>
  );
}

/** Viên thuốc: trái = hoạt động chính, phải = hoạt động phụ hoặc sóng âm; không có gì thì chỉ còn vạch mờ (hoặc số agent). */
export function Pill({ arb, sessions, dnd, now, onOpen, media, saving = false, savingHard = saving, roster, board, trailing, unread = 0, unreadIconKey, onOpenInbox }: { /** Huy hiệu cuối hàng (hộp thư): nằm TRONG viên thuốc nên được đo và canh như mọi phần khác. */ trailing?: ReactNode; /** Số tin chưa đọc (huy hiệu có thể là phần tử không vẽ gì nên không suy từ `trailing`). */ unread?: number; /** Khóa icon app của tin chưa đọc mới nhất. */ unreadIconKey?: string; /** Bấm vào chip / icon hộp thư. */ onOpenInbox?(): void; arb: ArbiterResult; sessions: SessionView[]; dnd: boolean; now: number; onOpen(): void; media?: MediaState; saving?: boolean; /** Pin yếu / ép tiết kiệm: dừng cả chỉ báo đang sống (mặc định = `saving`). */ savingHard?: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  currentMedia = media;
  const t = useT();
  const { rt } = useRt();
  const c = counts(sessions);
  const boardModel = board ? badgeFromBoard(board, rt) : undefined;
  const [hovered, setHovered] = useState(false);
  // Hoạt ảnh lặp chỉ chạy từng đợt: khi trạng thái đổi, khi rê chuột, và nhịp ngắn mỗi 30 s (xem live-motion.ts).
  const sig = [arb.primary?.moduleId, arb.primary?.key, arb.secondary?.moduleId, arb.secondary?.key, c.map(([st, n]) => `${st}${n}`).join(), board ? `${board.counts.running}.${board.counts.needs}.${board.counts.unseen}.${board.counts.idle}` : roster ? `${roster.totals.running}.${roster.totals.needsYou}.${roster.totals.done}` : ""].join("|");
  const burst = useLiveMotion(sig, hovered, saving);

  // Nhạc: rê chuột thì hiện ⏯ ⏭; vừa tạm dừng bằng nút vẫn giữ nút tới khi rời chuột (hoạt động nhạc biến mất khi dừng phát).
  const mediaActive = arb.primary?.moduleId === "media" || arb.secondary?.moduleId === "media";
  const [stickyMedia, setStickyMedia] = useState(false);
  useEffect(() => { if (!hovered) setStickyMedia(false); else if (mediaActive) setStickyMedia(true); }, [hovered, mediaActive]);
  const hasMedia = !!media && (mediaActive || (stickyMedia && hovered));
  const mediaCompact = useMediaCompact(media, mediaActive);
  // Đã trỏ vào sóng âm: hiện tên bài và ⏯ ⏭ cho tới khi chuột rời viên thuốc.
  const [peek, setPeek] = useState(false);
  // Tên bài đang thu chỉ hiện lại khi trỏ vào ẢNH BÌA: hiện cùng lúc với nút thì ô nhạc bị đẩy khỏi con trỏ, không bấm được.
  const [titlePeek, setTitlePeek] = useState(false);
  useEffect(() => { if (!hovered) { setPeek(false); setTitlePeek(false); } }, [hovered]);
  compactMedia = mediaCompact && !titlePeek;
  // Phản hồi ngay khi bấm: đổi icon ⏯ / đánh dấu "bài kế đang chờ" trước khi trình phát trả lời; quá hạn thì về đúng trạng thái thật.
  const [optPlaying, setOptPlaying] = useState<boolean | null>(null);
  const mediaPlaying = optPlaying ?? media?.status === "Playing";
  useEffect(() => { if (optPlaying === null) return; if (optPlaying === (media?.status === "Playing")) { setOptPlaying(null); return; } const tm = setTimeout(() => setOptPlaying(null), 2500); return () => clearTimeout(tm); }, [optPlaying, media?.status]);
  const [skipping, setSkipping] = useState<string | null>(null);
  useEffect(() => { if (skipping === null) return; if (skipping !== media?.title) { setSkipping(null); return; } const tm = setTimeout(() => setSkipping(null), 1500); return () => clearTimeout(tm); }, [skipping, media?.title]);
  const lastMove = useRef(0);
  // Còn đang di chuột trên viên thuốc nhạc nghĩa là còn đang nhắm: tính lại thời gian chờ tự bung.
  const onPointerMove = (e: React.PointerEvent) => { if (hasMedia && mediaCompact && (e.target as Element).closest(".cover")) setTitlePeek(true); if (!hasMedia || Date.now() - lastMove.current < 100) return; lastMove.current = Date.now(); setHold(MEDIA_HOVER_MS); };
  // Nhạc đang phát: sóng chuyển động liên tục (không chỉ theo đợt như các hoạt động khác), trừ khi giảm chuyển động / tiết kiệm pin.
  // Agent đang chạy: vòng xoay quay liên tục (không chỉ trong đợt chuyển động), trừ khi tiết kiệm pin.
  // Không chỉ khi agent là hoạt động CHÍNH: nhạc đứng chính, agent chạy ở vòng đếm bên cạnh thì vòng cũng phải quay.
  const agentRunning = (arb.primary?.moduleId === "agents" && arb.primary.key === "running") || sessions.some((s) => s.state === "running") || (board ? board.counts.running > 0 : (roster?.totals.running ?? 0) > 0);
  // Có phiên cần bạn: nhịp mờ cũng chạy liên tục (dừng giữa đợt có thể rơi đúng lúc icon đang mờ).
  const needsYou = sessions.some((s) => s.state === "waiting") || (roster?.totals.needsYou ?? 0) > 0 || (board?.counts.needs ?? 0) > 0;
  // Chỉ rút sạc (tiết kiệm "mềm"): các chỉ báo này vẫn chạy, CSS hạ số khung/giây. Pin yếu / ép tiết kiệm (savingHard): dừng hẳn.
  const playing = burst || ((agentRunning || needsYou || (mediaActive && !!mediaPlaying)) && !savingHard);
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
    if (c === "toggle") setOptPlaying(!mediaPlaying); else setSkipping(media?.title ?? "");
    void window.island.invoke("media:cmd", c);
  };

  const volNode = volFlash && (
    <span className="pm-vol" role="status" title={volFlash.level === null ? t("media.volOff") : undefined}>
      <Icon name="speaker" size={14} />
      {volFlash.level === null ? <em>{t("media.volOffShort")}</em> : <b>{volFlash.level}</b>}
    </span>
  );
  // Nhạc vừa tạm dừng (không còn là hoạt động) nhưng chuột còn trên viên thuốc: nhạc vẫn đứng bên trái, hoạt động khác dồn sang cạnh nó,
  // để nút không bị đổi chỗ ngay dưới con trỏ.
  const pausedMedia = hasMedia && !mediaActive ? media : undefined;
  // Giữ đúng bên mà nhạc đang đứng trước khi tạm dừng (chính = trái, phụ = phải) để viên thuốc không đảo chỗ dưới con trỏ.
  const mediaRight = useRef(false);
  if (mediaActive) mediaRight.current = arb.primary?.moduleId !== "media";
  const pausedRight = !!pausedMedia && mediaRight.current && !!arb.primary;
  // Hoạt động bị ô nhạc tạm dừng chiếm chỗ (không còn chỗ vẽ) vẫn phải được đếm trong "+N".
  const more = arb.overflow + (pausedMedia && !pausedRight && arb.secondary ? 1 : 0);

  // Không có hoạt động chính: đếm theo BẢNG agent (cùng số với tab Agent): cần bạn, đang chạy, xong CHƯA XEM, thêm vòng phiên chưa giao việc.
  const idle = board?.counts.idle ?? 0;
  const quietModel: BadgeModel | undefined = boardModel && {
    ...boardModel,
    chips: idle ? [...boardModel.chips, { id: "idle", kind: "idle", icon: "silent", count: idle, label: rt("ariaIdle", { n: idle }) }] : boardModel.chips,
    aria: [boardModel.chips.length ? boardModel.aria : "", idle ? rt("ariaIdle", { n: idle }) : ""].filter(Boolean).join(", "),
  };
  const quietUnits = (quietModel?.chips ?? c).length;
  const hasUnread = unread > 0;
  // Chỉ có đúng MỘT vòng đếm/chip: thêm icon nơi agent chạy ở đầu kia để viên có hai đầu cân nhau (như Dynamic Island).
  const chips = roster ? (boardModel ?? badgeModel(roster, rt)).chips.length : undefined;
  const loneAgent = !arb.primary ? quietUnits === 1
    : arb.primary.moduleId === "agents" && (arb.primary.key === "running" ? (chips === undefined ? c.length <= 1 : chips === 1) : arb.primary.key === "needs-you" && chips === 1);
  const lead = loneAgent && !pausedMedia && !dnd && !hasUnread && arb.overflow === 0 && !arb.secondary;
  // Hoạt động chính không phải agent (nhạc, đếm ngược, mic...): câu hỏi/lỗi và kết quả chưa xem vẫn phải thấy trên viên.
  const extraChips = (arb.primary || pausedMedia) && arb.primary?.moduleId !== "agents" && arb.secondary?.moduleId !== "agents"
    ? (boardModel?.chips.filter((x) => x.kind === "needs" || x.kind === "done") ?? []) : [];

  // Nhạc ở đầu trái: ô nhịp/nút đứng liền sau tên bài (một cụm), trạng thái khác dồn về cuối (CSS `order`, ô nhạc vẫn ở một chỗ trong cây).
  const mediaLead = hasMedia && (pausedMedia ? !pausedRight : arb.primary?.moduleId === "media");
  const label = arb.primary?.summary.text ? `Agent Island: ${arb.primary.summary.text}` : "Agent Island";
  return (
    <button className={`pill ${playing ? "" : "still"}${lead ? " has-lead" : ""}${mediaLead ? " media-lead" : ""}`} aria-label={label}
      // Bấm vào khe giữa hai nút (trong ô nhạc) không mở island: người dùng đang nhắm nút. Chip/icon hộp thư mở thẳng hộp thư.
      onClick={(e) => { const el = e.target as Element; if (el.closest(".pm-slot")) return; if (onOpenInbox && el.closest(".inb-pill, .pill-sender")) onOpenInbox(); else onOpen(); }} data-gesture-zone={hasMedia ? "music" : undefined}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => { setHovered(false); releaseHold(); }} onPointerMove={onPointerMove} onWheel={onWheel}>
      {lead && <Lead src={leadSource(sessions, board, !arb.primary)} />}
      {pausedMedia && pausedRight && arb.primary ? (
        <>
          <Left a={arb.primary} now={now} roster={roster} board={board} />
          <span className="pr compact" style={{ color: "var(--fg)" }}><Cover m={pausedMedia} size={PILL_ART} radius={7} /></span>
        </>
      ) : pausedMedia ? (
        <>
          <span className="pl" style={{ color: "var(--fg)" }}><Cover m={pausedMedia} size={PILL_ART} radius={7} />{!compactMedia && <span className="chip-text sens">{pausedMedia.title}</span>}</span>
          {arb.primary && <Right a={arb.primary} now={now} alone={false} roster={roster} board={board} />}
        </>
      ) : arb.primary ? (
        <>
          <Left a={arb.primary} now={now} roster={roster} board={board} />
          {arb.secondary && !(roster && arb.primary.moduleId === "agents" && arb.secondary.moduleId === "agents") ? (
            <Right a={arb.secondary} now={now} alone={false} roster={roster} board={board} />
          ) : (
            <>
              {/* Agent: ngoài việc đang chạy, luôn cho thấy cả số phiên chờ / đã xong */}
              {arb.primary.moduleId === "agents" && !roster && c.filter(([st]) => st !== "running").map(([st, n]) => (
                <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}><StateIcon state={st} size={14} /><b>{n}</b></span>
              ))}
              {/* Nhạc đứng một mình: đầu phải là ô nhạc (đã có sóng), không vẽ sóng lần nữa. */}
              {arb.primary.moduleId !== "media" && <Right a={arb.primary} now={now} alone />}
            </>
          )}
        </>
      ) : quietUnits === 0 ? (
        // Không có gì về agent: chỉ có tin chưa đọc thì icon app gửi (chip số ở cuối), không thì vạch mờ. Không vẽ vạch cạnh thứ khác.
        hasUnread ? unreadIconKey && <SenderIcon iconKey={unreadIconKey} /> : !dnd && <span className="pill-empty" aria-hidden="true" />
      ) : quietModel ? (
        <RosterBadgeParts model={quietModel} />
      ) : (
        c.map(([st, n]) => st === "running" || st === "done" || st === "idle" ? <span key={st} className="ros-run" title={t(st)}><CountRing kind={st} count={n} compact /></span> : (
          <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}>
            <StateIcon state={st} size={14} />
            <b>{n}</b>
          </span>
        ))
      )}
      {extraChips.length > 0 && <span className="pill-agents"><RosterBadgeView model={{ ...boardModel!, chips: extraChips }} variant="pill" /></span>}
      {arb.primary && !pausedMedia && !hasMedia && more > 0 && <span className="more">+{more}</span>}
      {/* Một vị trí duy nhất trong cây cho mọi trường hợp: ô nhạc không bị gỡ ra gắn lại giữa lúc đang bấm. */}
      {hasMedia && media && <MediaSlot m={media} open={peek} onPeek={() => setPeek(true)} playing={mediaPlaying} busy={skipping !== null} vol={volNode} onToggle={() => cmd("toggle")} onNext={() => cmd("next")} />}
      {hasMedia && more > 0 && <span className="more">+{more}</span>}
      {dnd && <Icon name="moon" size={14} />}
      {trailing}
    </button>
  );
}

/** Vòng đi kèm ở bong bóng TRÁI: phiên đã xong chưa xem, phiên mở sẵn chưa giao việc. Cùng cách đếm với huy hiệu trên viên thuốc. */
export function extraRings(roster?: AgentRoster, board?: AgentBoard): { done: number; idle: number } {
  return board ? { done: board.counts.unseen, idle: board.counts.idle } : { done: roster?.totals.done ?? 0, idle: roster?.totals.idle ?? 0 };
}

/** "1 đã xong, 2 chưa giao việc" cho nhãn đọc và tooltip của bong bóng. */
export function extraRingsText(lang: Parameters<typeof makeRt>[0], roster?: AgentRoster, board?: AgentBoard): string {
  const rt = makeRt(lang), x = extraRings(roster, board);
  return [x.done > 0 && rt("ariaDone", { n: x.done }), x.idle > 0 && rt("ariaIdle", { n: x.idle })].filter(Boolean).join(", ");
}

/**
 * Nội dung một bong bóng (chế độ hai bong bóng) — cùng cách vẽ như viên thuốc: nhạc có ảnh bìa + sóng khi đang phát,
 * agent đang chạy CHỈ là vòng tròn có số (tên phiên ở tooltip, nhường chỗ cho hoạt động khác), còn lại là icon (bong bóng chính thêm chữ ngắn).
 */
export function bubbleBody(a: Activity, role: "primary" | "secondary", media: MediaState | undefined, roster?: AgentRoster, board?: AgentBoard): ReactNode {
  const isMedia = a.moduleId === "media";
  const m = isMedia ? (media ?? (a.data as MediaState | undefined)) : undefined;
  const c = TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number } | undefined) : undefined;
  const size = role === "primary" ? 24 : 18;
  const x = role === "primary" ? extraRings(roster, board) : { done: 0, idle: 0 };
  const rings = x.done + x.idle > 0 ? (
    <span className="iv-bubble-rings">
      {x.done > 0 && <CountRing kind="done" count={x.done} compact />}
      {x.idle > 0 && <CountRing kind="idle" count={x.idle} compact />}
    </span>
  ) : null;
  if (m) {
    if (role === "primary") return <MediaBubble m={m} text={a.summary.text || m.title} rings={rings} />;
    // Bong bóng phụ: ảnh bìa tròn đồng tâm với mép + nhịp nhạc khi đang phát.
    return <><span className="iv-bubble-art"><Cover m={m} size={PILL_ART} radius={PILL_ART / 2} /></span>{m.status === "Playing" && <span className="iv-bubble-end"><Wave active color="var(--fg)" bars={3} size={12} /></span>}</>;
  }
  if (a.moduleId === "agents" && a.key === "running") {
    const n = board?.counts.running ?? roster?.totals.running ?? d?.count ?? 1;
    return <><span className="iv-bubble-art"><RunningRing count={Math.max(1, n)} compact /></span>{rings}</>;
  }
  // Cần bạn: cùng hình lý do (quyền / câu hỏi / kế hoạch…) với huy hiệu trên viên thuốc.
  const need = a.moduleId === "agents" && a.key === "needs-you" && board ? BOARD_NEEDS.find((x) => board.needsByReason[x] > 0) : undefined;
  return (
    <>
      {need ? <RosterIcon name={BOARD_ICON[need]} size={16} /> : d?.source ? <BubbleSource a={a} src={d.source} size={size} glyph={role === "primary" ? 14 : 16} /> : <Glyph a={a} size={role === "primary" ? 14 : 16} />}
      {role === "primary" && a.summary.text && <span className={`iv-bubble-text${sensCls(a)}`}>{a.summary.text}</span>}
      {rings}
    </>
  );
}
