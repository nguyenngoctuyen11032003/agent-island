import { shareStructure } from "../core/share-structure";
import { setVisibleInterval } from "./visible-interval";
import { Fragment, useEffect, useRef, useState } from "react";
import type { SettingsSection } from "../core/m7-types";
import { LangContext, t as tr, type Key, type Lang } from "./i18n";
import { Icon } from "./icons";
import { Onboarding } from "./Onboarding";
import { ThemePicker } from "./ThemePicker";
import { HotkeyInput } from "./HotkeyInput";
import { prettyAccelerator } from "../core/hotkey";
import { DEFAULT_ORB_CHAT, VOICE_RATES, parseOrbChatSettings } from "../core/orb-chat";
import { TabsEditor } from "./TabsEditor";
import { ConfirmButton, Fold, Group, Num, Row, Slider, TextIn, Toggle } from "./settings-ui";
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
import { cfgApi, cfgErrKind, importMessage, IMPORT_MAX_BYTES, resetFlowReducer, runResetAll, type ResetFlow } from "./settings-cfg";
import { CORE_DEFAULTS, fmtDefault, fmtHotkeyDefault, type DefaultKey } from "./settings-defaults";
import { MODULES, moduleOn, moduleTogglePatch } from "./settings-modules";
import { featureHotkeys } from "./profiles/settings/other-hotkeys";
import { FALLBACK_HUE, MOD_HUES, PAGE_HUES, TOOL_HUES, type Hue } from "./settings-hues";
import { InputSettings } from "./input";
import { dict as toolsDict } from "./settings-tabs/tools-i18n";
import { ToolSettings, type ToolId } from "./settings-tabs/tools";
import { st, type SKey } from "./settings-i18n";
import { collectEntries, createRowFlash, createSaveGate, hotkeyModuleOff, optimisticSettings, openFor, pageEntry, PAGE_ALIAS, PAGES, parseAnchor, RESET_OF_BLOCK, RESET_OF_PAGE, resolveRoute, resolveScheme, secEntry, sectionKeywords, textScaleOf, type PageId } from "./settings-model";
import { searchSettings, type SearchEntry, type SearchHit } from "./settings-ui-search";
import { themeOf } from "./themes";
import logoUrl from "./logo.png";
import appearanceText from "./settings-tabs/appearance-i18n";


const tileStyle = (h: Hue) => ({ ["--c1" as string]: h[0], ["--c2" as string]: h[1] });
function AppIcon({ id }: { id: string }) {
  if (id === "assistant") return <span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>;
  const m = MOD_HUES[id] ?? { icon: "grid", hue: FALLBACK_HUE };
  return <span className="app-ic" style={tileStyle(m.hue)} aria-hidden="true"><Icon name={m.icon} size={17} /></span>;
}
/** Mỗi mục có ô icon màu riêng như Cài đặt của iPhone: nhìn màu là nhận ra trang. Thứ tự theo PAGES (settings-model.ts). */
const NAV: Record<PageId, { icon: string; vi: string; en: string }> = {
  general: { icon: "gear", vi: "Chung", en: "General" },
  appearance: { icon: "palette", vi: st("vi", "page.appearance"), en: st("en", "page.appearance") },
  features: { icon: "grid", vi: "Tính năng", en: "Features" },
  notify: { icon: "bell", vi: "Thông báo", en: "Notifications" },
  assistant: { icon: "chat", vi: st("vi", "page.assistant"), en: st("en", "page.assistant") },
  hotkeys: { icon: "keyboard", vi: st("vi", "page.hotkeys"), en: st("en", "page.hotkeys") },
  privacy: { icon: "shield", vi: "Riêng tư", en: "Privacy" },
  about: { icon: "info", vi: st("vi", "page.about"), en: st("en", "page.about") },
};
/** Công tắc của các mục này nằm cạnh tùy chọn của chúng (trang Thông báo, mục Cập nhật), không lặp ở trang Tính năng. */
const TOGGLED_ELSEWHERE = new Set(["peeks", "notifications", "lyrics", "updater"]);
/** Công cụ không có công tắc module: mỗi công cụ một phần thu gọn ở cuối trang Tính năng. */
const TOOLS: readonly ToolId[] = ["launcher", "tasks", "shelf", "quick"];
const tabById = (id: string) => SETTINGS_TABS.find((x) => x.id === id);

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
  const initRoute = useRef(resolveRoute(location.hash)).current;
  const [page, setPage] = useState<PageId>(() => initRoute?.page ?? "general");
  /** Các phần thu gọn đang mở (mặc định đóng hết). */
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initRoute?.sec ? openFor(initRoute.sec) : []));
  const reveal = (sec?: string) => { if (sec) setOpen((o) => new Set([...o, ...openFor(sec)])); };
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
  const [query, setQuery] = useState("");
  const [sections, setSections] = useState<SettingsSection[] | null>(null);
  const [jump, setJump] = useState<string | null>(null);
  const [flow, setFlow] = useState<ResetFlow>({ phase: "idle" });
  const pane = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const gate = useRef(createSaveGate()).current;
  const load = () => { const at = gate.token(); return window.island.invoke<Data>("settings:get").then((x) => { if (!gate.fresh(at)) return; setD((prev) => shareStructure(prev, x)); setLoadErr(""); }, (e: unknown) => setLoadErr(String((e as Error)?.message ?? e))); };
  useEffect(() => { void window.island.invoke<CliStatus>("assistant:cli-status").then(setCli); void window.island.invoke("voice:status").then(setVoice); void window.island.invoke("tts:status").then(setTts); return window.island.onVoice((ev) => { if (ev.type === "voice") { setVoice((v) => ({ ...v, ...ev.status })); if (!ev.status.installing) void refreshVoice(); } if (ev.type === "tts") setTts((v) => ({ ...v, ...ev.status })); }); }, []);
  // Hỏi lại cấu hình mỗi 5 s CHỈ khi cửa sổ hiện; bản y hệt giữ nguyên tham chiếu nên không render lại cả trang Cài đặt.
  useEffect(() => { void load(); return setVisibleInterval(() => void load(), 5000); }, []);
  // Cửa sổ đang mở mà được gọi lại với "#welcome": mở hướng dẫn làm quen.
  useEffect(() => window.island.onRoute((h) => { if (h === "#welcome") setWelcome(true); else { const r = resolveRoute(h); if (r) { setQuery(""); setPage(r.page); reveal(r.sec); setSecJump(r.sec ?? null); } } }), []); // eslint-disable-line react-hooks/exhaustive-deps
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
  // Nhảy tới mục từ kết quả tìm kiếm: cuộn, đưa focus vào hàng và đánh dấu 2,5 giây. Hàng trong phần vừa mở có thể vẽ muộn nên thử lại.
  useEffect(() => {
    if (jump === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const go = () => {
      const el = jump ? findRow(jump) : null;
      if (!el && jump && ++tries < 15) { timer = setTimeout(go, 80); return; }
      if (el) {
        el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); rowFlash.flash(el);
      } else titleRef.current?.focus();
      setJump(null);
    };
    go();
    return () => clearTimeout(timer);
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Cài đặt › Hoạt ảnh phải có tác dụng ngay trong chính cửa sổ này (CSS và useMotionPrefs đọc html[data-motion]).
  const motionPref = d?.settings.motion;
  useEffect(() => {
    const root = document.documentElement;
    if (motionPref === "reduced" || motionPref === "full") root.dataset.motion = motionPref; else delete root.dataset.motion;
  }, [motionPref]);
  const vi = L === "vi";
  const ts = (k: SKey, v?: Record<string, string | number>) => st(L, k, v);

  if (!d && loadErr) return <div className="eb-wrap"><ErrorState title={st("vi", "state.loadFail")} detail={loadErr} fix={st("vi", "state.loadFix")} retryLabel={st("vi", "state.retry")} onRetry={() => void load()} /></div>;
  if (!d) return <div className="boot" role="status"><Skeleton rows={5} label={st("vi", "state.loading")} /></div>;
  const s = d.settings;
  const HOTKEYS = { hotkey: vi ? "Bung/thu" : "Toggle", launcherHotkey: "Launcher", liveHotkey: vi ? "Nói trực tiếp" : "Talk live", assistantHotkey: vi ? "Mở trợ lý" : "Open assistant", voiceHotkey: vi ? "Nói" : "Voice" } as const;
  const orbChat = parseOrbChatSettings(s.features?.orbchat);
  const orbChatLabel = vi ? "Trò chuyện với AI (bóng)" : "Chat with AI (orb)";
  const hotkeyOthers = (self: keyof typeof HOTKEYS | "orbchat") => [
    ...(Object.keys(HOTKEYS) as Array<keyof typeof HOTKEYS>).filter((k) => k !== self && s[k]).map((k) => ({ label: HOTKEYS[k], v: s[k] })),
    ...(self !== "orbchat" && orbChat.hotkey ? [{ label: orbChatLabel, v: orbChat.hotkey }] : []),
    ...featureHotkeys(s as unknown as Record<string, unknown>, vi, "orbchat"),
  ];
  const setOrbChat = (patch: Partial<typeof orbChat>) => set({ features: { orbchat: patch } } as unknown as Partial<S>);
  const failText = (e: unknown) => String((e as Error)?.message ?? e);
  /** "Mặc định: …" cho hàng có khóa trong CORE_DEFAULTS. */
  const W = { on: ts("def.on"), off: ts("def.off"), empty: ts("def.empty") };
  const startupDelay = Number((s.features?.startup as { delaySec?: unknown } | undefined)?.delaySec ?? 8);
  // Chỉ nói giá trị mặc định khi người dùng đang để khác đi.
  const changed = (k: DefaultKey) => { const v = (s as unknown as Record<string, unknown>)[k]; return v !== undefined && v !== CORE_DEFAULTS[k]; };
  const dv = (k: DefaultKey, unit?: string, labels?: Record<string, string>) => (changed(k) ? ts("def.label", { v: fmtDefault(CORE_DEFAULTS[k], W, unit, labels) }) : "");
  const dh = (k: DefaultKey) => (changed(k) ? ts("def.label", { v: fmtHotkeyDefault(String(CORE_DEFAULTS[k]), W) }) : "");
  const set = async (patch: Partial<S>) => {
    gate.begin();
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
  const gotoPage = (p: string) => { const r = resolveRoute(p); if (!r) return; setQuery(""); setPage(r.page); reveal(r.sec); setSecJump(r.sec ?? null); };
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
      setMsg(importMessage(r, L));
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
      <Row note title={vi ? "Bấm vào ô rồi nhấn tổ hợp phím. Esc để hủy, Backspace để bỏ phím tắt." : "Click a box and press a key combo. Esc cancels, Backspace removes it."} />
      {/Windows/.test(navigator.userAgent) && <Row title={vi ? "Nhấn Ctrl hai lần để bung / thu" : "Double-tap Ctrl to toggle"} kw="double ctrl|ctrl hai lan" def={dv("doubleCtrl")} desc={vi ? "Chạy thêm một tiến trình nền." : "Runs one extra background process."}><Toggle on={s.doubleCtrl === true} onChange={(v) => set({ doubleCtrl: v })} label="double-ctrl" /></Row>}
      <Row title={vi ? "Bung / thu island" : "Toggle island"} def={dh("hotkey")}><HotkeyInput v={s.hotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("hotkey")} def={String(CORE_DEFAULTS.hotkey)} onChange={(v) => set({ hotkey: v })} /></Row>
      <Row off={hkOff("assistantHotkey")} title={vi ? "Mở trợ lý" : "Open assistant"} def={dh("assistantHotkey")}><HotkeyInput v={s.assistantHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("assistantHotkey")} def={String(CORE_DEFAULTS.assistantHotkey)} onChange={(v) => set({ assistantHotkey: v })} /></Row>
      <Row off={hkOff("liveHotkey")} title={vi ? "Nói chuyện trực tiếp với AI" : "Talk live with AI"} def={dh("liveHotkey")} desc={vi ? "Mic mở liên tục trong khi trò chuyện." : "The mic stays open during the conversation."}><HotkeyInput v={s.liveHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("liveHotkey")} def={String(CORE_DEFAULTS.liveHotkey)} onChange={(v) => set({ liveHotkey: v })} /></Row>
      <Row off={hkOff("voiceHotkey")} title={vi ? "Nói để ra lệnh" : "Push to talk"} def={dh("voiceHotkey")} desc={vi ? "Mic chỉ mở khi bạn bấm, tự đóng khi bạn ngừng nói." : "The mic opens only when you press, closes when you stop talking."}><HotkeyInput v={s.voiceHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("voiceHotkey")} def={String(CORE_DEFAULTS.voiceHotkey)} onChange={(v) => set({ voiceHotkey: v })} /></Row>
      <Row off={hkOff("orbChatHotkey")} title={vi ? "Phím tắt Trò chuyện với AI (bóng)" : "Chat with AI (orb) shortcut"} kw="orb|bong|bóng|tro chuyen|new chat|phien moi" def={orbChat.enabled && orbChat.hotkey === DEFAULT_ORB_CHAT.hotkey ? "" : ts("def.label", { v: fmtHotkeyDefault(DEFAULT_ORB_CHAT.hotkey, W) })}>
        <HotkeyInput v={orbChat.enabled ? orbChat.hotkey : ""} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("orbchat")} def={DEFAULT_ORB_CHAT.hotkey} onChange={(v) => void setOrbChat({ hotkey: v, enabled: v !== "" })} />
      </Row>
      {orbChat.enabled && <Row title={vi ? "Nghe ngay khi mở bóng" : "Listen as soon as the orb opens"} desc={vi ? "Tắt: bóng luôn mở ô nhập gọn, mic không tự mở." : "Off: the orb always opens the compact input and the mic never opens by itself."}>
        <Toggle on={orbChat.listen} onChange={(v) => void setOrbChat({ listen: v })} label="orb-chat-listen" />
      </Row>}
      <Row title={vi ? "Nói xong làm ngay" : "Act as soon as you stop talking"} desc={vi ? "Chỉ chờ 0,9 giây im lặng. Tắt nếu bạn hay bị cắt giữa câu." : "Waits only 0.9 s of silence. Turn off if your sentences get cut."}>
        <Toggle on={orbChat.quickEnd} onChange={(v) => void setOrbChat({ quickEnd: v })} label="voice-quick-end" />
      </Row>
      <Row title={vi ? "Tốc độ giọng đọc" : "Voice speed"}>
        <select aria-label={vi ? "Tốc độ giọng đọc" : "Voice speed"} value={String(orbChat.rate)} onChange={(e) => void setOrbChat({ rate: Number(e.target.value) })}>
          {VOICE_RATES.map((r) => <option key={r} value={String(r)}>{`${r}%`}</option>)}
        </select>
      </Row>
      <Row off={(s.features?.lnc as { enabled?: boolean } | undefined)?.enabled === false ? (vi ? "Launcher đang tắt nên phím này chưa có tác dụng. Bật ở Tính năng › Tìm nhanh." : "The launcher is off, so this shortcut does nothing yet. Turn it on in Features.") : undefined} title={vi ? "Tìm nhanh (launcher)" : "Quick search (launcher)"} def={dh("launcherHotkey")}><HotkeyInput v={s.launcherHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("launcherHotkey")} def={String(CORE_DEFAULTS.launcherHotkey)} onChange={(v) => set({ launcherHotkey: v })} /></Row>
    </>
  );
  const moduleLabel = (id: string) => MODULES.find((m) => m.id === id)?.[L] ?? id;
  const isOn = (id: string) => moduleOn(s.modules, id);
  const toggleOpen = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  /** Tab tính năng, bọc ranh giới lỗi: một khối hỏng không làm sập cả trang. */
  const tab = (id: string) => { const x = tabById(id); return x ? <FeatureBoundary key={id} id={id}><x.Component {...tabProps} /></FeatureBoundary> : null; };
  /** Nút đặt lại riêng của một khối trên trang gộp nhiều mục. */
  const resetBlock = (block: string, name: string) => {
    const id = RESET_OF_BLOCK[block]!;
    return canReset(id) ? <div className="block-reset"><ConfirmButton className="reset-btn" label={ts("reset.block", { name })} confirm={ts("reset.sectionConfirm")} disabled={!!busy} onConfirm={() => resetPage(id, name)} /></div> : null;
  };
  const optionsButton = (id: string, name: string) => (
    <button type="button" className="opt-btn" aria-expanded={open.has(id)} aria-label={`${ts("opt.label")}: ${name}`} onClick={() => toggleOpen(id)}>{ts("opt.label")}<Icon name="chev" size={12} /></button>
  );
  const appTile = (id: string) => <span className="app-ic" style={tileStyle(TOOL_HUES[id]!.hue)} aria-hidden="true"><Icon name={TOOL_HUES[id]!.icon} size={17} /></span>;
  const min = vi ? "phút" : "min";
  /** Tùy chọn nằm ngay dưới công tắc của tính năng; không có thì null. */
  const featureOptions = (id: string): React.ReactNode => {
    if (id === "media") return <>{tab("ent")}{resetBlock("media", moduleLabel(id))}</>;
    if (id === "system") return (
      <><Group>
        <Row title={vi ? "Cảnh báo CPU từ" : "CPU alert at"} def={dv("cpuThreshold", "%")}><Num v={s.cpuThreshold} min={50} max={100} set={(n) => set({ cpuThreshold: n })} unit="%" /></Row>
        <Row title={vi ? "Cảnh báo RAM từ" : "RAM alert at"} def={dv("ramThreshold", "%")}><Num v={s.ramThreshold} min={50} max={100} set={(n) => set({ ramThreshold: n })} unit="%" /></Row>
      </Group>{resetBlock("system", moduleLabel(id))}</>
    );
    if (id === "pomodoro") return (
      <>
        <Group>
          <Row title={vi ? "Phiên tập trung" : "Focus session"} def={dv("focusMinutes", min)}><Num v={s.focusMinutes} min={1} max={180} set={(n) => set({ focusMinutes: n })} unit={min} /></Row>
          <Row title={vi ? "Giờ nghỉ" : "Break"} def={dv("breakMinutes", min)}><Num v={s.breakMinutes} min={1} max={60} set={(n) => set({ breakMinutes: n })} unit={min} /></Row>
        </Group>
        <ToolSettings which="focus" {...tabProps} />
        {resetBlock("pomodoro", moduleLabel(id))}
      </>
    );
    if (id === "notes") return <ToolSettings which="notes" {...tabProps} />;
    if (id === "clipboard") return <ToolSettings which="clip" {...tabProps} />;
    if (id === "calendar") return <>{tab("calendar")}{resetBlock("calendar", moduleLabel(id))}</>;
    if (id === "controls") return <>{tab("controls")}{resetBlock("controls", moduleLabel(id))}</>;
    return null;
  };
  const FEATURE_KW: Record<string, string> = { system: "cpu|ram|nguong|threshold", pomodoro: "pomodoro|nghi|break|focus", notes: "thu muc|folder|markdown", media: "nhac|phim|video|music|movie", controls: "wifi|bluetooth|am luong|volume", calendar: "ical|google|outlook|meeting|hop" };

  const backup = (
    <>
      <Group title={ts("page.backup")}>
        <Row title={ts("backup.export")} kw="export|json|backup|sao luu" desc={ts("backup.exportDesc")}><button disabled={!cfgOn || !!busy} aria-busy={busy === "export" || undefined} onClick={() => void doExport()}>{busy === "export" ? working : ts("backup.exportBtn")}</button></Row>
        <Row title={ts("backup.import")} kw="import|json|restore|khoi phuc" desc={ts("backup.importDesc")}>
          <button disabled={!cfgOn || !!busy} aria-busy={busy === "import" || undefined} onClick={() => fileRef.current?.click()}>{busy === "import" ? working : ts("backup.importBtn")}</button>
        </Row>
        <Row title={ts("reset.all")} kw="reset|factory|mac dinh" desc={ts("reset.allDesc")}><button className="danger" disabled={!cfgOn || !!busy} onClick={() => flowDispatch({ type: "open" })}>{ts("reset.all")}</button></Row>
        {!cfgOn && <Row note title={ts("backup.unsupported")} />}
      </Group>
    </>
  );
  const agentsShown = isOn("agents") || isOn("codex") || open.has("agents");
  const pages: Record<PageId, React.ReactNode> = {
    general: (
      <>
        <Group>
          <Row title={vi ? "Ngôn ngữ" : "Language"} kw="language|tieng viet|english" def={s.languageAuto ? "" : ts("def.label", { v: vi ? "Theo Windows" : "Same as Windows" })}>
            <select aria-label={vi ? "Ngôn ngữ" : "Language"} value={s.languageAuto ? "system" : s.language} onChange={(e) => set(e.target.value === "system" ? { languageAuto: true } : { language: e.target.value as Lang, languageAuto: false })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </Row>
          <Row title={vi ? "Màn hình hiển thị" : "Display"} def={dv("display", undefined, { primary: vi ? "Màn hình chính" : "Primary" })}>
            <select aria-label={vi ? "Màn hình hiển thị" : "Display"} value={String(s.display)} onChange={(e) => set({ display: e.target.value === "primary" || e.target.value === "cursor" ? e.target.value : Number(e.target.value) })}>
              <option value="primary">{vi ? "Màn hình chính" : "Primary"}</option><option value="cursor">{vi ? "Màn hình có chuột" : "Cursor display"}</option>
              {d.displays.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              {typeof s.display === "number" && !d.displays.some((x) => x.id === s.display) && <option value={s.display}>{vi ? "Màn hình đã ngắt" : "Disconnected display"}</option>}
            </select>
          </Row>
          <Row title={vi ? "Khởi động cùng Windows" : "Start with Windows"} kw="autostart|startup" def={dv("autostart")}><Toggle on={s.autostart} onChange={(v) => set({ autostart: v })} label="autostart" /></Row>
          {s.autostart && <Row title={vi ? "Chờ sau khi đăng nhập" : "Wait after sign-in"} desc={vi ? "Giúp máy đỡ chậm lúc vừa bật. 0 = mở ngay." : "Keeps startup snappy. 0 = open immediately."}><Num v={startupDelay} min={0} max={120} set={(n) => { void set({ features: { startup: { delaySec: n } } } as Partial<S>); }} unit="s" /></Row>}
          {/Mac/.test(navigator.userAgent) && <Row title={vi ? "Độ lệch tai thỏ (macOS)" : "Notch offset (macOS)"} def={dv("notchOffset", "px")}><Num v={s.notchOffset} set={(n) => set({ notchOffset: n })} unit="px" /></Row>}
        </Group>
      </>
    ),
    appearance: (
      <>
        {sec("look", ts("sec.look"))}
        <Group title={vi ? "Chủ đề" : "Theme"}>
          <Row title={vi ? "Chủ đề màu" : "Theme"} kw="theme|colour|color|mau" def={dv("theme", undefined, { classic: themeOf("classic")[L] })} stack><ThemePicker value={s.theme} lang={L} onPick={(id) => set({ theme: id })} /></Row>
        </Group>
        <Group title="Liquid Glass">
          <Row title={vi ? "Xem trước" : "Preview"} stack><GlassPreview on={s.glass} blur={s.glassBlur} tint={s.glassTint} shine={s.glassShine} /></Row>
          <Row title={vi ? "Hiệu ứng kính lỏng" : "Liquid Glass effect"} kw="glass|kinh|blur|trong suot" def={dv("glass")} desc={vi ? "Island trong mờ, giống iOS." : "Translucent island, like iOS."}>
            <Toggle on={s.glass} onChange={(v) => set({ glass: v })} label="Liquid Glass" />
          </Row>
          {s.glass && <>
            <Row title={vi ? "Độ nhòe ánh sáng" : "Light blur"} def={dv("glassBlur", " px")}>
              <Slider v={s.glassBlur} min={0} max={40} unit=" px" label="blur" onPreview={(n) => previewGlass("glassBlur", n)} onCommit={(n) => set({ glassBlur: n })} />
            </Row>
            <Row title={vi ? "Độ đậm của kính" : "Glass opacity"} def={dv("glassTint", "%")} desc={vi ? "Cao hơn thì dễ đọc hơn." : "Higher is easier to read."}>
              <Slider v={s.glassTint} min={35} max={100} unit="%" label="opacity" onPreview={(n) => previewGlass("glassTint", n)} onCommit={(n) => set({ glassTint: n })} />
            </Row>
            <Row title={vi ? "Độ phản quang viền" : "Rim highlight"} def={dv("glassShine", "%")}>
              <Slider v={s.glassShine} min={0} max={100} unit="%" label="shine" onPreview={(n) => previewGlass("glassShine", n)} onCommit={(n) => set({ glassShine: n })} />
            </Row>
          </>}
          <Row title={vi ? "Nền island theo ảnh bìa" : "Tint the island from album art"} def={dv("artTint")} desc={vi ? "Áp dụng khi đang phát nhạc hoặc video." : "While music or video plays."}>
            <Toggle on={s.artTint} onChange={(v) => set({ artTint: v })} label="art tint" />
          </Row>
        </Group>
        <Group title={vi ? "Khi thu gọn" : "When collapsed"}>
          <Row title={vi ? "Luôn hiện bóng nhỏ" : "Always show the small bubble"} kw="bong noi|bubble|pill|micro|mic|dynamic island|vien thuoc|viên thuốc" desc={vi ? "Bật: bóng nhỏ có nút micro đứng thay viên thuốc; bấm chấm tròn để mở island. Tắt: dùng viên thuốc Dynamic Island như trước." : "On: a small bubble with a mic button replaces the pill; click the dot to open the island. Off: use the Dynamic Island pill."}>
            <Toggle on={orbChat.persist} onChange={(v) => void setOrbChat({ persist: v })} label="bubble-persist" />
          </Row>
          <Row title={appearanceText[L].venom} kw="venom|soi|sợi|hieu ung" desc={appearanceText[L].venomD}>
            <Toggle on={(s.features?.ui as { venom?: boolean } | undefined)?.venom === true} onChange={(v) => void set({ features: { ui: { venom: v } } } as unknown as Partial<S>)} label={appearanceText[L].venom} />
          </Row>
        </Group>
        <Group title={vi ? "Cách dùng" : "Behaviour"}>
          <Row title={vi ? "Rê chuột để bung" : "Open on hover"} kw="hover" def={dv("openOnHover")} desc={vi ? "Tắt thì phải bấm mới bung." : "Off: click to open."}>
            <Toggle on={s.openOnHover} onChange={(v) => set({ openOnHover: v })} label="hover" />
          </Row>
          <Row title={vi ? "Bấm xuyên qua viên thuốc" : "Click through the pill"} kw="pass-through|click through" def={dv("passThrough")} desc={s.openOnHover ? (vi ? "Khi thu gọn, cú bấm đi xuống cửa sổ bên dưới (trừ nút nhạc)." : "While closed, clicks go to the window below (except the music buttons).") : (vi ? "Cần bật “Rê chuột để bung”." : "Needs “Open on hover”.")}>
            <Toggle on={s.openOnHover && s.passThrough} disabled={!s.openOnHover} onChange={(v) => { if (s.openOnHover) void set({ passThrough: v }); }} label="pass-through" />
          </Row>
          <Row title={vi ? "Hoạt ảnh" : "Motion"} kw="animation|reduced motion|giam chuyen dong" def={dv("motion", undefined, { system: vi ? "Theo Windows" : "Same as Windows" })} >
            <select aria-label={vi ? "Hoạt ảnh" : "Motion"} value={s.motion} onChange={(e) => set({ motion: e.target.value as S["motion"] })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="reduced">{vi ? "Giảm" : "Reduced"}</option><option value="full">{vi ? "Đầy đủ" : "Full"}</option>
            </select>
          </Row>
          <Row title={vi ? "Tab trên island" : "Island tabs"} desc={vi ? "Tab chưa có dữ liệu tự ẩn." : "Empty tabs hide themselves."} stack>
            <TabsEditor lang={L} order={s.tabOrder} hidden={s.hiddenTabs} skip={moduleOn(s.modules, "agents") ? [] : ["agents"]} onChange={(p) => void set(p)} />
          </Row>
        </Group>
        {tab("appearance")}
        {resetBlock("appearance", NAV.appearance[L])}

        {sec("smart", tr(L, "smart.title" as Key))}
        {tab("smart")}
        {resetBlock("smart", tr(L, "smart.title" as Key))}

        {isOn("profile") && sec("profiles", tr(L, "profiles.page" as Key))}
        {isOn("profile") && tab("profiles")}
        {isOn("profile") && resetBlock("profiles", tr(L, "profiles.page" as Key))}
      </>
    ),
    features: (
      <>
        <Group>
          {MODULES.filter((m) => !TOGGLED_ELSEWHERE.has(m.id) && (!m.ext || d.moduleInfo[m.id])).map((m) => {
            const info = d.moduleInfo[m.id];
            const on = isOn(m.id);
            const options = on ? featureOptions(m.id) : null;
            return (
              <Fold key={m.id} id={m.id} title={m[L]} open={!!options && open.has(m.id)} onToggle={() => toggleOpen(m.id)} head={
                <Row icon={<AppIcon id={m.id} />} title={m[L]} kw={FEATURE_KW[m.id]} tip={info?.permissions.length ? `${vi ? "Quyền" : "Permissions"}: ${info.permissions.join("; ")}` : undefined} desc={<>{m.desc[L]}{info?.status === "error" && <span className="badge err" role="alert"><Icon name="warn" size={12} />{info.error}</span>}</>}>
                  {options && optionsButton(m.id, m[L])}
                  <Toggle on={on} onChange={(v) => set(moduleTogglePatch(m.id, v) as Partial<S>)} label={m[L]} />
                </Row>}>
                {options}
              </Fold>
            );
          })}
          {Object.entries(d.featureErrors ?? {}).map(([id, err]) => <Row key={`fe-${id}`} title={id} desc={<span className="badge err" role="alert"><Icon name="warn" size={12} />{err}</span>} />)}
        </Group>

        {sec("tools", toolsDict[L].page)}
        <Group title={toolsDict[L].page}>
          {TOOLS.map((x) => (
            <Fold key={x} id={x} title={toolsDict[L][x]} open={open.has(x)} onToggle={() => toggleOpen(x)} head={
              <Row icon={appTile(x)} title={toolsDict[L][x]}>{optionsButton(x, toolsDict[L][x])}</Row>}>
              <ToolSettings which={x} {...tabProps} />
            </Fold>
          ))}
          <Fold id="cu" title={tr(L, "cu.page" as Key)} open={open.has("cu")} onToggle={() => toggleOpen("cu")} head={
            <Row icon={appTile("cu")} title={tr(L, "cu.page" as Key)} desc={vi ? "Cho trợ lý dùng chuột và bàn phím của bạn." : "Lets the assistant use your mouse and keyboard."} kw="computer use|dieu khien chuot|mouse|keyboard">{optionsButton("cu", tr(L, "cu.page" as Key))}</Row>}>
            {tab("cu")}
          </Fold>
        </Group>
      </>
    ),
    notify: (
      <>
        {sec("notify", ts("sec.notify"))}
        <Group>
          <Row title={vi ? "Tự thu lại sau" : "Auto-collapse after"} def={dv("collapseSec", "s")} desc={vi ? "Sau khi island bung ra để báo." : "After the island opens for a notice."}><Num v={s.collapseSec} min={2} max={60} set={(n) => set({ collapseSec: n })} unit="s" /></Row>
        </Group>
        {tab("notify")}

        {sec("peeks", tr(L, "peeks.page" as Key))}
        {tab("peeks")}
        {resetBlock("notify", NAV.notify[L])}

        {isOn("inbox") && sec("inbox", tr(L, "inbox.page" as Key))}
        {isOn("inbox") && tab("inbox")}
        {isOn("inbox") && resetBlock("inbox", tr(L, "inbox.page" as Key))}
      </>
    ),
    assistant: (
      <>
        {isOn("assistant") ? (
          <>
            {AssistantCore(ctx)}
            {sec("voice", ts("sec.voice"))}
            {VoiceCore(ctx)}
            {resetBlock("assistant", ts("sec.assistantVoice"))}
          </>
        ) : (
          <Group>
            <Row title={tr(L, "assistant.s_modOffTitle" as Key)} desc={tr(L, "assistant.s_modOffDesc" as Key)}>
              <button type="button" className="pri" onClick={() => void set({ modules: { assistant: true } })}>{tr(L, "assistant.s_modOn" as Key)}</button>
            </Row>
          </Group>
        )}
        {agentsShown && tab("agents")}
        {agentsShown && resetBlock("agents", tr(L, "agents.page" as Key))}
      </>
    ),
    hotkeys: (
      <>
        <Group>{hotkeyRows}</Group>
        <InputSettings part="keyboard" lang={L} settings={tabProps.settings} setFeature={tabProps.setFeature} setMsg={setMsg} />
      </>
    ),
    privacy: (
      <>
        <Group>
          <Row title={vi ? "Lưu bản rút gọn của prompt" : "Keep a short prompt summary"} def={dv("storePrompt")} desc={vi ? "Đã che thông tin nhạy cảm." : "Secrets are redacted."}><Toggle on={s.storePrompt} onChange={(v) => set({ storePrompt: v })} label="prompt" /></Row>
          <Row title={vi ? "Chế độ riêng tư" : "Privacy mode"} def={dv("privacyMode")} desc={vi ? "Làm mờ nội dung nhạy cảm, tự bật khi mic hoặc camera đang dùng." : "Blurs sensitive content; on automatically while the mic or camera is in use."}><Toggle on={s.privacyMode} onChange={(v) => set({ privacyMode: v })} label="privacy" /></Row>
          <Row title={vi ? "Ẩn island khỏi ảnh chụp / quay màn hình" : "Hide from screenshots / recordings"} def={dv("hideFromCapture")} desc={vi ? "Một số phần mềm quay vẫn có thể thấy island." : "Some recorders can still see the island."}><Toggle on={s.hideFromCapture} onChange={(v) => set({ hideFromCapture: v })} label="capture" /></Row>
          <Row title={vi ? "Giữ tệp trên Kệ khi mở lại app" : "Keep Shelf files across restarts"} def={dv("shelfKeep")} desc={vi ? "Giữ danh sách tệp, kể cả bản sao nếu Kệ ở chế độ sao chép. Tắt thì xóa khi thoát." : "Keeps the file list, plus copies if the Shelf is in copy mode. Off: cleared on quit."}><Toggle on={s.shelfKeep} onChange={(v) => set({ shelfKeep: v })} label="shelf keep" /></Row>
        </Group>
        <PrivacyCenter
          vi={vi}
          settings={{ ...DEFAULT_PRIV_SETTINGS, ...((d?.settings.features?.priv ?? {}) as Partial<PrivSettings>) }}
          onSettings={(next) => void set({ features: { priv: { ...next } } })}
          snapshot={{ modules: s.modules, assistantProvider: s.assistantProvider, approveFromIsland: s.approveFromIsland, features: d?.settings.features ?? {} } as never}
          onGoto={gotoPage}
        />
      </>
    ),
    about: (
      <>
        <Group>
          <Row title={ts("about.name")} icon={<span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>} desc={version ? `${ts("about.version")} ${version}` : undefined} />
          <Row note title={ts("about.local")} />
          <Row title={ts("about.tour")}><button onClick={() => setWelcome(true)}>{ts("about.tourBtn")}</button></Row>
          <Row title={ts("about.dataFolder")} desc="~/.agent-island"><button onClick={() => window.island.invoke("open:data")}>{ts("about.open")}</button></Row>
          <Row title={ts("about.quit")}><ConfirmButton label={ts("about.quitBtn")} confirm={ts("about.quitConfirm")} onConfirm={() => window.island.invoke("app:quit")} /></Row>
        </Group>
        {sec("updates", tr(L, "updates.page" as Key))}
        {tab("updates")}
        <Fold id="advanced" title={ts("sec.advanced")} open={open.has("advanced")} onToggle={() => toggleOpen("advanced")}>
          <Group>
            <Row title={ts("tech.port")} kw="port|nang cao|advanced" def={dv("port")} desc={ts("tech.portDesc")}><Num v={s.port} min={1024} max={65535} set={(n) => set({ port: n })} /></Row>
            <Row title={ts("tech.logs")} kw="logs|log folder|nhat ky"><button onClick={() => void api("platform")["open-logs"]().then((r) => { if (!r.ok && r.error) setMsg(r.error); }, (e: unknown) => setMsg(failText(e)))}>{ts("tech.open")}</button></Row>
          </Group>
          <Fold id="health" title={tr(L, "health.page" as Key)} open={open.has("health")} onToggle={() => toggleOpen("health")}>{tab("health")}</Fold>
          <Fold id="trouble" title={tr(L, "trouble.page" as Key)} open={open.has("trouble")} onToggle={() => toggleOpen("trouble")}>{tab("trouble")}</Fold>
        </Fold>
      </>
    ),
  };
  // Chung có thêm hai khối đứng sau các hàng lõi.
  pages.general = <>{pages.general}{tab("general")}{sec("backup", ts("page.backup"))}{backup}</>;

  // ---- tìm kiếm ----
  const pageLabel = (id: string) => NAV[id as PageId]?.[L] ?? id;
  /** Mục cũ → nhãn hiện trong kết quả tìm kiếm (mục tự vẽ hàng riêng chỉ tìm được bằng mục này). */
  const secLabels = (): Record<string, string> => {
    const k = (x: string) => tr(L, x as Key);
    return {
      backup: ts("page.backup"), smart: k("smart.title"), profiles: k("profiles.page"), tools: toolsDict[L].page, ent: k("ent.page"), controls: moduleLabel("controls"), calendar: moduleLabel("calendar"), cu: k("cu.page"),
      inbox: k("inbox.page"), peeks: k("peeks.page"), voice: ts("sec.voice"), agents: k("agents.page"), codex: "Codex", updates: k("updates.page"), advanced: ts("sec.advanced"), health: k("health.page"), trouble: k("trouble.page"),
    };
  };
  const buildIndex = (): SearchEntry[] => {
    const extra = sectionKeywords(sections ?? [], new Set([...PAGES, ...Object.keys(PAGE_ALIAS)]));
    const out: SearchEntry[] = PAGES.map((id) => pageEntry(id, NAV[id][L], [NAV[id].vi, NAV[id].en, ...(extra.get(id) ?? [])]));
    for (const [id, label] of Object.entries(secLabels())) {
      let at: { page: PageId; sec?: string } = PAGE_ALIAS[id]!;
      // Mục đang ẩn vì tính năng tắt → dẫn tới công tắc của nó.
      if (id === "inbox" && !isOn("inbox")) at = { page: "features", sec: "inbox" };
      if (id === "profiles" && !isOn("profile")) at = { page: "features", sec: "profile" };
      out.push({ ...secEntry(id, at.page, label, extra.get(id) ?? []), sec: at.sec });
    }
    for (const id of PAGES) {
      const seen = new Map<string, number>(); // neo "x#2" đếm xuyên suốt trang: hàng lõi rồi tới hàng của tab, đúng thứ tự trên màn hình
      out.push(...collectEntries(pages[id], id, { Row, Group, Fold }, seen));
      if (id === "features") out.push(...collectEntries(tabById("cu")?.index?.(tabProps), id, { Row, Group }, seen, tr(L, "cu.page" as Key), "cu"));
      if (id === "assistant" && agentsShown) out.push(...collectEntries(tabById("agents")?.index?.(tabProps), id, { Row, Group }, seen));
    }
    return out;
  };
  const result = searching ? searchSettings(buildIndex(), query) : { hits: [] };
  const crumb = (h: SearchHit) => [pageLabel(h.entry.page), h.entry.section].filter((x, i, a) => x && a.indexOf(x) === i).join(" › ");
  const pick = (h: SearchHit) => {
    const e = h.entry;
    setQuery(""); setPage(e.page as PageId); reveal(e.open); reveal(e.sec);
    if (e.anchor) setJump(e.anchor); else if (e.sec) setSecJump(e.sec); else setJump("");
  };

  const resetSec = RESET_OF_PAGE[page];
  const showReset = !!resetSec && canReset(resetSec);
  return (
    <LangContext.Provider value={L}>
    <div className="shell">
      <aside className="side">
        <div className="brand"><img className="logo" src={logoUrl} alt="" width={28} height={28} /><span className="bn">Agent Island</span></div>
        <nav aria-label={ts("nav.pages")}>
          {PAGES.map((id) => <button key={id} className={`nav ${page === id && !searching ? "on" : ""}`} onClick={() => { setQuery(""); setPage(id); setSecJump(null); }} title={NAV[id][L]} aria-label={NAV[id][L]} aria-current={page === id && !searching ? "page" : undefined}><span className="nav-ic" style={tileStyle(PAGE_HUES[id] ?? FALLBACK_HUE)} aria-hidden="true"><Icon name={NAV[id].icon} size={14} /></span><span className="nav-t">{NAV[id][L]}</span></button>)}
        </nav>
        {version && <button type="button" className="side-ver" onClick={() => { setQuery(""); setPage("about"); setSecJump(null); }}>{ts("about.version")} {version}</button>}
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
          <SearchResults lang={L} query={query} result={result} crumb={crumb} onPick={pick} backToInput={() => searchRef.current?.focus()} />
        ) : (
          <Fragment key={page}>{/* key: tiêu đề và nội dung cùng vào một nhịp khi đổi trang */}
            <header className="pane-head">
              <h1 ref={titleRef} tabIndex={-1}>{NAV[page][L]}</h1>
              {showReset && <ConfirmButton className="reset-btn" label={ts("reset.section")} confirm={ts("reset.sectionConfirm")} disabled={!!busy} onConfirm={() => resetPage(resetSec!, NAV[page][L])} />}
            </header>
            {pages[page]}
          </Fragment>
        )}
      </main>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label={ts("backup.import")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void doImport(f); }} />
      <ResetAllSheet lang={L} open={flow.phase === "confirming" || flow.phase === "running" || flow.phase === "error"} running={flow.phase === "running"} error={flow.phase === "error" ? (flow.message === "unsupported" ? ts("reset.unsupported") : ts("reset.failed", { err: flow.message })) : undefined}
        onCancel={() => flowDispatch({ type: "cancel" })} onConfirm={() => void confirmResetAll()} />
    </div>
    </LangContext.Provider>
  );
}
