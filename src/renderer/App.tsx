import { MotionConfig, useReducedMotion } from "motion/react";
import { shouldReduceMotion } from "../core/prefs";
import { isWide, onWide, requestLive, setPinner } from "./liveBus";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { chime } from "./sound";
import { useNow, useSnapshot } from "./useSnapshot";
import { useUiSettings } from "./design";
import { useRoster } from "./agents/roster";
import { BubblePair, IslandFrame } from "./island/index";
import { chooseView, viewSize } from "../core/island-view";
import type { IslandView } from "../core/m7-types";
import { IslandRecDot } from "./notes";
import { KeyHints, useFocusMode, useIslandGestures } from "./input";
import { Expanded, type View } from "./Expanded";
import { findTab } from "./tabs-registry";
import { AgentNotice, GenericNotice } from "./Notice";
import { permDefaults } from "./permq/defaults";
import { Pill } from "./Pill";
import { InboxBadge } from "./InboxTab";
import { ProfileBadge } from "./profiles/ProfileBadge";
import { MovieEdge, ProgressChips, useGamepadNav, useHandheld } from "./ent";
import type { InboxSnapData } from "./tabs/inbox";
import { LangContext } from "./i18n";
import { themeVars } from "./themes";
import { useArtColor } from "./art";
import type { MediaState } from "./MediaTab";
import type { Activity } from "../core/activity";
import type { PeekData } from "../core/peek-rules";
import { PeekView } from "./PeekView";
import { ReminderNotice, reminderOf } from "./calendar/ReminderNotice";
import { api } from "./ipc-ns";
import { currentHoverDelay, onHoldChange } from "./live-motion";
import { powerOf } from "../core/power";
import { insideIsland } from "../core/hit-zone";
import { even, noticeHeightOf, pillWidth, tallMaxOf, wideWidth } from "../core/island-size";
import { decideToggle, reducePin, type PinEvent, type PinKind } from "../core/pin-policy";

type Mode = "pill" | "notice" | "expanded";
const MAX_H = 468;
/**
 * Hệ kích thước của island (px): một chỗ duy nhất, mọi trạng thái lấy từ đây.
 * - Bề rộng chỉ có ba nấc cho khung có nội dung: thông báo gọn 380, khung chuẩn 460 (thông báo xin quyền dùng chung nấc này
 *   nên bấm mở ra không đổi bề rộng), khung lớn 600.
 * - Mọi bề rộng là số chẵn: island đứng giữa cửa sổ, bề rộng lẻ làm mép lệch nửa điểm ảnh và chữ bị nhòe.
 * - Khung lớn không cao quá ~72% màn hình (tối đa 680): trên laptop 768 px không che gần hết màn hình như trước.
 */
const SIZE = { pillH: 36, noticeW: 380, noticeH: 46, panelW: 460, permMaxH: 340, wideW: 600, wideMaxH: 680, wideScreenShare: 0.72 } as const;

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
  // M7: data-scheme (island luôn tối), data-motion và --ai-text-scale lên <html> theo settings.features.ui.
  const uiState = useUiSettings({ surface: "island", snapshot: snap });
  const roster = useRoster(snap ?? undefined);
  const motionPref = snap?.settings.motion ?? "system";
  const reduce = shouldReduceMotion(motionPref, !!useReducedMotion());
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
  const setPinned = useCallback((v: boolean | ((p: boolean) => boolean)) => {
    setPinKind((k) => { const want = typeof v === "function" ? v(k !== "none") : v; return want ? (k === "none" ? "hard" : k) : "none"; });
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const [view, setView] = useState<View>("home");
  const [autoListen, setAutoListen] = useState(0);
  const [focusSignal, setFocusSignal] = useState(0);
  const [contentH, setContentH] = useState(120);
  const [noticeH, setNoticeH] = useState(128);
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
  const insideRef = useRef(false);
  // Viên thuốc xuyên chuột (passThrough): con trỏ trên viên thuốc vẫn bấm được cửa sổ bên dưới.
  const captureRef = useRef(true);

  // Chuột xuyên qua phần trong suốt: chỉ bật bắt chuột khi con trỏ nằm trên island.
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const r = boxRef.current?.getBoundingClientRect();
      const hit = !!r && insideIsland(r, e.clientX, e.clientY, insideRef.current);
      if (hit !== insideRef.current) { insideRef.current = hit; setInside(hit); void window.island.invoke("island:hit", hit && captureRef.current); }
    };
    // Chuột rời cửa sổ thật nhanh (không có mousemove "bên ngoài"): coi như đã ra khỏi island.
    const leave = (e: MouseEvent) => { if (e.relatedTarget === null && insideRef.current) { insideRef.current = false; setInside(false); void window.island.invoke("island:hit", false); } };
    window.addEventListener("mousemove", move);
    document.addEventListener("mouseout", leave);
    return () => { window.removeEventListener("mousemove", move); document.removeEventListener("mouseout", leave); };
  }, []);

  // Di chuột vào 120 ms thì bung (xuyên chuột: phải dừng 400 ms, để lướt qua tới tab trình duyệt không bung);
  // rời 600 ms thì thu (trừ khi đang ghim). Tắt "rê để bung": chỉ thu khi rời, mở bằng cú bấm.
  // Viên thuốc có nút nhạc: đợi lâu hơn, và không bung khi chuột đang trên nút / vừa cuộn chỉnh âm lượng (live-motion.ts).
  const [holdTick, setHoldTick] = useState(0);
  useEffect(() => onHoldChange(() => setHoldTick((n) => n + 1)), []);
  useEffect(() => {
    if (inside && !openOnHover) return;
    const d = inside ? currentHoverDelay(passThrough ? 400 : 120) : 600;
    if (!Number.isFinite(d)) return;
    const t = setTimeout(() => setHoverOpen(inside), d);
    return () => clearTimeout(t);
  }, [inside, openOnHover, passThrough, holdTick]);

  useEffect(() => { void window.island.invoke("island:pinned", pinned); void window.island.invoke("island:hit", inside); if (!pinned) void window.island.invoke("island:keyboard", false); }, [pinned]);
  // Báo main chuột đang trên island để nó dò con trỏ rời (không dò khi nhàn rỗi).
  useEffect(() => { void window.island.invoke("island:inside", inside); }, [inside]);
  // Ghim mềm (bấm mở): chuột rời island 600 ms, bấm ra ngoài hoặc cửa sổ mất focus thì thu lại (A1-04).
  useEffect(() => {
    if (pinKind !== "soft" || inside) return;
    const t = setTimeout(() => pin("pointer-leave"), 600);
    return () => clearTimeout(t);
  }, [pinKind, inside, pin]);
  useEffect(() => {
    if (pinKind !== "soft") return;
    const down = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) pin("outside-click"); };
    const blur = () => pin("blur");
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("blur", blur);
    return () => { document.removeEventListener("pointerdown", down, true); window.removeEventListener("blur", blur); };
  }, [pinKind, pin]);
  // Phím tắt / tray / Ctrl hai lần "bung/thu": đang mở (ghim hay chỉ rê chuột) thì thu hẳn, chưa mở thì mở. Trước đây ghim mềm/rê chuột bị
  // đổi thành ghim cứng nên nhấn lần hai không thu được (core/pin-policy: decideToggle).
  const shown = useRef({ expanded: false, view: "home" as string });
  useEffect(() => window.island.onToggle(() => {
    if (decideToggle(shown.current) === "collapse") { setPinned(false); setHoverOpen(false); } else pin("pin-hard");
  }), []);
  useEffect(() => { setPinner(() => setPinned(true)); return () => setPinner(null); }, []);
  // Chuột rời hẳn cửa sổ island: Windows không gửi mousemove/mouseout cho cửa sổ không nhận focus, nên tiến trình chính báo.
  useEffect(() => window.island.onPointerOut(() => { if (insideRef.current) { insideRef.current = false; setInside(false); void window.island.invoke("island:hit", false); } }), []);
  useEffect(() => window.island.onCollapse(() => { setPinned(false); setHoverOpen(false); }), []);
  // Esc thu island đang ghim (nếu thành phần bên trong chưa dùng Esc cho việc khác).
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && shown.current.expanded && pinnedRef.current) { setPinned(false); setHoverOpen(false); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const openTab = (id: string) => {
    if (id === "voice") { setView("assistant"); setAutoListen((n) => n + 1); }
    else if (id === "live") { setView("assistant"); requestLive(); }
    else setView(id as View);
    setPinned(true); setFocusSignal((n) => n + 1);
  };
  useEffect(() => window.island.onOpenTab(openTab), []);
  // Phím tắt trợ lý / nói: nhấn lần 1 mở tab, lần 2 (đang mở đúng tab đó) thu island lại.
  useEffect(() => window.island.onToggleTab((id) => {
    if (decideToggle(shown.current, "assistant") === "collapse") { setPinned(false); setHoverOpen(false); return; }
    if (id === "assistant") void window.island.invoke("island:keyboard", true);
    openTab(id);
  }), []);
  // Thu lại thì về trang chủ lần sau.
  useEffect(() => { if (!pinned && !hoverOpen) { const t = setTimeout(() => setView("home"), 800); return () => clearTimeout(t); } }, [pinned, hoverOpen]);
  useEffect(() => window.island.onToast((m) => setToast(m)), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => window.island.onNews((n) => { if (n.sound) chime(n.kind); }), []);

  const arb = snap?.arb;
  const st = snap?.settings;
  const media = st?.artTint && st.modules.media !== false ? (snap?.data.media as MediaState | undefined) : undefined;
  const artCol = useArtColor(media?.status === "Playing" ? media.art : undefined);
  const permsPending = (snap?.permissions.length ?? 0) > 0;
  // Tiết kiệm pin (module "power"): dừng mọi hoạt ảnh lặp.
  const saving = !!powerOf(snap?.data.power)?.saving;
  // Có yêu cầu quyền đang chờ: rê chuột không bung danh sách (nút sẽ biến mất dưới con trỏ).
  // Yêu cầu quyền tới chỉ chặn việc *mở* bằng rê chuột, không thu panel đang mở (giữ bản nháp đang gõ).
  const wasExpanded = useRef(false);
  const expanded = pinned || (hoverOpen && (wasExpanded.current || !(permsPending && arb?.mode === "notice")));
  wasExpanded.current = expanded;
  shown.current = { expanded, view };
  const mode: Mode = expanded ? "expanded" : arb?.mode === "notice" ? "notice" : "pill";
  // M7 (11.1): hai bong bóng khi có đúng hai hoạt động, đủ chỗ và người dùng bật ui.bubbles (mặc định TẮT). Chỉ thay viên thuốc; panel/thông báo giữ nguyên.
  const bubbleId = (a?: Activity) => (a ? `${a.moduleId}:${a.key}` : "");
  const prevView = useRef<IslandView>("pill");
  const [swapped, setSwapped] = useState<string | null>(null);
  const pairKey = `${bubbleId(arb?.primary)}|${bubbleId(arb?.secondary)}`;
  const bubbleChoice = mode === "pill" && uiState.ui.bubbles && arb
    ? chooseView({ arb, widthAvailable: Math.max(0, winW - 24), bubbles: true, prev: prevView.current, swap: swapped === pairKey })
    : null;
  const bubblesOn = !!(bubbleChoice && bubbleChoice.view === "bubbles" && bubbleChoice.primary && bubbleChoice.secondary);
  prevView.current = bubblesOn ? "bubbles" : "pill";
  // M7 (11.4): cử chỉ touchpad/cảm ứng (chỉ khi con trỏ đang trên island) + chế độ tập trung bàn phím (phím tắt toàn cục).
  const swipeTab = (dir: 1 | -1) => {
    const ids = Array.from(boxRef.current?.querySelectorAll<HTMLElement>("button.dock-btn[data-dock-id]") ?? []).map((b) => b.dataset.dockId ?? "").filter((id) => id && id !== "settings" && id !== "pin");
    const i = ids.indexOf(view);
    if (ids.length) setView(ids[(Math.max(0, i) + dir + ids.length) % ids.length] as View);
  };
  const g = useIslandGestures({
    enabled: !!snap, gestures: uiState.ui.gestures, expanded,
    onSwipeTab: swipeTab, onExpand: () => pin("click-open"), onCollapse: () => { setPinned(false); setHoverOpen(false); },
  });
  const focusPinned = useRef(false);
  const focus = useFocusMode((on) => {
    if (on) { focusPinned.current = !pinnedRef.current; setPinned(true); }
    else if (focusPinned.current) { focusPinned.current = false; setPinned(false); }
  });
  // Chỉ nhận phần tử thật: nội dung cũ đang mờ đi (ViewSwitch) gỡ ref sau khi nội dung mới đã gắn, không được xóa nhầm.
  const setContent = useCallback((el: HTMLDivElement | null) => { if (el) (contentRef as { current: HTMLDivElement | null }).current = el; }, []);
  const setBox = useCallback((el: HTMLDivElement | null) => { (boxRef as { current: HTMLDivElement | null }).current = el; g.ref(el); }, [g.ref]);
  useHandheld();
  useGamepadNav({ onBack: () => setPinned(false) });
  // Hồ sơ yên lặng (phim, trình chiếu, game, ngủ, vắng mặt): không có gì để báo thì viên thuốc gần như tàng hình, rê chuột vào vẫn hiện lại.
  const profDisplay = snap?.profile?.policy.display;
  const ghost = mode === "pill" && !arb?.primary && (profDisplay === "hidden" || profDisplay === "edge-reveal");
  // Bắt chuột lại khi rời trạng thái viên thuốc (thông báo có nút, panel bung) và ngược lại.
  const capture = !(passThrough && mode === "pill");
  useEffect(() => {
    if (captureRef.current === capture) return;
    captureRef.current = capture;
    void window.island.invoke("island:hit", insideRef.current && capture);
  }, [capture]);
  // Bấm viên thuốc/thông báo: rê-để-bung thì ghim như trước; tắt rê-để-bung thì mở tới khi chuột rời đi.
  const openFromClick = () => { if (openOnHover) pin("click-open"); else setHoverOpen(true); };
  // Bấm hoạt động trên island thu gọn (viên thuốc / thông báo): mở đúng trang của nó.
  const openActivity = (a?: Activity) => {
    const n = notifOf(a);
    if (n) {
      // Thông báo Windows: mở app đã gửi; không mở được (không có app / không phải Windows) thì mở trang Thông báo.
      const showTab = () => { if (findTab("notifications")) setView("notifications"); openFromClick(); };
      if (n.source === "windows") { api("notif").open(n.id).then((ok) => { if (!ok) showTab(); }, showTab); return; }
      showTab();
      return;
    }
    if (a?.moduleId === "system") setView("system");
    else if (a?.summary.icon === "calendar" && findTab("calendar")) setView("calendar");
    openFromClick();
  };
  // Tab Trợ lý: nới khung (cửa sổ lớn trước, thu nhỏ sau khi hoạt ảnh co lại xong để không bị cắt).
  const [aiWide, setAiWide] = useState(isWide);
  useEffect(() => onWide(setAiWide), []);
  const tall = mode === "expanded" && ((view === "assistant" && aiWide) || !!findTab(view)?.tall);
  const tallMax = tallMaxOf({ winH, availH: window.screen?.availHeight || 0, floor: MAX_H, hardMax: SIZE.wideMaxH, screenShare: SIZE.wideScreenShare });
  useEffect(() => {
    void window.island.invoke("island:expanded", mode === "expanded");
    // Thu lại (kể cả do rời chuột): trả bàn phím cho ứng dụng khác, ô nhập đã biến mất.
    if (mode !== "expanded") void window.island.invoke("island:keyboard", false);
  }, [mode]);

  // Thông báo xin quyền: cao theo nội dung (diff/kế hoạch/câu hỏi), không cắt mất nút Cho phép/Từ chối.
  useLayoutEffect(() => {
    if (mode !== "notice") return;
    const n = contentRef.current?.querySelector<HTMLElement>(".notice");
    if (!n) return;
    const measure = () => { const kids = Array.from(n.children) as HTMLElement[]; setNoticeH(noticeHeightOf(kids.map((k) => k.offsetHeight))); };
    const ro = new ResizeObserver(measure);
    for (const k of Array.from(n.children)) ro.observe(k);
    measure();
    return () => ro.disconnect();
  }, [mode, snap?.permissions.length]);

  // Viên thuốc co giãn theo nội dung (như Dynamic Island): đo bề rộng tự nhiên của từng phần, không để khoảng trống thừa.
  useLayoutEffect(() => {
    if (mode !== "pill") return;
    const p = contentRef.current?.querySelector<HTMLElement>("button.pill");
    if (!p) return;
    // Bề rộng tự nhiên của một phần: phần có chữ (.pl/.pr) có thể đang bị bóp (flex-shrink) theo bề rộng viên thuốc hiện tại,
    // nên lấy bề rộng chữ thật (scrollWidth) thay vì bề rộng đang hiển thị; nếu không viên thuốc không bao giờ nở lại
    // (vd rê chuột hiện nút nhạc làm tên bài bị cắt còn "Nơi nà…").
    const natural = (k: HTMLElement) => {
      const ks = getComputedStyle(k);
      const margins = (e: HTMLElement) => { const s = getComputedStyle(e); return (parseFloat(s.marginLeft) || 0) + (parseFloat(s.marginRight) || 0); };
      let full = k.getBoundingClientRect().width;
      if (k.classList.contains("pl") || k.classList.contains("pr")) {
        // Cộng từng phần con: chữ lấy bề rộng đầy đủ, icon/vòng xoay không co dưới nội dung của nó nên bề rộng đang có là thật.
        const parts = Array.from(k.children) as HTMLElement[];
        full = parts.reduce((t, c) => t + (c.classList.contains("chip-text") ? c.scrollWidth + 0.5 : c.getBoundingClientRect().width) + margins(c), 0)
          + (parseFloat(ks.columnGap) || 0) * Math.max(0, parts.length - 1);
      }
      const max = parseFloat(ks.maxWidth);
      return Math.min(full, Number.isFinite(max) ? max : Infinity) + (parseFloat(ks.marginLeft) || 0) + (parseFloat(ks.marginRight) || 0);
    };
    const measure = () => {
      const kids = Array.from(p.children) as HTMLElement[];
      if (!kids.length) return;
      const cs = getComputedStyle(p);
      const gap = parseFloat(cs.columnGap) || 0;
      const w = kids.reduce((t, k) => t + (k.classList.contains("pill-gap") ? 22 : natural(k)), 0) + gap * (kids.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      setPillNat(Math.ceil(w));
    };
    const ro = new ResizeObserver(measure);
    const watch = () => { ro.disconnect(); for (const k of Array.from(p.children)) ro.observe(k); measure(); };
    // subtree + characterData: chữ đổi (tên bài mới, đồng hồ đếm) không làm đổi kích thước hộp đang bị bóp, ResizeObserver không thấy.
    const mo = new MutationObserver(watch);
    mo.observe(p, { childList: true, subtree: true, characterData: true });
    watch();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [mode, !!snap]);

  const hasCountdown = !!(arb?.primary?.summary.countdownTo || arb?.secondary?.summary.countdownTo);
  // Chỉ viên thuốc có đếm ngược và thông báo cần giây ở cấp App; island bung để từng tab tự đếm (Tick) nên App không render lại mỗi giây.
  const now = useNow(mode === "notice" || (mode === "pill" && hasCountdown));
  const layout = snap?.layout ?? { marginTop: 8, floating: true, notchWidth: 0 };

  const sessionOf = (id?: string) => snap?.sessions.find((s) => s.id === id);
  const primary = arb?.primary;
  const agentSession = primary?.moduleId === "agents" ? sessionOf((primary.data as { sessionId?: string } | undefined)?.sessionId) : undefined;
  // M6: hàng đợi thấy MỌI yêu cầu (mọi phiên), không chỉ của phiên đang nổi: yêu cầu cũ không bị chôn dưới yêu cầu mới.
  const perms = agentSession ? (snap?.permissions ?? []) : [];
  const peek = peekOf(primary);

  // Kích thước theo ba trạng thái.
  const pillW = pillWidth(pillNat, { hasPrimary: !!arb?.primary, hasSecondary: !!arb?.secondary, notchWidth: layout.notchWidth });
  const bubbleSize = bubblesOn ? viewSize("bubbles", { widthAvailable: Math.max(0, winW - 24) }) : null;
  const size = bubbleSize ? { w: bubbleSize.w, h: bubbleSize.h, r: bubbleSize.r } : mode === "pill" ? { w: pillW, h: SIZE.pillH, r: SIZE.pillH / 2 }
    : mode === "notice" ? (perms.length ? { w: SIZE.panelW, h: even(Math.min(SIZE.permMaxH, Math.max(128, noticeH))), r: 28 } : { w: SIZE.noticeW, h: SIZE.noticeH, r: SIZE.noticeH / 2 })
    : tall ? { w: wideWidth(SIZE.wideW, winW), h: even(Math.min(tallMax, Math.max(150, contentH))), r: 32 }
    : { w: SIZE.panelW, h: even(Math.min(MAX_H, Math.max(150, contentH))), r: 32 };

  // Đổi cỡ: IslandFrame dàn bố cục ngay ở cỡ đích rồi FLIP bằng transform (A1-01), không animate width/height/border-radius.
  const frameView: IslandView = bubblesOn ? "bubbles" : mode === "pill" ? "pill" : mode === "notice" ? "medium" : "expanded";

  const onBackground = (e: React.MouseEvent) => { if (e.target === boxRef.current && mode !== "pill") pin("pin-toggle"); };

  if (!snap || !arb) return null;
  return (
    <LangContext.Provider value={snap.settings.language}>
     <MotionConfig reducedMotion={motionPref === "reduced" ? "always" : motionPref === "full" ? "never" : "user"}>
      <div data-align={layout.contentAlign ?? "center"} className={`stage ${tall ? "tall" : ""} ${motionPref === "reduced" ? "rm" : ""} ${snap.settings.privacy ? "private" : ""} ${snap.settings.glass ? "glass" : ""} ${artCol ? "art-tint" : ""} ${saving ? "eco" : ""}`} style={{ paddingTop: layout.marginTop, ["--tall-h" as string]: `${tallMax}px`, ...themeVars(snap.settings.theme), ...glassVars(snap.settings), ...(artCol ? { ["--ambient" as string]: artCol.glow, ["--art" as string]: artCol.accent, ["--art-deep" as string]: artCol.deep } : {}) }}>
        <IslandFrame
          view={frameView}
          size={size}
          contentKey={mode}
          reduced={reduce}
          flatTop={!layout.floating}
          clipRef={setBox}
          clipClassName={`island ${mode}${bubblesOn ? " bubbles" : ""}${ghost ? " prf-ghost" : ""}`}
          onClick={onBackground}
          onContextMenu={(e) => { e.preventDefault(); void window.island.invoke("menu:context"); }}
        >
          <IslandRecDot />
            <div ref={setContent} className="content">
              {bubblesOn && bubbleChoice?.primary && bubbleChoice.secondary && <BubblePair primary={bubbleChoice.primary} secondary={bubbleChoice.secondary} onActivate={(a) => openActivity(a)} onSwap={() => setSwapped(swapped === pairKey ? null : pairKey)} />}
              {mode === "pill" && !bubblesOn && <Pill arb={arb} sessions={snap.sessions} dnd={snap.settings.dnd} now={now} onOpen={() => openActivity(primary)} media={snap.data.media as MediaState | undefined} saving={saving} roster={roster} />}
              {mode === "pill" && !bubblesOn && snap.settings.modules.inbox === true && <InboxBadge className="inb-pill" counts={(snap.data.inbox as InboxSnapData | undefined)?.counts} topPriority={(snap.data.inbox as InboxSnapData | undefined)?.topPriority} />}
              {mode === "pill" && !bubblesOn && snap.profile && <ProfileBadge className="prf-pill" />}
              {mode === "pill" && !bubblesOn && snap.profile?.policy.display === "edge-reveal" && (snap.data.media || snap.profile.hiddenCount > 0) && <MovieEdge media={snap.data.media as never} hiddenCount={snap.profile.hiddenCount} onOpenInbox={openFromClick} />}
              {mode === "pill" && !bubblesOn && snap.settings.modules.chips === true && ((snap.data.chips as unknown[] | undefined)?.length ?? 0) > 0 && <ProgressChips variant="pill" />}
              {mode === "notice" && primary && (agentSession
                ? <AgentNotice session={agentSession} now={now} perms={perms} onOpen={openFromClick} sessions={snap?.sessions} defaults={snap ? permDefaults(snap) : undefined} />
                : peek
                  ? <div className="notice" onClick={openFromClick}><div className="notice-row"><PeekView data={peek} /></div></div>
                  : reminderOf(primary)
                    ? <ReminderNotice a={primary} now={now} onOpen={() => openActivity(primary)} />
                    : <GenericNotice a={primary} now={now} onOpen={() => openActivity(primary)} />)}
              {mode === "expanded" && (
                <Expanded snap={snap} pinned={hardPinned} view={view} setView={setView} focusSignal={focusSignal} autoListen={autoListen} onHeight={setContentH} onPin={() => pin("pin-toggle")} toast={toast} setToast={setToast} />
              )}
            </div>
        </IslandFrame>
        <KeyHints visible={focus.active} />
      </div>
     </MotionConfig>
    </LangContext.Provider>
  );
}
