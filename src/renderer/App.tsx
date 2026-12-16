import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { shouldReduceMotion } from "../core/prefs";
import { isWide, onWide, requestLive, setPinner } from "./liveBus";
import { useEffect, useRef, useState } from "react";
import { chime } from "./sound";
import { useNow, useSnapshot } from "./useSnapshot";
import { Expanded, type View } from "./Expanded";
import { findTab } from "./tabs-registry";
import { AgentNotice, GenericNotice } from "./Notice";
import { Pill } from "./Pill";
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

type Mode = "pill" | "notice" | "expanded";
const MAX_H = 468;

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
  const motionPref = snap?.settings.motion ?? "system";
  const reduce = shouldReduceMotion(motionPref, !!useReducedMotion());
  // Rê chuột để bung (mặc định) hay phải bấm; xuyên chuột chỉ có nghĩa khi rê để bung.
  const openOnHover = snap?.settings.openOnHover !== false;
  const passThrough = openOnHover && snap?.settings.passThrough === true;
  const [inside, setInside] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [view, setView] = useState<View>("home");
  const [autoListen, setAutoListen] = useState(0);
  const [focusSignal, setFocusSignal] = useState(0);
  const [contentH, setContentH] = useState(120);
  const [noticeH, setNoticeH] = useState(128);
  const [pillNat, setPillNat] = useState(0);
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
      const hit = !!r && e.clientX >= r.left - 4 && e.clientX <= r.right + 4 && e.clientY >= r.top && e.clientY <= r.bottom + 4;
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
  useEffect(() => window.island.onToggle(() => setPinned((p) => !p)), []);
  useEffect(() => { setPinner(() => setPinned(true)); return () => setPinner(null); }, []);
  useEffect(() => window.island.onCollapse(() => { setPinned(false); setHoverOpen(false); }), []);
  useEffect(() => window.island.onOpenTab((id) => {
    if (id === "voice") { setView("assistant"); setAutoListen((n) => n + 1); }
    else if (id === "live") { setView("assistant"); requestLive(); }
    else setView(id as View);
    setPinned(true); setFocusSignal((n) => n + 1);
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
  const mode: Mode = expanded ? "expanded" : arb?.mode === "notice" ? "notice" : "pill";
  // Bắt chuột lại khi rời trạng thái viên thuốc (thông báo có nút, panel bung) và ngược lại.
  const capture = !(passThrough && mode === "pill");
  useEffect(() => {
    if (captureRef.current === capture) return;
    captureRef.current = capture;
    void window.island.invoke("island:hit", insideRef.current && capture);
  }, [capture]);
  // Bấm viên thuốc/thông báo: rê-để-bung thì ghim như trước; tắt rê-để-bung thì mở tới khi chuột rời đi.
  const openFromClick = () => { if (openOnHover) setPinned(true); else setHoverOpen(true); };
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
  const [winH, setWinH] = useState(() => window.innerHeight);
  useEffect(() => { const f = () => setWinH(window.innerHeight); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const tallMax = Math.max(MAX_H, winH - 24);
  useEffect(() => {
    void window.island.invoke("island:expanded", mode === "expanded");
    // Thu lại (kể cả do rời chuột): trả bàn phím cho ứng dụng khác, ô nhập đã biến mất.
    if (mode !== "expanded") void window.island.invoke("island:keyboard", false);
  }, [mode]);

  // Thông báo xin quyền: cao theo nội dung (diff/kế hoạch/câu hỏi), không cắt mất nút Cho phép/Từ chối.
  useEffect(() => {
    if (mode !== "notice") return;
    const n = contentRef.current?.querySelector<HTMLElement>(".notice");
    if (!n) return;
    const measure = () => { const kids = Array.from(n.children) as HTMLElement[]; setNoticeH(kids.reduce((h, k) => h + k.offsetHeight, 0) + 8 * Math.max(0, kids.length - 1) + 18); };
    const ro = new ResizeObserver(measure);
    for (const k of Array.from(n.children)) ro.observe(k);
    measure();
    return () => ro.disconnect();
  }, [mode, snap?.permissions.length]);

  // Viên thuốc co giãn theo nội dung (như Dynamic Island): đo bề rộng tự nhiên của từng phần, không để khoảng trống thừa.
  useEffect(() => {
    if (mode !== "pill") return;
    const p = contentRef.current?.querySelector<HTMLElement>("button.pill");
    if (!p) return;
    const measure = () => {
      const kids = Array.from(p.children) as HTMLElement[];
      if (!kids.length) return;
      const cs = getComputedStyle(p);
      const gap = parseFloat(cs.columnGap) || 0;
      const w = kids.reduce((t, k) => t + (k.classList.contains("pill-gap") ? 22 : k.getBoundingClientRect().width + (parseFloat(getComputedStyle(k).marginLeft) || 0) + (parseFloat(getComputedStyle(k).marginRight) || 0)), 0) + gap * (kids.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      setPillNat(Math.ceil(w));
    };
    const ro = new ResizeObserver(measure);
    const watch = () => { ro.disconnect(); for (const k of Array.from(p.children)) ro.observe(k); measure(); };
    const mo = new MutationObserver(watch);
    mo.observe(p, { childList: true });
    watch();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [mode, !!snap]);

  const hasCountdown = !!(arb?.primary?.summary.countdownTo || arb?.secondary?.summary.countdownTo);
  const now = useNow(mode !== "pill" || hasCountdown);
  const layout = snap?.layout ?? { marginTop: 8, floating: true, notchWidth: 0 };

  const sessionOf = (id?: string) => snap?.sessions.find((s) => s.id === id);
  const primary = arb?.primary;
  const agentSession = primary?.moduleId === "agents" ? sessionOf((primary.data as { sessionId?: string } | undefined)?.sessionId) : undefined;
  const perms = (snap?.permissions ?? []).filter((p) => p.sessionId === agentSession?.id);
  const peek = peekOf(primary);

  // Kích thước theo ba trạng thái.
  const fallbackW = arb?.secondary ? 300 : arb?.primary ? 220 : 120;
  const natW = pillNat ? Math.min(380, Math.max(arb?.primary ? 150 : 110, pillNat)) : fallbackW;
  const pillW = layout.notchWidth ? Math.max(layout.notchWidth + 120, natW) : natW;
  const size = mode === "pill" ? { w: pillW, h: 36, r: 18 }
    : mode === "notice" ? { w: perms.length ? 440 : 380, h: perms.length ? Math.min(340, Math.max(128, noticeH)) : 46, r: perms.length ? 26 : 22 }
    : tall ? { w: Math.min(600, window.innerWidth - 24), h: Math.min(tallMax, Math.max(150, contentH)), r: 32 }
    : { w: 460, h: Math.min(MAX_H, Math.max(150, contentH)), r: 32 };

  // Lò xo kiểu Dynamic Island: bật nhanh, nảy rất nhẹ, dừng sau ~0,3 s (trước ~0,55 s).
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 560, damping: 40, mass: 0.9 };
  const fade = reduce ? { duration: 0 } : { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] };
  const br = layout.floating ? `${size.r}px` : `0px 0px ${size.r}px ${size.r}px`;

  const onBackground = (e: React.MouseEvent) => { if (e.target === e.currentTarget && mode !== "pill") setPinned((p) => !p); };

  if (!snap || !arb) return null;
  return (
    <LangContext.Provider value={snap.settings.language}>
     <MotionConfig reducedMotion={motionPref === "reduced" ? "always" : motionPref === "full" ? "never" : "user"}>
      <div className={`stage ${tall ? "tall" : ""} ${motionPref === "reduced" ? "rm" : ""} ${snap.settings.privacy ? "private" : ""} ${snap.settings.glass ? "glass" : ""} ${artCol ? "art-tint" : ""} ${saving ? "eco" : ""}`} style={{ paddingTop: layout.marginTop, ["--tall-h" as string]: `${tallMax}px`, ...themeVars(snap.settings.theme), ...glassVars(snap.settings), ...(artCol ? { ["--ambient" as string]: artCol.glow, ["--art" as string]: artCol.accent, ["--art-deep" as string]: artCol.deep } : {}) }}>
        <motion.div
          ref={boxRef}
          className={`island ${mode}`}
          initial={false}
          animate={{ width: size.w, height: size.h, borderRadius: br }}
          transition={spring}
          onClick={onBackground}
          onContextMenu={(e) => { e.preventDefault(); void window.island.invoke("menu:context"); }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={mode} ref={contentRef} className="content" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade}>
              {mode === "pill" && <Pill arb={arb} sessions={snap.sessions} dnd={snap.settings.dnd} now={now} onOpen={() => openActivity(primary)} media={snap.data.media as MediaState | undefined} saving={saving} />}
              {mode === "notice" && primary && (agentSession
                ? <AgentNotice session={agentSession} now={now} perms={perms} onOpen={openFromClick} />
                : peek
                  ? <div className="notice" onClick={openFromClick}><div className="notice-row"><PeekView data={peek} /></div></div>
                  : reminderOf(primary)
                    ? <ReminderNotice a={primary} now={now} onOpen={() => openActivity(primary)} />
                    : <GenericNotice a={primary} now={now} onOpen={() => openActivity(primary)} />)}
              {mode === "expanded" && (
                <Expanded snap={snap} now={now} pinned={pinned} view={view} setView={setView} focusSignal={focusSignal} autoListen={autoListen} onHeight={setContentH} onPin={() => setPinned((p) => !p)} toast={toast} setToast={setToast} />
              )}
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </div>
     </MotionConfig>
    </LangContext.Provider>
  );
}
