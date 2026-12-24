import { PaneSlot } from "./tabs/pane-slot";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { lazyPreload } from "./lazyPreload";
import type { Snapshot } from "../core/types";
import { Home } from "./Home";
import { PermChip, useCardOffscreen } from "./PermBanner";
import { isHeld } from "../core/activity-holds";
import { useHolds } from "./holds";
import { SystemTab, type SystemState } from "./SystemTab";
import { useT, type Key } from "./i18n";
import { Icon } from "./icons";
import { useMeasured } from "./useMeasured";
import { DUR } from "./design/tokens";
import { useDockScroll } from "./useDockScroll";
import { useSteadyPress } from "./input/steady-press";
import { tabMemory } from "./island/tab-memory";
import { KeyHints } from "./input/KeyHints";
import { FeatureBoundary } from "./FeatureBoundary";
import { ISLAND_TABS, findTab, type CoreView, type IslandTabDef } from "./tabs-registry";
import { CORE_DOCK, orderDock } from "./dock-tabs";
import { buildDockButtons } from "./dock-visibility";
import { createPressGuard } from "./dock-scroll";
import { badgeText } from "./inbox/model";
import { useCountArrival } from "./arrival";
import { tabVisible } from "../core/prefs";
import { ProfileBadge } from "./profiles/ProfileBadge";
import { ProfilePopover } from "./profiles/ProfilePopover";
import { AftercareSection } from "./profiles/AftercareCards";
import { Tick, needsSeconds, pomoRunning, SEC_STEP, MIN_STEP } from "./Tick";

// Tab nặng nạp theo nhu cầu (A8-10): khởi động island không phải biên dịch Trợ lý/Tác tử/Công cụ/Kệ khi chưa mở.
const AssistantTab = lazyPreload(() => import("./AssistantTab").then((m) => m.AssistantTab));
const AgentsTab = lazyPreload(() => import("./AgentsTab").then((m) => m.AgentsTab));
const ToolsTab = lazyPreload(() => import("./ToolsTab").then((m) => m.ToolsTab));
const ShelfTab = lazyPreload(() => import("./ShelfTab").then((m) => m.ShelfTab));
/** Nạp trước chunk của tab: lúc island vừa bung và rảnh, và khi rê chuột/focus lên nút dock. Bấm vào là có ngay, không qua khung chờ. */
const PRELOAD: Record<string, { preload(): void }> = { assistant: AssistantTab, agents: AgentsTab, timer: ToolsTab, notes: ToolsTab, clip: ToolsTab, shelf: ShelfTab };
const preloadTab = (id: string) => PRELOAD[id]?.preload();
const PRELOAD_AFTER_MS = 600;
const preloadAll = () => Object.values(PRELOAD).forEach((t) => t.preload());
/** Đặt lại vị trí cuộn mà nội dung chưa đủ cao (chunk/dữ liệu về muộn): thử lại khi nội dung đổi, tối đa bấy nhiêu ms. */
const RESTORE_WAIT_MS = 1500;
/** Khung chờ cùng chiều cao tối thiểu với tab: island không nhảy khi chunk về; chỉ animate opacity. */
function TabSkeleton() {
  return <div className="tab-skel" aria-busy="true" aria-hidden="true"><i /><i /><i /></div>;
}

/** Trang có sẵn hoặc id của tab đăng ký trong tabs-registry.ts. */
export type View = CoreView | (string & {});
const TITLE: Record<CoreView, Key> = { home: "home", assistant: "assistant", agents: "agents", timer: "pomodoro", notes: "notes", clip: "clipboard", system: "system", shelf: "shelf" };

/** Dải trên cùng của vùng trang mà thông báo ngắn chiếm; khoảng lùi xuống dưới nút vừa bấm (px). */
const TOAST_BAND = 44;
const TOAST_CLEAR = 20;
/** `dy`: cú bấm cuối cách đỉnh vùng trang bao nhiêu px. Trúng dải thông báo thì trả vị trí ngay dưới nút đó, không thì `null` (giữ chỗ mặc định). */
export function toastOffset(dy: number | null): number | null {
  return dy !== null && dy >= 0 && dy < TOAST_BAND ? Math.round(dy + TOAST_CLEAR) : null;
}

/**
 * Thông báo ngắn: hiện và ẩn đều mờ dần. Giữ chữ cũ trong lúc ẩn (`text` đã về null) rồi mới gỡ.
 * Lớp phủ ở đỉnh vùng trang (ô cao 0): không đổi chiều cao island, không đẩy dock hay nút vừa bấm, và không che nút đó.
 */
function Toast({ text }: { text: string | null }) {
  const [shown, setShown] = useState(text);
  if (text && text !== shown) setShown(text);
  useEffect(() => { if (text || !shown) return; const tm = setTimeout(() => setShown(null), DUR.fast); return () => clearTimeout(tm); }, [text, shown]);
  const slot = useRef<HTMLDivElement>(null);
  const clickY = useRef<number | null>(null);
  useEffect(() => {
    const host = slot.current?.parentElement;
    if (!host) return;
    const down = (e: PointerEvent) => { clickY.current = e.clientY; };
    host.addEventListener("pointerdown", down, true);
    return () => host.removeEventListener("pointerdown", down, true);
  }, []);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el || !text) return;
    const y = toastOffset(clickY.current === null ? null : clickY.current - el.getBoundingClientRect().top);
    if (y === null) el.style.removeProperty("--toast-y"); else el.style.setProperty("--toast-y", `${y}px`);
  }, [text]);
  return (
    <div ref={slot} className="toast-slot">
      {shown ? <div className={`toast${text ? "" : " out"}`} role="status" data-overlap-ok="own:thông báo ngắn là lớp phủ ở đỉnh vùng trang, tự mất sau vài giây">{shown}</div> : null}
    </div>
  );
}

interface DockBtn { id: View; icon: IslandTabDef["icon"]; label: Key; badge?: number; show: boolean }

/** Huy hiệu số ở dock. Nảy một nhịp khi số TĂNG (nhớ ngoài component: mở lại island với số cũ thì đứng yên). */
function DockBadge({ id, n }: { id: string; n: number }) {
  const arrivals = useCountArrival(`dock:${id}`, n);
  if (!n) return null;
  const text = badgeText(n);
  return <i key={arrivals} className={arrivals ? "badge-n is-new" : "badge-n"} data-wide={text.length > 2 ? "" : undefined} data-overlap-ok="own:huy hiệu số bám góc icon của chính nút dock (mẫu app badge); không chạm nút bên cạnh">{text}</i>;
}

export function Expanded({ snap, pinned, view, target, setView, focusSignal, autoListen, onHeight, onPin, toast, setToast, openSession, onSessionOpened, keyHints = false, tabHeld = 0, onTabHold }: {
  /**
   * Tab người dùng vừa chọn (mặc định = `view`). Khác `view` trong ~80 ms đầu của một lần đổi tab (useTabSwap): `view` còn là trang cũ đang mờ đi,
   * dock thì sáng nút mới ngay để cú bấm có phản hồi tức thì.
   */
  target?: View;
  /** Nhấp thông báo của một agent: mở thẳng chi tiết phiên đó (`n` tăng mỗi lần nhấp). */
  openSession?: { id: string | null; n: number };
  /** Đã nhận phiên cần mở: App xóa đi để lần bung sau không mở lại chi tiết cũ. */
  onSessionOpened?(): void;
  /** Chế độ tập trung bàn phím: dải gợi ý phím (trong khung island, ngoài vùng hình dạng cửa sổ thì không được vẽ). */
  keyHints?: boolean;
  /** Chiều cao (px) đang giữ sau cú bấm tab ở dock (island/tab-hold.ts); 0 = không giữ. */
  tabHeld?: number;
  onTabHold?(tab: string, height: number): void;
  snap: Snapshot; pinned: boolean; view: View; setView(v: View): void; focusSignal: number; autoListen: number;
  onHeight(h: number): void; onPin(): void; toast: string | null; setToast(m: string | null): void;
}) {
  const t = useT();
  // Đợi hoạt ảnh bung xong mới nạp: biên dịch chunk giữa lúc đang bung làm rớt khung hình.
  useEffect(() => { let id = 0; const tm = setTimeout(() => { id = requestIdleCallback(preloadAll, { timeout: 1000 }); }, PRELOAD_AFTER_MS); return () => { clearTimeout(tm); cancelIdleCallback(id); }; }, []);
  const [detailId, setDetailId] = useState<string | null>(openSession?.id ?? null);
  const seenOpen = useRef(openSession?.n);
  useEffect(() => { if (openSession && seenOpen.current !== openSession.n) { seenOpen.current = openSession.n; setDetailId(openSession.id); } }, [openSession]);
  useEffect(() => { if (openSession?.id) onSessionOpened?.(); }, [openSession, onSessionOpened]);
  // Rời tab Agent bằng bất kỳ đường nào (dock, vuốt, phím tắt) thì quên chi tiết đang mở.
  useEffect(() => { if (view !== "agents") setDetailId(null); }, [view]);
  // Mọi tab dùng chung một khung .scroll: nhớ vị trí cuộn theo từng trang (chi tiết phiên agent tính là trang riêng) và đặt lại TRƯỚC khi vẽ,
  // để tab mới không mở ở vị trí cuộn của tab cũ và quay lại thì về đúng chỗ đang đọc (lần đầu: 0).
  // Vị trí nằm ở tabMemory (ngoài cây React): island thu gọn rồi bung lại trong ân hạn TAB_GRACE_MS vẫn về đúng chỗ; quá hạn thì quên.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKey = view === "agents" && detailId ? `agents:${detailId}` : view;
  const scrollKeyNow = useRef(scrollKey);
  useLayoutEffect(() => { tabMemory.resume(Date.now()); return () => tabMemory.leave(Date.now()); }, []);
  useLayoutEffect(() => {
    scrollKeyNow.current = scrollKey;
    const el = scrollRef.current;
    if (!el) return;
    const want = tabMemory.get(scrollKey);
    el.scrollTop = want;
    if (el.scrollTop >= want - 1 || typeof MutationObserver === "undefined") return;
    // Nội dung chưa đủ cao nên trình duyệt kẹp vị trí lại: đặt lại mỗi khi nội dung đổi, tới khi được, hết RESTORE_WAIT_MS hoặc người dùng tự cuộn.
    const mo = new MutationObserver(() => { el.scrollTop = want; if (el.scrollTop >= want - 1) stop(); });
    const tm = setTimeout(() => stop(), RESTORE_WAIT_MS);
    const stop = () => { mo.disconnect(); clearTimeout(tm); for (const ev of ["wheel", "pointerdown", "keydown"]) el.removeEventListener(ev, stop); };
    mo.observe(el, { childList: true, subtree: true });
    for (const ev of ["wheel", "pointerdown", "keydown"]) el.addEventListener(ev, stop, { passive: true });
    return stop;
  }, [scrollKey]);
  const [profOpen, setProfOpen] = useState(false);
  // Popover là lớp phủ. Mở ra thì island được phép cao thêm tới mức tối thiểu; đóng lại KHÔNG thu ngay khi con trỏ còn trên island
  // (dock sẽ tụt khỏi con trỏ và island tự thu gọn): giữ tới khi con trỏ rời đi hoặc đổi trang.
  // "menu": menu ghi đè đã mở, giữ mức cao hơn (đóng menu cũng không thu khi con trỏ còn đó).
  const [profHold, setProfHold] = useState<false | "pop" | "menu">(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [fgExe, setFgExe] = useState("");
  const ref = useMeasured(useCallback((h: number) => onHeight(h), [onHeight]), view);
  const closeProf = () => { setProfOpen(false); if (!ref.current?.matches(":hover")) setProfHold(false); };
  const toggleProf = () => {
    if (profOpen) { closeProf(); return; }
    void window.island.profile.invoke("foreground").then((x: unknown) => setFgExe(typeof x === "string" ? x : ""), () => setFgExe(""));
    setProfOpen(true); setProfHold((h) => h || "pop");
  };
  // Dock theo tab VỪA CHỌN (`goal`), phần thân theo trang đang dựng (`view`): xem prop `target`.
  const goal = target ?? view;
  // Đổi trang bằng bất kỳ đường nào (dock, phím tắt, chương trình) thì popover đóng.
  useEffect(() => { setProfOpen(false); setProfHold(false); }, [goal]);
  useEffect(() => {
    if (!profOpen) return;
    // Esc đóng popover dù tiêu điểm đang ở đâu; preventDefault để App không hiểu thành "thu gọn island".
    const k = (e: KeyboardEvent) => { if (e.key !== "Escape" || e.defaultPrevented) return; e.preventDefault(); closeProf(); };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profOpen]);
  // Nút chỉ hiện khi có lý do (quy tắc thông minh: core/dock-smart.ts): lõi phổ quát + tab theo ngữ cảnh/lĩnh vực.
  const unordered: DockBtn[] = buildDockButtons(snap, [...CORE_DOCK, ...ISLAND_TABS]);
  // Cài đặt › Chung › Tab: thứ tự và tab ẩn (tab đang mở luôn hiện).
  const hidden = snap.settings.hiddenTabs ?? [];
  const dock = orderDock(unordered, snap.settings.tabOrder ?? []).map((b) => ({ ...b, show: tabVisible(b.id, goal, b.show, hidden) }));
  const ext = findTab(view);
  // Live/giọng đọc đang chạy: cây trợ lý (mic/loa nằm trong đó) KHÔNG được gỡ khi người dùng mở tab khác — giữ ẩn, Live tiếp tục.
  const holds = useHolds();
  const keepAssistant = view !== "assistant" && !ext && (isHeld(holds, "live") || isHeld(holds, "speech"));
  // Thả tệp vào bất kỳ chỗ nào của island đang bung: vào kệ và mở tab Kệ.
  const onDropAnywhere = async (e: React.DragEvent) => {
    // Ô thả của tab Kệ đã nhận (preventDefault) thì thôi, khỏi thêm hai lần; chỗ khác trên island vẫn vào kệ.
    if (e.nativeEvent.defaultPrevented || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const { addDropped } = await import("./ShelfTab");
    if (await addDropped(e.dataTransfer.files)) { setView("shelf"); setToast(t("shelfAdded")); }
  };
  // Chi tiết phiên agent đang mở tự đóng khi trang thật sự rời tab Agent (effect phía trên), không đóng sớm lúc trang cũ còn đang mờ đi.
  const go = (v: View) => setView(goal === v ? "home" : v);
  // Dock là thanh công cụ (WAI-ARIA toolbar): một điểm dừng Tab, di chuyển giữa các nút bằng ←/→/Home/End (roving tabindex).
  const dockRef = useRef<HTMLDivElement>(null);
  const dockScrollRef = useRef<HTMLDivElement>(null);
  const shownTabs = dock.filter((b) => b.show);
  const more = useDockScroll(dockScrollRef, goal, `${shownTabs.map((b) => b.id).join()}|${snap.profile ? "p" : ""}`);
  useSteadyPress(dockRef);
  const [press] = useState(() => createPressGuard());
  // Bấm chuột không để lại tiêu điểm trên nút dock (nhấn thêm một phím là vòng focus hiện lên, thành "hai nút cùng được chọn"); bàn phím giữ nguyên.
  const dockMouseDown = (e: React.MouseEvent) => {
    const b = (e.target as Element).closest("button");
    // Riêng nút hồ sơ lúc MỞ popover vẫn nhận tiêu điểm chuột: popover trả tiêu điểm về đó và không bị vẽ vòng focus quanh cả hộp.
    if (!b || (!profOpen && b.classList.contains("prf-badge"))) return;
    e.preventDefault();
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== b && a !== document.body) a.blur();
  };
  // Chỉ cú bấm CHUỘT mới cần giữ chiều cao. Không xét event.detail: useSteadyPress bấm hộ bằng click() (detail = 0).
  const byPointer = useRef(false);
  const pickTab = (id: View) => {
    if (byPointer.current && !pinned && ref.current) onTabHold?.(goal === id ? "home" : id, ref.current.offsetHeight);
    byPointer.current = false;
    go(id);
  };
  const [rov, setRov] = useState<string | null>(null);
  const dockIds = [...shownTabs.map((b) => b.id as string), "settings", "pin"];
  const tabbable = rov && dockIds.includes(rov) ? rov : dockIds.includes(goal) ? goal : dockIds[0];
  const onDockKey = (e: React.KeyboardEvent) => {
    byPointer.current = false;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const els = Array.from(dockRef.current?.querySelectorAll<HTMLButtonElement>("button.dock-btn:not(:disabled)") ?? []);
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + els.length) % els.length;
    els[j]?.focus();
  };

  // AG-04: có yêu cầu quyền mà trang đang xem không cho thấy thẻ nào thì báo ở đầu trang; bấm = tới thẻ ở danh sách agent.
  const offCard = useCardOffscreen(scrollRef, snap.permissions.length);
  const chip = offCard ? <PermChip perms={snap.permissions} sessions={snap.sessions} onView={() => {
    tabMemory.set("agents", 0);
    if (view === "agents" && !detailId) { scrollRef.current?.scrollTo({ top: 0 }); return; }
    setDetailId(null); setView("agents");
  }} /> : null;
  // Trang chủ không có đầu trang; đầu trang của Trợ lý chỉ còn nút lùi nổi: hai nơi này chip phủ lên đầu vùng trang.
  const chipFloats = view === "home" || view === "assistant";

  // `now` không còn đi qua Expanded: mỗi tab có dùng giờ tự bọc trong <Tick> (bước 1 s chỉ khi có số đếm giây, ngược lại 1 phút).
  const sec = needsSeconds(snap) ? SEC_STEP : MIN_STEP;
  const body = () => {
    if (ext) return <FeatureBoundary key={ext.id} id={ext.id}><Tick step={15_000}>{(now) => <ext.Component snap={snap} now={now} setToast={setToast} focusSignal={focusSignal} />}</Tick></FeatureBoundary>;
    switch (view) {
      case "assistant": return null; // dựng riêng ở assistantMount để cùng một thể hiện khi chuyển tab lúc đang Live
      case "agents": return <Tick step={sec}>{(now) => <AgentsTab snap={snap} now={now} setToast={setToast} detailId={detailId} setDetailId={setDetailId} />}</Tick>;
      case "timer": case "notes": case "clip": return <Tick step={pomoRunning(snap) ? SEC_STEP : MIN_STEP}>{(now) => <ToolsTab snap={snap} now={now} only={view as "timer" | "notes" | "clip"} />}</Tick>;
      case "shelf": return <ShelfTab items={snap.shelf} setToast={setToast} />;
      case "system": return <SystemTab s={snap.data.system as SystemState | undefined} />;
      // Trang chủ hiển thị giây (giờ:phút:giây) nên luôn nhích 1 s; bước 1 phút sẽ làm số giây đứng yên khi nhàn rỗi.
      default: return <Tick step={SEC_STEP}>{(now) => <Home snap={snap} now={now} setToast={setToast} openView={(v, id) => { setView(v); setDetailId(id ?? null); }} />}</Tick>;
    }
  };

  return (
    <div className="expanded" data-lv={view} data-prof={profOpen ? "" : undefined} data-prof-hold={profHold || undefined} data-tab-hold={tabHeld ? "" : undefined} style={tabHeld ? ({ "--tab-hold": `${tabHeld}px` } as React.CSSProperties) : undefined} data-tint={snap.settings.theme === "classic" ? "auto" : undefined} ref={ref} onPointerLeave={() => { if (!profOpen) setProfHold(false); }} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={onDropAnywhere}>
      {view !== "home" && (
        <header className="vhead" data-gesture-zone="collapse">
          <button className="icon-btn round" onClick={() => (detailId ? setDetailId(null) : setView("home"))} aria-label={t("back")} title={t("back")}><Icon name="back" size={16} /></button>
          <span className="vtitle">{t(ext ? ext.label : TITLE[view as CoreView] ?? "home")}</span>
          <div className="vhead-slot" ref={setSlot} />
          {!chipFloats && chip}
          <span className="grow" />
          {snap.settings.dnd && <span className="chip"><Icon name="moon" size={12} /> {t("dnd")}</span>}
        </header>
      )}
      <Toast text={toast} />
      {chipFloats && chip ? <div className={view === "assistant" ? "pq-float is-low" : "pq-float"}>{chip}</div> : null}
      {view === "home" && snap.profile && <AftercareSection onOpenInbox={() => go("inbox")} />}
      <div className={`scroll${goal !== view ? " is-leaving" : ""}`} ref={scrollRef} onScroll={(e) => { if (e.target === e.currentTarget) tabMemory.set(scrollKeyNow.current, e.currentTarget.scrollTop); }}><PaneSlot.Provider value={slot}><Suspense fallback={<TabSkeleton />}>{body()}</Suspense></PaneSlot.Provider>
        {(view === "assistant" && !ext) || keepAssistant ? <div className={`assistant-mount${view === "assistant" ? "" : " is-off"}`} style={{ display: view === "assistant" ? "contents" : "none" }}><Suspense fallback={<TabSkeleton />}><AssistantTab snap={snap} focusSignal={focusSignal} autoListen={autoListen} setToast={setToast} /></Suspense></div> : null}
      </div>
      {/* Phủ lên vùng trang (trang vẫn gắn bên dưới nên chữ đang gõ, lựa chọn, vị trí cuộn còn nguyên). */}
      {profOpen && <div className="prf-layer"><Tick step={sec}>{(now) => <ProfilePopover now={now} foregroundExe={fgExe} onClose={closeProf} onMenuOpen={() => setProfHold("menu")} />}</Tick></div>}
      <KeyHints visible={keyHints} />
      <div className="dock" data-gesture-zone="collapse" role="toolbar" aria-label="Dock" aria-orientation="horizontal" ref={dockRef} onKeyDown={onDockKey} onPointerDown={() => { byPointer.current = true; }} onMouseDown={dockMouseDown} onFocus={(e) => { const id = (e.target as HTMLElement).dataset.dockId; if (id) setRov(id); }}>
        <div className="dock-scroll" ref={dockScrollRef}><div className="dock-track">
        {shownTabs.map((b) => (
          <button key={b.id} type="button" data-dock-id={b.id} tabIndex={tabbable === b.id ? 0 : -1} className={`dock-btn ${goal === b.id ? "on" : ""}`} onClick={() => { if (press(b.id)) pickTab(b.id); }} onPointerEnter={() => preloadTab(b.id)} onFocus={() => preloadTab(b.id)} aria-label={t(b.label)} title={t(b.label)} aria-pressed={goal === b.id}>
            {typeof b.icon === "string" ? <Icon name={b.icon} size={18} /> : <b.icon size={18} />}
            <DockBadge id={b.id} n={b.badge ?? 0} />
          </button>
        ))}
        </div></div>
        {more.dir && (
          <button type="button" className="dock-more" data-dir={more.dir} tabIndex={-1} onClick={more.page} aria-label={snap.settings.language === "vi" ? "Xem thêm tab" : "More tabs"} title={snap.settings.language === "vi" ? "Xem thêm tab" : "More tabs"}>
            <Icon name="chev" size={12} />
          </button>
        )}
        <div className="dock-fixed">
        {snap.profile && <ProfileBadge expanded open={profOpen} onClick={() => { if (press("profile")) toggleProf(); }} />}
        <button type="button" data-dock-id="settings" tabIndex={tabbable === "settings" ? 0 : -1} className="dock-btn" onClick={() => { if (!press("settings")) return; if (pinned) onPin(); void window.island.invoke("app:settings"); }} aria-label={t("settings")} title={t("settings")}><Icon name="gear" size={18} /></button>
        <button type="button" data-dock-id="pin" tabIndex={tabbable === "pin" ? 0 : -1} className={`dock-btn ${pinned ? "on" : ""}`} onClick={() => { if (press("pin")) onPin(); }} aria-label={t("pin")} title={pinned ? t("unpin") : t("pin")} aria-pressed={pinned}><Icon name="pin" size={18} /></button>
        </div>
      </div>
    </div>
  );
}
