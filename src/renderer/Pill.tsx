import type { Activity, ArbiterResult } from "../core/activity";
import type { AgentRoster } from "../core/agent-roster";
import type { AgentBoard } from "../core/agent-board";
import type { SessionView } from "../core/types";
import { BOARD_NEEDS } from "../core/agent-board";
import { agentMarks, composePill, type AgentMark, type PillComposition } from "../core/pill-compose";
import { CountRing, RosterBadge, RunningRing } from "./agents/roster";
import { makeRt, useRt, type Rt } from "./agents/roster/i18n";
import { RosterIcon } from "./agents/roster/icons";
import { BOARD_ICON, badgeFromBoard, badgeModel, type BadgeChip, type BadgeModel } from "./agents/roster/model";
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
import { useState, type ReactNode } from "react";
import { releaseHold, useLiveMotion } from "./live-motion";
import { useMusicControls, type MusicUi } from "./pill-music";

export { MediaSlot } from "./pill-music";

/** Trạng thái nhạc để vẽ ảnh bìa: dữ liệu từ snapshot (có ảnh, không gửi kèm hoạt động để giảm dung lượng IPC). */
const artOf = (a: Activity, media?: MediaState) => (a.moduleId === "media" ? media ?? (a.data as MediaState | undefined) : undefined);
/** Viên chính kiểu "đang chạy / cần bạn" đã vẽ đủ mọi số agent. */
const allMarks = (a: Activity) => a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you");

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

/** Bong bóng agent: icon nơi chạy; đang tra thì chừa ô cùng cỡ; nơi không có icon (không rõ, chưa cài) thì vẽ biểu tượng loại, không để trống. */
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

function Left({ a, now, media: song, compact, roster, board }: { a: Activity; now: number; media?: MediaState; compact: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  const media = artOf(a, song);
  const col = useArtColor(media?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number; sources?: AgentSource[] } | undefined) : undefined;
  const place = useAgentIcon(d?.source); // trước mọi nhánh return: số hook không được đổi giữa các lần vẽ
  // M7: huy hiệu theo đơn vị (agent chính + subagent) và theo lý do cần bạn (quyền / câu hỏi / kế hoạch / thông tin / lỗi).
  if (roster && allMarks(a)) return <RosterBadge roster={roster} board={board} split />;
  if (a.moduleId === "agents" && a.key === "running") {
    return (
      <span className="pl" style={{ color: c }}>
        <RunningRing count={d?.count ?? 1} compact />
      </span>
    );
  }
  // Nơi chạy không có icon (không rõ, chưa cài): rơi về huy hiệu thường; icon đang tra thì chừa ô trống, không vẽ hình khác rồi đổi.
  const app = place ? <SourceBadge src={d!.source} size={PILL_ART} /> : place === null ? <AppIconWait className="app-icon-pill" /> : null;
  const small = !!media && compact;
  return (
    <span className="pl" style={{ color: media ? "var(--fg)" : c }} title={small && a.summary.text ? a.summary.text : undefined}>
      {media ? <Cover m={media} size={PILL_ART} radius={7} /> : app ?? <Badge a={a} c={c} />}
      {!small && !!(a.summary.countdownTo || a.summary.text) && <span className={`chip-text${sensCls(a)}`}>{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>}
    </span>
  );
}
/** Đầu phải: bong bóng phụ gộp vào viên (luôn gọn), hoặc (`alone`) chỉ báo đang sống của một việc đứng một mình. */
function Right({ a, now, alone }: { a: Activity; now: number; alone: boolean }) {
  const c = TONE[a.summary.tone ?? "info"];
  // Đang đếm ngược: vòng nhỏ cho biết còn bao nhiêu phần, có ích hơn sóng trang trí.
  const total = (a.data as { totalMs?: number } | undefined)?.totalMs;
  if (alone && a.summary.countdownTo && total) return <span className="lz-left" style={{ color: c }}><Gauge full value={(a.summary.countdownTo - now) / total}>{null}</Gauge></span>;
  // Agent: vòng có số đã tự quay; sóng dành riêng cho âm thanh (nhạc, mic) nên không lặp lại ở đây.
  if (alone && a.moduleId === "agents") return null;
  if (alone) return <Wave active={LIVE_ICONS.has(a.summary.icon)} color={c} bars={4} size={16} />;
  // Hoạt động phụ luôn gọn: chỉ biểu tượng (kèm đồng hồ nếu đang đếm), không chen tên dài vào chỗ hẹp.
  if (!a.summary.countdownTo) return <span className="pr compact" style={{ color: c }} title={a.summary.text}><Badge a={a} c={c} /></span>;
  return (
    <span className="pr" style={{ color: c }}>
      <span className="chip-text"><Countdown to={a.summary.countdownTo} now={now} /></span>
      <Badge a={a} c={c} />
    </span>
  );
}

/** Chip của các dấu agent được vẽ, đúng thứ tự; mọi lý do "cần bạn" gộp một chip. Bảng không có số tương ứng thì vẫn có chip 1 (từ hoạt động). */
export function markChips(model: BadgeModel | undefined, marks: AgentMark[], rt: Rt): BadgeChip[] {
  return marks.map((m) => {
    const list = model?.chips.filter((x) => x.kind === m) ?? [];
    if (!list.length) return { id: m, kind: m, icon: m === "needs" ? "input" : m, count: 1, label: rt(m === "needs" ? "ariaNeeds" : m === "running" ? "ariaRunning" : "ariaDone", { n: 1 }) } satisfies BadgeChip;
    if (list.length === 1) return list[0]!;
    return { ...list[0]!, id: `${m}:all`, count: list.reduce((t, x) => t + x.count, 0), label: list.map((x) => x.label).join(", ") };
  });
}
export const marksModel = (chips: BadgeChip[]): BadgeModel => ({ chips, attention: chips.some((c) => c.kind === "needs"), active: 0, working: 0, aria: chips.map((c) => c.label).join(", ") });

/**
 * Viên thuốc: viên chính, rồi (khi không tách đôi được) phần phụ và phần kèm theo, đúng thứ tự của `composePill`;
 * không có việc gì thì chỉ còn vạch mờ (hoặc số agent).
 */
export function Pill({ arb, compose, sessions, dnd, now, onOpen, media, saving = false, savingHard = saving, roster, board, trailing, unread = 0, unreadIconKey, onOpenInbox, onOpenAgents }: { /** Huy hiệu cuối hàng (hộp thư): nằm TRONG viên thuốc nên được đo và canh như mọi phần khác. */ trailing?: ReactNode; /** Số tin chưa đọc (huy hiệu có thể là phần tử không vẽ gì nên không suy từ `trailing`). */ unread?: number; /** Khóa icon app của tin chưa đọc mới nhất. */ unreadIconKey?: string; /** Bấm vào chip / icon hộp thư. */ onOpenInbox?(): void; /** Bấm vào dấu agent đi kèm. */ onOpenAgents?(): void; arb: ArbiterResult; /** Bố cục đã tính ở App (giữ nhạc, hồ sơ); không truyền thì tự tính. */ compose?: PillComposition; sessions: SessionView[]; dnd: boolean; now: number; onOpen(): void; media?: MediaState; saving?: boolean; /** Pin yếu / ép tiết kiệm: dừng cả chỉ báo đang sống (mặc định = `saving`). */ savingHard?: boolean; roster?: AgentRoster; board?: AgentBoard }) {
  const t = useT();
  const { rt } = useRt();
  const c = counts(sessions);
  const boardModel = board ? badgeFromBoard(board, rt) : undefined;
  const comp = compose ?? composePill({ arb, media, marks: agentMarks(board, roster), unread, dnd });
  const head = comp.headline, sat = comp.satellite;
  const [hovered, setHovered] = useState(false);
  // Hoạt ảnh lặp chỉ chạy từng đợt: khi trạng thái đổi, khi rê chuột, và nhịp ngắn mỗi 30 s (xem live-motion.ts).
  const sig = [head?.moduleId, head?.key, sat?.activity?.moduleId, sat?.activity?.key, sat?.marks?.join(), c.map(([st, n]) => `${st}${n}`).join(), board ? `${board.counts.running}.${board.counts.needs}.${board.counts.unseen}.${board.counts.idle}` : roster ? `${roster.totals.running}.${roster.totals.needsYou}.${roster.totals.done}` : ""].join("|");
  const burst = useLiveMotion(sig, hovered, saving);
  // Nhạc: rê chuột thì hiện ⏯ ⏭, cuộn chỉnh âm lượng.
  const hasMedia = comp.music && !!media;
  const music = useMusicControls(media, hasMedia, hovered);
  // Nhạc đang phát: sóng chuyển động liên tục (không chỉ theo đợt như các hoạt động khác), trừ khi giảm chuyển động / tiết kiệm pin.
  // Agent đang chạy: vòng xoay quay liên tục (không chỉ trong đợt chuyển động), trừ khi tiết kiệm pin.
  // Không chỉ khi agent là hoạt động CHÍNH: nhạc đứng chính, agent chạy ở vòng đếm bên cạnh thì vòng cũng phải quay.
  const agentRunning = (head?.moduleId === "agents" && head.key === "running") || sessions.some((s) => s.state === "running") || (board ? board.counts.running > 0 : (roster?.totals.running ?? 0) > 0);
  // Có phiên cần bạn: nhịp mờ cũng chạy liên tục (dừng giữa đợt có thể rơi đúng lúc icon đang mờ).
  const needsYou = sessions.some((s) => s.state === "waiting") || (roster?.totals.needsYou ?? 0) > 0 || (board?.counts.needs ?? 0) > 0;
  // Chỉ rút sạc (tiết kiệm "mềm"): các chỉ báo này vẫn chạy, CSS hạ số khung/giây. Pin yếu / ép tiết kiệm (savingHard): dừng hẳn.
  const playing = burst || ((agentRunning || needsYou || (hasMedia && music.playing)) && !savingHard);

  // Không có hoạt động chính: đếm theo BẢNG agent (cùng số với tab Agent): cần bạn, đang chạy, xong CHƯA XEM, thêm vòng phiên chưa giao việc.
  const idle = board?.counts.idle ?? 0;
  const quietModel: BadgeModel | undefined = boardModel && {
    ...boardModel,
    chips: idle ? [...boardModel.chips, { id: "idle", kind: "idle", icon: "silent", count: idle, label: rt("ariaIdle", { n: idle }) }] : boardModel.chips,
    aria: [boardModel.chips.length ? boardModel.aria : "", idle ? rt("ariaIdle", { n: idle }) : ""].filter(Boolean).join(", "),
  };
  const quietUnits = (quietModel?.chips ?? c).length;
  const hasUnread = unread > 0;
  // Viên chính đã vẽ đủ mọi số agent thì không kèm dấu nào nữa.
  const marks: AgentMark[] = head && allMarks(head) ? [] : [...(sat?.marks ?? []), ...comp.accessories.agents];
  const more = comp.accessories.more;
  // Chỉ có đúng MỘT vòng đếm/chip: thêm icon nơi agent chạy ở đầu kia để viên có hai đầu cân nhau (như Dynamic Island).
  const chips = roster ? (boardModel ?? badgeModel(roster, rt)).chips.length : undefined;
  const loneAgent = !head ? quietUnits === 1
    : head.moduleId === "agents" && (head.key === "running" ? (chips === undefined ? c.length <= 1 : chips === 1) : head.key === "needs-you" && chips === 1);
  // Số phiên đang mở (kể cả đã xong và đã xem). Đã có sẵn một con số bằng đúng tổng thì không lặp lại.
  const total = board?.items.length ?? 0;
  const drawnCounts = board ? [board.counts.needs, board.counts.running, board.counts.unseen, ...(head ? [] : [board.counts.idle])] : [];
  const showTotal = total > 0 && !drawnCounts.includes(total);
  const lead = loneAgent && !showTotal && !sat?.activity && !marks.length && !comp.showMoon && !hasUnread && more === 0;
  // Đầu phải "đang sống" chỉ khi việc đứng một mình; đã có đồng hồ số thì không thêm vòng đếm ngược cạnh thư / +k.
  const alone = !!head && !sat?.activity && !marks.length && comp.kind !== "music" && !(head.summary.countdownTo && (hasUnread || more > 0));

  // Nhạc ở đầu trái: ô nhịp/nút đứng liền sau tên bài (một cụm), trạng thái khác dồn về cuối (CSS `order`, ô nhạc vẫn ở một chỗ trong cây).
  const mediaLead = hasMedia && comp.kind === "music";
  const label = head?.summary.text ? `Agent Island: ${head.summary.text}` : "Agent Island";
  return (
    <button className={`pill ${playing ? "" : "still"}${lead ? " has-lead" : ""}${mediaLead ? " media-lead" : ""}`} aria-label={label}
      // Bấm vào khe giữa hai nút (trong ô nhạc) không mở island: người dùng đang nhắm nút. Chip/icon hộp thư mở thẳng hộp thư, dấu agent mở trang Agent.
      onClick={(e) => { const el = e.target as Element; if (el.closest(".pm-slot")) return; if (onOpenInbox && el.closest(".inb-pill, .pill-sender")) onOpenInbox(); else if (onOpenAgents && el.closest(".pill-agents")) onOpenAgents(); else onOpen(); }} data-gesture-zone={hasMedia ? "music" : undefined}
      onPointerEnter={() => setHovered(true)} onPointerLeave={() => { setHovered(false); releaseHold(); }} onPointerMove={music.onPointerMove} onWheel={music.onWheel}>
      {lead && <Lead src={leadSource(sessions, board, !head)} />}
      {head ? (
        <>
          <Left a={head} now={now} media={media} compact={comp.quietTitle || music.compact} roster={roster} board={board} />
          {sat?.activity && (artOf(sat.activity, media)
            ? <span className="pr compact" style={{ color: "var(--fg)" }}><Cover m={artOf(sat.activity, media)!} size={PILL_ART} radius={7} /></span>
            : <Right a={sat.activity} now={now} alone={false} />)}
          {/* Agent: ngoài việc đang chạy, luôn cho thấy cả số phiên chờ / đã xong */}
          {!sat?.activity && head.moduleId === "agents" && !roster && c.filter(([st]) => st !== "running").map(([st, n]) => (
            <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}><StateIcon state={st} size={14} /><b>{n}</b></span>
          ))}
          {alone && <Right a={head} now={now} alone />}
        </>
      ) : quietUnits === 0 ? (
        // Không có gì về agent: chỉ có tin chưa đọc thì icon app gửi (chip số ở cuối), không thì vạch mờ. Không vẽ vạch cạnh thứ khác.
        hasUnread ? unreadIconKey && <SenderIcon iconKey={unreadIconKey} /> : !comp.showMoon && !showTotal && <span className="pill-empty" aria-hidden="true" />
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
      {/* Một vị trí duy nhất trong cây cho mọi trường hợp: ô nhạc không bị gỡ ra gắn lại giữa lúc đang bấm. */}
      {music.slot}
      {marks.length > 0 && <span className="pill-agents"><RosterBadgeView model={marksModel(markChips(boardModel ?? (roster && badgeModel(roster, rt)), marks, rt))} variant="pill" /></span>}
      {showTotal && <span className="pill-count pill-total" title={rt("ariaSessions", { n: total })} aria-label={rt("ariaSessions", { n: total })}><Icon name="agent" size={14} /><b>{total}</b></span>}
      {more > 0 && <span className="more">+{more}</span>}
      {comp.showMoon && <Icon name="moon" size={14} />}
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

/** Phần thêm của một bong bóng khi vẽ theo `composePill` (PillBubbles). Không truyền = vẽ kiểu cũ (vòng đã xong / chưa giao việc). */
export interface BubbleParts {
  now?: number;
  /** Phần kèm ở bong bóng chính (dấu agent, +k, trăng, hồ sơ, thư); null = không có. */
  extras?: ReactNode;
  /** Nút / sóng nhạc dùng chung với viên thuốc. */
  music?: MusicUi;
  quietTitle?: boolean;
}

/**
 * Nội dung một bong bóng (chế độ hai bong bóng) — cùng cách vẽ như viên thuốc: nhạc có ảnh bìa + sóng khi đang phát,
 * đồng hồ có số đếm ngược, agent đang chạy CHỈ là vòng tròn có số (tên phiên ở tooltip, nhường chỗ cho hoạt động khác),
 * còn lại là icon (bong bóng chính thêm chữ ngắn).
 */
export function bubbleBody(a: Activity, role: "primary" | "secondary", media: MediaState | undefined, roster?: AgentRoster, board?: AgentBoard, parts?: BubbleParts): ReactNode {
  const m = artOf(a, media);
  const c = TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number } | undefined) : undefined;
  const size = role === "primary" ? 24 : 18;
  const x = role === "primary" && !parts ? extraRings(roster, board) : { done: 0, idle: 0 };
  const extra = parts ? (role === "primary" ? parts.extras ?? null : null) : x.done + x.idle > 0 ? (
    <span className="iv-bubble-rings">
      {x.done > 0 && <CountRing kind="done" count={x.done} compact />}
      {x.idle > 0 && <CountRing kind="idle" count={x.idle} compact />}
    </span>
  ) : null;
  if (m) {
    const music = parts?.music;
    const wave = (active: boolean) => <Wave active={active} color="var(--fg)" bars={3} size={12} />;
    if (role === "primary") {
      const compact = !!music?.compact, text = parts?.quietTitle ? "" : a.summary.text || m.title;
      return (
        <>
          <span className="iv-bubble-art"><Cover m={m} size={24} radius={7} /></span>
          {/* Không co tới cụt: có phần kèm thì nhường chỗ cho nó, không thì giữ một đoạn tên ngắn. key: gắn lại phần tử để App đo lại bề rộng. */}
          {!!text && (!compact || !extra) && <span key={compact ? "short" : "full"} className={`iv-bubble-text sens${compact ? " is-short" : ""}`}>{text}</span>}
          <span className="iv-bubble-end">{music ? music.slot : wave(m.status === "Playing")}</span>
          {extra}
        </>
      );
    }
    // Bong bóng phụ: ảnh bìa tròn đồng tâm với mép + nhịp nhạc (trỏ vào thì thành ⏯ ⏭).
    return <><span className="iv-bubble-art"><Cover m={m} size={PILL_ART} radius={PILL_ART / 2} /></span>{music ? <span className="iv-bubble-end">{music.slot}</span> : m.status === "Playing" && <span className="iv-bubble-end">{wave(true)}</span>}</>;
  }
  if (a.moduleId === "agents" && a.key === "running") {
    const n = board?.counts.running ?? roster?.totals.running ?? d?.count ?? 1;
    return <><span className="iv-bubble-art"><RunningRing count={Math.max(1, n)} compact /></span>{extra}</>;
  }
  if (parts?.now !== undefined && a.summary.countdownTo) {
    return <><Glyph a={a} size={role === "primary" ? 14 : 16} /><span className="iv-bubble-time"><Countdown to={a.summary.countdownTo} now={parts.now} /></span>{extra}</>;
  }
  // Cần bạn: cùng hình lý do (quyền / câu hỏi / kế hoạch…) với huy hiệu trên viên thuốc.
  const need = a.moduleId === "agents" && a.key === "needs-you" && board ? BOARD_NEEDS.find((x) => board.needsByReason[x] > 0) : undefined;
  return (
    <>
      {need ? <RosterIcon name={BOARD_ICON[need]} size={16} /> : d?.source ? <BubbleSource a={a} src={d.source} size={size} glyph={role === "primary" ? 14 : 16} /> : <Glyph a={a} size={role === "primary" ? 14 : 16} />}
      {role === "primary" && a.summary.text && <span className={`iv-bubble-text${sensCls(a)}`}>{a.summary.text}</span>}
      {extra}
    </>
  );
}
