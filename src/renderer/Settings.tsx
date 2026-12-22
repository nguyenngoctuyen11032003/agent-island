import { HotkeyStatusPanel } from "./settings-tabs/hotkey-status";
import { shareStructure } from "../core/share-structure";
import { setVisibleInterval } from "./visible-interval";
import { useEffect, useRef, useState } from "react";
import type { SettingsGroup, SettingsSection } from "../core/m7-types";
import { LangContext, t as tr, type Lang } from "./i18n";
import { Icon } from "./icons";
import { Onboarding } from "./Onboarding";
import { ThemePicker } from "./ThemePicker";
import { HotkeyInput } from "./HotkeyInput";
import { prettyAccelerator } from "../core/hotkey";
import { DEFAULT_ORB_CHAT, parseOrbChatSettings } from "../core/orb-chat";
import { TabsEditor } from "./TabsEditor";
import { AdvancedCtx, ConfirmButton, Group, Num, Ok, Progress, Row, Slider, TextIn, Toggle } from "./settings-ui";
import { api } from "./ipc-ns";
import { syncHtmlLang } from "./html-lang";
import { SETTINGS_TABS } from "./settings-tabs";
import { PrivacyCenter } from "./priv";
import { DEFAULT_PRIV_SETTINGS, type PrivSettings } from "../core/m10-types";
import { FeatureBoundary } from "./FeatureBoundary";
import type { SettingsTabProps } from "./settings-tabs/types";
import type { ApiModel, CliStatus, Data, S, SettingsCtx, TtsStatus, VoiceStatus } from "./settings-tabs/ctx";
import { AssistantCore } from "./settings-tabs/assistant-core";
import { VoiceCore } from "./settings-tabs/voice-core";
import { holdSec, scrollToSec, sec } from "./settings-tabs/sec";
import { JumpBar } from "./settings-jump";
import { EmptyState, ErrorState, Skeleton } from "./design";
import { ResetAllSheet, SearchBox, SearchResults } from "./settings-chrome";
import { cfgApi, cfgErrKind, IMPORT_MAX_BYTES, resetFlowReducer, runResetAll, type ResetFlow } from "./settings-cfg";
import { CORE_DEFAULTS, fmtDefault, fmtHotkeyDefault, type DefaultKey } from "./settings-defaults";
import { MODULES, moduleOn } from "./settings-modules";
import { FALLBACK_HUE, MOD_HUES, PAGE_HUES, type Hue } from "./settings-hues";
import { groupLabel, st, type SKey } from "./settings-i18n";
import { hotkeyModuleOff, collectEntries, createRowFlash, groupOf, optimisticSettings, navGroups, pageEntry, pageOfTab, PAGE_ALIAS, parseAnchor, readAdvanced, resolveRoute, resolveScheme, SECTION_OF_PAGE, sectionKeywords, textScaleOf, writeAdvanced } from "./settings-model";
import { searchSettings, type SearchEntry, type SearchHit } from "./settings-ui-search";
import { themeOf } from "./themes";
import logoUrl from "./logo.png";


const tileStyle = (h: Hue) => ({ ["--c1" as string]: h[0], ["--c2" as string]: h[1] });
function AppIcon({ id }: { id: string }) {
  if (id === "assistant") return <span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>;
  const m = MOD_HUES[id] ?? { icon: "grid", hue: FALLBACK_HUE };
  return <span className="app-ic" style={tileStyle(m.hue)} aria-hidden="true"><Icon name={m.icon} size={17} /></span>;
}
type CorePage = "general" | "features" | "appearance" | "assistant" | "notify" | "hotkeys" | "privacy" | "advanced" | "backup" | "about";
/** Trang có sẵn, hoặc id trang mới của một tính năng (settings-tabs/index.ts). */
type Page = CorePage | (string & {});
interface NavItem { id: Page; group: SettingsGroup; icon: string | React.ComponentType<{ size: number }>; vi: string; en: string; hue: Hue }
/** Mỗi mục có ô icon màu riêng như Cài đặt của iPhone: nhìn màu là nhận ra trang. Nhóm của từng trang: settings-model.ts (GROUP_OF_PAGE). */
const CORE_NAV: Array<Omit<NavItem, "group" | "hue"> & { id: CorePage }> = [
  { id: "general", icon: "sliders", vi: "Chung", en: "General" },
  { id: "features", icon: "grid", vi: "Tính năng", en: "Features" },
  { id: "backup", icon: "download", vi: st("vi", "page.backup"), en: st("en", "page.backup") },
  { id: "appearance", icon: "palette", vi: st("vi", "page.appearance"), en: st("en", "page.appearance") },
  { id: "assistant", icon: "chat", vi: st("vi", "page.assistant"), en: st("en", "page.assistant") },
  { id: "notify", icon: "bell", vi: "Thông báo & tập trung", en: "Notifications & focus" },
  { id: "hotkeys", icon: "keyboard", vi: st("vi", "page.hotkeys"), en: st("en", "page.hotkeys") },
  { id: "privacy", icon: "shield", vi: "Riêng tư & dữ liệu", en: "Privacy & data" },
  { id: "advanced", icon: "tools", vi: st("vi", "page.advanced"), en: st("en", "page.advanced") },
  { id: "about", icon: "sparkle", vi: st("vi", "page.about"), en: st("en", "page.about") },
];
/** Trang mới của tính năng (id không trùng trang có sẵn); tab trùng id trang có sẵn thì chèn vào cuối trang đó. */
const EXT_PAGES = SETTINGS_TABS.filter((x) => !CORE_NAV.some((n) => n.id === x.id) && !PAGE_ALIAS[x.id]);
const NAV: NavItem[] = [
  ...CORE_NAV.map((n) => ({ ...n, group: groupOf(n.id), hue: PAGE_HUES[n.id] ?? FALLBACK_HUE })),
  ...EXT_PAGES.map((x) => ({ id: x.id, group: groupOf(x.id, x.group), icon: x.icon, vi: tr("vi", x.label), en: tr("en", x.label), hue: [x.c1, x.c2] as Hue })),
];
const GROUPED = navGroups(NAV);
const NAV_IDS = NAV.map((n) => n.id as string);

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
  const initRoute = useRef(resolveRoute(location.hash, NAV_IDS)).current;
  const [page, setPage] = useState<Page>(() => (initRoute?.page as Page | undefined) ?? "general");
  /** Mục cần cuộn tới sau khi đổi trang (alias #voice → Trợ lý › Giọng nói…); thử lại vài lần vì tab vẽ nội dung muộn. */
  const [secJump, setSecJump] = useState<string | null>(initRoute?.sec ?? null);
  const secTries = useRef(0);
  const secHold = useRef<(() => void) | null>(null);
  const rowFlash = useRef(createRowFlash(2500)).current;
  useEffect(() => () => { rowFlash.clear(); secHold.current?.(); }, [rowFlash]);
  const [models, setModels] = useState<ApiModel[]>([]);
  const [welcome, setWelcome] = useState(location.hash === "#welcome");
  const [cli, setCli] = useState<CliStatus | null>(null);
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const refreshVoice = () => window.island.invoke<VoiceStatus>("voice:status").then(setVoice);
  const [tts, setTts] = useState<TtsStatus | null>(null);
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
  const load = () => window.island.invoke<Data>("settings:get").then((x) => { setD((prev) => shareStructure(prev, x)); setLoadErr(""); }, (e: unknown) => setLoadErr(String((e as Error)?.message ?? e)));
  useEffect(() => { void window.island.invoke<CliStatus>("assistant:cli-status").then(setCli); void window.island.invoke("voice:status").then(setVoice); void window.island.invoke("tts:status").then(setTts); return window.island.onVoice((ev) => { if (ev.type === "voice") { setVoice((v) => ({ ...v, ...ev.status })); if (!ev.status.installing) void refreshVoice(); } if (ev.type === "tts") setTts((v) => ({ ...v, ...ev.status })); }); }, []);
  // Hỏi lại cấu hình mỗi 5 s CHỈ khi cửa sổ hiện; bản y hệt giữ nguyên tham chiếu nên không render lại cả trang Cài đặt.
  useEffect(() => { void load(); return setVisibleInterval(() => void load(), 5000); }, []);
  // Cửa sổ đang mở mà được gọi lại với "#welcome": mở hướng dẫn làm quen.
  useEffect(() => window.island.onRoute((h) => { if (h === "#welcome") setWelcome(true); else { const r = resolveRoute(h, NAV_IDS); if (r) { setQuery(""); setPage(r.page as Page); setSecJump(r.sec ?? null); } } }), []);
  // Cửa sổ Cài đặt luôn nền đặc (không lớp kính): tránh nhảy màu khi bật/tắt tính năng hoặc đổi focus.
  // Đổi trang: về đầu trang và bỏ thông báo của trang trước (trước đây giữ nguyên vị trí cuộn của trang cũ).
  useEffect(() => { secHold.current?.(); secHold.current = null; pane.current?.scrollTo(0, 0); setMsg(""); }, [page]);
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
    const el = jump ? findRow(jump) : null;
    if (el) {
      el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); rowFlash.flash(el);
    } else titleRef.current?.focus();
    setJump(null);
  }, [jump, page, d]);

  useEffect(() => {
    if (!secJump || !pane.current) return;
    const found = scrollToSec(pane.current, secJump, false);
    // Nội dung phía trên mốc còn nạp bất đồng bộ: giữ mốc thêm một lát.
    if (found) { secHold.current?.(); secHold.current = holdSec(pane.current, secJump); }
    if (found || ++secTries.current >= 4) { setSecJump(null); secTries.current = 0; }
  }, [secJump, page, d]);

  const searching = query.trim() !== "";
  const L: Lang = d?.settings.language ?? "vi";
  useEffect(() => { syncHtmlLang(L); }, [L]);
  // Mở thẳng một trang ở cuối thanh bên (tìm kiếm, liên kết sâu): cuộn để mục đang chọn không bị khuất sau chân thanh.
  useEffect(() => { document.querySelector(".side nav .nav.on")?.scrollIntoView({ block: "nearest" }); }, [page, !!d]);
  const vi = L === "vi";
  const ts = (k: SKey, v?: Record<string, string | number>) => st(L, k, v);
  const setAdvanced = (on: boolean) => { setAdvancedState(on); writeAdvanced(typeof localStorage === "undefined" ? null : localStorage, on); };

  if (!d && loadErr) return <div className="eb-wrap"><ErrorState title={st("vi", "state.loadFail")} detail={loadErr} fix={st("vi", "state.loadFix")} retryLabel={st("vi", "state.retry")} onRetry={() => void load()} /></div>;
  if (!d) return <div className="boot" role="status"><Skeleton rows={5} label={st("vi", "state.loading")} /></div>;
  const s = d.settings;
  const HOTKEYS = { hotkey: vi ? "Bung/thu" : "Toggle", launcherHotkey: "Launcher", liveHotkey: vi ? "Nói trực tiếp" : "Talk live", assistantHotkey: vi ? "Mở trợ lý" : "Open assistant", voiceHotkey: vi ? "Nói" : "Voice" } as const;
  const orbChat = parseOrbChatSettings(s.features?.orbchat);
  const orbChatLabel = vi ? "Trò chuyện với AI (bóng)" : "Chat with AI (orb)";
  const hotkeyOthers = (self: keyof typeof HOTKEYS | "orbchat") => [
    ...(Object.keys(HOTKEYS) as Array<keyof typeof HOTKEYS>).filter((k) => k !== self && s[k]).map((k) => ({ label: HOTKEYS[k], v: s[k] })),
    ...(self !== "orbchat" && orbChat.hotkey ? [{ label: orbChatLabel, v: orbChat.hotkey }] : []),
  ];
  const setOrbChat = (patch: Partial<typeof orbChat>) => set({ features: { orbchat: patch } } as unknown as Partial<S>);
  const failText = (e: unknown) => String((e as Error)?.message ?? e);
  /** "Mặc định: …" cho hàng có khóa trong CORE_DEFAULTS. */
  const W = { on: ts("def.on"), off: ts("def.off"), empty: ts("def.empty") };
  const startupDelay = Number((s.features?.startup as { delaySec?: unknown } | undefined)?.delaySec ?? 8);
  const dv = (k: DefaultKey, unit?: string, labels?: Record<string, string>) => ts("def.label", { v: fmtDefault(CORE_DEFAULTS[k], W, unit, labels) });
  const dh = (k: DefaultKey) => ts("def.label", { v: fmtHotkeyDefault(String(CORE_DEFAULTS[k]), W) });
  const set = async (patch: Partial<S>) => {
    setD((prev) => (prev ? { ...prev, settings: optimisticSettings(prev.settings, patch) } : prev));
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
  const gotoPage = (p: string) => { const r = resolveRoute(p, NAV_IDS); setQuery(""); setPage((r?.page ?? p) as Page); setSecJump(r?.sec ?? null); };
  // Ghi `onboarded` gọi thẳng (không qua `set` vốn nuốt lỗi) để màn hướng dẫn hiện được nút thử lại.
  if (welcome) return <Onboarding d={d} reload={load} done={async () => { await window.island.invoke("settings:set", { onboarded: true }); void load(); location.hash = ""; setWelcome(false); }} openSettings={gotoPage} />;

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
    try { const r = await cfgApi.exportConfig(); if (r.status === "saved") setMsg(ts("backup.exportDone", { count: r.count, path: r.path })); } catch (e) { setMsg(cfgFail(e, "backup.failed")); }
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

  const ctx: SettingsCtx = {
    s, d, L, vi, set, load: () => void load(), run, busy, setMsg, failText, ts, dv, dh, working, pctOf, cli, voice, refreshVoice,
    tts, setTts, ttsTest, setTtsTest, models, setModels, key, setKey, saveKey, hook,
  };
  const tabProps: SettingsTabProps = {
    settings: s as unknown as SettingsTabProps["settings"], lang: L, t: (k) => tr(L, k), setMsg, reload: () => void load(),
    setFeature: async (ns, patch) => { await set({ features: { [ns]: patch } } as Partial<S>); }, ctx,
  };
  const hkOff = (key: string) => (hotkeyModuleOff(s.modules, key) ? (vi ? "Module Trợ lý đang tắt nên phím này chưa có tác dụng. Bật ở Tính năng." : "The Assistant module is off, so this shortcut does nothing yet. Turn it on in Features.") : undefined);
  const hotkeyRows = (
    <>
      <Row note title={vi ? "Mặc định dùng Ctrl + Alt + phím ít bị trùng. Bấm vào ô rồi nhấn tổ hợp phím để đổi; Esc để hủy, Backspace hoặc nút xóa để bỏ phím tắt." : "Defaults use Ctrl + Alt + a rarely used key. Click a box and press a key combo to change it; Esc cancels, Backspace or the clear button removes the shortcut."} />
      <HotkeyStatusPanel vi={vi} rev={[s.hotkey, s.assistantHotkey, s.liveHotkey, s.voiceHotkey, s.launcherHotkey, orbChat.hotkey, orbChat.enabled, JSON.stringify(s.modules), d.hotkeyFailed?.join()].join("|")} />
      {/Windows/.test(navigator.userAgent) && <Row title={vi ? "Nhấn Ctrl hai lần để bung / thu" : "Double-tap Ctrl to toggle"} kw="double ctrl|ctrl hai lan" def={dv("doubleCtrl")} desc={vi ? "Nhấn rồi thả Ctrl hai lần thật nhanh. Cần một tiến trình nền nhỏ (~70 MB RAM), nên mặc định tắt." : "Press and release Ctrl twice quickly. Needs a small background process (~70 MB RAM), so it is off by default."}><Toggle on={s.doubleCtrl === true} onChange={(v) => set({ doubleCtrl: v })} label="double-ctrl" /></Row>}
      <Row title={vi ? "Bung / thu island" : "Toggle island"} desc={vi ? "Mở rộng hoặc thu gọn island từ bất kỳ ứng dụng nào." : "Open or close the island from any app."} def={dh("hotkey")}><HotkeyInput v={s.hotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("hotkey")} def={String(CORE_DEFAULTS.hotkey)} onChange={(v) => set({ hotkey: v })} /></Row>
      <Row off={hkOff("assistantHotkey")} title={vi ? "Mở trợ lý" : "Open assistant"} desc={vi ? "Mở khung trò chuyện với trợ lý Claude." : "Open the Claude assistant chat."} def={dh("assistantHotkey")}><HotkeyInput v={s.assistantHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("assistantHotkey")} def={String(CORE_DEFAULTS.assistantHotkey)} onChange={(v) => set({ assistantHotkey: v })} /></Row>
      <Row off={hkOff("liveHotkey")} title={vi ? "Nói chuyện trực tiếp với AI" : "Talk live with AI"} def={dh("liveHotkey")} desc={vi ? `Mở ngay chế độ nói chuyện bằng giọng với AI (mic mở liên tục).${s.liveHotkey ? "" : " Mặc định để trống để không vô tình bật mic; gợi ý: Ctrl + Alt + Shift + L."}` : `Jump straight into a voice conversation (the mic stays on).${s.liveHotkey ? "" : " Empty by default so the mic never opens by accident; try Ctrl + Alt + Shift + L."}`}><HotkeyInput v={s.liveHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("liveHotkey")} def={String(CORE_DEFAULTS.liveHotkey)} onChange={(v) => set({ liveHotkey: v })} /></Row>
      <Row off={hkOff("voiceHotkey")} title={vi ? "Nói để ra lệnh" : "Push to talk"} def={dh("voiceHotkey")} desc={vi ? "Mic chỉ mở khi bạn bấm, tự đóng khi bạn ngừng nói." : "The mic opens only when you press, closes when you stop talking."}><HotkeyInput v={s.voiceHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("voiceHotkey")} def={String(CORE_DEFAULTS.voiceHotkey)} onChange={(v) => set({ voiceHotkey: v })} /></Row>
      <Row off={hkOff("orbChatHotkey")} title={vi ? "Phím tắt Trò chuyện với AI (bóng)" : "Chat with AI (orb) shortcut"} kw="orb|bong|bóng|tro chuyen|new chat|phien moi" def={ts("def.label", { v: fmtHotkeyDefault(DEFAULT_ORB_CHAT.hotkey, W) })}>
        <HotkeyInput v={orbChat.enabled ? orbChat.hotkey : ""} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("orbchat")} def={DEFAULT_ORB_CHAT.hotkey} onChange={(v) => void setOrbChat({ hotkey: v, enabled: v !== "" })} />
      </Row>
      {orbChat.enabled && <Row title={vi ? "Nghe ngay khi mở bóng" : "Listen as soon as the orb opens"} desc={vi ? "Tắt: bóng luôn mở ô nhập gọn, mic không tự mở." : "Off: the orb always opens the compact input and the mic never opens by itself."}>
        <Toggle on={orbChat.listen} onChange={(v) => void setOrbChat({ listen: v })} label="orb-chat-listen" />
      </Row>}
      <Row title={vi ? "Tìm nhanh (launcher)" : "Quick search (launcher)"} desc={vi ? "Mở ô tìm nhanh ứng dụng, tệp và lệnh." : "Open the quick search for apps, files and commands."} def={dh("launcherHotkey")}><HotkeyInput v={s.launcherHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("launcherHotkey")} def={String(CORE_DEFAULTS.launcherHotkey)} onChange={(v) => set({ launcherHotkey: v })} /></Row>
    </>
  );
  const pages: Record<CorePage, React.ReactNode> = {
    general: (
      <>
        <Group title={vi ? "Ngôn ngữ" : "Language"}>
          <Row title={vi ? "Ngôn ngữ" : "Language"} kw="language|tieng viet|english" def={dv("language", undefined, { vi: "Tiếng Việt", en: "English" })} desc={s.languageAuto ? (vi ? "Theo ngôn ngữ hiển thị của Windows: tiếng Việt nếu Windows ưu tiên tiếng Việt, còn lại tiếng Anh." : "Follows Windows' display language: Vietnamese if Windows prefers it, English otherwise.") : (vi ? "Ngôn ngữ của toàn bộ giao diện app." : "The language of the whole app interface.")}>
            <select aria-label={vi ? "Ngôn ngữ" : "Language"} value={s.languageAuto ? "system" : s.language} onChange={(e) => set(e.target.value === "system" ? { languageAuto: true } : { language: e.target.value as Lang, languageAuto: false })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </Row>
        </Group>
        <Group title={vi ? "Hiển thị & khởi động" : "Display & startup"}>
          <Row title={vi ? "Màn hình hiển thị" : "Display"} desc={vi ? "Màn hình đặt island." : "Which screen hosts the island."} def={dv("display", undefined, { primary: vi ? "Màn hình chính" : "Primary" })}>
            <select aria-label={vi ? "Màn hình hiển thị" : "Display"} value={String(s.display)} onChange={(e) => set({ display: e.target.value === "primary" || e.target.value === "cursor" ? e.target.value : Number(e.target.value) })}>
              <option value="primary">{vi ? "Màn hình chính" : "Primary"}</option><option value="cursor">{vi ? "Màn hình có chuột" : "Cursor display"}</option>
              {d.displays.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              {typeof s.display === "number" && !d.displays.some((x) => x.id === s.display) && <option value={s.display}>{vi ? "Màn hình đã ngắt" : "Disconnected display"}</option>}
            </select>
          </Row>
          <Row title={vi ? "Khởi động cùng hệ điều hành" : "Start with the OS"} kw="autostart|startup" desc={vi ? "Tự mở Agent Island khi bạn đăng nhập Windows." : "Open Agent Island automatically when you sign in to Windows."} def={dv("autostart")}><Toggle on={s.autostart} onChange={(v) => set({ autostart: v })} label="autostart" /></Row>
          {s.autostart && <Row title={vi ? "Chờ sau khi đăng nhập" : "Wait after sign-in"} desc={vi ? "Đợi vài giây sau khi đăng nhập rồi mới mở, để máy không bị chậm lúc vừa bật. 0 = mở ngay." : "Wait a few seconds after sign-in before opening, so the PC is not slowed right at startup. 0 = open immediately."}><Num v={startupDelay} min={0} max={120} set={(n) => { void set({ features: { startup: { delaySec: n } } } as Partial<S>); }} unit="s" /></Row>}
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
            <select aria-label={vi ? "Hoạt ảnh" : "Motion"} value={s.motion} onChange={(e) => set({ motion: e.target.value as S["motion"] })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="reduced">{vi ? "Giảm" : "Reduced"}</option><option value="full">{vi ? "Đầy đủ" : "Full"}</option>
            </select>
          </Row>
          <Row title={vi ? "Tab trên island" : "Island tabs"} desc={vi ? "Thứ tự và tab hiện trên thanh dưới. Tab chỉ có khi có dữ liệu (Agent, Clipboard, Kệ) vẫn chờ tới lúc đó." : "Order and which tabs show in the bottom bar. Tabs that need content (Agents, Clipboard, Shelf) still wait for it."} stack>
            <TabsEditor lang={L} order={s.tabOrder} hidden={s.hiddenTabs} skip={moduleOn(s.modules, "agents") ? [] : ["agents"]} onChange={(p) => void set(p)} />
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
              <Toggle on={moduleOn(s.modules, m.id)} onChange={(v) => set({ modules: { [m.id]: v } })} label={m[L]} />
            </Row>
          );
        })}
        {Object.entries(d.featureErrors ?? {}).map(([id, err]) => <Row key={`fe-${id}`} title={id} desc={<span className="badge err" role="alert"><Icon name="warn" size={12} />{err}</span>} />)}
      </Group>
    ),
    assistant: (
      <>
        {AssistantCore(ctx)}
        {sec("voice", ts("sec.voice"))}
        {VoiceCore(ctx)}
      </>
    ),
    notify: (
      <>
        <Group title={vi ? "Thông báo" : "Notifications"}>
          {moduleOn(s.modules, "agents") && <Row title={vi ? "Âm báo & phiên agent" : "Sound & agent sessions"} desc={vi ? "Âm báo và ngưỡng “im lặng” của phiên agent nằm ở trang Agent › Chung." : "The sound alert and the “silent” threshold for agent sessions live in Agent › General."}><button className="btn" onClick={() => gotoPage("#agents")}>{vi ? "Mở Agent" : "Open Agent"}</button></Row>}
          <Row title={vi ? "Tự thu lại sau" : "Auto-collapse after"} def={dv("collapseSec", "s")} desc={vi ? "Island tự thu gọn sau số giây này khi có thông báo." : "The island closes itself after this many seconds on a notice."}><Num v={s.collapseSec} min={2} max={60} set={(n) => set({ collapseSec: n })} unit="s" /></Row>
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
          onGoto={(p) => { const r = resolveRoute(p, NAV_IDS); setQuery(""); setPage((r?.page ?? p) as Page); setSecJump(r?.sec ?? null); }}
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
    for (const n of NAV) {
      const seen = new Map<string, number>(); // neo "x#2" đếm xuyên suốt trang: hàng lõi rồi tới hàng của tab, đúng thứ tự trên màn hình
      if (n.id in pages) out.push(...collectEntries(pages[n.id as CorePage], n.id, { Row, Group }, seen));
      for (const x of SETTINGS_TABS) if (pageOfTab(x.id) === n.id && x.index) out.push(...collectEntries(x.index(tabProps), n.id, { Row, Group }, seen));
    }
    return out;
  };
  const result = searching ? searchSettings(buildIndex(), query, { advanced }) : { hits: [], hiddenAdvanced: 0 };
  const crumb = (h: SearchHit) => [groupLabel(L, navOf(h.entry.page)?.group ?? "general"), pageLabel(h.entry.page), h.entry.section].filter((x, i, a) => x && a.indexOf(x) === i).join(" › ");
  const pick = (h: SearchHit) => { setQuery(""); setPage(h.entry.page as Page); setJump(h.entry.anchor ?? ""); };

  const cur = navOf(page) ?? NAV[0]!;
  const resetSec = SECTION_OF_PAGE[page];
  const showReset = !!resetSec && canReset(resetSec);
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
              {g.pages.filter((n) => n.id !== "agents" || moduleOn(s.modules, "agents") || page === "agents").map((n) => <button key={n.id} className={`nav ${page === n.id && !searching ? "on" : ""}`} onClick={() => { setQuery(""); setPage(n.id); setSecJump(null); }} title={n[L]} aria-label={n[L]} aria-current={page === n.id && !searching ? "page" : undefined}><span className="nav-ic" style={tileStyle(n.hue)} aria-hidden="true">{typeof n.icon === "string" ? <Icon name={n.icon} size={14} /> : <n.icon size={14} />}</span><span className="nav-t">{n[L]}</span></button>)}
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
          {!searching && <JumpBar pane={pane} page={page} label={ts("nav.jump")} />}
          {msg && <div className="msg" role="status"><span className="msg-t">{msg}</span><button type="button" className="msg-x" aria-label={ts("msg.dismiss")} title={ts("msg.dismiss")} onClick={() => setMsg("")}><Icon name="x" size={12} /></button></div>}
        </div></div>
        {searching ? (
          <SearchResults lang={L} query={query} result={result} crumb={crumb} onPick={pick} onShowAdvanced={() => setAdvanced(true)} backToInput={() => searchRef.current?.focus()} />
        ) : (
          <>
            <header className="pane-head">
              <h1 ref={titleRef} tabIndex={-1}>{cur[L]}</h1>
              {showReset && <ConfirmButton className="reset-btn" label={ts("reset.section")} confirm={ts("reset.sectionConfirm")} disabled={!!busy} onConfirm={() => resetPage(resetSec!, cur[L])} />}
            </header>
            {page in pages ? pages[page as CorePage] : null}
            {SETTINGS_TABS.filter((x) => pageOfTab(x.id) === page).map((x) => <FeatureBoundary key={x.id} id={x.id}><x.Component {...tabProps} /></FeatureBoundary>)}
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
