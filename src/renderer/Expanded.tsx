import { lazy, Suspense, useCallback, useRef, useState } from "react";
import type { Snapshot } from "../core/types";
import { Home } from "./Home";
import { SystemTab, type SystemState } from "./SystemTab";
import { useT, type Key } from "./i18n";
import { Icon } from "./icons";
import { useMeasured } from "./useMeasured";
import { useDockScroll } from "./useDockScroll";
import { FeatureBoundary } from "./FeatureBoundary";
import { ISLAND_TABS, findTab, type CoreView, type IslandTabDef } from "./tabs-registry";
import { CORE_DOCK } from "./dock-tabs";
import { orderTabs, tabVisible } from "../core/prefs";
import { ProfileBadge } from "./profiles/ProfileBadge";
import { ProfilePopover } from "./profiles/ProfilePopover";
import { AftercareSection } from "./profiles/AftercareCards";

// Tab nặng nạp theo nhu cầu (A8-10): khởi động island không phải biên dịch Trợ lý/Tác tử/Công cụ/Kệ khi chưa mở.
const loaders = {
  assistant: () => import("./AssistantTab"),
  agents: () => import("./AgentsTab"),
  tools: () => import("./ToolsTab"),
  shelf: () => import("./ShelfTab"),
};
const AssistantTab = lazy(() => loaders.assistant().then((m) => ({ default: m.AssistantTab })));
const AgentsTab = lazy(() => loaders.agents().then((m) => ({ default: m.AgentsTab })));
const ToolsTab = lazy(() => loaders.tools().then((m) => ({ default: m.ToolsTab })));
const ShelfTab = lazy(() => loaders.shelf().then((m) => ({ default: m.ShelfTab })));
/** Nạp trước chunk của tab khi rê chuột/focus lên nút dock: bấm vào là có ngay, không thấy khung chờ. */
const PRELOAD: Record<string, keyof typeof loaders> = { assistant: "assistant", agents: "agents", timer: "tools", notes: "tools", clip: "tools", shelf: "shelf" };
const preloadTab = (id: string) => { const k = PRELOAD[id]; if (k) void loaders[k]().catch(() => undefined); };
/** Khung chờ cùng chiều cao tối thiểu với tab: island không nhảy khi chunk về; chỉ animate opacity. */
function TabSkeleton() {
  return <div className="tab-skel" aria-busy="true" aria-hidden="true"><i /><i /><i /></div>;
}

/** Trang có sẵn hoặc id của tab đăng ký trong tabs-registry.ts. */
export type View = CoreView | (string & {});
const TITLE: Record<CoreView, Key> = { home: "home", assistant: "assistant", agents: "agents", timer: "pomodoro", notes: "notes", clip: "clipboard", system: "system", shelf: "shelf" };

interface DockBtn { id: View; icon: IslandTabDef["icon"]; label: Key; badge?: number; show: boolean }

export function Expanded({ snap, now, pinned, view, setView, focusSignal, autoListen, onHeight, onPin, toast, setToast }: {
  snap: Snapshot; now: number; pinned: boolean; view: View; setView(v: View): void; focusSignal: number; autoListen: number;
  onHeight(h: number): void; onPin(): void; toast: string | null; setToast(m: string | null): void;
}) {
  const t = useT();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [profOpen, setProfOpen] = useState(false);
  const [fgExe, setFgExe] = useState("");
  const toggleProf = () => { if (!profOpen) void window.island.profile.invoke("foreground").then((x: unknown) => setFgExe(typeof x === "string" ? x : ""), () => setFgExe("")); setProfOpen((v) => !v); };
  const ref = useMeasured(useCallback((h: number) => onHeight(h), [onHeight]));
  const m = snap.settings.modules;
  const on = (id: string) => m[id] !== false;
  const visible = snap.sessions.filter((s) => !s.hidden);
  const live = visible.filter((s) => s.state !== "ended").length;
  const clips = (snap.data.clipboard as { items: unknown[] } | undefined)?.items?.length ?? 0;

  // Nút chỉ hiện khi có lý do: chưa có dữ liệu thì chưa cần nút.
  const core: Record<string, Pick<DockBtn, "show" | "badge">> = {
    assistant: { show: on("assistant") },
    agents: { badge: live || undefined, show: on("agents") && visible.length > 0 },
    timer: { show: on("pomodoro") },
    notes: { show: on("notes") },
    clip: { show: on("clipboard") && clips > 0 },
    shelf: { badge: snap.shelf.length || undefined, show: snap.shelf.length > 0 || view === "shelf" },
    system: { show: on("system") },
  };
  const unordered: DockBtn[] = [
    ...CORE_DOCK.map((x): DockBtn => ({ ...x, ...core[x.id]!, show: core[x.id]?.show ?? false })),
    // Tab của các tính năng (tabs-registry.ts): một tab lỗi khi tính show/badge không làm mất cả dock.
    ...ISLAND_TABS.map((x): DockBtn => { try { return { id: x.id, icon: x.icon, label: x.label, badge: x.badge?.(snap), show: x.show(snap) }; } catch { return { id: x.id, icon: x.icon, label: x.label, show: false }; } }),
  ];
  // Cài đặt › Chung › Tab: thứ tự và tab ẩn (tab đang mở luôn hiện).
  const hidden = snap.settings.hiddenTabs ?? [];
  const dock = orderTabs(unordered, snap.settings.tabOrder ?? []).map((b) => ({ ...b, show: tabVisible(b.id, view, b.show, hidden) }));
  const ext = findTab(view);
  // Thả tệp vào bất kỳ chỗ nào của island đang bung: vào kệ và mở tab Kệ.
  const onDropAnywhere = async (e: React.DragEvent) => {
    if (view === "shelf" || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const { addDropped } = await import("./ShelfTab");
    if (await addDropped(e.dataTransfer.files)) { setView("shelf"); setToast(t("shelfAdded")); }
  };
  const go = (v: View) => { setView(view === v ? "home" : v); setDetailId(null); };
  // Dock là thanh công cụ (WAI-ARIA toolbar): một điểm dừng Tab, di chuyển giữa các nút bằng ←/→/Home/End (roving tabindex).
  const dockRef = useRef<HTMLDivElement>(null);
  const dockScrollRef = useRef<HTMLDivElement>(null);
  useDockScroll(dockScrollRef, view);
  const [rov, setRov] = useState<string | null>(null);
  const dockIds = [...dock.filter((b) => b.show).map((b) => b.id as string), "settings", "pin"];
  const tabbable = rov && dockIds.includes(rov) ? rov : dockIds.includes(view) ? view : dockIds[0];
  const onDockKey = (e: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const els = Array.from(dockRef.current?.querySelectorAll<HTMLButtonElement>("button.dock-btn:not(:disabled)") ?? []);
    const i = els.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + els.length) % els.length;
    els[j]?.focus();
  };

  const body = () => {
    if (ext) return <FeatureBoundary key={ext.id} id={ext.id}><ext.Component snap={snap} now={now} setToast={setToast} focusSignal={focusSignal} /></FeatureBoundary>;
    switch (view) {
      case "assistant": return <AssistantTab snap={snap} focusSignal={focusSignal} autoListen={autoListen} setToast={setToast} />;
      case "agents": return <AgentsTab snap={snap} now={now} setToast={setToast} detailId={detailId} setDetailId={setDetailId} />;
      case "timer": case "notes": case "clip": return <ToolsTab snap={snap} now={now} only={view as "timer" | "notes" | "clip"} />;
      case "shelf": return <ShelfTab items={snap.shelf} setToast={setToast} />;
      case "system": return <SystemTab s={snap.data.system as SystemState | undefined} />;
      default: return <Home snap={snap} now={now} setToast={setToast} openView={(v, id) => { setView(v); setDetailId(id ?? null); }} />;
    }
  };

  return (
    <div className="expanded" ref={ref} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={onDropAnywhere}>
      {view !== "home" && (
        <header className="vhead">
          <button className="icon-btn round" onClick={() => (detailId ? setDetailId(null) : setView("home"))} aria-label={t("back")} title={t("back")}><Icon name="back" size={16} /></button>
          <span className="vtitle">{t(ext ? ext.label : TITLE[view as CoreView] ?? "home")}</span>
          <span className="grow" />
          {snap.settings.dnd && <span className="chip"><Icon name="moon" size={11} /> {t("dnd")}</span>}
        </header>
      )}
      {profOpen && <ProfilePopover now={now} foregroundExe={fgExe} onClose={() => setProfOpen(false)} />}
      {view === "home" && snap.profile && <AftercareSection onOpenInbox={() => go("inbox")} />}
      <div className="scroll"><Suspense fallback={<TabSkeleton />}>{body()}</Suspense></div>
      {toast && <div className="toast" role="status">{toast}</div>}
      <div className="dock" role="toolbar" aria-label="Dock" aria-orientation="horizontal" ref={dockRef} onKeyDown={onDockKey} onFocus={(e) => { const id = (e.target as HTMLElement).dataset.dockId; if (id) setRov(id); }}>
        <div className="dock-scroll" ref={dockScrollRef}><div className="dock-track">
        {dock.filter((b) => b.show).map((b) => (
          <button key={b.id} type="button" data-dock-id={b.id} tabIndex={tabbable === b.id ? 0 : -1} className={`dock-btn ${view === b.id ? "on" : ""}`} onClick={() => go(b.id)} onPointerEnter={() => preloadTab(b.id)} onFocus={() => preloadTab(b.id)} aria-label={t(b.label)} title={t(b.label)} aria-pressed={view === b.id}>
            {typeof b.icon === "string" ? <Icon name={b.icon} size={18} /> : <b.icon size={18} />}
            {b.badge ? <i className="badge-n">{b.badge}</i> : null}
          </button>
        ))}
        </div></div>
        <div className="dock-fixed">
        {snap.profile && <ProfileBadge expanded open={profOpen} onClick={toggleProf} />}
        <button type="button" data-dock-id="settings" tabIndex={tabbable === "settings" ? 0 : -1} className="dock-btn" onClick={() => { if (pinned) onPin(); void window.island.invoke("app:settings"); }} aria-label={t("settings")} title={t("settings")}><Icon name="gear" size={18} /></button>
        <button type="button" data-dock-id="pin" tabIndex={tabbable === "pin" ? 0 : -1} className={`dock-btn ${pinned ? "on" : ""}`} onClick={onPin} aria-label={t("pin")} title={pinned ? t("unpin") : t("pin")} aria-pressed={pinned}><Icon name="pin" size={18} /></button>
        </div>
      </div>
    </div>
  );
}
