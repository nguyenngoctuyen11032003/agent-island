import { useEffect, useRef, useState } from "react";
import type { ModuleInfo } from "../core/types";
import { t as tr, type Lang } from "./i18n";
import { Icon } from "./icons";
import { Onboarding } from "./Onboarding";
import { PhoneSection } from "./PhoneSection";
import { ThemePicker } from "./ThemePicker";
import { HotkeyInput } from "./HotkeyInput";
import { prettyAccelerator } from "../core/hotkey";
import { TabsEditor } from "./TabsEditor";
import { ConfirmButton, Group, Num, Progress, Row, Slider, TextIn, Toggle } from "./settings-ui";
import { api } from "./ipc-ns";
import { SETTINGS_TABS } from "./settings-tabs";
import { FeatureBoundary } from "./FeatureBoundary";
import type { SettingsTabProps } from "./settings-tabs/types";
import { MicSelect, MicTest } from "./MicTest";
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

/** Biểu tượng kiểu ứng dụng iOS cho từng tính năng: ô bo tròn có gradient riêng. */
const MOD_ICON: Record<string, { icon: string; c1: string; c2: string }> = {
  agents: { icon: "agent", c1: "#5ab0ff", c2: "#2f6bff" }, media: { icon: "music", c1: "#ff6b8b", c2: "#e8325c" },
  calls: { icon: "phone", c1: "#4fe08a", c2: "#1fae5b" }, system: { icon: "system", c1: "#8e9bb0", c2: "#56627a" },
  pomodoro: { icon: "timer", c1: "#ffb347", c2: "#ff7a1a" }, notes: { icon: "note", c1: "#ffd75e", c2: "#f0a91c" },
  clipboard: { icon: "clip", c1: "#9c8cff", c2: "#5b4be0" }, assistant: { icon: "sparkle", c1: "#c38bff", c2: "#5b7cff" },
  calendar: { icon: "calendar", c1: "#ff7a7a", c2: "#e0433f" }, controls: { icon: "grid", c1: "#5ad1ff", c2: "#1f8fe0" },
  peeks: { icon: "bell", c1: "#ffb36b", c2: "#f07a1c" }, notifications: { icon: "bell", c1: "#ff8a65", c2: "#f0452b" },
  lyrics: { icon: "music", c1: "#ff7ab8", c2: "#d6338a" }, updater: { icon: "download", c1: "#7ee0a1", c2: "#26a85a" },
  codex: { icon: "agent", c1: "#a5b4c8", c2: "#56627a" },
};
export function AppIcon({ id }: { id: string }) {
  if (id === "assistant") return <span className="app-ic logo-ic" aria-hidden="true"><img src={logoUrl} alt="" width={32} height={32} /></span>;
  const m = MOD_ICON[id] ?? { icon: "grid", c1: "#8e9bb0", c2: "#56627a" };
  return <span className="app-ic" style={{ ["--c1" as string]: m.c1, ["--c2" as string]: m.c2 }} aria-hidden="true"><Icon name={m.icon} size={17} /></span>;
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


type CorePage = "general" | "features" | "assistant" | "voice" | "notify" | "privacy" | "advanced";
/** Trang có sẵn, hoặc id trang mới của một tính năng (settings-tabs/index.ts). */
type Page = CorePage | (string & {});
/** Mỗi mục có ô icon màu riêng như Cài đặt của iPhone: nhìn màu là nhận ra trang. */
const CORE_NAV: Array<{ id: CorePage; icon: string; vi: string; en: string; c1: string; c2: string }> = [
  { id: "general", icon: "palette", vi: "Chung", en: "General", c1: "#9aa3b2", c2: "#5f6878" },
  { id: "features", icon: "grid", vi: "Tính năng", en: "Features", c1: "#5ab0ff", c2: "#2f6bff" },
  { id: "assistant", icon: "chat", vi: "Trợ lý", en: "Assistant", c1: "#c38bff", c2: "#6b5bff" },
  { id: "voice", icon: "mic", vi: "Giọng nói", en: "Voice", c1: "#ff6b8b", c2: "#e8325c" },
  { id: "notify", icon: "bell", vi: "Thông báo & tập trung", en: "Notifications & focus", c1: "#ff8a65", c2: "#f0452b" },
  { id: "privacy", icon: "shield", vi: "Riêng tư & dữ liệu", en: "Privacy & data", c1: "#4fe08a", c2: "#1fae5b" },
  { id: "advanced", icon: "gear", vi: "Nâng cao", en: "Advanced", c1: "#8e9bb0", c2: "#4a5468" },
];
/** Trang mới của tính năng chen trước "Riêng tư & dữ liệu"; tab trùng id trang có sẵn thì chèn vào cuối trang đó. */
const EXT_PAGES = SETTINGS_TABS.filter((x) => !CORE_NAV.some((n) => n.id === x.id));
const NAV: Array<{ id: Page; icon: string | React.ComponentType<{ size: number }>; vi: string; en: string; c1: string; c2: string }> = [
  ...CORE_NAV.slice(0, CORE_NAV.findIndex((n) => n.id === "privacy")),
  ...EXT_PAGES.map((x) => ({ id: x.id, icon: x.icon, vi: tr("vi", x.label), en: tr("en", x.label), c1: x.c1, c2: x.c2 })),
  ...CORE_NAV.slice(CORE_NAV.findIndex((n) => n.id === "privacy")),
];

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
  const pane = useRef<HTMLElement>(null);
  const load = () => window.island.invoke<Data>("settings:get").then((x) => { setD(x); setLoadErr(""); }, (e: unknown) => setLoadErr(String((e as Error)?.message ?? e)));
  useEffect(() => { void window.island.invoke<{ found: boolean; version?: string; path?: string }>("assistant:cli-status").then(setCli); void window.island.invoke("voice:status").then(setVoice); void window.island.invoke("tts:status").then(setTts); return window.island.onVoice((ev) => { if (ev.type === "voice") { setVoice((v) => ({ ...v, ...ev.status })); if (!ev.status.installing) void refreshVoice(); } if (ev.type === "tts") setTts((v) => ({ ...v, ...ev.status })); }); }, []);
  useEffect(() => { void load(); const i = setInterval(load, 5000); return () => clearInterval(i); }, []);
  // Cửa sổ đang mở mà được gọi lại với "#welcome": mở hướng dẫn làm quen.
  useEffect(() => window.island.onRoute((h) => { if (h === "#welcome") setWelcome(true); else if (NAV.some((n) => `#${n.id}` === h)) setPage(h.slice(1) as Page); }), []);
  useEffect(() => { document.body.classList.toggle("glass", !!d?.settings.glass); }, [d?.settings.glass]);
  // Đổi trang: về đầu trang và bỏ thông báo của trang trước (trước đây giữ nguyên vị trí cuộn của trang cũ).
  useEffect(() => { pane.current?.scrollTo(0, 0); setMsg(""); }, [page]);
  useEffect(() => { api("platform").info().then((i) => setVersion(i?.version ?? ""), () => undefined); }, []);
  if (!d && loadErr) return <div className="eb" role="alert"><b>Không đọc được cài đặt</b><small>{loadErr}</small><button onClick={() => void load()}>Thử lại</button></div>;
  if (!d) return <div className="boot" role="status"><span className="spin" />{location.hash === "#welcome" ? "" : "Agent Island"}</div>;
  const s = d.settings;
  const L = s.language;
  const vi = L === "vi";
  const HOTKEYS = { hotkey: vi ? "Bung/thu" : "Toggle", launcherHotkey: "Launcher", liveHotkey: vi ? "Nói trực tiếp" : "Talk live", assistantHotkey: vi ? "Mở trợ lý" : "Open assistant", voiceHotkey: vi ? "Nói" : "Voice" } as const;
  const hotkeyOthers = (self: keyof typeof HOTKEYS) => (Object.keys(HOTKEYS) as Array<keyof typeof HOTKEYS>).filter((k) => k !== self && s[k]).map((k) => ({ label: HOTKEYS[k], v: s[k] }));
  const failText = (e: unknown) => String((e as Error)?.message ?? e);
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

  const tabProps: SettingsTabProps = {
    settings: s as unknown as SettingsTabProps["settings"], lang: L, t: (k) => tr(L, k), setMsg, reload: () => void load(),
    setFeature: async (ns, patch) => { await set({ features: { [ns]: patch } } as Partial<S>); },
  };
  const pages: Record<CorePage, React.ReactNode> = {
    general: (
      <>
        <Group title={vi ? "Giao diện" : "Appearance"}>
          <Row title={vi ? "Ngôn ngữ" : "Language"} desc={s.languageAuto ? (vi ? "Theo ngôn ngữ hiển thị của Windows: tiếng Việt nếu Windows ưu tiên tiếng Việt, còn lại tiếng Anh." : "Follows Windows' display language: Vietnamese if Windows prefers it, English otherwise.") : undefined}>
            <select value={s.languageAuto ? "system" : s.language} onChange={(e) => set(e.target.value === "system" ? { languageAuto: true } : { language: e.target.value as Lang, languageAuto: false })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </Row>
          <Row title={vi ? "Chủ đề màu" : "Theme"} stack><ThemePicker value={s.theme} lang={L} onPick={(id) => set({ theme: id })} /></Row>
        </Group>
        <Group title="Liquid Glass">
          <Row title={vi ? "Xem trước" : "Preview"} stack><GlassPreview on={s.glass} blur={s.glassBlur} tint={s.glassTint} shine={s.glassShine} /></Row>
          <Row title={vi ? "Hiệu ứng kính lỏng" : "Liquid Glass effect"} desc={vi ? "Island trong mờ, viền phản quang và ánh sáng chuyển động nhẹ phía sau, giống iOS." : "Translucent island, specular rim and a soft moving light field, like iOS."}>
            <Toggle on={s.glass} onChange={(v) => set({ glass: v })} label="Liquid Glass" />
          </Row>
          {s.glass && <>
            <Row title={vi ? "Độ nhòe ánh sáng" : "Light blur"} desc={vi ? "Ánh sáng phía sau lớp kính mềm hay sắc." : "How soft the light behind the glass is."}>
              <Slider v={s.glassBlur} min={0} max={40} unit=" px" label="blur" onPreview={(n) => previewGlass("glassBlur", n)} onCommit={(n) => set({ glassBlur: n })} />
            </Row>
            <Row title={vi ? "Độ đậm của kính" : "Glass opacity"} desc={vi ? "Thấp: trong hơn, thấy nền phía sau. Cao: dễ đọc hơn." : "Low: more see-through. High: easier to read."}>
              <Slider v={s.glassTint} min={35} max={100} unit="%" label="opacity" onPreview={(n) => previewGlass("glassTint", n)} onCommit={(n) => set({ glassTint: n })} />
            </Row>
            <Row title={vi ? "Độ phản quang viền" : "Rim highlight"}>
              <Slider v={s.glassShine} min={0} max={100} unit="%" label="shine" onPreview={(n) => previewGlass("glassShine", n)} onCommit={(n) => set({ glassShine: n })} />
            </Row>
            <Row title={vi ? "Khôi phục mặc định" : "Reset to defaults"}><button onClick={() => set({ glassBlur: 22, glassTint: 72, glassShine: 60 })}>{vi ? "Mặc định" : "Defaults"}</button></Row>
          </>}
          <Row title={vi ? "Màu theo ảnh bìa" : "Tint from album art"} desc={vi ? "Khi đang phát nhạc/video, island và thẻ nhạc lấy màu từ ảnh bìa." : "While media plays, the island and media card take colour from the artwork."}>
            <Toggle on={s.artTint} onChange={(v) => set({ artTint: v })} label="art tint" />
          </Row>
        </Group>
        <Group title="Island">
          <Row title={vi ? "Rê chuột để bung" : "Open on hover"} desc={vi ? "Tắt: bấm vào viên thuốc mới bung, rời chuột thì thu lại." : "Off: click the pill to open it; it closes when the pointer leaves."}>
            <Toggle on={s.openOnHover} onChange={(v) => set({ openOnHover: v })} label="hover" />
          </Row>
          <Row title={vi ? "Bấm xuyên qua viên thuốc" : "Click through the pill"} desc={s.openOnHover ? (vi ? "Khi thu gọn, cú bấm đi xuống cửa sổ bên dưới (ví dụ tab trình duyệt); dừng chuột trên island ~0,4 s để bung." : "While closed, clicks go to the window below (a browser's tabs); rest the pointer ~0.4 s to open.") : (vi ? "Cần bật “Rê chuột để bung”." : "Needs “Open on hover”.")}>
            <Toggle on={s.openOnHover && s.passThrough} disabled={!s.openOnHover} onChange={(v) => { if (s.openOnHover) void set({ passThrough: v }); }} label="pass-through" />
          </Row>
          <Row title={vi ? "Hoạt ảnh" : "Motion"} desc={vi ? "“Theo Windows” giảm hoạt ảnh khi tắt Hiệu ứng hoạt ảnh trong Windows." : "“Same as Windows” reduces motion when Windows' animation effects are off."}>
            <select value={s.motion} onChange={(e) => set({ motion: e.target.value as S["motion"] })}>
              <option value="system">{vi ? "Theo Windows" : "Same as Windows"}</option><option value="reduced">{vi ? "Giảm" : "Reduced"}</option><option value="full">{vi ? "Đầy đủ" : "Full"}</option>
            </select>
          </Row>
          <Row title={vi ? "Tab trên island" : "Island tabs"} desc={vi ? "Thứ tự và tab hiện trên thanh dưới. Tab chỉ có khi có dữ liệu (Agent, Clipboard, Kệ) vẫn chờ tới lúc đó." : "Order and which tabs show in the bottom bar. Tabs that need content (Agents, Clipboard, Shelf) still wait for it."} stack>
            <TabsEditor lang={L} order={s.tabOrder} hidden={s.hiddenTabs} onChange={(p) => void set(p)} />
          </Row>
        </Group>
        <Group title={vi ? "Hiển thị & khởi động" : "Display & startup"}>
          <Row title={vi ? "Màn hình hiển thị" : "Display"} desc={vi ? "Màn hình đặt island." : "Which screen hosts the island."}>
            <select value={String(s.display)} onChange={(e) => set({ display: e.target.value === "primary" || e.target.value === "cursor" ? e.target.value : Number(e.target.value) })}>
              <option value="primary">{vi ? "Màn hình chính" : "Primary"}</option><option value="cursor">{vi ? "Màn hình có chuột" : "Cursor display"}</option>
              {d.displays.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Row>
          <Row title={vi ? "Khởi động cùng hệ điều hành" : "Start with the OS"}><Toggle on={s.autostart} onChange={(v) => set({ autostart: v })} label="autostart" /></Row>
          {/Mac/.test(navigator.userAgent) && <Row title={vi ? "Độ lệch tai thỏ (macOS)" : "Notch offset (macOS)"}><Num v={s.notchOffset} set={(n) => set({ notchOffset: n })} unit="px" /></Row>}
        </Group>
        <Group title={vi ? "Phím tắt" : "Shortcuts"}>
          <Row note title={vi ? "Mặc định dùng Ctrl + Alt + phím ít bị trùng. Bấm vào ô rồi nhấn tổ hợp phím để đổi; Esc để hủy, Backspace hoặc nút xóa để bỏ phím tắt." : "Defaults use Ctrl + Alt + a rarely used key. Click a box and press a key combo to change it; Esc cancels, Backspace or the clear button removes the shortcut."} />
          {!!d.hotkeyFailed?.length && <Row title={vi ? "Có phím tắt không dùng được" : "Some shortcuts don't work"} desc={vi ? `${d.hotkeyFailed.map((k) => prettyAccelerator(k)).join(", ")} đang bị ứng dụng khác chiếm. Ô màu đỏ bên dưới: hãy chọn tổ hợp khác.` : `${d.hotkeyFailed.map((k) => prettyAccelerator(k)).join(", ")} is taken by another app. Pick another combo in the red box below.`} />}
          {/Windows/.test(navigator.userAgent) && <Row title={vi ? "Nhấn Ctrl hai lần để bung / thu" : "Double-tap Ctrl to toggle"} desc={vi ? "Nhấn rồi thả Ctrl hai lần thật nhanh. Cần một tiến trình nền nhỏ (~70 MB RAM), nên mặc định tắt." : "Press and release Ctrl twice quickly. Needs a small background process (~70 MB RAM), so it is off by default."}><Toggle on={s.doubleCtrl === true} onChange={(v) => set({ doubleCtrl: v })} label="double-ctrl" /></Row>}
          <Row title={vi ? "Bung / thu island" : "Toggle island"}><HotkeyInput v={s.hotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("hotkey")} onChange={(v) => set({ hotkey: v })} /></Row>
          <Row title={vi ? "Mở trợ lý" : "Open assistant"}><HotkeyInput v={s.assistantHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("assistantHotkey")} onChange={(v) => set({ assistantHotkey: v })} /></Row>
          <Row title={vi ? "Nói chuyện trực tiếp với AI" : "Talk live with AI"} desc={vi ? `Mở ngay chế độ nói chuyện bằng giọng với AI (mic mở liên tục).${s.liveHotkey ? "" : " Mặc định để trống để không vô tình bật mic; gợi ý: Ctrl + Alt + Shift + L."}` : `Jump straight into a voice conversation (the mic stays on).${s.liveHotkey ? "" : " Empty by default so the mic never opens by accident; try Ctrl + Alt + Shift + L."}`}><HotkeyInput v={s.liveHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("liveHotkey")} onChange={(v) => set({ liveHotkey: v })} /></Row>
          <Row title={vi ? "Nói để ra lệnh" : "Push to talk"} desc={vi ? "Mic chỉ mở khi bạn bấm, tự đóng khi bạn ngừng nói." : "The mic opens only when you press, closes when you stop talking."}><HotkeyInput v={s.voiceHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("voiceHotkey")} onChange={(v) => set({ voiceHotkey: v })} /></Row>
          <Row title={vi ? "Tìm nhanh (launcher)" : "Quick search (launcher)"}><HotkeyInput v={s.launcherHotkey} vi={vi} failed={d.hotkeyFailed} others={hotkeyOthers("launcherHotkey")} onChange={(v) => set({ launcherHotkey: v })} /></Row>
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
          <Row title={vi ? "Cách kết nối" : "Connection"} desc={vi ? "CLI dùng tài khoản Claude đã đăng nhập trên máy, không cần API key." : "CLI uses the Claude account you are signed in with; no API key needed."}>
            <div className="seg" role="group" aria-label={vi ? "Cách kết nối" : "Connection"}><button className={s.assistantProvider === "cli" ? "on" : ""} aria-pressed={s.assistantProvider === "cli"} onClick={() => set({ assistantProvider: "cli" })}>CLI</button><button className={s.assistantProvider === "api" ? "on" : ""} aria-pressed={s.assistantProvider === "api"} onClick={() => set({ assistantProvider: "api" })}>API key</button></div>
          </Row>
          {s.assistantProvider === "cli" ? (
            <>
              <Row title="Claude CLI" desc={vi ? "Chạy ở thư mục trung lập, tắt công cụ và MCP, không lưu phiên, không hiện như một agent." : "Runs in a neutral folder, tools and MCP off, no saved session, never shown as an agent."}>
                {cli === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : cli.found ? <span className="ok">✓ {vi ? "Đã kết nối" : "Connected"}{cli.version ? ` · ${cli.version}` : ""}</span> : <span className="err">{vi ? "Không thấy lệnh `claude`" : "`claude` not found"}</span>}
              </Row>
              <Row title="Model">
                <select value={s.assistantModel} onChange={(e) => set({ assistantModel: e.target.value })}>
                  <option value="">{vi ? "Mặc định của Claude CLI" : "Claude CLI default"}</option>
                  <option value="claude-fable-5-2">Fable 5.2 — {vi ? "mạnh nhất" : "most capable"}</option>
                  <option value="claude-opus-5-5">Opus 5.5</option>
                  <option value="claude-sonnet-5-5">Sonnet 5.5 — {vi ? "cân bằng" : "balanced"}</option>
                  <option value="claude-haiku-5-5">Haiku 5.5 — {vi ? "nhanh, rẻ nhất" : "fastest, cheapest"}</option>
                  {s.assistantModel && !["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].includes(s.assistantModel) && <option value={s.assistantModel}>{s.assistantModel}</option>}
                </select>
              </Row>
              <Row title={vi ? "Cho phép tra web (chỉ đọc)" : "Allow read-only web search"} desc={vi ? "Dùng khi trả lời và cho lịch “hỏi Claude”. Mặc định tắt." : "Used for answers and scheduled asks. Off by default."}><Toggle on={s.assistantWeb} onChange={(v) => set({ assistantWeb: v })} label="web" /></Row>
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
              <Row title="Model">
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
          <Row title={vi ? "Kèm trạng thái agent" : "Include agent status"} desc={vi ? "Gửi kèm tình trạng các phiên Claude/Codex để trợ lý trả lời được “agent đang làm gì”." : "Send your Claude/Codex session status so the assistant can answer about them."}><Toggle on={s.assistantWithAgents !== false} onChange={(v) => set({ assistantWithAgents: v })} label="agents" /></Row>
          <Row title={vi ? "Giới hạn token / ngày" : "Daily token limit"} desc={vi ? "0 = không giới hạn." : "0 = unlimited."}><Num v={s.assistantDailyTokens} min={0} set={(n) => set({ assistantDailyTokens: n })} /></Row>
        </Group>
        <Group title={vi ? "Hook Claude Code" : "Claude Code hook"}>
          <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Hook nằm trong ~/.claude/settings.json, có sao lưu, giữ nguyên hook của bạn." : "Lives in ~/.claude/settings.json, backed up, your hooks are kept."}>
            {d.hooks.error ? <span className="err">{d.hooks.error}</span> : d.hooks.installed ? <span className="ok">✓ {vi ? "Đã cài" : "Installed"}</span> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
          </Row>
          <Row title={vi ? "Cài đặt hook" : "Manage hook"} desc={vi ? "Phiên Claude đang mở cần khởi động lại sau khi cài." : "Restart open Claude sessions after installing."}>
            <div className="inline"><button className="pri" disabled={!!busy} aria-busy={busy === "hook:install" || undefined} onClick={() => void hook("install")}>{busy === "hook:install" ? working : d.hooks.installed ? (vi ? "Cài lại / cập nhật" : "Reinstall / update") : (vi ? "Cài hook" : "Install hook")}</button>{(d.hooks.installed || !!d.hooks.error) && <ConfirmButton className="" disabled={!!busy} label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Gỡ hook?" : "Remove hook?"} onConfirm={() => hook("uninstall")} />}</div>
          </Row>
          <Row title={vi ? "Allow / Deny ngay trên island" : "Allow / Deny on the island"} desc={vi ? "Mặc định tắt (chỉ đọc). Bật xong bấm “Cài lại / cập nhật”." : "Off by default (read-only). After enabling press “Reinstall / update”."}><Toggle on={s.approveFromIsland} onChange={(v) => set({ approveFromIsland: v })} label="approve" /></Row>
        </Group>
      </>
    ),
    voice: (
      <>
      <Group title={vi ? "Nhận dạng giọng nói" : "Speech recognition"}>
        <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Chạy hoàn toàn trên máy (whisper.cpp). Âm thanh không gửi đi và bị xóa ngay sau khi nhận dạng." : "Runs fully on this PC (whisper.cpp). Audio is never sent and deleted right after."}>
          {voice === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : voice.ready ? <span className="ok">✓ {voice.active ? `${voice.active.model} · ${voice.active.gpu ? "GPU" : "CPU"}` : (vi ? "Đã cài" : "Installed")}</span> : voice.installing ? <span className="muted" role="status">{vi ? "Đang tải…" : "Downloading…"}</span> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
        </Row>
        <Row title={vi ? "Chất lượng" : "Quality"} desc={vi ? "Chính xác: nghe đúng dấu và từ hơn hẳn, cần GPU NVIDIA để nhanh (~0,5–1 s mỗi câu; CPU ~20 s). Nhanh: nhẹ, hay sai dấu khi mic nhỏ hoặc ồn." : "Accurate: far fewer mistakes, needs an NVIDIA GPU to be fast (~0.5–1 s per sentence; CPU ~20 s). Fast: light, more errors with quiet or noisy mics."}>
          <select value={s.voiceQuality} onChange={(e) => void set({ voiceQuality: e.target.value as S["voiceQuality"] }).then(refreshVoice)}>
            <option value="auto">{vi ? "Tự động" : "Automatic"}</option>
            <option value="accurate">{vi ? "Chính xác (large-v3-turbo)" : "Accurate (large-v3-turbo)"}</option>
            <option value="fast">{vi ? "Nhanh (small)" : "Fast (small)"}</option>
          </select>
        </Row>
        {voice?.gpu?.nvidia && <Row title={vi ? "Tăng tốc bằng GPU NVIDIA" : "NVIDIA GPU acceleration"} desc={voice.gpu.failed ? <span className="err">{vi ? "GPU vừa lỗi, đang tạm dùng CPU (cập nhật driver NVIDIA rồi mở lại app)." : "The GPU failed; using CPU for now (update the NVIDIA driver, then restart the app)."}</span> : (vi ? "Dùng bản whisper.cpp CUDA khi đã tải." : "Uses the CUDA build of whisper.cpp once downloaded.")}><Toggle on={s.voiceGpu} onChange={(v) => void set({ voiceGpu: v }).then(refreshVoice)} label="gpu" /></Row>}
        {!!voice?.info?.items.length && <Row title={vi ? "Cần tải thêm" : "To download"} stack desc={<ul className="srcs">{voice.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · <span className="muted">{i.from}</span></li>)}</ul>} />}
        {!!voice?.info?.items.length && <Row title={vi ? "Tải về" : "Download"} desc={voice.error ? <span className="err">{voice.error}</span> : (vi ? "Kiểm SHA-256 từng tệp, lưu trong ~/.agent-island/voice." : "Each file is SHA-256 checked, saved in ~/.agent-island/voice.")}>
          <button className="pri" disabled={voice.installing} onClick={() => { void window.island.invoke("voice:install").catch((e: unknown) => setMsg(failText(e))); }}>{voice.installing ? (vi ? "Đang tải…" : "Downloading…") : `${voice.error ? (vi ? "Thử lại" : "Retry") : (vi ? "Tải về" : "Download")}${voice.info.total ? ` (${voice.info.total})` : ""}`}</button>
        </Row>}
        {voice?.installing && <div className="srow prog-row"><Progress pct={pctOf(voice.progress)} label={voice.progress?.step || (vi ? "Đang chuẩn bị" : "Preparing")} /></div>}
        <Row title={vi ? "Micro" : "Microphone"} desc={vi ? "Chọn mic gần miệng nhất (tai nghe có mic, mic rời). Mic ảo của phần mềm ghi màn hình hay “Stereo Mix” không thu giọng bạn." : "Pick the mic closest to your mouth. Virtual mics from screen recorders or “Stereo Mix” don't capture your voice."}><MicSelect value={s.voiceMic} onChange={(v) => void set({ voiceMic: v })} vi={vi} /></Row>
        <Row title={vi ? "Lọc tiếng ồn" : "Noise filter"} desc={vi ? "Nên tắt: bộ lọc làm méo giọng nên nhận sai dấu hơn, whisper vốn chịu ồn tốt. Chỉ bật khi phòng rất ồn." : "Best off: the filter distorts speech and causes more mistakes; whisper handles noise well. Turn on only in very loud rooms."}><Toggle on={s.voiceNoise} onChange={(v) => void set({ voiceNoise: v })} label="noise" /></Row>
        <Row title={vi ? "Thử mic" : "Test the mic"} stack desc={vi ? "Nói thử một câu để xem nhận dạng đúng chưa; bấm “Nghe lại” để nghe đúng những gì mic thu được." : "Say a sentence to check recognition; “Play back” lets you hear exactly what the mic captured."}><MicTest mic={s.voiceMic} noise={s.voiceNoise} vi={vi} ready={!!voice?.ready} /></Row>
        <Row title={vi ? "Ngôn ngữ nói" : "Spoken language"}><select value={s.voiceLang} onChange={(e) => set({ voiceLang: e.target.value as "vi" | "en" })}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></Row>
        {voice?.ready && <Row title={vi ? "Gỡ giọng nói" : "Remove voice"} desc={vi ? "Xóa toàn bộ ~/.agent-island/voice." : "Deletes all of ~/.agent-island/voice."}><ConfirmButton label={vi ? "Gỡ" : "Remove"} confirm={vi ? "Xóa các tệp đã tải?" : "Delete downloaded files?"} onConfirm={async () => { try { await window.island.invoke("voice:uninstall"); } catch (e) { setMsg(failText(e)); } void refreshVoice(); }} /></Row>}
      </Group>
      <Group title={vi ? "Giọng đọc tiếng Việt (offline)" : "Vietnamese voice (offline)"}>
        <Row title={vi ? "Trạng thái" : "Status"} desc={vi ? "Model Claude chỉ trả về chữ. Giọng Piper đọc chữ thành tiếng ngay trên máy, không gửi đi đâu." : "Claude returns text only. The Piper voice reads it aloud on this PC; nothing is sent anywhere."}>
          {tts === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : tts.ready ? <span className="ok">✓ {vi ? "Đã cài" : "Installed"}</span> : tts.installing ? <span className="muted" role="status">{vi ? "Đang tải…" : "Downloading…"}</span> : <span className="muted">{vi ? "Chưa cài" : "Not installed"}</span>}
        </Row>
        {!tts?.ready && tts?.info && <Row title={vi ? "Sẽ tải về (một lần)" : "Will download (once)"} stack desc={<ul className="srcs">{tts.info.items.map((i) => <li key={i.name}><b>{i.name}</b> · {i.size} · {i.from}</li>)}</ul>} />}
        <Row title={tts?.ready ? (vi ? "Nghe thử" : "Test voice") : (vi ? "Tải giọng đọc" : "Download voice")} desc={tts?.error ? <span className="err">{tts.error}</span> : ttsTest ? <span className="err">{ttsTest}</span> : undefined}>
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
        <Row title={vi ? "Đọc to câu trả lời" : "Read answers aloud"} desc={vi ? "Tiếng Việt dùng giọng offline bên trên; tiếng Anh dùng giọng có sẵn của Windows." : "Vietnamese uses the offline voice above; English uses the built-in Windows voice."}><Toggle on={s.speak} onChange={(v) => set({ speak: v })} label="speak" /></Row>
        <Row title={vi ? "Nói chen ngang" : "Allow interrupting"} desc={vi ? "Khi nói trực tiếp, bạn nói xen vào thì trợ lý dừng lại để nghe." : "In live mode, speaking over the assistant makes it stop and listen."}><Toggle on={s.bargeIn !== false} onChange={(v) => set({ bargeIn: v })} label="barge" /></Row>
      </Group>
      </>
    ),
    notify: (
      <>
        <Group title={vi ? "Thông báo" : "Notifications"}>
          <Row title={vi ? "Âm báo" : "Sound"}><Toggle on={s.sound} onChange={(v) => set({ sound: v })} label="sound" /></Row>
          <Row title={vi ? "Tự thu lại sau" : "Auto-collapse after"}><Num v={s.collapseSec} min={2} max={60} set={(n) => set({ collapseSec: n })} unit="s" /></Row>
          <Row title={vi ? "Coi là im lặng sau" : "Mark as silent after"} desc={vi ? "Phiên không có sự kiện quá lâu sẽ hiện là “im lặng”." : "Sessions with no events for this long show as “silent”."}><Num v={s.staleSec} min={30} max={1800} set={(n) => set({ staleSec: n })} unit="s" /></Row>
          <Row title={vi ? "Cảnh báo CPU từ" : "CPU alert at"}><Num v={s.cpuThreshold} min={50} max={100} set={(n) => set({ cpuThreshold: n })} unit="%" /></Row>
          <Row title={vi ? "Cảnh báo RAM từ" : "RAM alert at"}><Num v={s.ramThreshold} min={50} max={100} set={(n) => set({ ramThreshold: n })} unit="%" /></Row>
        </Group>
        <Group title={vi ? "Tập trung & ghi chú" : "Focus & notes"}>
          <Row title={vi ? "Phiên tập trung" : "Focus session"}><Num v={s.focusMinutes} min={1} max={180} set={(n) => set({ focusMinutes: n })} unit={vi ? "phút" : "min"} /></Row>
          <Row title={vi ? "Giờ nghỉ" : "Break"}><Num v={s.breakMinutes} min={1} max={60} set={(n) => set({ breakMinutes: n })} unit={vi ? "phút" : "min"} /></Row>
          <Row title={vi ? "Thư mục ghi chú" : "Notes folder"} desc={vi ? "Để trống để dùng thư mục mặc định." : "Leave empty to use the default folder."} stack><TextIn v={s.notesDir} placeholder="~/Documents/AgentIsland-Notes" onCommit={(v) => set({ notesDir: v })} /></Row>
        </Group>
      </>
    ),
    privacy: (
      <>
        <Group title={vi ? "Riêng tư" : "Privacy"}>
          <Row title={vi ? "Lưu bản rút gọn của prompt" : "Keep a short prompt summary"} desc={vi ? "Tối đa 80 ký tự, đã che thông tin nhạy cảm." : "Max 80 chars, secrets redacted."}><Toggle on={s.storePrompt} onChange={(v) => set({ storePrompt: v })} label="prompt" /></Row>
          <Row title={vi ? "Chế độ riêng tư" : "Privacy mode"} desc={vi ? "Làm mờ nội dung nhạy cảm; tự bật khi mic/camera đang dùng." : "Blurs sensitive content; automatic while mic/camera is in use."}><Toggle on={s.privacyMode} onChange={(v) => set({ privacyMode: v })} label="privacy" /></Row>
          <Row title={vi ? "Ẩn island khỏi ảnh chụp / quay màn hình" : "Hide from screenshots / recordings"} desc={vi ? "Windows 10 2004+; hiệu quả tùy phần mềm quay." : "Windows 10 2004+; depends on the recorder."}><Toggle on={s.hideFromCapture} onChange={(v) => set({ hideFromCapture: v })} label="capture" /></Row>
          <Row title={vi ? "Giữ tệp trên Kệ khi mở lại app" : "Keep Shelf files across restarts"} desc={vi ? "Kệ chỉ lưu đường dẫn, không sao chép tệp. Tắt: kệ trống mỗi lần mở app." : "The Shelf stores paths only, never copies. Off: the Shelf starts empty each time."}><Toggle on={s.shelfKeep} onChange={(v) => set({ shelfKeep: v })} label="shelf keep" /></Row>
        </Group>
      </>
    ),
    advanced: (
      <>
        <Group title={vi ? "Dự án" : "Projects"}>
          <Row title={vi ? "Tên hiển thị & ẩn dự án" : "Display names & hiding"} desc={vi ? "Đặt tên ngắn gọn cho từng thư mục dự án, hoặc ẩn dự án khỏi island." : "Give each project folder a short name, or hide it from the island."} />
          {d.projects.length === 0 && <Row note title={vi ? "Chưa có dự án nào. Dự án xuất hiện ở đây sau khi một phiên Claude hoặc Codex chạy trong thư mục đó." : "No projects yet. A project shows up here once a Claude or Codex session has run in its folder."} />}
          {d.projects.map((p) => (
            <Row key={p} title={p} tip={p}>
              <div className="inline">
                <TextIn v={s.projectNames[p] ?? ""} placeholder={vi ? "Tên hiển thị" : "Display name"} label={`${vi ? "Tên hiển thị" : "Display name"}: ${p}`} onCommit={(v) => set({ projectNames: { ...s.projectNames, [p]: v } })} />
                <span className="muted hide-lbl">{vi ? "Ẩn" : "Hide"}</span><Toggle on={s.hiddenProjects.includes(p)} onChange={(v) => set({ hiddenProjects: v ? [...s.hiddenProjects, p] : s.hiddenProjects.filter((x) => x !== p) })} label={`${vi ? "Ẩn" : "Hide"}: ${p}`} />
              </div>
            </Row>
          ))}
        </Group>
        <Group title={vi ? "Hệ thống" : "System"}>
          <Row title={vi ? "Hướng dẫn làm quen" : "Welcome tour"}><button onClick={() => setWelcome(true)}>{vi ? "Chạy lại" : "Run again"}</button></Row>
          <Row title={vi ? "Thư mục dữ liệu" : "Data folder"} desc="~/.agent-island"><button onClick={() => window.island.invoke("open:data")}>{vi ? "Mở" : "Open"}</button></Row>
          <Row title={vi ? "Thoát Agent Island" : "Quit Agent Island"}><ConfirmButton label={vi ? "Thoát" : "Quit"} confirm={vi ? "Thoát hẳn?" : "Quit now?"} onConfirm={() => window.island.invoke("app:quit")} /></Row>
        </Group>
      </>
    ),
  };

  const cur = NAV.find((n) => n.id === page)!;
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><img className="logo" src={logoUrl} alt="" width={28} height={28} /><span className="bn">Agent Island</span></div>
        <nav aria-label={vi ? "Trang cài đặt" : "Settings pages"}>
          {NAV.map((n) => <button key={n.id} className={`nav ${page === n.id ? "on" : ""}`} onClick={() => setPage(n.id)} title={n[L]} aria-label={n[L]} aria-current={page === n.id ? "page" : undefined}><span className="nav-ic" style={{ ["--c1" as string]: n.c1, ["--c2" as string]: n.c2 }} aria-hidden="true">{typeof n.icon === "string" ? <Icon name={n.icon} size={14} /> : <n.icon size={14} />}</span><span className="nav-t">{n[L]}</span></button>)}
        </nav>
        {version && <div className="ver">v{version}</div>}
      </aside>
      <main className="pane" ref={pane}>
        <h1>{cur[L]}</h1>
        {msg && <div className="msg" role="status"><span className="msg-t">{msg}</span><button type="button" className="msg-x" aria-label={vi ? "Đóng thông báo" : "Dismiss"} title={vi ? "Đóng" : "Dismiss"} onClick={() => setMsg("")}><Icon name="x" size={12} /></button></div>}
        {page in pages ? pages[page as CorePage] : null}
        {SETTINGS_TABS.filter((x) => x.id === page).map((x) => <FeatureBoundary key={x.id} id={x.id}><x.Component {...tabProps} /></FeatureBoundary>)}
      </main>
    </div>
  );
}
