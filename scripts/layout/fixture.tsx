// Khung dựng THẬT các thành phần island với dữ liệu giả có kiểm soát, để đo bố cục (scripts/layout-check.mjs).
// Không nằm trong bản build của app: scripts/layout-check.mjs đóng gói tệp này thành IIFE, nạp vào trang island của app cô lập
// (CDP Runtime.evaluate không bị CSP chặn), thay CSS của trang bằng CSS đóng gói kèm (cùng thứ tự nạp với main.tsx).
// Cấu trúc bọc ngoài giống App.tsx (stage > IslandFrame > content > Pill + các huy hiệu anh em) để lỗi chồng đè hiện đúng như thật.
// Nếu App.tsx đổi cấu trúc bọc ngoài, cập nhật `Shell` ở đây (xem NOTES/ux-layout-island.md).
import "../../src/renderer/design/tokens.css";
import "../../src/renderer/design/components.css";
import "../../src/renderer/island.css";
import "../../src/renderer/feature-styles.island";
import "../../src/renderer/island-compact.css";
import "../../src/renderer/live-look.css";
import "../../src/renderer/styles/a11y.css?island";
import { Fragment, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type { Activity, ArbiterResult } from "../../src/core/activity";
import type { AgentRoster, UnitState, NeedReason } from "../../src/core/agent-roster";
import type { AgentState, PermissionView, SessionView, Snapshot } from "../../src/core/types";
import { even, noticeHeightOf, pillWidth, wideWidth } from "../../src/core/island-size";
import { viewSize } from "../../src/core/island-view";
import { LangContext, type Lang } from "../../src/renderer/i18n";
import { themeVars } from "../../src/renderer/themes";
import { IslandFrame, BubblePair } from "../../src/renderer/island/index";
import { Pill, bubbleBody } from "../../src/renderer/Pill";
import { PillBubbles } from "../../src/renderer/PillBubbles";
import { agentMarks, composePill } from "../../src/core/pill-compose";
import { InboxBadge } from "../../src/renderer/InboxTab";
import { primeAppIcon } from "../../src/renderer/AppIcon";
import { buildRoster } from "../../src/core/agent-roster";
import { buildBoard } from "../../src/core/agent-board";
import { Expanded } from "../../src/renderer/Expanded";
import { AgentNotice, GenericNotice } from "../../src/renderer/Notice";
import { PeekView } from "../../src/renderer/PeekView";
import { ReminderNotice } from "../../src/renderer/calendar/ReminderNotice";
import { ISLAND_TABS } from "../../src/renderer/tabs-registry";
import type { MediaState } from "../../src/renderer/MediaTab";
import type { IslandView } from "../../src/core/m7-types";

const NOW = Date.now();
const SIZE = { pillH: 36, noticeW: 380, noticeH: 46, panelW: 460, permMaxH: 340, wideW: 560 } as const;

// ---------------------------------------------------------------------------------------------------------------- dữ liệu giả
let sid = 0;
const session = (state: AgentState, over: Partial<SessionView> = {}): SessionView => ({
  id: `s${++sid}`, projectName: "web-app", displayName: "web-app", cwd: "C:\\work\\web-app", source: "cli", state,
  startedAt: NOW - 600_000, lastEventAt: NOW - 5_000, timeline: [], subagents: [], stats: { toolCalls: 12, filesEdited: 3 }, currentAction: "Bash: npm test", ...over,
});
const sessionsOf = (spec: Partial<Record<AgentState, number>>): SessionView[] => {
  const out: SessionView[] = [];
  for (const [st, n] of Object.entries(spec) as [AgentState, number][]) for (let i = 0; i < n; i++) out.push(session(st, { displayName: `project-${out.length + 1}`, projectName: `project-${out.length + 1}` }));
  return out;
};
const act = (moduleId: string, key: string, icon: string, text: string, tone: Activity["summary"]["tone"], over: Partial<Activity> = {}, sum: Partial<Activity["summary"]> = {}): Activity => ({
  moduleId, key, priority: 2, persistent: true, createdAt: NOW - 10_000, summary: { icon, text, tone, ...sum }, ...over,
});
const arbOf = (primary?: Activity, secondary?: Activity, overflow = 0): ArbiterResult => ({ primary, secondary, overflow, mode: primary ? "compact" : "none", queue: [] });

const zero = (): Record<UnitState, number> => ({ needsYou: 0, running: 0, preparing: 0, failed: 0, done: 0, silent: 0, idle: 0 });
const roster = (o: { running?: number; needs?: number; reason?: NeedReason; done?: number; failed?: number; preparing?: number; idle?: number }): AgentRoster => {
  const totals = { ...zero(), running: o.running ?? 0, needsYou: o.needs ?? 0, done: o.done ?? 0, failed: o.failed ?? 0, preparing: o.preparing ?? 0, idle: o.idle ?? 0 };
  const needsByReason = { permission: 0, question: 0, plan: 0, input: 0, error: 0 } as Record<NeedReason, number>;
  if (o.needs) needsByReason[o.reason ?? "permission"] = o.needs;
  return {
    now: NOW, totals, active: totals.running + totals.needsYou + totals.preparing, working: totals.running + totals.preparing, subagentsActive: 0, sessionsActive: totals.running + totals.needsYou,
    needs: [], needsByReason, attention: totals.needsYou > 0, pendingPermissions: totals.needsYou, sessions: [],
  };
};
const media = (over: Partial<MediaState> = {}): MediaState => ({ app: "Spotify", title: "Nơi này có anh", artist: "Sơn Tùng M-TP", status: "Playing", pos: 62, dur: 245, at: NOW, ...over } as MediaState);

// ---------------------------------------------------------------------------------------------------------------- khung bọc
interface Shell { lang: Lang; view: IslandView; clip: string; size: { w: number; h: number; r: number }; tall?: boolean; children: ReactNode; contentRef?: (el: HTMLDivElement | null) => void; extra?: ReactNode }
function Shell({ lang, view, clip, size, tall, children, contentRef, extra }: Shell) {
  return (
    <LangContext.Provider value={lang}>
      <div data-align="center" className={`stage ${tall ? "tall" : ""} rm`} style={{ paddingTop: 8, ["--tall-h" as string]: `${size.h >= 1000 ? 1500 : 560}px`, ...themeVars("classic") }}>
        <IslandFrame view={view} size={size} contentKey={clip} reduced clipClassName={`island ${clip}`}>
          {extra}
          <div ref={contentRef} className="content">{children}</div>
        </IslandFrame>
      </div>
    </LangContext.Provider>
  );
}

/**
 * Chế độ "cũ" (--legacy của layout-check): tái hiện cách đo + hằng số chiều cao TRƯỚC UX-C để chụp số đo "trước" trên mã cũ
 * (khối đo của App.tsx cũ cộng .pill-gap = 22px; viên thuốc 36px, thông báo 46px, trần xin quyền 336px không theo cỡ chữ).
 */
const legacy = (): boolean => !!(window as unknown as { __fxLegacy?: boolean }).__fxLegacy;
function legacyMeasure(p: HTMLElement): number {
  const natural = (k: HTMLElement) => {
    const ks = getComputedStyle(k);
    const margins = (e: HTMLElement) => { const q = getComputedStyle(e); return (parseFloat(q.marginLeft) || 0) + (parseFloat(q.marginRight) || 0); };
    let full = k.getBoundingClientRect().width;
    if (k.classList.contains("pl") || k.classList.contains("pr")) {
      const parts = Array.from(k.children) as HTMLElement[];
      full = parts.reduce((t, c) => t + (c.classList.contains("chip-text") ? c.scrollWidth + 0.5 : c.getBoundingClientRect().width) + margins(c), 0) + (parseFloat(ks.columnGap) || 0) * Math.max(0, parts.length - 1);
    }
    const max = parseFloat(ks.maxWidth);
    return Math.min(full, Number.isFinite(max) ? max : Infinity) + (parseFloat(ks.marginLeft) || 0) + (parseFloat(ks.marginRight) || 0);
  };
  const kids = Array.from(p.children) as HTMLElement[];
  if (!kids.length) return 0;
  const cs = getComputedStyle(p);
  const gap = parseFloat(cs.columnGap) || 0;
  return Math.ceil(kids.reduce((t, k) => t + (k.classList.contains("pill-gap") ? 22 : natural(k)), 0) + gap * (kids.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight));
}
const pillH = (): number => (legacy() ? 36 : pillHeightFor(readTextScale()));
const noticeH = (): number => (legacy() ? 46 : noticeHeightFor(readTextScale()));
const permMaxH = (): number => (legacy() ? 336 : permMaxHeightFor(readTextScale(), window.innerHeight));

/** Đo bề rộng tự nhiên của viên thuốc giống hệt App.tsx (xem island/pill-measure.ts). */
import { measureBubbleNatural, measurePillNatural } from "../../src/renderer/island/pill-measure";
import { noticeHeightFor, permMaxHeightFor, pillHeightFor, readTextScale } from "../../src/renderer/island/text-scale-size";
function PillShell({ lang, arb, children }: { lang: Lang; arb: ArbiterResult; children: ReactNode }) {
  const [nat, setNat] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const p = ref.current?.querySelector<HTMLElement>("button.pill");
    if (!p) return;
    const run = () => setNat(legacy() ? legacyMeasure(p) : measurePillNatural(p));
    const ro = new ResizeObserver(run);
    const mo = new MutationObserver(() => { ro.disconnect(); for (const k of Array.from(p.children)) ro.observe(k); run(); });
    mo.observe(p, { childList: true, subtree: true, characterData: true });
    for (const k of Array.from(p.children)) ro.observe(k);
    run();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  const w = pillWidth(nat, { hasPrimary: !!arb.primary, hasSecondary: !!arb.secondary, notchWidth: 0 });
  return <Shell lang={lang} view="pill" clip="pill" size={{ w, h: pillH(), r: pillH() / 2 }} contentRef={(el) => { ref.current = el; }}>{children}</Shell>;
}

interface PillSpec { /** Đợi tên bài tự thu (6 s) rồi mới đo / chụp. */ late?: boolean; arb: ArbiterResult; sessions?: SessionView[]; dnd?: boolean; media?: MediaState; inbox?: { unread: number; urgent?: number; top?: number; /** Tin mới nhất có icon app. */ icon?: boolean }; rec?: boolean; hover?: boolean }
const noop = () => {};
const FX_ICON = "fx-app";
/** Cùng cách App.tsx nối Pill: roster + bảng dựng từ phiên, phần tử InboxBadge LUÔN có khi bật hộp thư (kể cả 0 tin), số chưa đọc và khóa icon. */
function PillScene({ lang, s }: { lang: Lang; s: PillSpec }) {
  const ibx = s.inbox, sessions = s.sessions ?? [];
  const rst = buildRoster(sessions, [], NOW);
  const counts = { total: ibx?.unread ?? 0, unread: ibx?.unread ?? 0, urgentUnread: ibx?.urgent ?? 0, silenced: 0, held: 0 };
  return (
    <PillShell lang={lang} arb={s.arb}>
      {s.rec && <span className="nte-island-rec"><span className="nte-rec-dot" /></span>}
      <Pill arb={s.arb} sessions={sessions} dnd={!!s.dnd} now={NOW} onOpen={noop} media={s.media} roster={rst} board={buildBoard(sessions, rst, NOW)}
        trailing={<InboxBadge className="inb-pill" counts={counts} topPriority={ibx?.top} />} unread={counts.unread} unreadIconKey={ibx?.icon ? FX_ICON : undefined} onOpenInbox={noop} />
    </PillShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------- cảnh viên thuốc
const asked = (): SessionView => session("done", { doneAt: NOW - 60_000, followUp: { at: NOW - 60_000, kind: "question", excerpt: "Bạn có muốn chạy test không?" } });
const failed = (): SessionView => session("done", { doneAt: NOW - 60_000, failure: { at: NOW - 60_000, message: "API Error" } });
const waits = (reason: "permission" | "question" | "plan" | "input"): SessionView => session("waiting", { waitingReason: reason, waitingSince: NOW - 20_000 });
const agentRun = (n = 1) => act("agents", "running", "agent", `${n} agent đang chạy`, "run", {}, {}) as Activity;
const agentRunWith = (n: number): Activity => ({ ...agentRun(n), data: { count: n, source: "cli", sources: ["cli"] } });
const agentNeeds = (text = "Claude xin quyền: Bash"): Activity => ({ ...act("agents", "needs-you", "bell", text, "wait", { priority: 3 }), data: { source: "cli", sources: ["cli"], sessionId: "s1" } });
const countdown = (): Activity => act("pomodoro", "timer", "timer", "Tập trung", "warn", {}, { countdownTo: NOW + 25 * 60_000 - 1000 });
const musicAct = (): Activity => act("media", "playing", "music", "Nơi này có anh", "info");
const micAct = (): Activity => act("calls", "mic", "mic", "Zoom đang dùng mic", "danger", { priority: 3 });
const camAct = (): Activity => act("calls", "cam", "camera", "Teams đang dùng camera", "danger", { priority: 3 });

const INBOX_BLUE = { unread: 5 }, INBOX_ORANGE = { unread: 120, urgent: 3 };
export const PILLS: Record<string, PillSpec> = {
  "pill-empty": { arb: arbOf() },
  "pill-count-1": { arb: arbOf(), sessions: sessionsOf({ running: 1 }) },
  "pill-count-2": { arb: arbOf(), sessions: sessionsOf({ running: 1, waiting: 1 }) },
  "pill-count-3": { arb: arbOf(), sessions: sessionsOf({ running: 1, waiting: 1, done: 1 }) },
  "pill-count-big": { arb: arbOf(), sessions: sessionsOf({ running: 5, waiting: 120 }) },
  "pill-count-inbox-blue": { arb: arbOf(), sessions: sessionsOf({ running: 5 }), inbox: INBOX_BLUE },
  "pill-count-2-inbox-99": { arb: arbOf(), sessions: sessionsOf({ running: 5, waiting: 1 }), inbox: INBOX_ORANGE },
  "pill-empty-inbox-99": { arb: arbOf(), inbox: INBOX_ORANGE },
  "pill-agent-1": { arb: arbOf(agentRunWith(1)), sessions: sessionsOf({ running: 1 }) },
  "pill-agent-run-wait-done": { arb: arbOf(agentRunWith(1)), sessions: sessionsOf({ running: 1, waiting: 1, done: 1 }), inbox: { unread: 1, urgent: 1 } },
  "pill-agent-needs": { arb: arbOf(agentNeeds()), sessions: sessionsOf({ waiting: 1, running: 5 }), inbox: INBOX_ORANGE },
  "pill-agent-needs-blue": { arb: arbOf(agentNeeds()), sessions: sessionsOf({ waiting: 1, running: 5 }), inbox: INBOX_BLUE },
  "pill-roster-5-99": { arb: arbOf(agentRunWith(5)), sessions: sessionsOf({ running: 5, waiting: 120 }) },
  "pill-roster-5-99-inbox": { arb: arbOf(agentNeeds()), sessions: sessionsOf({ running: 5, waiting: 120 }), inbox: INBOX_ORANGE },
  "pill-roster-1-1": { arb: arbOf(agentRunWith(1)), sessions: sessionsOf({ running: 1, waiting: 1 }), inbox: { unread: 1, urgent: 1 } },
  "pill-roster-done": { arb: arbOf(agentRunWith(2)), sessions: [...sessionsOf({ running: 2, done: 3 }), failed()] },
  // Chỉ có tin chưa đọc: icon app gửi ở đầu trái, chip số ở đầu phải; không có icon thì chip đứng giữa.
  "pill-unread-icon": { arb: arbOf(), inbox: { unread: 3, icon: true } },
  "pill-unread-noicon": { arb: arbOf(), inbox: { unread: 3 } },
  "pill-unread-icon-dnd": { arb: arbOf(), dnd: true, inbox: { unread: 100, icon: true } },
  "pill-ring-chip": { arb: arbOf(), sessions: sessionsOf({ done: 1 }), inbox: { unread: 1 } },
  "pill-lone-idle": { arb: arbOf(), sessions: sessionsOf({ idle: 1 }) },
  "pill-lone-done": { arb: arbOf(), sessions: sessionsOf({ done: 1 }) },
  "pill-lone-reply": { arb: arbOf(), sessions: [asked()] },
  "pill-done-seen": { arb: arbOf(), sessions: [session("done", { doneAt: NOW - 60_000, seenAt: NOW - 1000 })] },
  "pill-done-idle": { arb: arbOf(), sessions: sessionsOf({ done: 2, idle: 1 }) },
  "pill-reply-done-idle": { arb: arbOf(), sessions: [asked(), ...sessionsOf({ done: 1, idle: 2 })] },
  // Rất nhiều lý do cần bạn cùng lúc (3: còn đủ chip; 6: gộp một chip).
  "pill-needs-3": { arb: arbOf(agentNeeds()), sessions: [waits("permission"), waits("question"), asked(), ...sessionsOf({ running: 2, done: 1 })], inbox: INBOX_ORANGE },
  "pill-needs-many": { arb: arbOf(agentNeeds()), sessions: [waits("permission"), waits("question"), waits("plan"), waits("input"), failed(), asked(), ...sessionsOf({ running: 2, done: 1 })], inbox: INBOX_ORANGE },
  // Hoạt động chính không phải agent mà vẫn có phiên đang hỏi bạn.
  "pill-music-needs": { arb: arbOf(musicAct()), media: media(), sessions: [asked()] },
  "pill-countdown-needs": { arb: arbOf(countdown()), sessions: [asked(), ...sessionsOf({ done: 1 })] },
  "pill-call-needs": { arb: arbOf(micAct()), sessions: [asked()], inbox: INBOX_BLUE },
  "pill-media": { arb: arbOf(musicAct()), media: media() },
  "pill-media-hover": { arb: arbOf(musicAct()), media: media(), hover: true },
  "pill-media-agent": { arb: arbOf(musicAct(), agentRunWith(1)), media: media(), sessions: sessionsOf({ running: 1 }) },
  "pill-countdown": { arb: arbOf(countdown()) },
  "pill-countdown-agent": { arb: arbOf(countdown(), agentRunWith(1)), sessions: sessionsOf({ running: 1 }) },
  "pill-call-mic": { arb: arbOf(micAct()) },
  "pill-call-mic-cam": { arb: arbOf(micAct(), camAct()), inbox: INBOX_BLUE },
  "pill-two-overflow": { arb: arbOf(agentNeeds(), countdown(), 2), sessions: sessionsOf({ waiting: 1 }) },
  "pill-dnd": { arb: arbOf(), dnd: true, sessions: sessionsOf({ running: 2 }) },
  "pill-rec": { arb: arbOf(agentRunWith(1)), sessions: sessionsOf({ running: 1 }), rec: true },
  "pill-rec-inbox": { arb: arbOf(agentRunWith(1)), sessions: sessionsOf({ running: 1, waiting: 1 }), rec: true, inbox: INBOX_ORANGE },
  "pill-long-text": { arb: arbOf(act("system", "hot", "alert", "CPU quá nóng: Chrome đang dùng 98% bộ xử lý", "danger", { priority: 3 })), inbox: INBOX_BLUE },
};

// ---------------------------------------------------------------------------------------------------------------- tổ hợp: viên gộp (pill-c-*) và tách đôi (bubbles-c-*)
/** Bài trong ảnh người dùng gửi (tên rất dài: tên YouTube). */
const song = (): MediaState => media({ title: "NƠI NÀY CÓ ANH | OFFICIAL MUSIC VIDEO", art: fxIcon() });
const longSong = (): Activity => act("media", "now", "music", "NƠI NÀY CÓ ANH | OFFICIAL MUSIC VIDEO", "info", { priority: 1 });
const focusRun = (): Activity => act("pomodoro", "run", "timer", "Tập trung", "info", { priority: 3, data: { mode: "focus", totalMs: 25 * 60_000 } }, { countdownTo: NOW + 24 * 60_000 + 17_000 });
const meetingAct = (): Activity => act("calendar", "next", "calendar", "Họp nhóm lúc 10:00", "info");
const oneDone = () => session("done", { doneAt: NOW - 60_000 });
type ComboSpec = Omit<PillSpec, "media"> & { song?: boolean };
const COMBOS: Record<string, () => ComboSpec> = {
  // Ảnh 6: nhạc đang phát, một phiên hỏi lại, một phiên xong, 9 thư.
  "anh6": () => ({ arb: arbOf(longSong()), song: true, sessions: [asked(), oneDone()], inbox: { unread: 9 } }),
  // Ảnh 7: đang Tập trung (DND, trọng tài đã lọc nhạc), một phiên xong, 8 thư.
  "anh7": () => ({ arb: arbOf(focusRun()), song: true, dnd: true, sessions: [oneDone()], inbox: { unread: 8 } }),
  "anh7-hover": () => ({ arb: arbOf(focusRun()), song: true, dnd: true, sessions: [oneDone()], inbox: { unread: 8 }, hover: true }),
  "anh6-hover": () => ({ arb: arbOf(longSong()), song: true, sessions: [asked(), oneDone()], inbox: { unread: 9 }, hover: true }),
  "anh6-sau-6s": () => ({ arb: arbOf(longSong()), song: true, sessions: [asked(), oneDone()], inbox: { unread: 9 }, late: true }),
  "anh8": () => ({ arb: arbOf(longSong(), agentRunWith(1)), song: true, sessions: sessionsOf({ running: 1 }) }),
  "nhac-xong": () => ({ arb: arbOf(longSong()), song: true, sessions: [oneDone()] }),
  "dongho-canban-nhac": () => ({ arb: arbOf(focusRun()), song: true, sessions: [asked()] }),
  "goi-nhac-dongho": () => ({ arb: arbOf(micAct(), focusRun()), song: true, dnd: true }),
  "goi-dongho": () => ({ arb: arbOf(micAct(), focusRun()) }),
  "goi-agent": () => ({ arb: arbOf(micAct()), sessions: [asked(), ...sessionsOf({ running: 2 })], inbox: INBOX_BLUE }),
  "hop-nhac": () => ({ arb: arbOf(meetingAct()), song: true, dnd: true }),
  "dongho-hop": () => ({ arb: arbOf(focusRun(), meetingAct()) }),
  "canban-nhac": () => ({ arb: arbOf(agentNeeds()), song: true, sessions: [waits("permission")], inbox: INBOX_ORANGE }),
  "chay-xong": () => ({ arb: arbOf(agentRunWith(2)), sessions: sessionsOf({ running: 2, done: 3 }) }),
  "dongho-chay-xong": () => ({ arb: arbOf(focusRun(), agentRunWith(1)), sessions: sessionsOf({ running: 1, done: 1 }), inbox: { unread: 120, urgent: 3 } }),
};
const comboPill = (id: string): PillSpec | undefined => { const f = id.startsWith("pill-c-") ? COMBOS[id.slice(7)] : undefined; if (!f) return undefined; const { song: on, ...x } = f(); return { ...x, ...(on ? { media: song() } : {}) }; };

function ComboBubbles({ lang, s }: { lang: Lang; s: PillSpec }) {
  const sessions = s.sessions ?? [], rst = buildRoster(sessions, [], NOW), board = buildBoard(sessions, rst, NOW);
  const unread = s.inbox?.unread ?? 0;
  const comp = composePill({ arb: s.arb, media: s.media, marks: agentMarks(board, rst), unread, dnd: s.dnd });
  const counts = { total: unread, unread, urgentUnread: s.inbox?.urgent ?? 0, silenced: 0, held: 0 };
  const [nat, setNat] = useState(0);
  const [sec, setSec] = useState(36);
  useLayoutEffect(() => {
    const row = document.querySelector<HTMLElement>("#__fx .iv-bubbles");
    if (!row) return;
    const run = () => { const b = row.querySelector<HTMLElement>(".iv-bubble.is-primary"); if (b) setNat(measureBubbleNatural(b)); const x = row.querySelector<HTMLElement>(".iv-bubble.is-secondary"); if (x) setSec(x.offsetWidth); };
    const mo = new MutationObserver(run);
    mo.observe(row, { childList: true, subtree: true, characterData: true });
    run();
    return () => mo.disconnect();
  }, []);
  return (
    <Shell lang={lang} view="bubbles" clip="pill bubbles" size={viewSize("bubbles", { widthAvailable: 637, bubbleH: pillH(), secondaryW: sec, ...(nat ? { naturalW: nat } : {}) })}>
      <PillBubbles comp={comp} media={s.media} roster={rst} board={board} now={NOW} mail={<InboxBadge className="inb-pill iv-bubble-mail" counts={counts} />} onOpen={noop} onSwap={noop} onOpenInbox={noop} onOpenAgents={noop} />
    </Shell>
  );
}

// ---------------------------------------------------------------------------------------------------------------- cảnh thông báo
const perm = (over: Partial<PermissionView> = {}): PermissionView => ({ id: 1, sessionId: "s1", tool: "Bash", target: "npm test", detail: "npm test -- --coverage", danger: false, createdAt: NOW - 20_000, ...over });
type NoticeBody = (lang: Lang) => ReactNode;
interface NoticeSpec { body: NoticeBody; panel?: boolean; minH?: number; h?: number }
const waitingSession = (over: Partial<SessionView> = {}) => session("waiting", { id: "s1", ...over });
export const NOTICES: Record<string, NoticeSpec> = {
  "notice-agent-compact": { panel: true, minH: 46, body: () => <AgentNotice session={waitingSession()} now={NOW} perms={[]} onOpen={noop} sessions={[waitingSession()]} /> },
  "notice-agent-done": { body: () => <AgentNotice session={session("done", { id: "s1" })} now={NOW} perms={[]} onOpen={noop} sessions={[session("done", { id: "s1" })]} /> },
  "notice-perm-bash": { panel: true, body: () => <AgentNotice session={waitingSession()} now={NOW} perms={[perm()]} onOpen={noop} sessions={[waitingSession()]} /> },
  "notice-perm-danger": { panel: true, body: () => <AgentNotice session={waitingSession()} now={NOW} perms={[perm({ danger: true, detail: "rm -rf node_modules && git clean -fdx", target: "rm -rf node_modules" })]} onOpen={noop} sessions={[waitingSession()]} /> },
  "notice-perm-queue": { panel: true, body: () => <AgentNotice session={waitingSession()} now={NOW} perms={[perm(), perm({ id: 2, tool: "Edit", target: "src/auth.ts", detail: "src/auth.ts" }), perm({ id: 3, tool: "Write", target: "README.md", detail: "README.md" })]} onOpen={noop} sessions={[waitingSession()]} /> },
  "notice-generic-bell": { body: () => <GenericNotice a={act("agents", "needs-you", "bell", "Claude xin quyền: Bash", "wait", {}, { sub: "web-app" })} now={NOW} onOpen={noop} /> },
  "notice-generic-countdown": { body: () => <GenericNotice a={act("pomodoro", "end", "timer", "Hết giờ tập trung", "done", {}, { countdownTo: NOW + 90_000 })} now={NOW} onOpen={noop} /> },
  "notice-generic-long": { body: () => <GenericNotice a={act("system", "hot", "alert", "CPU quá nóng: Chrome đang dùng 98% bộ xử lý và nhiệt độ vượt ngưỡng", "danger", {}, { sub: "Đóng bớt tab hoặc cắm sạc" })} now={NOW} onOpen={noop} /> },
  "notice-reminder": { body: () => <ReminderNotice a={act("calendar", "rem", "calendar", "Họp nhóm lúc 10:00", "info", { data: { id: "e1", title: "Họp nhóm", start: NOW + 300_000, end: NOW + 3_900_000, allDay: false, calendarId: "c", color: "#4285f4", joinUrl: "https://meet.example/abc" } })} now={NOW} onOpen={noop} /> },
  "notice-peek-volume": { body: () => <div className="notice"><div className="notice-row"><PeekView data={{ kind: "volume", level: 64, muted: false } as never} /></div></div> },
};

function NoticeScene({ lang, s }: { lang: Lang; s: NoticeSpec }) {
  const [h, setH] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!s.panel) return;
    const n = ref.current?.querySelector<HTMLElement>(".notice");
    if (!n) return;
    const m = () => setH(noticeHeightOf(Array.from(n.children).map((k) => (k as HTMLElement).offsetHeight)));
    const ro = new ResizeObserver(m);
    for (const k of Array.from(n.children)) ro.observe(k);
    m();
    return () => ro.disconnect();
  }, [s.panel]);
  const nh = noticeH();
  const size = s.panel ? { w: SIZE.panelW, h: even(Math.min(permMaxH(), Math.max(s.minH ?? 128, h))), r: 28 } : { w: SIZE.noticeW, h: nh, r: nh / 2 };
  return <Shell lang={lang} view="medium" clip="notice" size={size} contentRef={(el) => { ref.current = el; }}>{s.body(lang)}</Shell>;
}

// ---------------------------------------------------------------------------------------------------------------- bong bóng
function BubblesScene({ lang }: { lang: Lang }) {
  const size = viewSize("bubbles", { widthAvailable: 560, bubbleH: pillH() }); // cao theo cỡ chữ như App.tsx
  return (
    <Shell lang={lang} view="bubbles" clip="bubbles" size={size}>
      <BubblePair primary={agentNeeds()} secondary={countdown()} onActivate={noop} onSwap={noop} />
    </Shell>
  );
}

/** Nhạc + agent đang chạy (và khi đã hoán đổi): bong bóng tròn chỉ còn số trong vòng tiến trình. */
const MEDIA_AGENT: Record<string, { n: number; swap?: boolean; done?: number; idle?: number }> = { "bubbles-media-agent-1": { n: 1 }, "bubbles-media-agent-12": { n: 12 }, "bubbles-media-agent-100": { n: 100 }, "bubbles-agent-media": { n: 2, swap: true }, "bubbles-media-agent-rings": { n: 2, done: 1, idle: 3 }, "bubbles-agent-rings-media": { n: 2, swap: true, done: 12, idle: 100 } };
function MediaAgentScene({ lang, n, swap, done = 0, idle = 0 }: { lang: Lang; n: number; swap?: boolean; done?: number; idle?: number }) {
  const pair = [musicAct(), agentRunWith(n)] as const;
  const [nat, setNat] = useState(0);
  const [sec, setSec] = useState(36);
  useLayoutEffect(() => { const b = document.querySelector<HTMLElement>("#__fx .iv-bubble.is-primary"); if (b) setNat(measureBubbleNatural(b)); const s = document.querySelector<HTMLElement>("#__fx .iv-bubble.is-secondary"); if (s) setSec(s.offsetWidth); });
  return (
    <Shell lang={lang} view="bubbles" clip="pill bubbles" size={viewSize("bubbles", { widthAvailable: 560, bubbleH: pillH(), secondaryW: sec, ...(nat ? { naturalW: nat } : {}) })}>
      <BubblePair primary={pair[swap ? 1 : 0]} secondary={pair[swap ? 0 : 1]} onActivate={noop} onSwap={noop} renderBubble={(a, role) => bubbleBody(a, role, media(), roster({ running: n, done, idle }))} />
    </Shell>
  );
}

const CORE_TABS = ["home", "assistant", "agents", "timer", "notes", "clip", "system", "shelf"];
// ---------------------------------------------------------------------------------------------------------------- khung bung (trang chủ + mọi tab)
let baseSnap: Snapshot | null = null;
/** Dock "điển hình": người dùng bật vừa phải. exp-home-dense hiện mọi tab (xấu nhất). */
const TYPICAL_DOCK = ["assistant", "agents", "timer", "notes", "system", "today", "calendar", "inbox", "controls"];
async function richSnap(lang: Lang, dense = false, long = false): Promise<Snapshot> {
  if (!baseSnap) baseSnap = await window.island.invoke<Snapshot>("state:get");
  const s = structuredClone(baseSnap);
  // Chỉ bật module có dữ liệu giả xác định; audio/game/chips/study/profile đọc máy thật nên giữ tắt (trang chủ không hiện thẻ lỗi).
  const modules: Record<string, boolean> = { ...s.settings.modules };
  for (const k of ["agents", "assistant", "pomodoro", "notes", "clipboard", "system", "media", "calls", "inbox", "calendar", "notifications", "controls", "lyrics", "today", "mirror", "peeks"]) modules[k] = true;
  const sessions = [
    session("waiting", { id: "s1", displayName: "web-app", waitingMessage: "Claude cần quyền chạy Bash", waitingReason: "permission", waitingSince: NOW - 20_000 }),
    session("running", { id: "s2", displayName: "api-server", currentAction: "Edit: src/pay.ts", source: "vscode" }),
    session("done", { id: "s3", displayName: "docs-site", doneAt: NOW - 60_000, currentAction: undefined }),
    session("idle", { id: "s4", displayName: "mobile-app", source: "desktop" }),
  ];
  // Tên phiên, dự án, việc đang làm đều rất dài (và nhiều phiên): phần quan trọng (tên, trạng thái, nút) không được mất.
  if (long) {
    sessions.forEach((x, i) => { x.displayName = x.projectName = `he-thong-quan-ly-khach-hang-doanh-nghiep-${i + 1}`; x.cwd = `C:\\work\\cong-ty\\${x.projectName}`; x.currentAction = "Bash: npm run build -- --mode production --config vite.config.production.ts && npm run deploy:staging"; });
    for (let i = 0; i < 8; i++) sessions.push(session(i % 3 ? "running" : "waiting", { id: `l${i}`, displayName: `dich-vu-thanh-toan-truc-tuyen-khu-vuc-${i}`, projectName: `dich-vu-thanh-toan-truc-tuyen-khu-vuc-${i}`, cwd: `C:\\work\\dich-vu-${i}`, currentAction: "Read: src/modules/thanh-toan/kiem-tra-hoa-don-dien-tu.service.ts", ...(i % 3 ? {} : { waitingMessage: "Claude cần quyền chạy lệnh dọn thư mục build trước khi đóng gói bản phát hành mới", waitingReason: "permission" as const, waitingSince: NOW - 3_700_000 }) }));
  }
  s.sessions = sessions;
  s.permissions = [perm()];
  const allTabs = [...CORE_TABS.filter((x) => x !== "home"), ...ISLAND_TABS.map((t) => t.id)];
  s.settings = { ...s.settings, language: lang, modules, dnd: false, hiddenTabs: dense ? [] : allTabs.filter((x) => !TYPICAL_DOCK.includes(x)) };
  s.shelf = [{ id: "a", name: "bao-cao-quy-3.pdf", path: "C:\\docs\\bao-cao-quy-3.pdf", size: 1_240_000, dir: false, addedAt: NOW - 3000 }, { id: "b", name: "assets", path: "C:\\docs\\assets", size: 0, dir: true, addedAt: NOW - 9000 }];
  s.usage = [{ agent: "claude", updated: NOW - 60_000, windows: [{ minutes: 300, used: 42, resetsAt: Math.round((NOW + 2 * 3600_000) / 1000), fullIn: 180 }, { minutes: 10080, used: 91, resetsAt: Math.round((NOW + 3 * 86400_000) / 1000) }] }];
  s.now = NOW;
  s.data = {
    ...s.data,
    media: media(),
    calls: { apps: [{ app: "Zoom", kind: "mic", since: NOW - 120_000 }, { app: "Teams", kind: "cam", since: NOW - 60_000 }] },
    pomodoro: { mode: "focus", endsAt: NOW + 18 * 60_000, totalMs: 25 * 60_000, label: "Viết báo cáo" },
    schedule: { items: [{ id: 1, kind: "reminder", at: NOW + 3600_000, text: "Gọi cho khách hàng", repeat: "none" }], due: [] },
    system: { cpu: 37, ramUsedPct: 61, ramUsedGb: 9.8, ramTotalGb: 16, diskFreeGb: 210, diskTotalGb: 512, battery: { pct: 54, charging: false, mins: 190 }, thermal: "unavailable", top: [{ name: "chrome.exe", pid: 101, cpu: 18, ramMb: 940, agent: false, title: "Chrome", count: 7 }, { name: "node.exe", pid: 102, cpu: 9, ramMb: 410, agent: true, title: "Claude Code" }, { name: "Code.exe", pid: 103, cpu: 4, ramMb: 700, agent: false, title: "VS Code" }] },
    inbox: { counts: { total: 12, unread: 7, urgentUnread: 2, silenced: 1, held: 0 }, topPriority: 80 },
  };
  return s;
}

function ExpandedScene({ lang, view, snap, full = false }: { lang: Lang; view: string; snap: Snapshot; full?: boolean }) {
  const [h, setH] = useState(150);
  const [v, setV] = useState(view);
  const tall = true, wide = view === "assistant";
  const onHeight = useCallback((x: number) => setH(x), []);
  const size = tall ? { w: wide ? wideWidth(SIZE.wideW, 800) : SIZE.panelW, h: even(Math.min(full ? 1500 : 560, Math.max(150, h))), r: 32 } : { w: SIZE.panelW, h: even(Math.min(full ? 1500 : 468, Math.max(150, h))), r: 32 };
  return (
    <Shell lang={lang} view="expanded" clip="expanded" size={size} tall={tall}>
      <Expanded snap={snap} now={NOW} pinned={false} view={v} setView={setV} focusSignal={0} autoListen={0} onHeight={onHeight} onPin={noop} toast={null} setToast={noop} />
    </Shell>
  );
}

// ---------------------------------------------------------------------------------------------------------------- API cho harness
let root: Root | null = null;
let host: HTMLElement | null = null;
function mountNode(node: ReactNode) {
  if (!host) { host = document.createElement("div"); host.id = "__fx"; host.style.cssText = "position:fixed;inset:0;"; document.body.appendChild(host); }
  root?.unmount();
  root = createRoot(host, { onUncaughtError: (e) => { (window as unknown as { __fxErr?: string }).__fxErr = String((e as Error)?.stack ?? e); } });
  (window as unknown as { __fxErr?: string }).__fxErr = undefined;
  flushSync(() => root!.render(<Fragment>{node}</Fragment>));
  const err = (window as unknown as { __fxErr?: string }).__fxErr;
  if (err) throw new Error("Cảnh bị lỗi khi dựng: " + err.slice(0, 400));
}

export interface FxApi {
  ids(): { pills: string[]; notices: string[]; expanded: string[]; bubbles: string[] };
  prepare(): Promise<void>;
  mount(id: string, o: { lang: Lang; textScale: number }): Promise<void>;
}
/** Ảnh icon app giả (ô bo góc) cho cảnh có icon tin chưa đọc. */
function fxIcon(): string {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 48;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#2f7df6"; g.beginPath(); g.roundRect(2, 2, 44, 44, 10); g.fill();
  g.fillStyle = "#fff"; g.beginPath(); g.arc(24, 24, 10, 0, Math.PI * 2); g.fill();
  return cv.toDataURL("image/png");
}

const api: FxApi = {
  ids: () => ({ pills: [...Object.keys(PILLS), ...Object.keys(COMBOS).map((x) => `pill-c-${x}`)], notices: Object.keys(NOTICES), expanded: [...CORE_TABS, ...ISLAND_TABS.map((t) => t.id)].filter((x, i, a) => a.indexOf(x) === i).map((x) => `exp-${x}`).concat(["exp-home-dense"]).concat([...CORE_TABS, ...ISLAND_TABS.map((t) => t.id)].filter((x, i, a) => a.indexOf(x) === i).map((x) => `expfull-${x}`)).concat(["expfull-agents-focus", "expfull-home-long", "expfull-agents-long", "expfull-agents-long-focus"]), bubbles: ["bubbles-pair", ...Object.keys(MEDIA_AGENT), ...Object.keys(COMBOS).map((x) => `bubbles-c-${x}`)] }),
  async prepare() { await richSnap("vi"); },
  async mount(id, { lang, textScale }) {
    document.documentElement.style.setProperty("--ai-text-scale", String(textScale));
    document.documentElement.setAttribute("data-scheme", "dark");
    document.documentElement.setAttribute("data-motion", "reduced");
    document.documentElement.classList.toggle("fx-full", id.startsWith("expfull-"));
    primeAppIcon(FX_ICON, { url: fxIcon() });
    let node: ReactNode;
    const spec = PILLS[id] ?? comboPill(id) ?? comboPill(id.replace("bubbles-c-", "pill-c-"));
    if (id.startsWith("bubbles-c-")) node = <ComboBubbles key={id} lang={lang} s={spec!} />;
    else if (spec) node = <PillScene lang={lang} s={spec} />;
    else if (NOTICES[id]) node = <NoticeScene lang={lang} s={NOTICES[id]!} />;
    else if (id === "bubbles-pair") node = <BubblesScene lang={lang} />;
    else if (MEDIA_AGENT[id]) node = <MediaAgentScene lang={lang} {...MEDIA_AGENT[id]!} />;
    else if (id === "exp-home-dense") node = <ExpandedScene key={id} lang={lang} view="home" snap={await richSnap(lang, true)} />;
    else if (id.startsWith("expfull-")) node = <ExpandedScene key={id} lang={lang} view={id.slice(8).replace(/-(long|focus)/g, "")} snap={await richSnap(lang, false, id.includes("-long"))} full />;
    else if (id.startsWith("exp-")) node = <ExpandedScene key={id} lang={lang} view={id.slice(4)} snap={await richSnap(lang)} />;
    else throw new Error(`Cảnh không tồn tại: ${id}`);
    mountNode(node);
    // Hàng có tiêu điểm hiện cụm nút phụ như khi rê chuột: hàng "Cần bạn" (bốn nút) là trường hợp chật nhất.
    if (id.endsWith("-focus")) {
      for (let i = 0; i < 40 && !document.querySelector("#__fx .ab-needs .ab-main"); i++) await new Promise((r) => setTimeout(r, 50));
      document.querySelector<HTMLElement>("#__fx .ab-needs .ab-main")?.focus({ preventScroll: true });
    }
    if (spec?.late) await new Promise((r) => setTimeout(r, 6300));
    if (spec?.hover) {
      await new Promise((r) => setTimeout(r, 60));
      document.querySelector("#__fx button.pill, #__fx .iv-bubbles")?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      // Cảnh tổ hợp: trỏ luôn vào ô nhạc để chụp lúc ⏯ ⏭ đã trượt ra.
      if (id.includes("-c-")) document.querySelector("#__fx .pm-slot")?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    }
  },
};
(window as unknown as { __fx: FxApi }).__fx = api;
