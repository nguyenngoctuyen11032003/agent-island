import { useEffect, useRef, useState } from "react";
import type { ModuleInfo } from "../core/types";
import type { SettingsGroup, SettingsSection } from "../core/m7-types";
import { LangContext, t as tr, type Lang } from "./i18n";
import { Icon } from "./icons";
import { Onboarding } from "./Onboarding";
import { ThemePicker } from "./ThemePicker";
import { HotkeyInput } from "./HotkeyInput";
import { prettyAccelerator } from "../core/hotkey";
import { TabsEditor } from "./TabsEditor";
import { AdvancedCtx, ConfirmButton, Group, Num, Ok, Progress, Row, Slider, TextIn, Toggle } from "./settings-ui";
import { api } from "./ipc-ns";
import { SETTINGS_TABS } from "./settings-tabs";
import { PrivacyCenter } from "./priv";
import { DEFAULT_PRIV_SETTINGS, type PrivSettings } from "../core/m10-types";
import { FeatureBoundary } from "./FeatureBoundary";
import type { SettingsTabProps } from "./settings-tabs/types";
import { MicSelect, MicTest } from "./MicTest";
import { EmptyState, ErrorState, Skeleton } from "./design";
import { ResetAllSheet, SearchBox, SearchResults } from "./settings-chrome";
import { cfgApi, cfgErrKind, downloadText, exportFileName, IMPORT_MAX_BYTES, resetFlowReducer, runResetAll, type ResetFlow } from "./settings-cfg";
import { CORE_DEFAULTS, fmtDefault, fmtHotkeyDefault, type DefaultKey } from "./settings-defaults";
import { FALLBACK_HUE, MOD_HUES, PAGE_HUES, type Hue } from "./settings-hues";
import { groupLabel, st, type SKey } from "./settings-i18n";
import { collectEntries, groupOf, navGroups, pageEntry, parseAnchor, readAdvanced, resolveScheme, sectionKeywords, textScaleOf, writeAdvanced } from "./settings-model";
import { searchSettings, type SearchEntry, type SearchHit } from "./settings-ui-search";
import { themeOf } from "./themes";
import logoUrl from "./logo.png";

interface S {
  port: number; sound: boolean; collapseSec: number; staleSec: number; storePrompt: boolean; hiddenProjects: string[];
  projectNames: Record<string, string>; hotkey: string; autostart: boolean; display: "primary" | "cursor" | number;
  approveFromIsland: boolean; notchOffset: number; language: Lang; accent: string; modules: Record<string, boolean>;
  privacyMode: boolean; hideFromCapture: boolean; cpuThreshold: number; ramThreshold: number; notesDir: string;
  focusMinutes: number; breakMinutes: number; assistantModel: string; assistantHotkey: string; liveHotkey: string; assistantWithAgents: boolean; assistantDailyTokens: number;
  launcherHotkey: string; onboarded: boolean; theme: string; assistantProvider: "cli" | "api"; voiceLang: "vi" | "en"; voiceHotkey: string; speak: boolean; bargeIn?: boolean; assistantWeb: boolean;
  voiceQuality: "auto" | "fast" | "accurate"; voiceMic: string; voiceNoise: boolean; voiceGpu: boolean;
  glass: boolean; glassBlur: number; glassTint: number; glassShine: number; artTint: boolean;
  features: Record<string, Record<string, unknown>>;
  openOnHover: boolean; passThrough: boolean; motion: "system" | "reduced" | "full"; languageAuto: boolean; doubleCtrl?: boolean;
  tabOrder: string[]; hiddenTabs: string[]; shelfKeep: boolean;
}
interface Data { featureErrors?: Record<string, string>; settings: S; displays: Array<{ id: number; label: string }>; hooks: { installed: boolean; error?: string; codex: "on" | "off" | "missing" | "unreadable" }; projects: string[]; moduleInfo: Record<string, ModuleInfo>; hasApiKey: boolean; hotkeyFailed?: string[] }

const tileStyle = (h: Hue) => ({ ["--c1" as string]: h[0], ["--c2" as string]: h[1] });
export function AppIcon({ id }: { id: string }) {
  if (id === "assistant") return <span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>;
  const m = MOD_HUES[id] ?? { icon: "grid", hue: FALLBACK_HUE };
  return <span className="app-ic" style={tileStyle(m.hue)} aria-hidden="true"><Icon name={m.icon} size={17} /></span>;
}
/** ext: module của tính năng mới, chỉ hiện khi agent đã cài đặt thật (có trong moduleInfo). */
const MODULES: Array<{ id: string; vi: string; en: string; desc: { vi: string; en: string }; ext?: boolean }> = [
  { id: "agents", vi: "Agent Claude", en: "Claude agents", desc: { vi: "Theo dõi Claude Code: CLI, VS Code, app.", en: "Track Claude Code: CLI, VS Code, app." } },
  { id: "media", vi: "Nhạc / video", en: "Music / video", desc: { vi: "Thẻ nhạc và nút điều khiển, chỉ hiện khi đang phát.", en: "Now-playing card, shown only while playing." } },
  { id: "calls", vi: "Cuộc gọi / họp", en: "Calls / meetings", desc: { vi: "Nhận biết mic/camera đang dùng, tự bật Không làm phiền.", en: "Detects mic/camera use, auto Do Not Disturb." } },
  { id: "system", vi: "Hiệu năng máy", en: "System", desc: { vi: "CPU, RAM, pin, ổ đĩa; cảnh báo khi quá tải.", en: "CPU, RAM, battery, disk; overload alerts." } },
  { id: "pomodoro", vi: "Đồng hồ tập trung", en: "Focus timer", desc: { vi: "Pomodoro và hẹn giờ; tập trung = Không làm phiền.", en: "Pomodoro and timers; focus = Do Not Disturb." } },
  { id: "notes", vi: "Ghi chú nhanh", en: "Quick notes", desc: { vi: "Lưu file Markdown vào thư mục bạn chọn.", en: "Save Markdown files to a folder you choose." } },
  { id: "clipboard", vi: "Lịch sử clipboard", en: "Clipboard history", desc: { vi: "Chỉ trong bộ nhớ, xóa sau 24 giờ.", en: "In memory only, cleared after 24 h." } },
  { id: "assistant", vi: "Trợ lý Claude + giọng nói", en: "Claude assistant + voice", desc: { vi: "Hỏi đáp, đặt lịch bằng chat hoặc giọng nói.", en: "Q&A and scheduling by chat or voice." } },
  { id: "codex", ext: true, vi: "Agent Codex", en: "Codex agents", desc: { vi: "Theo dõi phiên Codex, duyệt quyền, giới hạn dùng.", en: "Track Codex sessions, approvals, usage limits." } },
  { id: "calendar", ext: true, vi: "Lịch & cuộc họp", en: "Calendar & meetings", desc: { vi: "Lịch iCal, nhắc họp với nút Tham gia.", en: "iCal calendars, meeting reminders with Join." } },
  { id: "controls", ext: true, vi: "Điều khiển nhanh", en: "Quick controls", desc: { vi: "Wi-Fi, Bluetooth, âm thanh, soi webcam.", en: "Wi-Fi, Bluetooth, audio, webcam mirror." } },
  { id: "peeks", ext: true, vi: "Thông báo nhanh", en: "Peeks", desc: { vi: "Sạc pin, tai nghe, Caps Lock, âm lượng.", en: "Charging, headphones, Caps Lock, volume." } },
  { id: "notifications", ext: true, vi: "Thông báo", en: "Notifications", desc: { vi: "Thông báo hiện trên island.", en: "Notifications on the island." } },
  { id: "lyrics", ext: true, vi: "Lời bài hát", en: "Lyrics", desc: { vi: "Lời đồng bộ khi phát nhạc (gọi mạng, mặc định tắt).", en: "Synced lyrics while playing (network, off by default)." } },
  { id: "updater", ext: true, vi: "Cập nhật", en: "Updates", desc: { vi: "Kiểm tra bản mới khi bạn đồng ý.", en: "Check for new versions with your consent." } },
];

type CorePage = "general" | "features" | "appearance" | "assistant" | "voice" | "notify" | "hotkeys" | "privacy" | "advanced" | "backup" | "about";
/** Trang có sẵn, hoặc id trang mới của một tính năng (settings-tabs/index.ts). */
type Page = CorePage | (string & {});
interface NavItem { id: Page; group: SettingsGroup; icon: string | React.ComponentType<{ size: number }>; vi: string; en: string; hue: Hue }
/** Mỗi mục có ô icon màu riêng như Cài đặt của iPhone: nhìn màu là nhận ra trang. Nhóm của từng trang: settings-model.ts (GROUP_OF_PAGE). */
const CORE_NAV: Array<Omit<NavItem, "group" | "hue"> & { id: CorePage }> = [
  { id: "general", icon: "gear", vi: "Chung", en: "General" },
  { id: "features", icon: "grid", vi: "Tính năng", en: "Features" },
  { id: "backup", icon: "download", vi: st("vi", "page.backup"), en: st("en", "page.backup") },
  { id: "appearance", icon: "palette", vi: st("vi", "page.appearance"), en: st("en", "page.appearance") },
  { id: "assistant", icon: "chat", vi: "Trợ lý", en: "Assistant" },
  { id: "voice", icon: "mic", vi: "Giọng nói", en: "Voice" },
  { id: "notify", icon: "bell", vi: "Thông báo & tập trung", en: "Notifications & focus" },
  { id: "hotkeys", icon: "keyboard", vi: st("vi", "page.hotkeys"), en: st("en", "page.hotkeys") },
  { id: "privacy", icon: "shield", vi: "Riêng tư & dữ liệu", en: "Privacy & data" },
  { id: "advanced", icon: "tools", vi: st("vi", "page.advanced"), en: st("en", "page.advanced") },
  { id: "about", icon: "sparkle", vi: st("vi", "page.about"), en: st("en", "page.about") },
];
/** Trang mới của tính năng (id không trùng trang có sẵn); tab trùng id trang có sẵn thì chèn vào cuối trang đó. */
const EXT_PAGES = SETTINGS_TABS.filter((x) => !CORE_NAV.some((n) => n.id === x.id));
const NAV: NavItem[] = [
  ...CORE_NAV.map((n) => ({ ...n, group: groupOf(n.id), hue: PAGE_HUES[n.id] ?? FALLBACK_HUE })),
  ...EXT_PAGES.map((x) => ({ id: x.id, group: groupOf(x.id, x.group), icon: x.icon, vi: tr("vi", x.label), en: tr("en", x.label), hue: [x.c1, x.c2] as Hue })),
];
const GROUPED = navGroups(NAV);

/** Kéo thử Liquid Glass: đổi biến CSS của khung xem trước trực tiếp (không dựng lại trang) và báo island
 *  đổi theo ngay, tối đa một lần mỗi khung hình. */
const glassDraft: Record<string, number> = {};
let glassRaf = 0;
function previewGlass(key: "glassBlur" | "glassTint" | "glassShine", n: number) {
  const el = document.querySelector<HTMLElement>(".gp-island");
  if (el) el.style.setProperty(key === "glassBlur" ? "--g-blur" : key === "glassTint" ? "--g-tint" : "--g-shine", key === "glassBlur" ? `${n}px` : key === "glassTint" ? `${n}%` : String(n / 100));
  glassDraft[key] = n;
  if (!glassRaf) glassRaf = requestAnimationFrame(() => { glassRaf = 0; void window.island.invoke("glass:preview", { ...glassDraft }); });
}

/** Xem trước Liquid Glass: một island thu nhỏ trên nền ảnh màu, dùng đúng biến CSS như island thật. */
function GlassPreview({ on, blur, tint, shine }: { on: boolean; blur: number; tint: number; shine: number }) {
  return (
    <div className="gp" aria-hidden="true">
      <div className={`gp-island ${on ? "glass" : ""}`} style={{ ["--g-blur" as string]: `${blur}px`, ["--g-tint" as string]: `${tint}%`, ["--g-shine" as string]: String(shine / 100) }}>
        <span className="gp-art" />
        <span className="gp-tx"><b>Entropy</b><i>Beach Bunny</i></span>
        <span className="gp-wave"><i /><i /><i /><i /><i /></span>
      </div>
    </div>
  );
}

/** Tìm phần tử hàng theo khóa neo ("x" hoặc "x#2") trong trang đang hiện. */
function findRow(anchor: string): HTMLElement | null {
  const { sid, nth } = parseAnchor(anchor);
  return document.querySelectorAll<HTMLElement>(`[data-sid="${CSS.escape(sid)}"]`)[nth - 1] ?? null;
}

export function Settings() {
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState("");
  const [key, setKey] = useState("");
  const [page, setPage] = useState<Page>(() => (NAV.some((n) => `#${n.id}` === location.hash) ? (location.hash.slice(1) as Page) : "general"));
  const [models, setModels] = useState<Array<{ id: string; name: string }>>([]);
  const [welcome, setWelcome] = useState(location.hash === "#welcome");
  const [cli, setCli] = useState<{ found: boolean; version?: string; path?: string } | null>(null);
  const [voice, setVoice] = useState<{ ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string; gpu?: { nvidia: boolean; installed: boolean; failed: boolean }; active?: { model: string; gpu: boolean } | null; info?: { items: Array<{ name: string; size: string; from: string }>; dir: string; total?: string } } | null>(null);
  const refreshVoice = () => window.island.invoke<NonNullable<typeof voice>>("voice:status").then(setVoice);
  const [tts, setTts] = useState<{ ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string; info?: { items: Array<{ name: string; size: string; from: string }>; dir: string } } | null>(null);
  const [ttsTest, setTtsTest] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState("");
  const [advanced, setAdvancedState] = useState(() => readAdvanced(typeof localStorage === "undefined" ? null : localStorage));
  const [query, setQuery] = useState("");
  const [sections, setSections] = useState<SettingsSection[] | null>(null);
  const [jump, setJump] = useState<string | null>(null);
  const [flow, setFlow] = useState<ResetFlow>({ phase: "idle" });
  const pane = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const load = () => window.island.invoke<Data>("settings:get").then((x) => { setD(x); setLoadErr(""); }, (e: unknown) => setLoadErr(String((e as Error)?.message ?? e)));
  useEffect(() => { void window.island.invoke<{ found: boolean; version?: string; path?: string }>("assistant:cli-status").then(setCli); void window.island.invoke("voice:status").then(setVoice); void window.island.invoke("tts:status").then(setTts); return window.island.onVoice((ev) => { if (ev.type === "voice") { setVoice((v) => ({ ...v, ...ev.status })); if (!ev.status.installing) void refreshVoice(); } if (ev.type === "tts") setTts((v) => ({ ...v, ...ev.status })); }); }, []);
  useEffect(() => { void load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, []);
  // Cửa sổ đang mở mà được gọi lại với "#welcome": mở hướng dẫn làm quen.
  useEffect(() => window.island.onRoute((h) => { if (h === "#welcome") setWelcome(true); else if (NAV.some((n) => `#${n.id}` === h)) { setQuery(""); setPage(h.slice(1) as Page); } }), []);
  useEffect(() => { document.body.classList.toggle("glass", !!d?.settings.glass); }, [d?.settings.glass]);
  // Đổi trang: về đầu trang và bỏ thông báo của trang trước (trước đây giữ nguyên vị trí cuộn của trang cũ).
  useEffect(() => { pane.current?.scrollTo(0, 0); setMsg(""); }, [page]);
  useEffect(() => { api("platform").info().then((i) => setVersion(i?.version ?? ""), () => undefined); }, []);
  // Danh mục mục có thể đặt lại / từ khóa do main (ui-cfg) cung cấp; chưa có kênh thì bỏ qua êm.
  useEffect(() => { if (cfgApi.available()) cfgApi.sections().then(setSections, () => setSections([])); }, []);
  // Scheme sáng/tối và cỡ chữ của Cài đặt (fragment "ui"; island KHÔNG đổi theo scheme).
  const ui = (d?.settings.features?.ui ?? {}) as { scheme?: string; textScale?: number };
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const root = document.documentElement;
      root.dataset.scheme = resolveScheme(ui.scheme, !!mq?.matches);
      const t = textScaleOf(ui.textScale);
      root.style.setProperty("--ai-text-scale", String(t.scale));
      if (t.big) root.dataset.textBig = "1"; else delete root.dataset.textBig;
    };
    apply();
    mq?.addEventListener?.("change", apply);
    return () => mq?.removeEventListener?.("change", apply);
  }, [ui.scheme, ui.textScale]);
  // Ctrl+F: tới ô tìm kiếm.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Nhảy tới mục từ kết quả tìm kiếm: cuộn, đưa focus vào hàng và đánh dấu 2,5 giây.
  useEffect(() => {
    if (jump === null) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const el = jump ? findRow(jump) : null;
    if (el) {
      el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); el.classList.add("hit");
      t = setTimeout(() => el.classList.remove("hit"), 2500);
    } else titleRef.current?.focus();
    setJump(null);
    return () => { clearTimeout(t); el?.classList.remove("hit"); };
  }, [jump, page, d]);

  const searching = query.trim() !== "";
  const L: Lang = d?.settings.language ?? "vi";
  const vi = L === "vi";
  const ts = (k: SKey, v?: Record<string, string | number>) => st(L, k, v);
  const setAdvanced = (on: boolean) => { setAdvancedState(on); writeAdvanced(typeof localStorage === "undefined" ? null : localStorage, on); };

  if (!d && loadErr) return <div className="eb-wrap"><ErrorState title={st("vi", "state.loadFail")} detail={loadErr} fix={st("vi", "state.loadFix")} retryLabel={st("vi", "state.retry")} onRetry={() => void load()} /></div>;
  if (!d) return <div className="boot" role="status"><Skeleton rows={5} label={st("vi", "state.loading")} /></div>;
  const s = d.settings;
  const HOTKEYS = { hotkey: vi ? "Bung/thu" : "Toggle", launcherHotkey: "Launcher", liveHotkey: vi ? "Nói trực tiếp" : "Talk live", assistantHotkey: vi ? "Mở trợ lý" : "Open assistant", voiceHotkey: vi ? "Nói" : "Voice" } as const;
  const hotkeyOthers = (self: keyof typeof HOTKEYS) => (Object.keys(HOTKEYS) as Array<keyof typeof HOTKEYS>).filter((k) => k !== self && s[k]).map((k) => ({ label: HOTKEYS[k], v: s[k] }));
  const failText = (e: unknown) => String((e as Error)?.message ?? e);
  /** "Mặc định: …" cho hàng có khóa trong CORE_DEFAULTS. */
  const W = { on: ts("def.on"), off: ts("def.off"), empty: ts("def.empty") };
  const dv = (k: DefaultKey, unit?: string, labels?: Record<string, string>) => ts("def.label", { v: fmtDefault(CORE_DEFAULTS[k], W, unit, labels) });
  const dh = (k: DefaultKey) => ts("def.label", { v: fmtHotkeyDefault(String(CORE_DEFAULTS[k]), W) });
  const set = async (patch: Partial<S>) => {
    try {
      const r = await window.island.invoke<{ restartNeeded: boolean }>("settings:set", patch);
      if (r?.restartNeeded) setMsg(vi ? "Đổi cổng cần khởi động lại app." : "Changing the port needs an app restart.");
    } catch (e) {
      setMsg(`${vi ? "Không lưu được cài đặt:" : "Could not save the setting:"} ${failText(e)}`);
    }
    void load();
  };
  /** Chạy một việc lâu (cài hook, lưu key, đọc thử…): khóa nút trong lúc chạy, lỗi hiện ở đầu trang thay vì im lặng. */
  const run = async (id: string, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(id);
    try { await fn(); } catch (e) { setMsg(failText(e)); } finally { setBusy(""); }
  };
  const hook = (fn: "install" | "uninstall") => run(`hook:${fn}`, async () => {
    const r = await window.island.invoke<{ ok: boolean; message: string }>(`hooks:${fn}`, s.approveFromIsland);
    setMsg(r.message); void load();
  });
  const saveKey = () => run("key", async () => {
    const r = await window.island.invoke<{ ok: boolean; message?: string }>("assistant:set-key", key.trim());
    setMsg(r.ok ? (vi ? "Đã lưu key." : "Key saved.") : r.message ?? "!"); setKey(""); void load();
  });
  const working = vi ? "Đang chạy…" : "Working…";
  const pctOf = (p?: { step: string; pct: number }) => Math.round(p?.pct ?? 0);
  if (welcome) return <Onboarding d={d} reload={load} done={async () => { await set({ onboarded: true }); location.hash = ""; setWelcome(false); }} />;

  // ---- đặt lại, xuất/nhập cấu hình (lớp cfgApi; không đường dẫn tùy ý lên main) ----
  const cfgOn = cfgApi.available();
  const cfgFail = (e: unknown, fallback: "reset.failed" | "backup.failed") => {
    const k = cfgErrKind(e);
    return k.kind === "unsupported" ? ts(fallback === "reset.failed" ? "reset.unsupported" : "backup.unsupported") : k.kind === "bad-json" ? ts("backup.importBad") : k.kind === "too-big" ? ts("backup.importBig") : ts(fallback, { err: k.message });
  };
  const sectionIds = new Set((sections ?? []).map((x) => x.id));
  const canReset = (id: string) => cfgOn && (sectionIds.size === 0 || sectionIds.has(id));
  const resetPage = (id: string, name: string) => run(`reset:${id}`, async () => {
    try { await cfgApi.resetSection(id); setMsg(ts("reset.sectionDone", { name })); void load(); } catch (e) { setMsg(cfgFail(e, "reset.failed")); }
  });
  const doExport = () => run("export", async () => {
    try { const text = await cfgApi.exportJson(); const name = exportFileName(); downloadText(name, text); setMsg(ts("backup.exportDone", { name })); } catch (e) { setMsg(cfgFail(e, "backup.failed")); }
  });
  const doImport = (f: File) => run("import", async () => {
    try {
      if (f.size > IMPORT_MAX_BYTES) { setMsg(ts("backup.importBig")); return; }
      const r = await cfgApi.importJson(await f.text());
      setMsg(`${ts("backup.importReport", { a: r.accepted, s: r.skippedCount })}${r.skipped.length ? ` ${ts("backup.importSkipped", { list: r.skipped.slice(0, 8).join(", ") })}` : ""}`);
      void load();
    } catch (e) { setMsg(cfgFail(e, "backup.failed")); }
  });
  const flowDispatch = (e: Parameters<typeof resetFlowReducer>[1]) => setFlow((f) => resetFlowReducer(f, e));
  const confirmResetAll = async () => {
    setFlow({ phase: "running" });
    const end = await runResetAll({ phase: "confirming" }, cfgApi);
    if (end.phase === "done") { setFlow({ phase: "idle" }); setMsg(ts("reset.allDone")); void load(); } else setFlow(end);
  };

  const tabProps: SettingsTabProps = {
    settings: s as unknown as SettingsTabProps["settings"], lang: L, t: (k) => tr(L, k), setMsg, reload: () => void load(),
    setFeature: async (ns, patch) => { await set({ features: { [ns]: patch } } as Partial<S>); },
  };
  const hotkeyRows = (
    <>
      <Row note title={vi ? "Mặc định dùng Ctrl + Alt + phím ít bị trùng. Bấm vào ô rồi nhấn tổ hợp phím để đổi; Esc để hủy, Backspace hoặc nút xóa để bỏ phím tắt." : "Defaults use Ctrl + Alt + a rarely used key. Click a box and press a key combo to change it; Esc cancels, Backspace or the clear button removes the shortcut."} />
      {!!d.hotkeyFailed?.length && <Row title={vi ? "Có phím tắt không dùng được" : "Some shortcuts don't work"} desc={vi ? `${d.hotkeyFailed.map((k) => prettyAccelerator(k)).join(", ")} đang bị ứng dụng khác chiếm. Ô màu đỏ bên dưới: hãy chọn tổ hợp khác.` : `${d.hotkeyFailed.map((k) => prettyAccelerator(k)).join(", ")} is taken by another app. Pick another combo in the red box below.`} />}
      {/Windows/.test(navigator.userAgent) && <Row title={vi ? "Nhấn Ctrl hai lần để bung / thu" : "Double-tap Ctrl to toggle"} kw="double ctrl|ctrl hai lan" def={dv("doubleCtrl")} desc={vi ? "Nhấn rồi thả Ctrl hai lần thật nhanh. Cần một tiến trình nền nhỏ (~70 MB RAM), nên mặc định tắt." : "Press and release Ctrl twice quickly. Needs a small background process (~70 MB RAM), so it is off by default."}><Toggle on={s.doubleCtrl === true} onChange={(v) => set({ doubleCtrl: v })} label="double-ctrl" /></Row>}
      <Row title={vi ? "Bung / thu island" : "Toggle island"} desc={vi ? "Mở rộng hoặc thu gọn island từ bất kỳ ứng dụng nào." : "Open or close the island from any app."} def={dh("hotkey")}><HotkeyInput v={s.hotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("hotkey")} onChange={(v) => set({ hotkey: v })} /></Row>
      <Row title={vi ? "Mở trợ lý" : "Open assistant"} desc={vi ? "Mở khung trò chuyện với trợ lý Claude." : "Open the Claude assistant chat."} def={dh("assistantHotkey")}><HotkeyInput v={s.assistantHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("assistantHotkey")} onChange={(v) => set({ assistantHotkey: v })} /></Row>
      <Row title={vi ? "Nói chuyện trực tiếp với AI" : "Talk live with AI"} def={dh("liveHotkey")} desc={vi ? `Mở ngay chế độ nói chuyện bằng giọng với AI (mic mở liên tục).${s.liveHotkey ? "" : " Mặc định để trống để không vô tình bật mic; gợi ý: Ctrl + Alt + Shift + L."}` : `Jump straight into a voice conversation (the mic stays on).${s.liveHotkey ? "" : " Empty by default so the mic never opens by accident; try Ctrl + Alt + Shift + L."}`}><HotkeyInput v={s.liveHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("liveHotkey")} onChange={(v) => set({ liveHotkey: v })} /></Row>
      <Row title={vi ? "Nói để ra lệnh" : "Push to talk"} def={dh("voiceHotkey")} desc={vi ? "Mic chỉ mở khi bạn bấm, tự đóng khi bạn ngừng nói." : "The mic opens only when you press, closes when you stop talking."}><HotkeyInput v={s.voiceHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("voiceHotkey")} onChange={(v) => set({ voiceHotkey: v })} /></Row>
      <Row title={vi ? "Tìm nhanh (launcher)" : "Quick search (launcher)"} desc={vi ? "Mở ô tìm nhanh ứng dụng, tệp và lệnh." : "Open the quick search for apps, files and commands."} def={dh("launcherHotkey")}><HotkeyInput v={s.launcherHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("launcherHotkey")} onChange={(v) => set({ launcherHotkey: v })} /></Row>
    </>
  );
  const pages: Record<CorePage, React.ReactNode> = {
    general: (
      <>
        <Group title={vi ? "Ngôn ngữ" : "Language"}>
          <Row title={vi ? "Ngôn ngữ" : "Language"} kw="language|tieng viet|english" def={dv("language", undefined, { vi: "Tiếng Việt", en: "English" })} desc={s.languageAuto ? (vi ? "Theo ngôn ngữ hiển thị của Windows: tiếng Việt nếu Windows ưu tiên tiếng Việt, còn lại tiếng Anh." : "Follows Windows' display language: Vietnamese if Windows prefers it, English otherwise.") : (vi ? "Ngôn ngữ của toàn bộ giao diện app." : "The language of the whole app interface.")}>
            <select value={s.languageAuto ? "system" : s.language} onChange={(e) => set(e.target.value === "system" ? { languageAuto: true } : { language: e.target.value as Lang, languageAuto: false })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </Row>
        </Group>
        <Group title={vi ? "Hiển thị & khởi động" : "Display & startup"}>
          <Row title={vi ? "Màn hình hiển thị" : "Display"} desc={vi ? "Màn hình đặt island." : "Which screen hosts the island."} def={dv("display", undefined, { primary: vi ? "Màn hình chính" : "Primary" })}>
            <select value={String(s.display)} onChange={(e) => set({ display: e.target.value === "primary" || e.target.value === "cursor" ? e.target.value : Number(e.target.value) })}>
              <option value="primary">{vi ? "Màn hình chính" : "Primary"}</option><option value="cursor">{vi ? "Màn hình có chuột" : "Cursor display"}</option>
              {d.displays.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Row>
          <Row title={vi ? "Khởi động cùng hệ điều hành" : "Start with the OS"} kw="autostart|startup" desc={vi ? "Tự mở Agent Island khi bạn đăng nhập Windows." : "Open Agent Island automatically when you sign in to Windows."} def={dv("autostart")}><Toggle on={s.autostart} onChange={(v) => set({ autostart: v })} label="autostart" /></Row>
          {/Mac/.test(navigator.userAgent) && <Row title={vi ? "Độ lệch tai thỏ (macOS)" : "Notch offset (macOS)"} desc={vi ? "Hạ island xuống để né tai thỏ của màn hình." : "Lower the island to clear the display notch."} def={dv("notchOffset", "px")}><Num v={s.notchOffset} set={(n) => set({ notchOffset: n })} unit="px" /></Row>}
        </Group>
      </>
    ),
    appearance: (
      <>
        <Group title={vi ? "Chủ đề" : "Theme"}>
          <Row title={vi ? "Chủ đề màu" : "Theme"} kw="theme|colour|color|mau" desc={vi ? "Bảng màu của island; chọn là đổi ngay." : "The island's colour palette; picking applies at once."} def={dv("theme", undefined, { classic: themeOf("classic")[L] })} stack><ThemePicker value={s.theme} lang={L} onPick={(id) => set({ theme: id })} /></Row>
        </Group>
        <Group title="Liquid Glass">
          <Row title={vi ? "Xem trước" : "Preview"} stack><GlassPreview on={s.glass} blur={s.glassBlur} tint={s.glassTint} shine={s.glassShine} /></Row>
          <Row title={vi ? "Hiệu ứng kính lỏng" : "Liquid Glass effect"} kw="glass|kinh|blur|trong suot" def={dv("glass")} desc={vi ? "Island trong mờ, viền phản quang và ánh sáng chuyển động nhẹ phía sau, giống iOS." : "Translucent island, specular rim and a soft moving light field, like iOS."}>
            <Toggle on={s.glass} onChange={(v) => set({ glass: v })} label="Liquid Glass" />
          </Row>
          {s.glass && <>
            <Row title={vi ? "Độ nhòe ánh sáng" : "Light blur"} def={dv("glassBlur", " px")} desc={vi ? "Ánh sáng phía sau lớp kính mềm hay sắc." : "How soft the light behind the glass is."}>
              <Slider v={s.glassBlur} min={0} max={40} unit=" px" label="blur" onPreview={(n) => previewGlass("glassBlur", n)} onCommit={(n) => set({ glassBlur: n })} />
            </Row>
            <Row title={vi ? "Độ đậm của kính" : "Glass opacity"} def={dv("glassTint", "%")} desc={vi ? "Thấp: trong hơn, thấy nền phía sau. Cao: dễ đọc hơn." : "Low: more see-through. High: easier to read."}>
              <Slider v={s.glassTint} min={35} max={100} unit="%" label="opacity" onPreview={(n) => previewGlass("glassTint", n)} onCommit={(n) => set({ glassTint: n })} />
            </Row>
            <Row title={vi ? "Độ phản quang viền" : "Rim highlight"} def={dv("glassShine", "%")} desc={vi ? "Độ sáng của viền phản quang quanh island." : "How bright the specular rim around the island is."}>
              <Slider v={s.glassShine} min={0} max={100} unit="%" label="shine" onPreview={(n) => previewGlass("glassShine", n)} onCommit={(n) => set({ glassShine: n })} />
            </Row>
            <Row title={vi ? "Khôi phục mặc định" : "Reset to defaults"} desc={vi ? "Chỉ đặt lại ba thanh trượt kính bên trên." : "Only resets the three glass sliders above."}><button onClick={() => set({ glassBlur: CORE_DEFAULTS.glassBlur, glassTint: CORE_DEFAULTS.glassTint, glassShine: CORE_DEFAULTS.glassShine })}>{vi ? "Mặc định" : "Defaults"}</button></Row>
          </>}
          <Row title={vi ? "Màu theo ảnh bìa" : "Tint from album art"} def={dv("artTint")} desc={vi ? "Khi đang phát nhạc/video, island và thẻ nhạc lấy màu từ ảnh bìa." : "While media plays, the island and media card take colour from the artwork."}>
            <Toggle on={s.artTint} onChange={(v) => set({ artTint: v })} label="art tint" />
          </Row>
        </Group>
        <Group title="Island">
          <Row title={vi ? "Rê chuột để bung" : "Open on hover"} kw="hover" def={dv("openOnHover")} desc={vi ? "Tắt: bấm vào viên thuốc mới bung, rời chuột thì thu lại." : "Off: click the pill to open it; it closes when the pointer leaves."}>
            <Toggle on={s.openOnHover} onChange={(v) => set({ openOnHover: v })} label="hover" />
          </Row>
          <Row title={vi ? "Bấm xuyên qua viên thuốc" : "Click through the pill"} kw="pass-through|click through" def={dv("passThrough")} desc={s.openOnHover ? (vi ? "Khi thu gọn, cú bấm đi xuống cửa sổ bên dưới (ví dụ tab trình duyệt); dừng chuột trên island ~0,4 s để bung." : "While closed, clicks go to the window below (a browser's tabs); rest the pointer ~0.4 s to open.") : (vi ? "Cần bật “Rê chuột để bung”." : "Needs “Open on hover”.")}>
            <Toggle on={s.openOnHover && s.passThrough} disabled={!s.openOnHover} onChange={(v) => { if (s.openOnHover) void set({ passThrough: v }); }} label="pass-through" />
          </Row>
          <Row title={vi ? "Hoạt ảnh" : "Motion"} kw="animation|reduced motion|giam chuyen dong" def={dv("motion", undefined, { system: vi ? "Theo Windows" : "Same as Windows" })} desc={vi ? "“Theo Windows” giảm hoạt ảnh khi tắt Hiệu ứng hoạt ảnh trong Windows." : "“Same as Windows” reduces motion when Windows' animation effects are off."}>
            <select value={s.motion} onChange={(e) => set({ motion: e.target.value as S["motion"] })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="reduced">{vi ? "Giảm" : "Reduced"}</option><option value="full">{vi ? "Đầy đủ" : "Full"}</option>
            </select>
          </Row>
          <Row title={vi ? "Tab trên island" : "Island tabs"} desc={vi ? "Thứ tự và tab hiện trên thanh dưới. Tab chỉ có khi có dữ liệu (Agent, Clipboard, Kệ) vẫn chờ tới lúc đó." : "Order and which tabs show in the bottom bar. Tabs that need content (Agents, Clipboard, Shelf) still wait for it."} stack>
            <TabsEditor lang={L} order={s.tabOrder} hidden={s.hiddenTabs} onChange={(p) => void set(p)} />
          </Row>
        </Group>
      </>
    ),
    features: (
      <Group title={vi ? "Bật / tắt chức năng" : "Turn features on / off"}>
        {MODULES.filter((m) => !m.ext || d.moduleInfo[m.id]).map((m) => {
          const info = d.moduleInfo[m.id];
          return (
            <Row key={m.id} icon={<AppIcon id={m.id} />} title={m[L]} tip={info?.permissions.length ? `${vi ? "Quyền" : "Permissions"}: ${info.permissions.join("; ")}` : undefined} desc={<>{m.desc[L]}{info?.status === "error" && <span className="badge err" role="alert"><Icon name="warn" size={12} />{info.error}</span>}</>}>
              <Toggle on={s.modules[m.id] !== false} onChange={(v) => set({ modules: { ...s.modules, [m.id]: v } })} label={m[L]} />
            </Row>
          );
        })}
        {Object.entries(d.featureErrors ?? {}).map(([id, err]) => <Row key={`fe-${id}`} title={id} desc={<span className="badge err" role="alert"><Icon name="warn" size={12} />{err}</span>} />)}
      </Group>
    ),
    assistant: (
      <>
        <Group title={vi ? "Kết nối Claude" : "Claude connection"}>
          <Row title={vi ? "Cách kết nối" : "Connection"} def={dv("assistantProvider", undefined, { cli: "CLI" })} desc={vi ? "CLI dùng tài khoản Claude đã đăng nhập trên máy, không cần API key." : "CLI uses the Claude account you are signed in with; no API key needed."}>
            <div className="seg" role="group" aria-label={vi ? "Cách kết nối" : "Connection"}><button className={s.assistantProvider === "cli" ? "on" : ""} aria-pressed={s.assistantProvider === "cli"} onClick={() => set({ assistantProvider: "cli" })}>CLI</button><button className={s.assistantProvider === "api" ? "on" : ""} aria-pressed={s.assistantProvider === "api"} onClick={() => set({ assistantProvider: "api" })}>API key</button></div>
          </Row>
          {s.assistantProvider === "cli" ? (
            <>
              <Row title="Claude CLI" desc={vi ? "Chạy ở thư mục trung lập, tắt công cụ và MCP, không lưu phiên, không hiện như một agent." : "Runs in a neutral folder, tools and MCP off, no saved session, never shown as an agent."}>
                {cli === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : cli.found ? <Ok>{vi ? "Đã kết nối" : "Connected"}{cli.version ? ` · ${cli.version}` : ""}</Ok> : <span className="err">{vi ? "Không thấy lệnh `claude`" : "`claude` not found"}</span>}
              </Row>
              <Row title="Model" def={dv("assistantModel", undefined, { "": vi ? "Mặc định của Claude CLI" : "Claude CLI default" })} desc={vi ? "Model Claude dùng để trả lời." : "The Claude model used to answer."}>
                <select value={s.assistantModel} onChange={(e) => set({ assistantModel: e.target.value })}>
                  <option value="">{vi ? "Mặc định của Claude CLI" : "Claude CLI default"}</option>
                  <option value="claude-fable-5-2">Fable 5.2 — {vi ? "mạnh nhất" : "most capable"}</option>
                  <option value="claude-opus-5-5">Opus 5.5</option>
                  <option value="claude-sonnet-5-5">Sonnet 5.5 — {vi ? "cân bằng" : "balanced"}</option>
                  <option value="claude-haiku-5-5">Haiku 5.5 — {vi ? "nhanh, rẻ nhất" : "fastest, cheapest"}</option>
                  {s.assistantModel && !["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].includes(s.assistantModel) && <option value={s.assistantModel}>{s.assistantModel}</option>}
                </select>
              </Row>
              <Row title={vi ? "Cho phép tra web (chỉ đọc)" : "Allow read-only web search"} def={dv("assistantWeb")} desc={vi ? "Dùng khi trả lời và cho lịch “hỏi Claude”. Mặc định tắt." : "Used for answers and scheduled asks. Off by default."}><Toggle on={s.assistantWeb} onChange={(v) => set({ assistantWeb: v })} label="web" /></Row>
            </>
          ) : (
            <>
              <Row title="API key" desc={d.hasApiKey ? (vi ? "Đã lưu, mã hóa bằng kho khóa của hệ điều hành." : "Stored, encrypted by the OS keystore.") : (vi ? "Chưa có. Dùng API tính phí riêng, chỉ gửi câu hỏi tới api.anthropic.com." : "None yet. Billed API; only your question goes to api.anthropic.com.")}>
                <div className="inline">
                  <input type="password" placeholder="sk-ant-…" aria-label="API key" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && key.trim()) void saveKey(); }} />
                  <button disabled={!key.trim() || busy === "key"} onClick={() => void saveKey()}>{busy === "key" ? working : (vi ? "Lưu" : "Save")}</button>
                  {d.hasApiKey && <ConfirmButton label={vi ? "Xóa" : "Remove"} confirm={vi ? "Xóa key?" : "Remove key?"} onConfirm={async () => { await window.island.invoke("assistant:set-key", null); void load(); }} />}
                </div>
              </Row>
              <Row title="Model" desc={vi ? "Model lấy từ API key của bạn; bấm Tải danh sách để chọn." : "Models come from your API key; press Load to pick one."}>
                <div className="inline">
                  <select value={s.assistantModel} onChange={(e) => set({ assistantModel: e.target.value })}>
                    <option value="">{vi ? "(model đầu tiên từ API)" : "(first model from API)"}</option>
                    {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    {s.assistantModel && !models.some((m) => m.id === s.assistantModel) && <option value={s.assistantModel}>{s.assistantModel}</option>}
                  </select>
                  <button disabled={!d.hasApiKey || busy === "models"} title={d.hasApiKey ? undefined : (vi ? "Cần lưu API key trước." : "Save an API key first.")} onClick={() => void run("models", async () => { const r = await window.island.invoke<{ ok: boolean; models?: Array<{ id: string; name: string }>; message?: string }>("assistant:models"); if (r.ok) setModels(r.models ?? []); else setMsg(r.message ?? "!"); })}>{busy === "models" ? (vi ? "Đang tải…" : "Loading…") : (vi ? "Tải danh sách" : "Load")}</button>
                </div>
              </Row>
            </>
          )}
          <Row title={vi ? "Kèm trạng thái agent" : "Include agent status"} def={dv("assistantWithAgents")} desc={vi ? "Gửi kèm tình trạng các phiên Claude/Codex để trợ lý trả lời được “agent đang làm gì”." : "Send your Claude/Codex session status so the assistant can answer about them."}><Toggle on={s.assistantWithAgents !== false} onChange={(v) => set({ assistantWithAgents: v })} label="agents" /></Row>
          <Row title={vi ? "Giới hạn token / ngày" : "Daily token limit"} def={dv("assistantDailyTokens")} desc={vi ? "0 = không giới hạn." : "0 = unlimited."}><Num v={s.assistantDailyTokens} min={0} set={(n) => set({ assistantDailyTokens: n })} /></Row>
        </Group>
        <Group title={vi ? "Hook Claude Code" : "Claude Code hook"}>
          <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Hook nằm trong ~/.claude/settings.json, có sao lưu, giữ nguyên hook của bạn." : "Lives in ~/.claude/settings.json, backed up, your hooks are kept."}>
            {d.hooks.error ? <span className="err">{d.hooks.error}</span> : d.hooks.installed ? <Ok>{vi ? "Đã cài" : "Installed"}</Ok> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
          </Row>
          <Row title={vi ? "Cài đặt hook" : "Manage hook"} desc={vi ? "Phiên Claude đang mở cần khởi động lại sau khi cài." : "Restart open Claude sessions after installing."}>
            <div className="inline"><button className="pri" disabled={!!busy} aria-busy={busy === "hook:install" || undefined} onClick={() => void hook("install")}>{busy === "hook:install" ? working : d.hooks.installed ? (vi ? "Cài lại / cập nhật" : "Reinstall / update") : (vi ? "Cài hook" : "Install hook")}</button>{(d.hooks.installed || !!d.hooks.error) && <ConfirmButton className="" disabled={!!busy} label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Gỡ hook?" : "Remove hook?"} onConfirm={() => hook("uninstall")} />}</div>
          </Row>
          <Row title={vi ? "Allow / Deny ngay trên island" : "Allow / Deny on the island"} def={dv("approveFromIsland")} desc={vi ? "Mặc định tắt (chỉ đọc). Bật xong bấm “Cài lại / cập nhật”." : "Off by default (read-only). After enabling press “Reinstall / update”."}><Toggle on={s.approveFromIsland} onChange={(v) => set({ approveFromIsland: v })} label="approve" /></Row>
        </Group>
      </>
    ),
    voice: (
      <>
      <Group title={vi ? "Nhận dạng giọng nói" : "Speech recognition"}>
        <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Chạy hoàn toàn trên máy (whisper.cpp). Âm thanh không gửi đi và bị xóa ngay sau khi nhận dạng." : "Runs fully on this PC (whisper.cpp). Audio is never sent and deleted right after."}>
          {voice === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : voice.ready ? <Ok>{voice.active ? `${voice.active.model} · ${voice.active.gpu ? "GPU" : "CPU"}` : (vi ? "Đã cài" : "Installed")}</Ok> : voice.installing ? <span className="muted" role="status">{vi ? "Đang tải…" : "Downloading…"}</span> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
        </Row>
        <Row title={vi ? "Chất lượng" : "Quality"} def={dv("voiceQuality", undefined, { auto: vi ? "Tự động" : "Automatic" })} desc={vi ? "Chính xác: nghe đúng dấu và từ hơn hẳn, cần GPU NVIDIA để nhanh (~0,5–1 s mỗi câu; CPU ~20 s). Nhanh: nhẹ, hay sai dấu khi mic nhỏ hoặc ồn." : "Accurate: far fewer mistakes, needs an NVIDIA GPU to be fast (~0.5–1 s per sentence; CPU ~20 s). Fast: light, more errors with quiet or noisy mics."}>
          <select value={s.voiceQuality} onChange={(e) => void set({ voiceQuality: e.target.value as S["voiceQuality"] }).then(refreshVoice)}>
            <option value="auto">{vi ? "Tự động" : "Automatic"}</option>
            <option value="accurate">{vi ? "Chính xác (large-v3-turbo)" : "Accurate (large-v3-turbo)"}</option>
            <option value="fast">{vi ? "Nhanh (small)" : "Fast (small)"}</option>
          </select>
        </Row>
        {voice?.gpu?.nvidia && <Row title={vi ? "Tăng tốc bằng GPU NVIDIA" : "NVIDIA GPU acceleration"} def={dv("voiceGpu")} desc={voice.gpu.failed ? <span className="err">{vi ? "GPU vừa lỗi, đang tạm dùng CPU (cập nhật driver NVIDIA rồi mở lại app)." : "The GPU failed; using CPU for now (update the NVIDIA driver, then restart the app)."}</span> : (vi ? "Dùng bản whisper.cpp CUDA khi đã tải." : "Uses the CUDA build of whisper.cpp once downloaded.")}><Toggle on={s.voiceGpu} onChange={(v) => void set({ voiceGpu: v }).then(refreshVoice)} label="gpu" /></Row>}
        {!!voice?.info?.items.length && <Row title={vi ? "Cần tải thêm" : "To download"} stack desc={<ul className="srcs">{voice.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · <span className="muted">{i.from}</span></li>)}</ul>} />}
        {!!voice?.info?.items.length && <Row title={vi ? "Tải về" : "Download"} desc={voice.error ? <span className="err">{voice.error}</span> : (vi ? "Kiểm SHA-256 từng tệp, lưu trong ~/.agent-island/voice." : "Each file is SHA-256 checked, saved in ~/.agent-island/voice.")}>
          <button className="pri" disabled={voice.installing} onClick={() => { void window.island.invoke("voice:install").catch((e: unknown) => setMsg(failText(e))); }}>{voice.installing ? (vi ? "Đang tải…" : "Downloading…") : `${voice.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}${voice.info.total ? ` (${voice.info.total})` : ""}`}</button>
        </Row>}
        {voice?.installing && <div className="srow prog-row"><Progress pct={pctOf(voice.progress)} label={voice.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} /></div>}
        <Row title={vi ? "Micro" : "Microphone"} def={dv("voiceMic")} desc={vi ? "Chọn mic gần miệng nhất (tai nghe có mic, mic rời). Mic ảo của phần mềm ghi màn hình hay “Stereo Mix” không thu giọng bạn." : "Pick the mic closest to your mouth. Virtual mics from screen recorders or “Stereo Mix” don't capture your voice."}><MicSelect value={s.voiceMic} onChange={(v) => void set({ voiceMic: v })} vi={vi} /></Row>
        <Row title={vi ? "Lọc tiếng ồn" : "Noise filter"} def={dv("voiceNoise")} desc={vi ? "Nên tắt: bộ lọc làm méo giọng nên nhận sai dấu hơn, whisper vốn chịu ồn tốt. Chỉ bật khi phòng rất ồn." : "Best off: the filter distorts speech and causes more mistakes; whisper handles noise well. Turn on only in very loud rooms."}><Toggle on={s.voiceNoise} onChange={(v) => void set({ voiceNoise: v })} label="noise" /></Row>
        <Row title={vi ? "Thử mic" : "Test the mic"} stack desc={vi ? "Nói thử một câu để xem nhận dạng đúng chưa; bấm “Nghe lại” để nghe đúng những gì mic thu được." : "Say a sentence to check recognition; “Play back” lets you hear exactly what the mic captured."}><MicTest mic={s.voiceMic} noise={s.voiceNoise} vi={vi} ready={!!voice?.ready} /></Row>
        <Row title={vi ? "Ngôn ngữ nói" : "Spoken language"} def={dv("voiceLang", undefined, { vi: "Tiếng Việt", en: "English" })} desc={vi ? "Ngôn ngữ bạn nói với trợ lý." : "The language you speak to the assistant."}><select value={s.voiceLang} onChange={(e) => set({ voiceLang: e.target.value as "vi" | "en" })}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></Row>
        {voice?.ready && <Row title={vi ? "Gỡ giọng nói" : "Remove voice"} desc={vi ? "Xóa toàn bộ ~/.agent-island/voice." : "Deletes all of ~/.agent-island/voice."}><ConfirmButton label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Xóa các tệp đã tải?" : "Delete downloaded files?"} onConfirm={async () => { try { await window.island.invoke("voice:uninstall"); } catch (e) { setMsg(failText(e)); } void refreshVoice(); }} /></Row>}
      </Group>
      <Group title={vi ? "Giọng đọc tiếng Việt (offline)" : "Vietnamese voice (offline)"}>
        <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Model Claude chỉ trả về chữ. Giọng Piper đọc chữ thành tiếng ngay trên máy, không gửi đi đâu." : "Claude returns text only. The Piper voice reads it aloud on this PC; nothing is sent anywhere."}>
          {tts === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : tts.ready ? <Ok>{vi ? "Đã cài" : "Installed"}</Ok> : tts.installing ? <span className="muted" role="status">{vi ? "Đang tải…" : "Downloading…"}</span> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
        </Row>
        {!tts?.ready && tts?.info && <Row title={vi ? "Sẽ tải về (một lần)" : "Will download (once)"} stack desc={<ul className="srcs">{tts.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · {i.from}</li>)}</ul>} />}
        <Row title={tts?.ready ? (vi ? "Nghe thử" : "Test voice") : (vi ? "Tải giọng đọc" : "Download voice")} desc={tts?.error ? <span className="err">{tts.error}</span> : ttsTest ? <span className="err">{ttsTest}</span> : (tts?.ready ? (vi ? "Phát một câu mẫu bằng giọng đọc đã cài." : "Play a sample sentence with the installed voice.") : (vi ? "Tải giọng đọc tiếng Việt một lần, chạy hoàn toàn trên máy." : "Download the Vietnamese voice once; it runs fully on this PC."))}>
          {tts?.ready
            ? <span className="inline">
                <button className="pri" disabled={busy === "tts"} aria-busy={busy === "tts" || undefined} onClick={() => void run("tts", async () => {
                  setTtsTest("");
                  const r = await window.island.invoke<{ ok: boolean; wav?: Uint8Array; message?: string }>("tts:speak", vi ? "Xin chào, mình là trợ lý Agent Island. Giọng đọc tiếng Việt đã sẵn sàng." : "Xin chào, giọng đọc tiếng Việt đã sẵn sàng.");
                  if (!r.ok || !r.wav) return setTtsTest(r.message ?? "!");
                  const url = URL.createObjectURL(new Blob([r.wav as BlobPart], { type: "audio/wav" }));
                  const a = new Audio(url); a.onended = () => URL.revokeObjectURL(url);
                  await a.play().catch((e: unknown) => { URL.revokeObjectURL(url); setTtsTest(failText(e)); });
                })}>{busy === "tts" ? (vi ? "Đang tạo…" : "Preparing…") : (vi ? "Nghe thử" : "Play")}</button>
                <ConfirmButton className="" label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Xóa giọng đọc?" : "Delete the voice?"} onConfirm={async () => { try { await window.island.invoke("tts:uninstall"); } catch (e) { setMsg(failText(e)); } void window.island.invoke("tts:status").then(setTts); }} />
              </span>
            : <button className="pri" disabled={!tts || tts.installing} onClick={() => { void window.island.invoke("tts:install").catch((e: unknown) => setMsg(failText(e))); }}>{tts?.installing ? (vi ? "Đang tải…" : "Downloading…") : tts?.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}</button>}
        </Row>
        {!tts?.ready && tts?.installing && <div className="srow prog-row"><Progress pct={pctOf(tts.progress)} label={tts.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} /></div>}
        <Row title={vi ? "Đọc to câu trả lời" : "Read answers aloud"} def={dv("speak")} desc={vi ? "Tiếng Việt dùng giọng offline bên trên; tiếng Anh dùng giọng có sẵn của Windows." : "Vietnamese uses the offline voice above; English uses the built-in Windows voice."}><Toggle on={s.speak} onChange={(v) => set({ speak: v })} label="speak" /></Row>
        <Row title={vi ? "Nói chen ngang" : "Allow interrupting"} def={dv("bargeIn")} desc={vi ? "Khi nói trực tiếp, bạn nói xen vào thì trợ lý dừng lại để nghe." : "In live mode, speaking over the assistant makes it stop and listen."}><Toggle on={s.bargeIn !== false} onChange={(v) => set({ bargeIn: v })} label="barge" /></Row>
      </Group>
      </>
    ),
    notify: (
      <>
        <Group title={vi ? "Thông báo" : "Notifications"}>
          <Row title={vi ? "Âm báo" : "Sound"} def={dv("sound")} desc={vi ? "Phát âm thanh khi agent cần bạn hoặc vừa xong việc." : "Play a sound when an agent needs you or finishes."}><Toggle on={s.sound} onChange={(v) => set({ sound: v })} label="sound" /></Row>
          <Row title={vi ? "Tự thu lại sau" : "Auto-collapse after"} def={dv("collapseSec", "s")} desc={vi ? "Island tự thu gọn sau số giây này khi có thông báo." : "The island closes itself after this many seconds on a notice."}><Num v={s.collapseSec} min={2} max={60} set={(n) => set({ collapseSec: n })} unit="s" /></Row>
          <Row title={vi ? "Coi là im lặng sau" : "Mark as silent after"} def={dv("staleSec", "s")} desc={vi ? "Phiên không có sự kiện quá lâu sẽ hiện là “im lặng”." : "Sessions with no events for this long show as “silent”."}><Num v={s.staleSec} min={30} max={1800} set={(n) => set({ staleSec: n })} unit="s" /></Row>
          <Row title={vi ? "Cảnh báo CPU từ" : "CPU alert at"} def={dv("cpuThreshold", "%")} desc={vi ? "Cảnh báo khi CPU vượt mức này." : "Alert when CPU load goes above this."}><Num v={s.cpuThreshold} min={50} max={100} set={(n) => set({ cpuThreshold: n })} unit="%" /></Row>
          <Row title={vi ? "Cảnh báo RAM từ" : "RAM alert at"} def={dv("ramThreshold", "%")} desc={vi ? "Cảnh báo khi RAM vượt mức này." : "Alert when memory use goes above this."}><Num v={s.ramThreshold} min={50} max={100} set={(n) => set({ ramThreshold: n })} unit="%" /></Row>
        </Group>
        <Group title={vi ? "Tập trung & ghi chú" : "Focus & notes"}>
          <Row title={vi ? "Phiên tập trung" : "Focus session"} def={dv("focusMinutes", vi ? "phút" : "min")} desc={vi ? "Độ dài một phiên tập trung (Pomodoro)." : "Length of one focus (Pomodoro) session."}><Num v={s.focusMinutes} min={1} max={180} set={(n) => set({ focusMinutes: n })} unit={vi ? "phút" : "min"} /></Row>
          <Row title={vi ? "Giờ nghỉ" : "Break"} def={dv("breakMinutes", vi ? "phút" : "min")} desc={vi ? "Độ dài giờ nghỉ giữa hai phiên." : "Length of the break between sessions."}><Num v={s.breakMinutes} min={1} max={60} set={(n) => set({ breakMinutes: n })} unit={vi ? "phút" : "min"} /></Row>
          <Row title={vi ? "Thư mục ghi chú" : "Notes folder"} def={dv("notesDir")} desc={vi ? "Để trống để dùng thư mục mặc định." : "Leave empty to use the default folder."} stack><TextIn v={s.notesDir} placeholder="~/Documents/AgentIsland-Notes" onCommit={(v) => set({ notesDir: v })} /></Row>
        </Group>
      </>
    ),
    hotkeys: (
      <Group title={vi ? "Phím tắt" : "Shortcuts"}>{hotkeyRows}</Group>
    ),
    privacy: (
      <>
        <Group title={vi ? "Riêng tư" : "Privacy"}>
          <Row title={vi ? "Lưu bản rút gọn của prompt" : "Keep a short prompt summary"} def={dv("storePrompt")} desc={vi ? "Tối đa 80 ký tự, đã che thông tin nhạy cảm." : "Max 80 chars, secrets redacted."}><Toggle on={s.storePrompt} onChange={(v) => set({ storePrompt: v })} label="prompt" /></Row>
          <Row title={vi ? "Chế độ riêng tư" : "Privacy mode"} def={dv("privacyMode")} desc={vi ? "Làm mờ nội dung nhạy cảm; tự bật khi mic/camera đang dùng." : "Blurs sensitive content; automatic while mic/camera is in use."}><Toggle on={s.privacyMode} onChange={(v) => set({ privacyMode: v })} label="privacy" /></Row>
          <Row title={vi ? "Ẩn island khỏi ảnh chụp / quay màn hình" : "Hide from screenshots / recordings"} def={dv("hideFromCapture")} desc={vi ? "Windows 10 2004+; hiệu quả tùy phần mềm quay." : "Windows 10 2004+; depends on the recorder."}><Toggle on={s.hideFromCapture} onChange={(v) => set({ hideFromCapture: v })} label="capture" /></Row>
          <Row title={vi ? "Giữ tệp trên Kệ khi mở lại app" : "Keep Shelf files across restarts"} def={dv("shelfKeep")} desc={vi ? "Kệ chỉ lưu đường dẫn, không sao chép tệp. Tắt: kệ trống mỗi lần mở app." : "The Shelf stores paths only, never copies. Off: the Shelf starts empty each time."}><Toggle on={s.shelfKeep} onChange={(v) => set({ shelfKeep: v })} label="shelf keep" /></Row>
        </Group>
        <PrivacyCenter
          vi={vi}
          settings={{ ...DEFAULT_PRIV_SETTINGS, ...((d?.settings.features?.priv ?? {}) as Partial<PrivSettings>) }}
          onSettings={(next) => void set({ features: { priv: { ...next } } })}
          snapshot={{ modules: s.modules, assistantProvider: s.assistantProvider, approveFromIsland: s.approveFromIsland, features: d?.settings.features ?? {} } as never}
          onGoto={(p) => { setQuery(""); setPage(p as Page); }}
        />
      </>
    ),
    advanced: (
      <>
        <Group title={ts("adv.title")}>
          <Row title={ts("adv.title")} kw="advanced|technical|ky thuat" desc={ts("adv.desc")}><Toggle on={advanced} onChange={setAdvanced} label={ts("adv.title")} /></Row>
          {!advanced && <Row note title={ts("adv.technicalOff")} />}
          <Row adv title={ts("tech.port")} kw="port" def={dv("port")} desc={ts("tech.portDesc")}><Num v={s.port} min={1024} max={65535} set={(n) => set({ port: n })} /></Row>
          <Row adv title={ts("tech.logs")} kw="logs|log folder" desc={ts("tech.logsDesc")}><button onClick={() => void api("platform")["open-logs"]().then((r) => { if (!r.ok && r.error) setMsg(r.error); }, (e: unknown) => setMsg(failText(e)))}>{ts("tech.open")}</button></Row>
        </Group>
        <Group title={vi ? "Dự án" : "Projects"}>
          <Row title={vi ? "Tên hiển thị & ẩn dự án" : "Display names & hiding"} desc={vi ? "Đặt tên ngắn gọn cho từng thư mục dự án, hoặc ẩn dự án khỏi island." : "Give each project folder a short name, or hide it from the island."} />
          {d.projects.length === 0 && <EmptyState icon="note" title={vi ? "Chưa có dự án nào." : "No projects yet."} hint={vi ? "Dự án xuất hiện ở đây sau khi một phiên Claude hoặc Codex chạy trong thư mục đó." : "A project shows up here once a Claude or Codex session has run in its folder."} />}
          {d.projects.map((p) => (
            <Row key={p} title={p} tip={p}>
              <div className="inline">
                <TextIn v={s.projectNames[p] ?? ""} placeholder={vi ? "Tên hiển thị" : "Display name"} label={`${vi ? "Tên hiển thị" : "Display name"}: ${p}`} onCommit={(v) => set({ projectNames: { ...s.projectNames, [p]: v } })} />
                <span className="muted hide-lbl">{vi ? "Ẩn" : "Hide"}</span><Toggle on={s.hiddenProjects.includes(p)} onChange={(v) => set({ hiddenProjects: v ? [...s.hiddenProjects, p] : s.hiddenProjects.filter((x) => x !== p) })} label={`${vi ? "Ẩn" : "Hide"}: ${p}`} />
              </div>
            </Row>
          ))}
        </Group>
      </>
    ),
    backup: (
      <>
        <Group title={ts("backup.group")}>
          <Row title={ts("backup.export")} kw="export|json|backup" desc={ts("backup.exportDesc")}><button disabled={!cfgOn || !!busy} aria-busy={busy === "export" || undefined} onClick={() => void doExport()}>{busy === "export" ? working : ts("backup.exportBtn")}</button></Row>
          <Row title={ts("backup.import")} kw="import|json|restore" desc={ts("backup.importDesc")}>
            <button disabled={!cfgOn || !!busy} aria-busy={busy === "import" || undefined} onClick={() => fileRef.current?.click()}>{busy === "import" ? working : ts("backup.importBtn")}</button>
          </Row>
          {!cfgOn && <Row note title={ts("backup.unsupported")} />}
        </Group>
        <Group title={ts("reset.all")}>
          <Row title={ts("reset.all")} kw="reset|factory|mac dinh" desc={ts("reset.allDesc")}><button className="danger" disabled={!cfgOn || !!busy} onClick={() => flowDispatch({ type: "open" })}>{ts("reset.all")}</button></Row>
        </Group>
      </>
    ),
    about: (
      <>
        <Group title={ts("about.name")}>
          <Row title={ts("about.name")} icon={<span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>} desc={ts("about.tagline")} />
          <Row title={ts("about.version")} desc={version ? `v${version}` : "—"} />
          <Row note title={ts("about.local")} />
        </Group>
        <Group title={ts("about.system")}>
          <Row title={ts("about.tour")} desc={vi ? "Xem lại các bước giới thiệu và thử nhanh từng tính năng." : "Replay the introduction and try each feature."}><button onClick={() => setWelcome(true)}>{ts("about.tourBtn")}</button></Row>
          <Row title={ts("about.dataFolder")} desc="~/.agent-island"><button onClick={() => window.island.invoke("open:data")}>{ts("about.open")}</button></Row>
          <Row title={ts("about.quit")} desc={vi ? "Đóng hẳn app, kể cả island." : "Close the app completely, island included."}><ConfirmButton label={ts("about.quitBtn")} confirm={ts("about.quitConfirm")} onConfirm={() => window.island.invoke("app:quit")} /></Row>
          <Row note title={ts("about.updates")} />
        </Group>
      </>
    ),
  };

  // ---- tìm kiếm ----
  const navOf = (id: string) => NAV.find((n) => n.id === id);
  const pageLabel = (id: string) => navOf(id)?.[L] ?? id;
  const buildIndex = (): SearchEntry[] => {
    const extra = sectionKeywords(sections ?? [], new Set(NAV.map((n) => n.id)));
    const out: SearchEntry[] = NAV.map((n) => pageEntry(n.id, n[L], groupLabel(L, n.group), [n.vi, n.en, ...(extra.get(n.id) ?? [])]));
    for (const id of Object.keys(pages)) out.push(...collectEntries(pages[id as CorePage], id, { Row, Group }));
    return out;
  };
  const result = searching ? searchSettings(buildIndex(), query, { advanced }) : { hits: [], hiddenAdvanced: 0 };
  const crumb = (h: SearchHit) => [groupLabel(L, navOf(h.entry.page)?.group ?? "general"), pageLabel(h.entry.page), h.entry.section].filter((x, i, a) => x && a.indexOf(x) === i).join(" › ");
  const pick = (h: SearchHit) => { setQuery(""); setPage(h.entry.page as Page); setJump(h.entry.anchor ?? ""); };

  const cur = navOf(page) ?? NAV[0]!;
  const showReset = page !== "about" && page !== "backup" && canReset(page);
  return (
    <LangContext.Provider value={L}>
    <AdvancedCtx.Provider value={advanced}>
    <div className="shell">
      <aside className="side">
        <div className="brand"><img className="logo" src={logoUrl} alt="" width={28} height={28} /><span className="bn">Agent Island</span></div>
        <nav aria-label={ts("nav.pages")}>
          {GROUPED.map((g) => (
            <div key={g.group} className="nav-g" role="group" aria-labelledby={`ng-${g.group}`}>
              <div className="nav-gh" id={`ng-${g.group}`}>{groupLabel(L, g.group)}</div>
              {g.pages.map((n) => <button key={n.id} className={`nav ${page === n.id && !searching ? "on" : ""}`} onClick={() => { setQuery(""); setPage(n.id); }} title={n[L]} aria-label={n[L]} aria-current={page === n.id && !searching ? "page" : undefined}><span className="nav-ic" style={tileStyle(n.hue)} aria-hidden="true">{typeof n.icon === "string" ? <Icon name={n.icon} size={14} /> : <n.icon size={14} />}</span><span className="nav-t">{n[L]}</span></button>)}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <label className="adv-sw"><span className="adv-t">{ts("adv.title")}</span><Toggle on={advanced} onChange={setAdvanced} label={ts("adv.title")} /></label>
          {version && <div className="ver">v{version}</div>}
        </div>
      </aside>
      <main className="pane" ref={pane}>
        <div className="pane-top"><div className="pane-top-in">
          <SearchBox lang={L} inputRef={searchRef} value={query} onQuery={setQuery}
            onEnter={() => { const h = result.hits[0]; if (h) pick(h); }}
            onDown={() => pane.current?.querySelector<HTMLButtonElement>("button.sx-hit")?.focus()} />
          {msg && <div className="msg" role="status"><span className="msg-t">{msg}</span><button type="button" className="msg-x" aria-label={ts("msg.dismiss")} title={ts("msg.dismiss")} onClick={() => setMsg("")}><Icon name="x" size={12} /></button></div>}
        </div></div>
        {searching ? (
          <SearchResults lang={L} query={query} result={result} crumb={crumb} onPick={pick} onShowAdvanced={() => setAdvanced(true)} backToInput={() => searchRef.current?.focus()} />
        ) : (
          <>
            <header className="pane-head">
              <h1 ref={titleRef} tabIndex={-1}>{cur[L]}</h1>
              {showReset && <ConfirmButton className="reset-btn" label={ts("reset.section")} confirm={ts("reset.sectionConfirm")} disabled={!!busy} onConfirm={() => resetPage(page, cur[L])} />}
            </header>
            {page in pages ? pages[page as CorePage] : null}
            {SETTINGS_TABS.filter((x) => x.id === page).map((x) => <FeatureBoundary key={x.id} id={x.id}><x.Component {...tabProps} /></FeatureBoundary>)}
          </>
        )}
      </main>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label={ts("backup.import")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void doImport(f); }} />
      <ResetAllSheet lang={L} open={flow.phase === "confirming" || flow.phase === "running" || flow.phase === "error"} running={flow.phase === "running"} error={flow.phase === "error" ? (flow.message === "unsupported" ? ts("reset.unsupported") : ts("reset.failed", { err: flow.message })) : undefined}
        onCancel={() => flowDispatch({ type: "cancel" })} onConfirm={() => void confirmResetAll()} />
    </div>
    </AdvancedCtx.Provider>
    </LangContext.Provider>
  );
}
