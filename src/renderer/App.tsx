import { heldNotice, noticeTarget, stillLive } from "../core/notice-peek";
import { MotionConfig, useReducedMotion } from "motion/react";
import { shouldReduceMotion } from "../core/prefs";
import { isWide, onWide, requestLive, setPinner } from "./liveBus";
import { bubbleDismiss, bubbleNow, bubbleSay, requestMic, setBubbleMode } from "./bubbleBus";
import { bubbleOn, reopenView, sessionNews } from "../core/bubble";
import { measureBubbleNatural, measurePillNatural } from "./island/pill-measure";
import { noticeHeightFor, permMaxHeightFor, pillHeightFor, readTextScale } from "./island/text-scale-size";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onCueNews } from "./sound";
import { useNow, useSnapshot } from "./useSnapshot";
import { noteCpu } from "./viz";
import { useUiSettings } from "./design";
import { useRoster } from "./agents/roster";
import { useBoard } from "./agents/board/model";
import { IslandFrame } from "./island/index";
import { BUBBLE, chooseView, viewSize } from "../core/island-view";
import { agentMarks, composePill, pillPair, swapPill } from "../core/pill-compose";
import type { IslandView } from "../core/m7-types";
import { IslandRecDot, useIslandRecording } from "./notes";
import { useFocusMode, useIslandGestures } from "./input";
import { Expanded, type View } from "./Expanded";
import { findTab } from "./tabs-registry";
import { ackActivity, AgentNotice, GenericNotice, isMergedNotice, MergedNotice } from "./Notice";
import { permDefaults } from "./permq/defaults";
import { Pill } from "./Pill";
import { PillBubbles } from "./PillBubbles";
import { InboxBadge } from "./InboxTab";
import { ProfileBadge } from "./profiles/ProfileBadge";
import { MovieEdge } from "./ent";
import type { InboxSnapData } from "./tabs/inbox";
import { LangContext } from "./i18n";
import { themeVars } from "./themes";
import { useArtColor } from "./art";
import type { MediaState } from "./MediaTab";
import type { Activity } from "../core/activity";
import type { PeekData } from "../core/peek-rules";
import { PeekView } from "./PeekView";
import { createEscTracker } from "./island/esc-tracker";
import { hasNewHold, nextTab } from "./island/nav";
import { ReminderNotice, reminderOf } from "./calendar/ReminderNotice";
import { api } from "./ipc-ns";
import { currentHoverDelay, HOVER_CLOSE_MS, onHoldChange, SOFT_CLOSE_MS } from "./live-motion";
import { hardSaving, powerOf } from "../core/power";
import { insideIsland, isWindowExit, screenPoint, wantMouse } from "../core/hit-zone";
import { ShrinkLinger } from "../core/shrink-linger";
import { HIT_RETEST_EVENT, useHitRetest } from "./island/useHitRetest";
import { useIslandShape } from "./island/useIslandShape";
import { TAB_GRACE_MS, tabMemory } from "./island/tab-memory";
import { useTabSwap } from "./island/useTabSwap";
import { even, noticeHeightOf, pillWidth, tallMaxOf, wideWidth } from "../core/island-size";
import { decideToggle, reducePin, type PinEvent, type PinKind } from "../core/pin-policy";
import { acquire, decideCollapse, isHeld, type CollapseTrigger } from "../core/activity-holds";
import { onActivityEnd, onHoldExpired, useGrace, useHolds, watchDrafts, watchDrag } from "./holds";
import { watchFieldFocus } from "./keyboard";
import { ORB_BODY, ORB_WINDOW, insideOrb } from "../core/orb-geometry";
import { decideProposals } from "./orb/proposals";
import { orbLeave } from "./orb/bridge";
import { MiniBubble, OrbBubble, OrbHost, attentionOf, orbChatOpenNow, orbDragState, orbReport, overBubble, smartExpand, useAssistantActivity, useOrb, useOrbChat, useOrbChatOpen, useSmartState, type OrbChatCtl } from "./orb";
import { VENOM_SPHERE_D, useVenomBody } from "./venom/useVenomBody";
import { parseOrbChatSettings } from "../core/orb-chat";
import { useCuControl } from "./cu/useCuControl";
import { reviewable, reviewHolds } from "../core/cu/control";
import { orbAudio } from "./orbAudio";

/** Quả cầu tự đọc phổ mic từ orbAudio; chỉ khi không có bộ phân tích đó mới cần mức mic đi qua App (mỗi lần đổi là App render lại). */
const micLevelNeeded = () => !orbAudio.hasMic;

type Mode = "pill" | "notice" | "expanded";
const MAX_H = 468;
/** ux-smart-ui: chờ tối đa bấy lâu (ms) sau khi bỏ ghim lúc trợ lý đang nói chuyện để main quyết định thu về orb; và đợi bấy lâu khi trợ lý đã im thì thôi giữ. */
const ORB_GRACE_MS = 800;
const ORB_KEEP_IDLE_MS = 2500;
/** Xong việc điều khiển máy: giữ bong bóng thêm bấy lâu sau khi trợ lý im. */
const CU_TAIL_MS = 5000;
/**
 * Hệ kích thước của island (px): một chỗ duy nhất, mọi trạng thái lấy từ đây.
 * - Bề rộng chỉ có ba nấc cho khung có nội dung: thông báo gọn 380, khung chuẩn 460 (thông báo xin quyền dùng chung nấc này
 *   nên bấm mở ra không đổi bề rộng), khung lớn 600.
 * - Mọi bề rộng là số chẵn: island đứng giữa cửa sổ, bề rộng lẻ làm mép lệch nửa điểm ảnh và chữ bị nhòe.
 * - Khung lớn không cao quá ~72% màn hình (tối đa 680): trên laptop 768 px không che gần hết màn hình như trước.
 */
const SIZE = { pillH: 36, noticeW: 380, noticeH: 46, panelW: 460, permMaxH: 340, wideW: 560, wideMaxH: 560, wideScreenShare: 0.72 } as const;

/** Sau khi hoạt động giữ island kết thúc (Live xong, trả lời xong...), giữ mở thêm chừng này để người dùng kịp nhìn kết quả. */
const HOLD_GRACE_MS = 6000;
const PEEK_KINDS = new Set(["power", "audio", "lock", "volume"]);
/** Dữ liệu peek hợp lệ (activity.data của module "peeks", key "peek") → PeekView; sai dạng thì giữ dòng summary. */
const peekOf = (a?: Activity): PeekData | null => {
  if (!a || a.moduleId !== "peeks" || a.key !== "peek") return null;
  const d = a.data as { kind?: unknown } | undefined;
  return d && typeof d === "object" && typeof d.kind === "string" && PEEK_KINDS.has(d.kind) ? (d as PeekData) : null;
};
/** Thông báo mới nhất / "N tin chờ" của module "notifications": `data: { id, source }`. */
const notifOf = (a?: Activity): { id: string; source: string } | null => {
  if (!a || a.moduleId !== "notifications" || (a.key !== "latest" && a.key !== "pending")) return null;
  const d = a.data as { id?: unknown; source?: unknown } | undefined;
  return d && typeof d.id === "string" && typeof d.source === "string" ? { id: d.id, source: d.source } : null;
};

const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** Biến CSS của Liquid Glass (giới hạn giá trị để cài đặt sai không làm hỏng giao diện). */
function glassVars(s: { glassBlur: number; glassTint: number; glassShine: number }): React.CSSProperties {
  return {
    ["--g-blur" as string]: `${clamp(s.glassBlur, 0, 40, 22)}px`,
    ["--g-tint" as string]: `${clamp(s.glassTint, 35, 100, 72)}%`,
    ["--g-shine" as string]: String(clamp(s.glassShine, 0, 100, 60) / 100),
  };
}

export function App() {
  const snap = useSnapshot();
  noteCpu(snap?.data?.system as { cpu: number } | undefined);
  // M7: data-scheme (island luôn tối), data-motion và --ai-text-scale lên <html> theo settings.features.ui.
  const uiState = useUiSettings({ surface: "island", snapshot: snap });
  const hotzoneRef = useRef(uiState.ui.hotzone);
  hotzoneRef.current = uiState.ui.hotzone;
  const roster = useRoster(snap ?? undefined);
  // Bảng theo phiên chính: số trên viên thuốc = số tab AI (agent phụ gộp vào phiên cha, phiên chạy nền ẩn).
  const board = useBoard(snap ?? undefined, roster);
  const motionPref = snap?.settings.motion ?? "system";
  const reduce = shouldReduceMotion(motionPref, !!useReducedMotion());
  // ---- ux-smart-ui: Island thông minh → Orb (xem src/renderer/orb/ và NOTES/ux-smart-ui.md) ----
  const smart = useSmartState();
  // Người dùng bấm/rê dừng trên Orb: bung ngay (ghi đè cục bộ) tới khi chế độ của main đổi.
  const [orbOverride, setOrbOverride] = useState(false);
  useEffect(() => { setOrbOverride(false); }, [smart.mode]);
  // ---- h-logic: bộ giữ hoạt động (core/activity-holds.ts). Đang nói trực tiếp / đang đọc / đang gõ / đang kéo thả thì sự kiện PHỤ (rê chuột ra, mất focus,
  // bấm ra ngoài, thông báo...) KHÔNG được thu island; thu gọn có chủ ý khi đang Live thì sang Orb (vẫn nghe/nói), không gỡ cây trợ lý.
  const holds = useHolds();
  const holdsRef = useRef(holds);
  holdsRef.current = holds;
  const permsRef = useRef(false); // có yêu cầu quyền đang chờ (cập nhật bên dưới): coi như một hold "permission" khi quyết định thu gọn
  /** Các hold dùng để QUYẾT ĐỊNH thu gọn: thêm "permission" khi có hộp quyền chờ để hộp quyền không bị thu khuất. */
  const decisionHolds = () => (permsRef.current ? acquire(holdsRef.current, "permission", 0) : holdsRef.current);
  const [liveOrb, setLiveOrb] = useState(false); // buộc Orb cục bộ (không cần Island thông minh bật) khi người dùng thu island lúc đang Live
  const [forceClosed, setForceClosed] = useState(false); // người dùng CHỦ Ý thu gọn: hold không được giữ mở nữa
  const [noticeOpen, setNoticeOpen] = useState(false); // vừa có hoạt động tự kết thúc vì lỗi/im lặng: hiện island ~12 s kèm lý do
  // Bóng trò chuyện với AI (phím tắt, src/renderer/orb/useOrbChat.ts): đang mở thì Orb luôn được muốn, cửa sổ orb rộng hơn để chứa bong bóng phụ đề.
  const ocOpen = useOrbChatOpen();
  const ocRef = useRef<OrbChatCtl | null>(null);
  // Trợ lý đang điều khiển máy: thu về Orb + bong bóng chat (bong bóng là nút dừng), kể cả khi đang ở chat đầy đủ hay tab Làm việc và chưa từng mở bóng.
  // `reviewId`: thẻ quyền không duyệt gọn được, người dùng bấm "Xem chi tiết" ⇒ cho island bung lại tới khi thẻ đó xong.
  const cu = useCuControl();
  const [reviewId, setReviewId] = useState<number | null>(null);
  const reviewing = reviewHolds(reviewId, snap?.permissions ?? [], cu.ask);
  const cuBusy = cu.phase !== "idle" && !reviewing;
  // Thẻ đang xem đã xong (hoặc có việc rủi ro cao chờ duyệt): quên nó, kẻo mọi lần điều khiển sau vừa xong là mất bong bóng ngay, không đợi đọc báo cáo.
  useEffect(() => { if (reviewId !== null && snap && !reviewing) setReviewId(null); }, [reviewId, reviewing, !!snap]);
  const cuBusyRef = useRef(false);
  cuBusyRef.current = cuBusy;
  // Vừa xong việc: giữ bong bóng thêm một lúc để báo cáo kịp hiện / đọc hết rồi mới trả island (cây trợ lý gỡ sớm thì giọng đọc bị cắt).
  const [cuTail, setCuTail] = useState(false);
  const cuHold = cuBusy || cuTail;
  // "Ẩn" của Island thông minh không được giấu nút dừng.
  const smartHidden = smart.mode === "hidden" && !cuHold;
  // Bóng nói nhỏ luôn hiện thay viên thuốc; `away` = bạn đang mở island đầy đủ.
  const talk = parseOrbChatSettings(snap?.settings.features?.orbchat);
  const [away, setAway] = useState(false);
  const [miniFailed, setMiniFailed] = useState(false); // cửa sổ không thu về được: ở lại viên thuốc tới khi bật lại công tắc
  useEffect(() => { setMiniFailed(false); }, [talk.persist]);
  const mini = bubbleOn({ loaded: !!snap, persist: talk.persist, assistant: snap?.settings.modules.assistant !== false, away, hidden: smartHidden, failed: miniFailed });
  setBubbleMode(mini);
  const miniRef = useRef(mini);
  miniRef.current = mini;
  const orbWanted = (smart.mode === "orb" && !orbOverride) || liveOrb || ocOpen || cuHold || mini;
  // Bong bóng phụ đề cạnh Orb cũng hiện khi Orb xuất hiện vì trợ lý đang hoạt động (bỏ ghim lúc nói chuyện, ra lệnh...), không chỉ khi mở bằng phím tắt.
  const [bubbleAuto, setBubbleAuto] = useState(false);
  const orb = useOrb(orbWanted ? "orb" : "normal", reduce, (snap?.layout.contentAlign ?? "center") === "center", ocOpen || bubbleAuto || cuHold || mini);
  // Bóng cần cửa sổ orb thật (OrbHost không vẽ khi có bóng). orbLeave: phòng khi main đã thu cửa sổ mà lời đáp quá hạn.
  useEffect(() => { if (mini && orb.phase === "orb" && !orb.view.windowed) { setMiniFailed(true); void orbLeave(); } }, [mini, orb.phase, orb.view.windowed]);
  const bubbleHitRef = useRef<HTMLElement | null>(null);
  const keepRef = useRef(false); // đang giữ cây trợ lý khi thu về orb (cập nhật ở phần tính chế độ, bên dưới)
  const [keepTick, setKeepTick] = useState(0);
  const orbHitRef = useRef<HTMLElement | null>(null);
  const orbInsideRef = useRef(false);
  const orbUi = useRef({ active: false, hidden: false });
  const lastMouse = useRef<{ sx: number; sy: number } | null>(null);
  orbUi.current.active = orb.active;
  orbUi.current.hidden = smartHidden;
  // Rê chuột để bung (mặc định) hay phải bấm; xuyên chuột chỉ có nghĩa khi rê để bung.
  const openOnHover = snap?.settings.openOnHover !== false;
  const passThrough = openOnHover && snap?.settings.passThrough === true;
  const [inside, setInside] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  // Ghim mềm (bấm mở) tự thu khi chuột rời / bấm ngoài / mất focus; ghim cứng (nút Pin...) chỉ thu khi bỏ ghim (core/pin-policy).
  const [pinKind, setPinKind] = useState<PinKind>("none");
  const pinned = pinKind !== "none";
  const hardPinned = pinKind === "hard";
  const pin = useCallback((ev: PinEvent) => setPinKind((k) => reducePin(k, ev)), []);
  const requestCollapseRef = useRef<(t: CollapseTrigger) => unknown>(() => undefined);
  const setPinned = useCallback((v: boolean | ((p: boolean) => boolean)) => {
    setPinKind((k) => { const want = typeof v === "function" ? v(k !== "none") : v; return want ? (k === "none" ? "hard" : k) : "none"; });
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  // Rê chuột lên thông báo: nở chi tiết của chính nó tại chỗ (core/notice-peek.ts), KHÔNG bung island. `noticeUp` = khung đang hiện thông báo.
  const [peeking, setPeeking] = useState(false);
  const noticeUp = useRef(false);
  const heldRef = useRef<Activity | null>(null);
  const waitRef = useRef<Activity | null>(null); // thẻ chờ người đang nằm dưới con trỏ
  const [openSession, setOpenSession] = useState<{ id: string | null; n: number }>({ id: null, n: 0 });
  const [view, setView] = useState<View>("home");
  const consumeSession = useCallback(() => setOpenSession((o) => (o.id ? { id: null, n: o.n } : o)), []);
  const [autoListen, setAutoListen] = useState(0);
  const [focusSignal, setFocusSignal] = useState(0);
  const [contentH, setContentH] = useState(120);
  const [noticeH, setNoticeH] = useState(128);
  // Thông báo agent có hàng "Mở terminal" (đang hỏi ở terminal / cần làm tiếp) nhưng không có thẻ quyền: cũng phải cao theo nội dung, không ép về 46 px.
  const [noticeTerm, setNoticeTerm] = useState(false);
  const [pillNat, setPillNat] = useState(0);
  // Kích thước cửa sổ: lắng nghe resize (đổi màn hình/DPI) thay vì đọc innerWidth một lần lúc render (A1-08).
  const [{ winW, winH }, setWinSize] = useState(() => ({ winW: window.innerWidth, winH: window.innerHeight }));
  useEffect(() => {
    const f = () => setWinSize((p) => (p.winW === window.innerWidth && p.winH === window.innerHeight ? p : { winW: window.innerWidth, winH: window.innerHeight }));
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const contentRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(false);
  pinnedRef.current = pinned;
  const hardPinnedRef = useRef(false);
  hardPinnedRef.current = hardPinned;
  const insideRef = useRef(false);
  // Người dùng chủ ý thu gọn khi con trỏ còn trên island: không tự bung lại cho tới khi con trỏ rời ra rồi vào lại.
  const closedHere = useRef(false);
  // Viên thuốc xuyên chuột (passThrough): con trỏ trên viên thuốc vẫn bấm được cửa sổ bên dưới, trừ ô nút nhạc (`overCtlRef`).
  const captureRef = useRef(true);
  const overCtlRef = useRef(false);

  // Khung bung co theo nội dung: neo vị trí con trỏ để island không tự thu dưới chuột đứng yên; main dùng cùng điểm neo cho pointer-watch.
  const [linger] = useState(() => new ShrinkLinger((leash) => void window.island.invoke("island:leash", leash)));

  // Chuột xuyên qua phần trong suốt: chỉ bật bắt chuột khi con trỏ nằm trên island.
  useEffect(() => {
    const move = (e: MouseEvent) => {
      lastMouse.current = screenPoint(e, window);
      // Orb / ẩn (ux-smart-ui): dò chuột theo hình tròn của Orb; ẩn thì không bắt chuột.
      if (orbUi.current.hidden || orbUi.current.active) {
        if (orbDragState.active) return;
        const r = orbUi.current.hidden ? null : orbHitRef.current?.getBoundingClientRect();
        const onBubble = overBubble(bubbleHitRef.current, e.clientX, e.clientY);
        const hit = onBubble || (!!r && insideOrb(r, e.clientX, e.clientY, orbInsideRef.current));
        if (hit !== orbInsideRef.current) { orbInsideRef.current = hit; void window.island.invoke("island:hit", hit); }
        return;
      }
      const r = boxRef.current?.getBoundingClientRect();
      const frame = boxRef.current?.parentElement;
      const onVisible = !!r && insideIsland(r, e.clientX, e.clientY, insideRef.current, hotzoneRef.current);
      // Khung bung vừa đổi cỡ, con trỏ chưa đi đâu: vẫn là đang trên island (core/shrink-linger.ts). Chỉ ở khung bung: đang co về viên thuốc thì không neo.
      const held = !!frame && treeUp.current && linger.track(frame.getBoundingClientRect(), e.clientX, e.clientY, onVisible, frame.hasAttribute("data-flip"));
      const hit = onVisible || held;
      const overCtl = hit && !captureRef.current && !!document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-slot="media"]');
      if (hit !== insideRef.current || overCtl !== overCtlRef.current) { insideRef.current = hit; overCtlRef.current = overCtl; setInside(hit); void window.island.invoke("island:hit", wantMouse(hit, captureRef.current, overCtl)); }
    };
    // Chuột rời cửa sổ thật nhanh (không có mousemove "bên ngoài"): coi như đã ra khỏi island.
    const leave = (e: MouseEvent) => { if (orbUi.current.active || orbUi.current.hidden) { if (isWindowExit(e, window.innerWidth, window.innerHeight) && orbInsideRef.current && !orbDragState.active) { orbInsideRef.current = false; void window.island.invoke("island:hit", false); } return; } if (isWindowExit(e, window.innerWidth, window.innerHeight) && insideRef.current) { linger.clear(); insideRef.current = false; setInside(false); void window.island.invoke("island:hit", false); } };
    // Island đổi chế độ/cỡ dưới con trỏ đứng yên (không có mousemove): xét lại bằng vị trí con trỏ thật do main trả (useHitRetest).
    const retest = () => { void window.island.invoke("island:cursor", true).then((p) => { const c = p as { x: number; y: number } | null; if (!c) return; const cx = c.x - window.screenX, cy = c.y - window.screenY, inWin = cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight; move({ clientX: inWin ? cx : -1e5, clientY: inWin ? cy : -1e5, screenX: c.x, screenY: c.y } as MouseEvent); }).catch(() => undefined); };
    window.addEventListener("mousemove", move);
    window.addEventListener(HIT_RETEST_EVENT, retest);
    document.addEventListener("mouseout", leave);
    // Lá chắn cú bấm vừa gỡ (main): lúc chắn không có mousemove, con trỏ có thể đã đứng sẵn trên viên bấm để dừng.
    const offRetest = window.island.onRetest(retest);
    return () => { offRetest(); window.removeEventListener("mousemove", move); window.removeEventListener(HIT_RETEST_EVENT, retest); document.removeEventListener("mouseout", leave); };
  }, []);

  // Phím tắt / tray / Ctrl hai lần "bung/thu": đang mở (ghim hay chỉ rê chuột) thì thu hẳn, chưa mở thì mở. Trước đây ghim mềm/rê chuột bị
  // đổi thành ghim cứng nên nhấn lần hai không thu được (core/pin-policy: decideToggle).
  const shown = useRef({ expanded: false, view: "home" as string });
  /** Cổng DUY NHẤT thu gọn island (core/activity-holds.ts decideCollapse): sự kiện phụ khi đang giữ hoạt động ⇒ bỏ qua; thu gọn chủ ý khi đang Live ⇒ sang Orb, không gỡ cây trợ lý. */
  const requestCollapse = useCallback((t: CollapseTrigger) => {
    const d = decideCollapse(decisionHolds(), t);
    if (d === "ignore" || d === "consume") return d;
    // Kể cả khi hold đã thả (đang trong 6 s ân hạn / 12 s báo hoạt động kết thúc): thu chủ ý là thu ngay.
    setForceClosed(true); setNoticeOpen(false);
    closedHere.current = insideRef.current;
    if (d === "to-orb") setLiveOrb(true);
    setPinned(false); setHoverOpen(false);
    return d;
  }, [setPinned]);
  requestCollapseRef.current = requestCollapse;
  /** Ghim mềm bị chuột/focus rời: bình thường chỉ bỏ ghim mềm; đang Live thì thu về Orb (Live vẫn chạy, chạm Orb để mở lại). Hộp quyền chờ/bản nháp/kéo thả ⇒ giữ như cũ. */
  const softUnpin = useCallback((ev: "pointer-leave" | "outside-click" | "blur") => {
    if (decideCollapse(decisionHolds(), ev) === "to-orb") requestCollapse(ev); else pin(ev);
  }, [pin, requestCollapse]);
  /** Nút ghim: BỎ ghim = thu island lại ngay (con trỏ luôn đang nằm trên nút nên không thể chờ "chuột rời"). Còn hộp quyền chờ, đang kéo thả hay bản nháp ở tab khác
   *  thì chỉ gỡ ghim (bản nháp của trợ lý được nhớ nên vẫn thu). BỎ ghim lúc đang Live ⇒ giao diện thu về Orb ngay (cuộc trò chuyện vẫn tiếp tục, không ngắt câu AI đang nói). Có hộp quyền chờ thì ở lại để duyệt. */
  const togglePin = useCallback(() => {
    const h = holdsRef.current;
    const stay = permsRef.current || isHeld(h, "drag") || (isHeld(h, "draft") && shown.current.view !== "assistant");
    if (hardPinnedRef.current && !stay) requestCollapse("unpin"); else pin("pin-toggle");
  }, [pin, requestCollapse]);

  // Di chuột vào 120 ms thì bung (xuyên chuột: phải dừng 400 ms, để lướt qua tới tab trình duyệt không bung);
  // rời HOVER_CLOSE_MS thì thu (trừ khi đang ghim). Tắt "rê để bung": chỉ thu khi rời, mở bằng cú bấm.
  // Viên thuốc có nút nhạc: đợi lâu hơn, và không bung khi chuột đang trên nút / vừa cuộn chỉnh âm lượng (live-motion.ts).
  const [holdTick, setHoldTick] = useState(0);
  useEffect(() => onHoldChange(() => setHoldTick((n) => n + 1)), []);
  const noticeArb = snap?.arb?.mode === "notice"; // thông báo tắt dưới con trỏ đứng yên: hẹn lại để viên thuốc bung
  useEffect(() => {
    if (!inside) closedHere.current = false;
    if (inside && !openOnHover) return;
    if (inside && closedHere.current && !noticeUp.current) return;
    const d = inside ? (noticeUp.current ? 120 : currentHoverDelay(passThrough ? Math.max(400, uiState.ui.hotzone.delayMs) : uiState.ui.hotzone.delayMs)) : HOVER_CLOSE_MS;
    if (!Number.isFinite(d)) return;
    const t = setTimeout(() => {
      // i-live: đang Live, không ghim, chuột rời island đã mở ⇒ thu về Orb (Live tiếp tục), không đứng mở đè lên việc đang làm.
      if (!inside && shown.current.expanded && !pinnedRef.current && decideCollapse(decisionHolds(), "hover-timeout") === "to-orb") { requestCollapseRef.current("hover-timeout"); return; }
      if (inside && noticeUp.current) { setPeeking(true); return; }
      // Thông báo vừa tắt dưới con trỏ đứng yên: khung còn đang co nên `inside` tính theo hình cũ. Xét lại theo cỡ ĐÍCH (.iv-frame) trước khi bung.
      const frame = inside && !orbUi.current.active ? boxRef.current?.parentElement?.getBoundingClientRect() : undefined, m = lastMouse.current;
      if (frame && m && !linger.keeps(m.sx - window.screenX, m.sy - window.screenY) && !insideIsland(frame, m.sx - window.screenX, m.sy - window.screenY, true, hotzoneRef.current)) { insideRef.current = false; setInside(false); void window.island.invoke("island:hit", false); return; }
      setHoverOpen(inside); setPeeking(false);
    }, d);
    return () => clearTimeout(t);
  }, [inside, openOnHover, passThrough, holdTick, noticeArb, uiState.ui.hotzone.delayMs]);

  useEffect(() => { void window.island.invoke("island:pinned", pinned); void window.island.invoke("island:hit", inside); if (!pinned) void window.island.invoke("island:keyboard", false); }, [pinned]);
  // Báo main chuột đang trên island để nó dò con trỏ rời (không dò khi nhàn rỗi).
  useEffect(() => { void window.island.invoke("island:inside", inside); }, [inside]);
  // Cửa sổ island không nhận focus (focusable: false): bấm vào ô nhập thì phải xin bàn phím trước, nếu không chữ gõ đi thẳng vào ứng dụng khác.
  // Chặn ở một chỗ cho mọi ô nhập trong island (ghi chú, Tập trung, trợ lý, khởi chạy...); các ô đã tự xin thì xin lại vô hại.
  useEffect(() => {
    const grab = (e: PointerEvent) => {
      const field = (e.target as Element | null)?.closest?.<HTMLElement>("input, textarea, [contenteditable='true']");
      if (!field || !boxRef.current?.contains(field)) return;
      if (field instanceof HTMLInputElement && /^(checkbox|radio|range|button|submit|reset|file|color)$/.test(field.type)) return;
      void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => field.focus(), 40), () => undefined);
    };
    document.addEventListener("pointerdown", grab, true);
    return () => document.removeEventListener("pointerdown", grab, true);
  }, []);
  // Ô nhập TỰ nhận con trỏ sau khi bấm một nút (tìm trong Lịch sử, đổi tên...): xin bàn phím giúp, khỏi bấm lần thứ hai.
  useEffect(() => watchFieldFocus(document, (el) => !!boxRef.current?.contains(el), (field) => {
    void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => field.focus(), 40), () => undefined);
  }), []);
  // Ghim mềm (bấm mở): chuột rời island SOFT_CLOSE_MS, bấm ra ngoài hoặc cửa sổ mất focus thì thu lại (A1-04).
  useEffect(() => {
    if (pinKind !== "soft" || inside || orb.active) return; // đang bung ra từ orb: chuột còn ở chỗ orb cũ, chưa tính là "rời"
    const t = setTimeout(() => softUnpin("pointer-leave"), SOFT_CLOSE_MS);
    return () => clearTimeout(t);
  }, [pinKind, inside, softUnpin, orb.active]);
  useEffect(() => {
    if (pinKind !== "soft") return;
    const down = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) softUnpin("outside-click"); };
    const blur = () => softUnpin("blur");
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", blur);
    return () => { document.removeEventListener("pointerdown", down, true); window.removeEventListener("blur", blur); };
  }, [pinKind, softUnpin]);
  // Tab đang xem trước khi thu về bóng nhỏ, để bung lại (chấm tròn, phím tắt) không bị đè bằng Trợ lý.
  const lastTab = useRef<{ view: string; at: number } | null>(null);
  const talkingRef = useRef(false); // trợ lý đang nói chuyện (cập nhật bên dưới)
  const restoreTab = useCallback(() => {
    const say = bubbleNow().say; // tin agent ("news:") không phải lời trợ lý
    setView(reopenView(lastTab.current, Date.now(), TAB_GRACE_MS, talkingRef.current || (!!say && !say.id.startsWith("news:"))) as View);
  }, []);
  /** Rời Orb (người dùng muốn island lại): bỏ Orb cục bộ do Live, tạm nghỉ quy tắc tự động của Island thông minh. */
  const leaveOrb = useCallback(() => { if (cuBusyRef.current) return; setAway(true); bubbleDismiss(); setCuTail(false); ocRef.current?.release(); setLiveOrb(false); setOrbOverride(true); setForceClosed(false); if (orbUi.current.active) smartExpand(); }, []);
  useEffect(() => window.island.onToggle(() => {
    if (decideToggle(shown.current) === "collapse") requestCollapse("hotkey"); else { if (miniRef.current) restoreTab(); if (orbUi.current.active) leaveOrb(); pin("pin-hard"); }
  }), []);
  // ---- ux-smart-ui: vào orb thì thu island (bỏ ghim, bỏ rê-để-bung); bung lại từ orb; đồng bộ chuột sau khi bung ----
  // Orb bắt đầu: thu island (bỏ ghim, bỏ rê-để-bung). Orb KẾT THÚC mà Live/giọng đọc còn chạy (hết game, hết toàn màn hình...): mở lại island đúng chỗ đang nói chuyện,
  // không để cây trợ lý bị gỡ âm thầm làm Live biến mất.
  const prevOrbWanted = useRef(false);
  useEffect(() => {
    const was = prevOrbWanted.current;
    prevOrbWanted.current = orbWanted;
    if (orbWanted) { setPinned(false); setHoverOpen(false); setInside(false); insideRef.current = false; }
    else if (was && (isHeld(holdsRef.current, "live") || isHeld(holdsRef.current, "speech"))) pin("pin-hard");
  }, [orbWanted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (liveOrb && !isHeld(holds, "live") && !isHeld(holds, "speech")) setLiveOrb(false); }, [holds, liveOrb]);
  const expandFromOrb = useCallback((how?: unknown) => {
    if (cuBusyRef.current && how !== "review") return; // đang điều khiển máy: chạm Orb không bung gì đè lên màn hình
    setCuTail(false);
    setAway(true);
    bubbleDismiss(); // đã mở island xem thì câu trên bóng không cần hiện lại
    ocRef.current?.release(); // bấm Orb của bóng trò chuyện: island bung ra đúng phiên đang nói, Live vẫn chạy
    setOrbOverride(true);
    setLiveOrb(false); setForceClosed(false);
    smartExpand();
    // Orb ở chỗ khác island: chuột không nằm trên island sau khi bung nên ghim cứng; ở ngay giữa-trên (chỗ island) thì ghim mềm như bấm viên thuốc.
    const a = orb.anchor;
    pin(a.edge === "top" && Math.abs(a.t - 0.5) < 0.12 ? "click-open" : "pin-toggle");
  }, [orb.anchor, pin]);
  const wasOrb = useRef(false);
  useEffect(() => {
    const was = wasOrb.current;
    wasOrb.current = orb.active;
    orbInsideRef.current = false;
    if (!was || orb.active) return;
    const m = lastMouse.current, r = boxRef.current?.getBoundingClientRect();
    if (!m || !r || !insideIsland(r, m.sx - window.screenX, m.sy - window.screenY, false)) return;
    insideRef.current = true; setInside(true); void window.island.invoke("island:hit", captureRef.current);
  }, [orb.active]);
  useEffect(() => { setPinner(() => { if (!orbChatOpenNow() && !miniRef.current) setPinned(true); }); return () => setPinner(null); }, []); // bóng trò chuyện: Live bật lên không được ghim island
  // Chuột rời hẳn cửa sổ island: Windows không gửi mousemove/mouseout cho cửa sổ không nhận focus, nên tiến trình chính báo.
  useEffect(() => window.island.onPointerOut(() => { if (insideRef.current) { linger.clear(); insideRef.current = false; setInside(false); void window.island.invoke("island:hit", false); } }), []);
  // Main báo "collapse" khi bấm Esc (before-input-event) hoặc khi bắt đầu chụp/quay. Esc: thành phần bên trong có thể đã dùng nó (đóng bảng chọn, kết thúc Live:
  // preventDefault) — đợi một nhịp ngắn để xem phím có bị "tiêu thụ" không; đã tiêu thụ thì KHÔNG thu island thêm.
  const esc = useRef(createEscTracker()).current;
  useEffect(() => {
    window.addEventListener("keydown", esc.capture, true);
    window.addEventListener("keydown", esc.bubble);
    return () => { window.removeEventListener("keydown", esc.capture, true); window.removeEventListener("keydown", esc.bubble); };
  }, [esc]);
  useEffect(() => window.island.onCollapse((why?: string) => {
    if (why === "capture") { requestCollapse("capture-start"); return; }
    setTimeout(() => {
      if (esc.consumed()) return;
      requestCollapse("esc");
    }, 60);
  }), [requestCollapse]);
  // Esc thu island đang ghim (nếu thành phần bên trong chưa dùng Esc cho việc khác).
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && shown.current.expanded && pinnedRef.current) requestCollapse("esc"); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [requestCollapse]);
  const openTab = (id: string) => {
    // Bóng nhỏ: phím tắt nói chuyện dùng ngay mic của bóng, không bung island.
    if (miniRef.current && (id === "voice" || id === "live")) { requestMic(id === "voice" ? "once" : "live"); return; }
    if (orbUi.current.active) leaveOrb(); // đang ở Orb (do Live/game): mở tab thì island trở lại
    if (id === "voice") { setView("assistant"); setAutoListen((n) => n + 1); }
    else if (id === "live") { setView("assistant"); requestLive(); }
    else setView(id as View);
    pin("pin-hard"); setFocusSignal((n) => n + 1); // mở tab chủ động = ghim cứng, kể cả khi đang ghim mềm
  };
  useEffect(() => window.island.onOpenTab(openTab), []);
  // Phím tắt trợ lý / nói: nhấn lần 1 mở tab, lần 2 (đang mở đúng tab đó) thu island lại.
  useEffect(() => window.island.onToggleTab((id) => {
    if (decideToggle(shown.current, "assistant") === "collapse") { requestCollapse("hotkey"); return; }
    if (id === "assistant") void window.island.invoke("island:keyboard", true);
    openTab(id);
  }), []);
  useEffect(() => window.island.onToast((m) => setToast(m)), []);
  // h-logic: bản nháp đang gõ (mọi ô nhập) và kéo thả giữ island; hold treo quá hạn an toàn thì thả có báo; hoạt động tự kết thúc vì lỗi thật/im lặng thì hiện lý do.
  useEffect(() => { const a = watchDrafts(), b = watchDrag(); return () => { a(); b(); }; }, []);
  const viRef = useRef(true);
  viRef.current = snap?.settings.language !== "en";
  useEffect(() => onHoldExpired((r) => {
    if (r.some((x) => x === "live" || x === "reply" || x === "speech")) setToast(viRef.current ? "Đã thả giữ island vì hoạt động không còn phản hồi." : "Released the island hold: the activity stopped responding.");
  }), []);
  useEffect(() => { if (!noticeOpen) return; const t = setTimeout(() => setNoticeOpen(false), 12_000); return () => clearTimeout(t); }, [noticeOpen]);
  useEffect(() => onActivityEnd((why) => {
    if (ocRef.current?.handleEnd(why)) return; // bóng trò chuyện tự hiện lý do rồi thu, không bung island
    if (cuBusyRef.current) return; // đang điều khiển máy: không bung island giữa chừng
    if (miniRef.current) { bubbleSay(`end:${performance.now()}`, why); return; }
    setToast(why);
    if (orbUi.current.active) leaveOrb();
    setView("assistant"); setForceClosed(false); setNoticeOpen(true);
  }), [leaveOrb]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => window.island.onNews(onCueNews), []);

  const arb = snap?.arb;
  const st = snap?.settings;
  const media = st?.artTint && st.modules.media !== false ? (snap?.data.media as MediaState | undefined) : undefined;
  const artCol = useArtColor(media?.status === "Playing" ? media.art : undefined);
  const permsPending = (snap?.permissions.length ?? 0) > 0;
  permsRef.current = permsPending;
  // i-live: hộp quyền tới lúc Live đang thu ở Orb (do người dùng bỏ ghim) ⇒ island mở lại ở màn Live để duyệt (không tự duyệt); duyệt xong thì tự thu về Orb nếu vẫn đang Live.
  // Orb đã đứng trong cửa sổ riêng (windowed) thì xác nhận ngay trên bong bóng cạnh Orb, không bung island.
  const permRaised = useRef(false);
  useEffect(() => {
    if (permsPending && liveOrb && !orb.view.windowed) { permRaised.current = true; setLiveOrb(false); setForceClosed(false); setView("assistant"); pin("pin-hard"); return; }
    if (!permsPending && permRaised.current) {
      permRaised.current = false;
      if (isHeld(holdsRef.current, "live") && hardPinnedRef.current) requestCollapseRef.current("unpin");
    }
  }, [permsPending, liveOrb, pin, orb.view.windowed]);
  // Tiết kiệm pin (module "power"): dừng mọi hoạt ảnh lặp.
  const saving = !!powerOf(snap?.data.power)?.saving;
  // Pin yếu / ép luôn tiết kiệm: dừng cả chỉ báo trạng thái (vòng agent, sóng nhạc). Chỉ rút sạc: chúng vẫn chạy, chậm khung hình hơn (island.css `.eco`).
  const savingHard = hardSaving(powerOf(snap?.data.power));
  // Đang hiện thông báo (xin quyền hay tin agent xong): rê chuột không bung island, chỉ nở chi tiết của thông báo.
  // Thông báo tới chỉ chặn việc *mở* bằng rê chuột, không thu panel đang mở (giữ bản nháp đang gõ).
  const wasExpanded = useRef(false);
  // h-logic: đang giữ hoạt động (Live, đang trả lời, đang đọc, đang gõ, đang kéo thả): island đang mở thì KHÔNG tự thu vì rê chuột ra / mất focus / bấm ra ngoài / hết hẹn;
  // chỉ thu khi người dùng chủ ý (requestCollapse) hoặc hoạt động xong + 6 s ân hạn (để kịp nhìn kết quả).
  const keep = useGrace(holds.length > 0, HOLD_GRACE_MS) && !forceClosed; // thu gọn CHỦ Ý (forceClosed) thì thu ngay, không chờ ân hạn
  const prevReasons = useRef<string[]>([]);
  useEffect(() => {
    const next = holds.map((h) => h.reason);
    if (hasNewHold(prevReasons.current, next)) setForceClosed(false);
    prevReasons.current = next;
  }, [holds]);
  useEffect(() => { if (pinned || hoverOpen) setForceClosed(false); }, [pinned, hoverOpen]);
  const holdOpen = (keep && wasExpanded.current) || noticeOpen;
  const wantExpanded = pinned || holdOpen || (hoverOpen && (wasExpanded.current || arb?.mode !== "notice"));
  // ---- ux-smart-ui: trợ lý đang nói chuyện thì KHÔNG để cây AssistantView bị gỡ (mic/TTS/barge-in chạy trong đó) ----
  const stageRef = useRef<HTMLDivElement>(null);
  const act = useAssistantActivity(stageRef, view === "assistant", orb.view.orbMounted && (reduce || micLevelNeeded));
  const live = act.live || isHeld(holds, "live");
  const oc = useOrbChat({
    settings: parseOrbChatSettings(snap?.settings.features?.orbchat), act, busyHold: live || isHeld(holds, "speech"), speech: isHeld(holds, "speech"), urgent: permsPending || act.proposals.length > 0 || !!cu.ask, control: reviewing ? "idle" : cu.phase,
    prepare: () => { setView("assistant"); setForceClosed(false); setNoticeOpen(false); },
    auto: bubbleAuto || cuHold,
  });
  const speaking = isHeld(holds, "speech");
  useEffect(() => {
    if (cuBusy) { setCuTail(true); return; }
    if (!cuTail) return;
    // Đang Live: trả ngay, quy tắc "rời Orb" bên trên ghim island để Live chạy tiếp. Đang trả lời / đang đọc báo cáo thì đợi xong.
    if (live || reviewing) { setCuTail(false); return; }
    if (act.busy || speaking) return;
    const t = setTimeout(() => setCuTail(false), CU_TAIL_MS);
    return () => clearTimeout(t);
  }, [cuBusy, cuTail, live, act.busy, speaking, reviewing]);
  // Chốt "bong bóng tự động": Orb đang hiện và trợ lý đang làm gì đó (nghe/nói/nghĩ/chờ xác nhận) ⇒ bật; im lặng 5 s ⇒ tắt (chữ cuối còn kịp đọc).
  const autoWant = orb.active && !ocOpen && (act.assistant !== "idle" || act.busy || live || isHeld(holds, "speech") || permsPending || act.proposals.length > 0);
  useEffect(() => {
    if (autoWant) { setBubbleAuto(true); return; }
    if (!bubbleAuto) return;
    const t = setTimeout(() => setBubbleAuto(false), 5000);
    return () => clearTimeout(t);
  }, [autoWant, bubbleAuto]);
  ocRef.current = oc;
  talkingRef.current = act.live || act.busy || isHeld(holds, "live") || isHeld(holds, "speech") || ocOpen || act.proposals.length > 0;
  // Đang điều khiển máy cũng giữ cây trợ lý dưới Orb: trả lời thẻ bằng giọng và đọc báo cáo chạy trong đó.
  const assistantHot = view === "assistant" && (act.live || act.busy || isHeld(holds, "live") || isHeld(holds, "speech") || ocOpen || cuHold);
  // Bỏ ghim lúc trợ lý đang nói chuyện: giữ island bung thêm một chút để chờ main quyết định thu về orb (khỏi gỡ cây trợ lý rồi mới thu).
  const graceRef = useRef(0);
  const prevWant = useRef(false);
  const t0 = performance.now();
  if (prevWant.current && !wantExpanded && !orb.active && assistantHot && graceRef.current === 0) graceRef.current = t0 + ORB_GRACE_MS;
  if (wantExpanded || !assistantHot) graceRef.current = 0;
  const grace = graceRef.current > t0;
  prevWant.current = wantExpanded || grace;
  useEffect(() => { if (!grace) return; const t = setTimeout(() => setKeepTick((n) => n + 1), Math.max(0, graceRef.current - performance.now()) + 20); return () => clearTimeout(t); }, [grace, keepTick]);
  const keepLatch = useRef(false);
  if (!orb.active) keepLatch.current = assistantHot;
  const keepAlive = orb.active && (mini || keepLatch.current);
  keepRef.current = keepAlive;
  // Trợ lý đã xong việc (không còn nói chuyện/trả lời) thì thôi giữ: cây trợ lý gỡ như cũ.
  useEffect(() => {
    if (!keepAlive || assistantHot) return;
    const t = setTimeout(() => { keepLatch.current = false; setKeepTick((n) => n + 1); }, ORB_KEEP_IDLE_MS);
    return () => clearTimeout(t);
  }, [keepAlive, assistantHot]);
  // Đang co về đĩa/orb (disc): island không bung, kể cả khi còn ghim.
  const expanded = !orb.view.disc && (wantExpanded || grace);
  wasExpanded.current = expanded;
  shown.current = { expanded, view };
  // Bóng nhỏ cần cây trợ lý (ẩn bên dưới) để mic, giọng đọc và gửi chữ chạy được.
  const wasMini = useRef(false);
  useEffect(() => {
    if (mini && !wasMini.current) lastTab.current = { view, at: Date.now() };
    wasMini.current = mini;
    if (mini && view !== "assistant") setView("assistant");
  }, [mini, view]);
  // Viên thuốc không còn: bóng nhỏ tự báo phiên agent vừa xong hoặc cần bạn.
  const seenStates = useRef<Map<string, string>>(undefined);
  useEffect(() => {
    if (!snap) return;
    const r = sessionNews(seenStates.current, snap.sessions, snap.settings.language !== "en");
    seenStates.current = r.seen;
    if (r.news && miniRef.current) bubbleSay(`news:${performance.now()}`, r.news);
  }, [snap?.sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  // Thu island lại (bỏ ghim, chuột rời) thì bóng nhỏ quay về.
  useEffect(() => { if (!away || wantExpanded || grace || noticeOpen) return; const t = setTimeout(() => setAway(false), 400); return () => clearTimeout(t); }, [away, wantExpanded, grace, noticeOpen]);
  // Thu lại thì về trang chủ lần sau. KHÔNG khi đang giữ hoạt động (holdOpen): gỡ cây trợ lý lúc đó là làm Live/bản nháp biến mất dù island vẫn đang mở.
  // Chờ hết ân hạn TAB_GRACE_MS (15 s) mới về trang chủ và quên vị trí cuộn: bung lại sớm thì vẫn ở đúng tab, đúng chỗ đang đọc.
  useEffect(() => { if (!pinned && !hoverOpen && !holdOpen && !keepRef.current && !ocOpen && !mini) { const t = setTimeout(() => { if (!keepRef.current) { setView("home"); tabMemory.clear(); } }, TAB_GRACE_MS); return () => clearTimeout(t); } }, [pinned, hoverOpen, holdOpen, keepTick, ocOpen, mini]); // keepRef đọc lúc hẹn giờ nổ: Orb vừa bật (thu do bỏ ghim/chuột rời lúc Live) thì giữ cây trợ lý, không về trang chủ làm Live biến mất
  const heldNow = heldNotice(heldRef.current, arb?.mode === "notice" ? arb.primary : undefined, peeking && !expanded);
  heldRef.current = heldNow;
  const stay = inside && !expanded ? stillLive(waitRef.current, [arb?.primary, arb?.secondary, ...(arb?.queue ?? [])]) : undefined;
  const primary = stay ?? heldNow ?? arb?.primary;
  // Bung ra rồi (nhấp) hoặc thông báo chờ người đã xong: thôi xem trước.
  useEffect(() => { if (peeking && (expanded || !heldNow)) setPeeking(false); }, [peeking, expanded, !heldNow]);
  const mode: Mode = expanded ? "expanded" : arb?.mode === "notice" || heldNow ? "notice" : "pill";
  noticeUp.current = mode === "notice";
  waitRef.current = inside && mode === "notice" && primary?.persistent && primary.moduleId === "agents" ? primary : null;
  // Nội dung thật sự dựng: đang ở đĩa/orb thì rỗng, trừ khi phải giữ trợ lý (ẩn).
  // Bóng trò chuyện vừa mở: chờ Orb hiện rồi mới dựng cây trợ lý (ẩn) dưới đĩa, để đĩa đang co không lộ một mảng giao diện trợ lý. Cây đã dựng thì giữ nguyên.
  const treeUp = useRef(false);
  const treeWas = treeUp.current;
  const cmode: Mode | "orb" = orb.view.disc ? (keepAlive && (!ocOpen || orb.view.orbShown || treeUp.current) ? "expanded" : "orb") : mode;
  treeUp.current = cmode === "expanded";
  // Đổi tab lúc khung bung đang hiện: trang cũ mờ đi ~80 ms rồi mới đổi (`page` đi sau `view`); cỡ khung và nội dung theo `page` để đổi cùng một lúc.
  // Vừa bung, đang thu, hoặc giảm chuyển động: `page` = `view` ngay.
  const { page } = useTabSwap(view, cmode === "expanded" && treeWas && !reduce);
  // Vùng nhận chuột (và VẼ) của cửa sổ island: theo khung island, xem useIslandShape.
  // Viên thuốc "bấm xuyên qua" cũng bỏ vùng hình dạng: chỉ xuyên chuột được khi không có setShape.
  const capture = !(passThrough && mode === "pill");
  useIslandShape(boxRef, () => orbUi.current.active || orbUi.current.hidden || !capture, [mode, cmode, orb.active, smart.mode, smartHidden, capture, winW, winH, !!snap]);
  // Nội dung island thu gọn (core/pill-compose.ts): viên chính, phụ, phần kèm. Nhạc lấy từ dữ liệu trình phát nên DND hay hồ sơ Tập trung không làm mất.
  const song = snap?.data.media as MediaState | undefined;
  const profDisplay = snap?.profile?.policy.display;
  // Vừa tạm dừng bằng nút trong lúc chuột còn trên island: giữ nhạc đúng chỗ tới khi chuột rời.
  const songOn = song?.status === "Playing";
  const [songHeld, setSongHeld] = useState(false);
  useEffect(() => { if (!inside) setSongHeld(false); else if (songOn) setSongHeld(true); }, [inside, songOn]);
  const inboxOn = snap?.settings.modules.inbox === true;
  const recording = useIslandRecording();
  const ibx = inboxOn ? (snap.data.inbox as InboxSnapData | undefined) : undefined;
  const comp = arb ? composePill({
    arb, media: song, mediaAllowed: snap?.settings.modules.media !== false && profDisplay !== "hidden" && profDisplay !== "edge-reveal",
    holdMedia: songHeld && inside, hidePrivate: snap?.profile?.policy.hidePrivate, marks: agentMarks(board, roster), unread: ibx?.counts?.unread ?? 0, dnd: snap?.settings.dnd,
  }) : null;
  // M7 (11.1): tách đôi khi có phần phụ, đủ chỗ và người dùng bật ui.bubbles (mặc định TẮT). Chỉ thay viên thuốc; panel/thông báo giữ nguyên.
  // Hồ sơ xem phim (edge-reveal) còn dải MovieEdge cạnh viên thuốc nên không tách.
  const bubbleId = (a?: Activity) => (a ? `${a.moduleId}:${a.key}` : "");
  const prevView = useRef<IslandView>("pill");
  const [swapped, setSwapped] = useState<string | null>(null);
  const pair = comp ? pillPair(comp) : null;
  const pairKey = `${bubbleId(pair?.primary)}|${bubbleId(pair?.secondary)}`;
  const bubbleChoice = mode === "pill" && !orb.view.disc && uiState.ui.bubbles && arb && pair && profDisplay !== "edge-reveal"
    ? chooseView({ arb: { ...arb, ...pair }, widthAvailable: Math.max(0, winW - 24), bubbles: true, prev: prevView.current })
    : null;
  const bubblesOn = bubbleChoice?.view === "bubbles";
  prevView.current = bubblesOn ? "bubbles" : "pill";
  const shownPill = comp && bubblesOn && swapped === pairKey ? swapPill(comp) : comp;
  // M7 (11.4): cử chỉ touchpad/cảm ứng (chỉ khi con trỏ đang trên island) + chế độ tập trung bàn phím (phím tắt toàn cục).
  const swipeTab = (dir: 1 | -1) => {
    const ids = Array.from(boxRef.current?.querySelectorAll<HTMLElement>("button.dock-btn[data-dock-id]") ?? []).map((b) => b.dataset.dockId ?? "").filter((id) => id && id !== "settings" && id !== "pin");
    const to = nextTab(ids, view, dir);
    if (to) setView(to as View);
  };
  const g = useIslandGestures({
    enabled: !!snap, gestures: uiState.ui.gestures, expanded,
    onSwipeTab: swipeTab, onExpand: () => pin("click-open"), onCollapse: () => { requestCollapse("gesture"); },
  });
  const focusPinned = useRef(false);
  const focus = useFocusMode((on) => {
    if (on) {
      if (cuBusyRef.current) return; // đang điều khiển máy: không bung island, không để lại ghim treo
      if (miniRef.current) restoreTab();
      if (orbUi.current.active) leaveOrb(); // đang ở bóng/Orb: ghim suông thì không có gì hiện ra
      focusPinned.current = !pinnedRef.current; pin("pin-hard");
    }
    else if (focusPinned.current) { focusPinned.current = false; requestCollapse("idle-collapse"); }
  });
  // Chỉ nhận phần tử thật: nội dung cũ đang mờ đi (ViewSwitch) gỡ ref sau khi nội dung mới đã gắn, không được xóa nhầm.
  const setContent = useCallback((el: HTMLDivElement | null) => { if (el) (contentRef as { current: HTMLDivElement | null }).current = el; }, []);
  const setBox = useCallback((el: HTMLDivElement | null) => { (boxRef as { current: HTMLDivElement | null }).current = el; g.ref(el); }, [g.ref]);
  // Hồ sơ yên lặng (phim, trình chiếu, game, ngủ, vắng mặt): không có gì để báo thì viên thuốc gần như tàng hình, rê chuột vào vẫn hiện lại.
  const ghost = mode === "pill" && !arb?.primary && (profDisplay === "hidden" || profDisplay === "edge-reveal");
  // Bắt chuột lại khi rời trạng thái viên thuốc (thông báo có nút, panel bung) và ngược lại.
  useEffect(() => {
    if (captureRef.current === capture) return;
    captureRef.current = capture;
    overCtlRef.current = false; // lần di chuột kế tiếp xét lại
    void window.island.invoke("island:hit", insideRef.current && capture);
  }, [capture]);
  // Bấm viên thuốc/thông báo: ghim mềm (tự thu khi chuột rời). hoverOpen không đủ: đang có thông báo thì nó bị chặn.
  const openFromClick = () => pin("click-open");
  // Bấm hoạt động trên island thu gọn (viên thuốc / thông báo): mở đúng trang của nó.
  const openActivity = (a?: Activity, ack = true) => {
    if (ack) ackActivity(a); // nhấp = đã đọc (hộp thư + huy hiệu)
    const n = notifOf(a);
    if (n) {
      // Thông báo Windows: mở app đã gửi; không mở được (không có app / không phải Windows) thì mở trang Thông báo.
      const showTab = () => { if (findTab("notifications")) setView("notifications"); openFromClick(); };
      if (n.source === "windows") { api("notif").open(n.id).then((ok) => { if (!ok) showTab(); }, showTab); return; }
      showTab();
      return;
    }
    // Mở đúng trang của hoạt động (agent: đúng phiên đã báo); không có trang riêng thì mở trang chủ.
    const to = noticeTarget(a, { hasTab: (id) => !!findTab(id), pendingPerms: snap?.permissions });
    if (to) { setView(to.view as View); setOpenSession((o) => ({ id: to.sessionId ?? null, n: o.n + 1 })); }
    else if (a) setView("home"); // trong ân hạn giữ tab (TAB_GRACE_MS) `view` còn là tab cũ: hoạt động không có trang riêng vẫn phải mở trang chủ
    openFromClick();
  };
  // AG-01: thẻ agent mở đúng phiên NÓ đang hiện (chủ của yêu cầu đầu hàng), không phải hoạt động đang đứng đầu trọng tài.
  // Thẻ đã tự gửi "đã xem" cho phiên đó; không đánh dấu phiên nào khác.
  const openSessionCard = (a: Activity, sid: string) =>
    openActivity((a.data as { sessionId?: string } | undefined)?.sessionId === sid ? a : { ...a, key: `wait:${sid}`, data: { sessionId: sid } }, false);
  const openAgents = () => { setView("agents"); setOpenSession((o) => ({ id: null, n: o.n + 1 })); openFromClick(); };
  // Bấm chip / icon hộp thư trên viên thuốc: mở thẳng hộp thư (không đánh dấu đã đọc hoạt động đang hiện).
  const openInbox = () => { if (findTab("inbox")) setView("inbox"); openFromClick(); };
  // Tab Trợ lý: nới khung (cửa sổ lớn trước, thu nhỏ sau khi hoạt ảnh co lại xong để không bị cắt).
  const [aiWide, setAiWide] = useState(isWide);
  useEffect(() => onWide(setAiWide), []);
  const tall = mode === "expanded" && (page !== "assistant" || aiWide);
  const tallMax = tallMaxOf({ winH, availH: window.screen?.availHeight || 0, floor: MAX_H, hardMax: SIZE.wideMaxH, screenShare: SIZE.wideScreenShare });
  useEffect(() => {
    void window.island.invoke("island:expanded", mode === "expanded");
    // Thu lại (kể cả do rời chuột): trả bàn phím cho ứng dụng khác, ô nhập đã biến mất.
    if (mode !== "expanded" && !miniRef.current) void window.island.invoke("island:keyboard", false);
  }, [mode]);

  // Thông báo xin quyền: cao theo nội dung (diff/kế hoạch/câu hỏi), không cắt mất nút Cho phép/Từ chối.
  useLayoutEffect(() => {
    if (mode !== "notice") return;
    const n = contentRef.current?.querySelector<HTMLElement>(".notice");
    if (!n) return;
    const measure = () => { const kids = Array.from(n.children) as HTMLElement[]; setNoticeH(noticeHeightOf(kids.map((k) => k.offsetHeight))); setNoticeTerm(!!n.querySelector(".pq-term, .nd")); };
    const ro = new ResizeObserver(measure);
    const watch = () => { ro.disconnect(); for (const k of Array.from(n.children)) ro.observe(k); measure(); };
    const mo = new MutationObserver(watch);
    mo.observe(n, { childList: true });
    watch();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [mode, cmode, snap?.permissions.length, snap?.permissions[0]?.id, primary?.key, primary?.createdAt, peeking]);

  // Viên thuốc co giãn theo nội dung (như Dynamic Island): đo bề rộng tự nhiên của từng phần, không để khoảng trống thừa.
  useLayoutEffect(() => {
    if (mode !== "pill") return;
    const p = contentRef.current?.querySelector<HTMLElement>("button.pill");
    if (!p) return;
    const measure = () => { const w = measurePillNatural(p); if (w > 0) setPillNat(w); };
    const ro = new ResizeObserver(measure);
    const watch = () => { ro.disconnect(); for (const k of Array.from(p.children)) ro.observe(k); measure(); };
    // subtree + characterData: chữ đổi (tên bài mới, đồng hồ đếm) không làm đổi kích thước hộp đang bị bóp, ResizeObserver không thấy.
    // Cả anh em của viên thuốc (huy hiệu hồ sơ, chip tải, MovieEdge) tới sau: theo dõi từ .content.
    const mo = new MutationObserver(watch);
    mo.observe(p.parentElement ?? p, { childList: true, subtree: true, characterData: true });
    watch();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [mode, cmode, bubblesOn, !!snap]);

  // Tách đôi: bong bóng chính cũng co giãn theo tên bài / tên phiên (72–224 px) thay vì luôn 128 px làm cụt chữ.
  const [bubbleNat, setBubbleNat] = useState(0);
  const [bubbleSec, setBubbleSec] = useState<number>(BUBBLE.secondary);
  const [bubbleFixed, setBubbleFixed] = useState(0);
  useLayoutEffect(() => {
    if (!bubblesOn) return;
    const row = contentRef.current?.querySelector<HTMLElement>(".iv-bubbles");
    if (!row) return;
    const measure = () => { const b = row.querySelector<HTMLElement>(".iv-bubble.is-primary"); const w = b ? measureBubbleNatural(b) : 0; if (w > 0) { setBubbleNat(w); setBubbleFixed(measureBubbleNatural(b!, false)); } const b2 = row.querySelector<HTMLElement>(".iv-bubble.is-secondary"); if (b2) setBubbleSec(b2.offsetWidth); };
    const mo = new MutationObserver(measure);
    mo.observe(row, { childList: true, subtree: true, characterData: true });
    measure();
    return () => mo.disconnect();
  }, [bubblesOn, pairKey, swapped, uiState.ui.textScale]);

  const hasCountdown = !!(comp?.headline?.summary.countdownTo || comp?.satellite?.activity?.summary.countdownTo);
  // Chỉ viên thuốc có đếm ngược và thông báo cần giây ở cấp App; island bung để từng tab tự đếm (Tick) nên App không render lại mỗi giây.
  const now = useNow(mode === "notice" || (mode === "pill" && hasCountdown && !orb.active));
  const layout = snap?.layout ?? { marginTop: 8, floating: true, notchWidth: 0 };

  const sessionOf = (id?: string) => snap?.sessions.find((s) => s.id === id);
  const agentSession = primary?.moduleId === "agents" ? sessionOf((primary.data as { sessionId?: string } | undefined)?.sessionId) : undefined;
  // M6: hàng đợi thấy MỌI yêu cầu (mọi phiên), không chỉ của phiên đang nổi: yêu cầu cũ không bị chôn dưới yêu cầu mới.
  // Chỉ thông báo "đang chờ bạn" mang thẻ quyền: tin "đã xong" đang giữ dưới con trỏ không bị đổi thành thẻ duyệt lúc sắp nhấp.
  const perms = agentSession && primary?.persistent ? (snap?.permissions ?? []) : [];
  const peek = peekOf(primary);

  // Kích thước theo ba trạng thái.
  const ts = readTextScale();
  const pillW = pillWidth(pillNat, { hasPrimary: !!comp?.headline, hasSecondary: !!comp?.satellite, notchWidth: layout.notchWidth, scale: pillHeightFor(ts, SIZE.pillH) / SIZE.pillH });
  const bubbleSize = bubblesOn ? viewSize("bubbles", { widthAvailable: Math.max(0, winW - 24), bubbleH: pillHeightFor(ts, SIZE.pillH), secondaryW: bubbleSec, fixedW: bubbleFixed, ...(bubbleNat ? { naturalW: bubbleNat } : {}) }) : null;
  const pillH = pillHeightFor(ts, SIZE.pillH), noticeH2 = noticeHeightFor(ts, SIZE.noticeH), permMaxH = permMaxHeightFor(ts, winH, SIZE.permMaxH);
  const size = orb.view.disc ? { w: ORB_BODY, h: ORB_BODY, r: ORB_BODY / 2 } : bubbleSize ? { w: bubbleSize.w, h: bubbleSize.h, r: bubbleSize.r } : mode === "pill" ? { w: pillW, h: pillH, r: SIZE.pillH / 2 }
    : mode === "notice" ? (perms.length ? { w: SIZE.panelW, h: even(Math.min(permMaxH, Math.max(128, noticeH))), r: 28 } : noticeTerm ? { w: SIZE.panelW, h: even(Math.min(permMaxH, Math.max(noticeH2, noticeH))), r: 28 } : { w: SIZE.noticeW, h: noticeH2, r: noticeH2 / 2 })
    : tall ? { w: page === "assistant" ? wideWidth(SIZE.wideW, winW) : SIZE.panelW, h: even(Math.min(tallMax, Math.max(150, contentH))), r: 32 }
    : { w: SIZE.panelW, h: even(Math.min(MAX_H, Math.max(150, contentH))), r: 32 };

  // Khung bung đổi cỡ đích: con trỏ đang trên island thì neo lại chỗ nó đứng (trước useHitRetest, để lần xét lại thấy điểm neo).
  useLayoutEffect(() => {
    const r = cmode === "expanded" && !orb.view.disc ? boxRef.current?.parentElement?.getBoundingClientRect() : undefined;
    const m = lastMouse.current;
    if (!r) { linger.clear(); return; }
    linger.resize(r, insideRef.current && m ? { x: m.sx - window.screenX, y: m.sy - window.screenY } : null);
  }, [cmode, size.w, size.h]);
  useHitRetest(cmode, size.w, size.h, oc.on); // đổi chế độ/cỡ dưới con trỏ đứng yên: xét lại vùng hit
  useVenomBody({ box: boxRef, orb: orbHitRef, bubble: bubbleHitRef, stage: stageRef }, { on: uiState.ui.venom, mode, bubbles: bubblesOn, radius: size.r, orbPhase: orb.phase, orbReason: cuHold ? "cu" : ocOpen ? "chat" : liveOrb ? "live" : smart.mode === "orb" ? (smart.reason === "capture" ? "fullscreen" : smart.reason) : "none", sphereD: VENOM_SPHERE_D, reduced: reduce, saving: saving || savingHard, ghost, hidden: smartHidden, cuBusy, ready: !!snap, mini: mini && orb.view.windowed && orb.view.orbShown });

  // Cỡ bung cuối cùng: khi giữ cây trợ lý dưới đĩa orb, nội dung vẫn dàn ở cỡ này (không bị dàn lại trong ô 60 px).
  const lastBig = useRef(size);
  if (!orb.view.disc) lastBig.current = size;
  // Đổi cỡ: IslandFrame dàn bố cục ngay ở cỡ đích rồi FLIP bằng transform (A1-01), không animate width/height/border-radius.
  const frameView: IslandView = bubblesOn ? "bubbles" : mode === "pill" ? "pill" : mode === "notice" ? "medium" : "expanded";
  // Đổi tab trong khung bung: CSS cho vùng cuộn mờ hiện lại (data-tabfx đổi a ↔ b thì hoạt ảnh chạy lại, kể cả tab Trợ lý đang được giữ cây).
  // Lần bung đầu chưa có thuộc tính này: ViewSwitch đã mờ cả khung, thêm một lớp mờ nữa ở vùng cuộn là thừa.
  const tabFx = useRef<{ view: string | null; n: number }>({ view: null, n: 0 });
  if (cmode !== "expanded") tabFx.current = { view: null, n: 0 };
  else if (tabFx.current.view === null) tabFx.current.view = page;
  else if (tabFx.current.view !== page) tabFx.current = { view: page, n: tabFx.current.n + 1 };
  const tabFxAttr = tabFx.current.n === 0 ? undefined : tabFx.current.n % 2 ? "a" : "b";

  // Orb: pha/mức mic THẬT của trợ lý (đọc từ giao diện trợ lý đang dựng) ưu tiên hơn số liệu main; mức khẩn lấy mức cao hơn.
  const orbAssistant = act.assistant !== "idle" ? act.assistant : smart.assistant;
  const orbLevel = act.assistant !== "idle" ? act.level : smart.level;
  const orbAttention = Math.max(smart.attention, attentionOf({ permissionsPending: snap?.permissions.length ?? 0, arbMode: arb?.mode, primaryPriority: arb?.primary?.priority }), oc.status === "error" ? 3 : 0) as 0 | 1 | 2 | 3 | 4;
  // Báo main những điều chỉ renderer biết (lõi Island thông minh dùng cho quy tắc "bỏ ghim lúc nói chuyện → orb").
  // Đang mở vì bộ giữ hoạt động = coi như ghim (để quy tắc "bỏ ghim lúc nói chuyện → orb" không thu island giữa lúc đang nói).
  const heldOpen = holdOpen && expanded;

  useEffect(() => {
    const t = setTimeout(() => orbReport({ pinned: pinned || heldOpen, expanded: mode === "expanded", assistantLive: live, assistant: act.assistant, orbShown: orb.view.orbShown }), 120);
    return () => clearTimeout(t);
  }, [pinned, heldOpen, mode, live, act.assistant, orb.view.orbShown]);

  if (!snap || !arb || !shownPill) return null;
  return (
    <LangContext.Provider value={snap.settings.language}>
     <MotionConfig reducedMotion={motionPref === "reduced" ? "always" : motionPref === "full" ? "never" : "user"}>
      <div ref={stageRef} data-align={layout.contentAlign ?? "center"} className={`stage ${smartHidden ? "sorb-hidden" : ""} ${tall ? "tall" : ""} ${motionPref === "reduced" ? "rm" : ""} ${snap.settings.privacy ? "private" : ""} ${snap.settings.glass ? "glass" : ""} ${artCol ? "art-tint" : ""} ${saving ? "eco" : ""} ${savingHard ? "eco-hard" : ""}`} style={{ paddingTop: layout.marginTop, ["--tall-h" as string]: `${tallMax}px`, ...themeVars(snap.settings.theme), ...glassVars(snap.settings), ...(artCol ? { ["--ambient" as string]: artCol.glow, ["--art" as string]: artCol.accent, ["--art-deep" as string]: artCol.deep } : {}) }}>
        <IslandFrame
          view={frameView}
          size={size}
          contentKey={bubblesOn ? "bubbles" : cmode /* viên thuốc ↔ hai bong bóng cũng cross-fade như mọi lần đổi cảnh */}
          contentSize={orb.view.disc && keepAlive ? lastBig.current : undefined}
          reduced={reduce}
          flatTop={!layout.floating}
          clipRef={setBox}
          clipClassName={`island ${orb.view.disc ? "sorb-disc" : mode}${bubblesOn ? " bubbles" : ""}${ghost ? " prf-ghost" : ""}`}
          className={`sorb-dy${orb.view.frameGone ? " sorb-gone" : ""}${ghost ? " iv-ghost" : ""}`}
          style={orb.view.disc ? { transform: `translateY(${ORB_WINDOW / 2 - layout.marginTop - ORB_BODY / 2}px)` } : undefined}
          onContextMenu={(e) => { e.preventDefault(); void window.island.invoke("menu:context"); }}
        >
          {recording && !bubblesOn && <IslandRecDot />}
            <div ref={setContent} className="content" data-tabfx={tabFxAttr}>
              {bubblesOn && <PillBubbles comp={shownPill} media={song} roster={roster} board={board} now={now} savingHard={savingHard}
                mail={inboxOn ? <InboxBadge className="inb-pill iv-bubble-mail" counts={ibx?.counts} topPriority={ibx?.topPriority} /> : null}
                profile={snap.profile && (snap.profile.primary.id !== "normal" || snap.profile.overlays.length > 0) ? <ProfileBadge className="prf-bubble" /> : null}
                rec={recording ? <IslandRecDot inBubble /> : null}
                onOpen={(a) => openActivity(a)} onSwap={() => setSwapped(swapped === pairKey ? null : pairKey)} onOpenInbox={openInbox} onOpenAgents={openAgents} />}
              {cmode === "pill" && !bubblesOn && <Pill arb={arb} compose={shownPill} sessions={snap.sessions} dnd={snap.settings.dnd} now={now} onOpen={() => openActivity(shownPill.headline ?? primary)} media={song} saving={saving} savingHard={savingHard} roster={roster} board={board} trailing={inboxOn ? <InboxBadge className="inb-pill" counts={ibx?.counts} topPriority={ibx?.topPriority} /> : null} unread={ibx?.counts?.unread ?? 0} unreadIconKey={ibx?.latestIconKey} onOpenInbox={openInbox} onOpenAgents={openAgents} />}
              {cmode === "pill" && !bubblesOn && snap.profile && shownPill.showProfile && <ProfileBadge className="prf-pill" />}
              {cmode === "pill" && !bubblesOn && snap.profile?.policy.display === "edge-reveal" && (snap.data.media || snap.profile.hiddenCount > 0) && <MovieEdge media={snap.data.media as never} hiddenCount={snap.profile.hiddenCount} onOpenInbox={openFromClick} />}
              {cmode === "notice" && primary && (isMergedNotice(primary)
                ? <MergedNotice a={primary} onOpen={() => openActivity(primary)} />
                : agentSession
                // Khóa: có yêu cầu quyền thì KHÔNG theo phiên đang đứng đầu (đổi thứ tự sẽ dựng lại hàng đợi, người đang đọc #3 bị về #1).
                ? <AgentNotice key={perms.length ? "perm" : agentSession.id} session={agentSession} now={now} perms={perms} onOpen={(sid) => openSessionCard(primary, sid)} onOpenList={openAgents} detail={peeking} sessions={snap?.sessions} defaults={snap ? permDefaults(snap) : undefined} />
                : peek
                  ? <div className="notice" onClick={openFromClick}><div className="notice-row"><PeekView data={peek} /></div></div>
                  : reminderOf(primary)
                    ? <ReminderNotice a={primary} now={now} detail={peeking} onOpen={() => openActivity(primary)} />
                    : <GenericNotice key={primary.createdAt} a={primary} now={now} detail={peeking} onOpen={() => openActivity(primary)} />)}
              {cmode === "expanded" && (
                <Expanded snap={snap} pinned={hardPinned} view={page} target={view} setView={setView} focusSignal={focusSignal} autoListen={autoListen} onHeight={setContentH} onPin={togglePin} toast={toast} setToast={setToast} openSession={openSession} onSessionOpened={consumeSession} keyHints={focus.active} />
              )}
            </div>
        </IslandFrame>
        {!mini && orb.view.orbMounted && (
          <OrbHost
            shown={orb.view.orbShown} place={orb.view.windowed ? "windowed" : "inline"} inlineTop={0} hitRef={orbHitRef}
            assistant={orbAssistant} level={orbLevel} attention={orbAttention} reducedMotion={reduce}
            onExpand={expandFromOrb} onAnchor={orb.setAnchor} onContextMenu={() => void window.island.invoke("menu:context")}
            chat={orb.chat} side={orb.spot.side} hint={oc.tip}
          />
        )}
        {/* Đang điều khiển máy: thẻ của việc đang chạy đứng trước (nó đang chặn việc), và chỉ thẻ ấy được bung island ra xem. */}
        {mini && orb.view.windowed && orb.view.orbShown && (
          <MiniBubble oc={oc} spot={orb.spot} perms={cu.phase === "idle" ? snap.permissions : [...snap.permissions].sort((a, b) => Number(reviewable(b)) - Number(reviewable(a)))} ask={cu.ask} hitRef={bubbleHitRef}
            proposals={act.proposals} recording={recording} onAnchor={orb.setAnchor}
            note={toast ? { text: toast } : mode === "notice" && primary ? { text: primary.summary.sub ? `${primary.summary.text}\n${primary.summary.sub}` : primary.summary.text, onOpen: () => { expandFromOrb("click"); openActivity(primary); } } : null}
            onExpand={() => { if (!cuBusy) restoreTab(); expandFromOrb("click"); }}
            // Có thẻ quyền: mở thẳng tab Agent (nơi có thẻ duyệt); không có thì là đề xuất của trợ lý, ở lại Trợ lý.
            onReview={() => { if (cuBusy) { const p = snap.permissions.find(reviewable); if (!p) return; setReviewId(p.id); } if (snap.permissions.length) setView("agents"); expandFromOrb("review"); }}
            onProposal={(d) => { if (decideProposals(stageRef.current, d) === 0) expandFromOrb(); }}
            onDecide={(id, decision) => void window.island.invoke("perm:decide", id, decision)} />
        )}
        {!mini && oc.on && orb.view.windowed && orb.view.orbMounted && (
          <OrbBubble oc={oc} spot={orb.spot} perms={cu.phase === "idle" ? snap.permissions : [...snap.permissions].sort((a, b) => Number(reviewable(b)) - Number(reviewable(a)))} ask={cu.ask} hitRef={bubbleHitRef}
            onOpen={() => { if (cuBusy) { const p = snap.permissions.find(reviewable); if (!p) return; setReviewId(p.id); } expandFromOrb("review"); }}
            proposals={act.proposals} voice={act.live} onProposal={(d) => { if (decideProposals(stageRef.current, d) === 0) expandFromOrb(); }}
            onDecide={(id, decision) => void window.island.invoke("perm:decide", id, decision)} />
        )}
      </div>
     </MotionConfig>
    </LangContext.Provider>
  );
}
