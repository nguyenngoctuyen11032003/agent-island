import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { CONFIG_FILE, DATA_DIR, TOKEN_FILE } from "./paths";
import { readJsonSafe, writeAtomic, writeJsonAtomic } from "./safe-fs";
import { loadFeatures, type FeatureSettings } from "./settings-fragments";
import { applyHotkeyDefaults, DEFAULT_HOTKEYS } from "../core/hotkey";
import type { PowerMode } from "../core/power";
import { migrateAgentsPref, type AgentsPref } from "../core/first-run";
import { PINNABLE_TABS } from "../core/dock-smart";
import { TOP_EXPORT } from "../core/settings-export";

/** Phiên bản lược đồ config.json. Tăng khi đổi cấu trúc cần chuyển đổi; thêm bước vào migrateConfigSchema. */
export const CONFIG_SCHEMA_VERSION = 1;

export interface Settings {
  /** Phiên bản lược đồ config.json (A6-05). Config cũ không có trường này được coi là bản 0 rồi nâng lên. */
  schemaVersion: number;
  port: number;
  sound: boolean;
  /** Giây trước khi tự thu lại (done / thông báo). */
  collapseSec: number;
  staleSec: number;
  storePrompt: boolean;
  hiddenProjects: string[];
  projectNames: Record<string, string>;
  hotkey: string;
  autostart: boolean;
  /** "primary" | "cursor" | id màn hình */
  display: "primary" | "cursor" | number;
  /** Cho phép Allow/Deny từ island (mặc định tắt: bản đầu chỉ đọc). */
  approveFromIsland: boolean;
  notchOffset: number;
  /** epoch ms: im lặng thông báo tới lúc này. */
  dndUntil: number;
  language: "vi" | "en";
  accent: string;
  /** Bật/tắt từng module (module tắt thì không chạy, không đọc dữ liệu). */
  modules: Record<string, boolean>;
  /** Chế độ riêng tư thủ công: làm mờ nội dung nhạy cảm. */
  privacyMode: boolean;
  /** Loại island khỏi ảnh chụp / quay màn hình (setContentProtection). */
  hideFromCapture: boolean;
  cpuThreshold: number;
  ramThreshold: number;
  systemAlertSnoozeUntil: number;
  notesDir: string;
  focusMinutes: number;
  breakMinutes: number;
  assistantModel: string;
  assistantHotkey: string;
  /** Giới hạn token mỗi ngày cho trợ lý (tính theo usage API trả về); 0 = không giới hạn. */
  assistantDailyTokens: number;
  /** Đã xem màn hình chào lần đầu chưa. */
  onboarded: boolean;
  /** Ai quyết định hiện chức năng Agent (module `agents`): xem core/first-run.ts. Cài mới = "unset" (ẩn, tự hiện khi có phiên Claude/Codex thật). */
  agentsPref: AgentsPref;
  /** Mã giao diện (xem renderer/themes.ts). */
  theme: string;
  /** "cli": dùng `claude` đã đăng nhập sẵn trên máy; "api": dùng API key riêng. */
  assistantProvider: "cli" | "api";
  voiceLang: "vi" | "en";
  voiceHotkey: string;
  /** Mức nhận dạng: "auto" (GPU NVIDIA → Chính xác, không → Nhanh), "fast" (small), "accurate" (large-v3-turbo). */
  voiceQuality: "auto" | "fast" | "accurate";
  /** Engine nhận dạng: "auto" (whisper nếu đã tải, không thì Windows tạm), "windows" (có sẵn của Windows, âm thanh qua Microsoft), "whisper" (trên máy). */
  voiceEngine: "auto" | "windows" | "whisper";
  /** Tên mic đã chọn ("" = mặc định của Windows). */
  voiceMic: string;
  /** Bật bộ lọc ồn của trình duyệt (mặc định tắt: lọc ồn làm méo giọng, whisper nghe sai hơn). */
  voiceNoise: boolean;
  /** Dùng GPU NVIDIA khi có bản CUDA. */
  voiceGpu: boolean;
  /** Phím tắt mở launcher (trống = tắt). */
  launcherHotkey: string;
  /** Gửi kèm trạng thái các agent khi hỏi trợ lý. */
  assistantWithAgents: boolean;
  /** Phím tắt nói chuyện trực tiếp (Live) với trợ lý. */
  liveHotkey: string;
  /** Đã xóa phím tắt mặc định cũ một lần. */
  hotkeysReset1?: boolean;
  /** Đã áp bộ phím tắt mặc định bản 2 (core/hotkey.ts DEFAULT_HOTKEYS) một lần. */
  hotkeysDefaults2?: boolean;
  /** Đã chuyển "ẩn khi ứng dụng khác toàn màn hình" về mặc định mới (TẮT) một lần. */
  fullscreenAvoidOff1?: boolean;
  /** Đã nâng trần mặc định cũ của Chế độ làm việc (60 bước/30 phút → 120/45) một lần (migrateWorkLimits1). */
  workLimits1?: boolean;
  /** Đã đưa model trợ lý đang ghim ở Haiku về "tự chọn" một lần (migrateAssistantModel1). */
  assistantModel1?: boolean;
  /** Đã đưa "tự ẩn khi phát hiện chụp/quay" (features.smart.hideOnCapture) về tắt một lần. */
  captureOptIn1?: boolean;
  /** Đã chạy migratePinnedTabsInit1 (ghim các tab nhóm đã chọn từ trước khi có "ghim tab"). Cài mới: true. */
  pinnedTabsInit1?: boolean;
  /** Cho phép nói chen ngang khi trợ lý đang nói (chế độ nói trực tiếp). */
  bargeIn: boolean;
  /** Đọc to câu trả lời (chỉ khi hệ điều hành có giọng đọc đúng ngôn ngữ). */
  speak: boolean;
  /** Cho phép trợ lý tra web (chỉ đọc) khi dùng CLI. Mặc định tắt. */
  assistantWeb: boolean;
  /** Hiệu ứng Liquid Glass (kính lỏng): nền trong mờ, viền phản quang, thẻ kính. */
  glass: boolean;
  /** Độ nhòe của lớp kính (px, 0–40). */
  glassBlur: number;
  /** Độ đậm của nền kính (%, 35–100): thấp = trong hơn, cao = dễ đọc hơn. */
  glassTint: number;
  /** Độ sáng viền phản quang (%, 0–100). */
  glassShine: number;
  /** Màu island theo ảnh bìa bài đang phát. */
  artTint: boolean;
  /** Cài đặt của các tính năng mới, theo namespace (src/main/settings-fragments/<ns>.ts). */
  features: FeatureSettings;
  /** Rê chuột vào island thì bung (tắt: phải bấm). */
  openOnHover: boolean;
  /** Viên thuốc thu gọn để chuột bấm xuyên xuống cửa sổ bên dưới (tab trình duyệt); rê chuột dừng lại thì bung. */
  passThrough: boolean;
  /** Hoạt ảnh: theo Windows / giảm / đầy đủ. */
  motion: "system" | "reduced" | "full";
  /** Ngôn ngữ theo Windows (language được tính lại mỗi lần khởi động / lưu cài đặt). */
  languageAuto: boolean;
  /** Thứ tự nút tab trên dock (id); tab không nêu đứng sau theo thứ tự mặc định. */
  tabOrder: string[];
  /** Tab ẩn khỏi dock. */
  hiddenTabs: string[];
  /** Tab ngữ cảnh luôn hiện trên dock dù chưa có dữ liệu (nhóm "Bạn làm gì?", Cài đặt › Tab). */
  pinnedTabs: string[];
  /** Giữ các tệp trên Kệ qua lần mở app sau. */
  shelfKeep: boolean;
  /** Nhấn Ctrl hai lần thật nhanh để bung/thu island (Windows; chạy một tiến trình PowerShell nền ~70 MB RAM nên mặc định tắt). */
  doubleCtrl: boolean;
  /** Tiết kiệm pin: "auto" (rút sạc hoặc pin < 30 %), "on", "off". Khi bật: dừng hoạt ảnh lặp, giãn chu kỳ đọc nền. */
  powerSaver: PowerMode;
}

export const DEFAULTS: Settings = {
  schemaVersion: CONFIG_SCHEMA_VERSION,
  port: 47631,
  sound: true,
  collapseSec: 6,
  staleSec: 120,
  storePrompt: true,
  hiddenProjects: [],
  projectNames: {},
  hotkey: DEFAULT_HOTKEYS.hotkey,
  autostart: true, // mặc định BẬT (người dùng đồng ý); chỉ đăng ký thật ở bản đóng gói, tôn trọng việc tắt trong Windows Settings
  display: "primary",
  approveFromIsland: false,
  notchOffset: 0,
  dndUntil: 0,
  language: "vi",
  accent: "#4aa3ff",
  modules: { agents: false, media: true, calls: true, system: true, pomodoro: true, notes: true, clipboard: false, assistant: true,
    // Module tính năng mới (src/main/modules/index.ts): mặc định tắt, người dùng tự bật.
    calendar: false, controls: false, peeks: false, notifications: false, lyrics: false, updater: false, codex: false, inbox: true, profile: true },
  privacyMode: false,
  hideFromCapture: false,
  cpuThreshold: 90,
  ramThreshold: 90,
  systemAlertSnoozeUntil: 0,
  notesDir: "",
  focusMinutes: 25,
  breakMinutes: 5,
  assistantModel: "",
  assistantHotkey: DEFAULT_HOTKEYS.assistantHotkey,
  assistantDailyTokens: 0,
  onboarded: false,
  agentsPref: "unset",
  theme: "classic",
  assistantProvider: "cli",
  voiceLang: "vi",
  voiceHotkey: DEFAULT_HOTKEYS.voiceHotkey,
  voiceQuality: "auto",
  voiceEngine: "auto",
  voiceMic: "",
  voiceNoise: false,
  voiceGpu: true,
  launcherHotkey: DEFAULT_HOTKEYS.launcherHotkey,
  assistantWithAgents: true,
  liveHotkey: DEFAULT_HOTKEYS.liveHotkey,
  // Cài mới đã mang bộ mặc định hiện tại: hai bước chuyển đổi bên dưới không được chạy lại trên config của chính nó.
  hotkeysReset1: true,
  hotkeysDefaults2: true,
  fullscreenAvoidOff1: true,
  pinnedTabsInit1: true,
  workLimits1: true,
  captureOptIn1: true,
  assistantModel1: true,
  bargeIn: true,
  speak: false,
  assistantWeb: false,
  glass: false, // mặc định TẮT: máy yếu/không GPU vẽ kính tốn CPU; giá trị người dùng đã lưu vẫn giữ
  glassBlur: 22,
  glassTint: 72,
  glassShine: 60,
  artTint: true,
  features: loadFeatures(undefined),
  // Mặc định giữ đúng hành vi cũ của Agent Island (rê để bung, viên thuốc bắt chuột, tiếng Việt, kệ giữ qua phiên).
  openOnHover: true,
  passThrough: false,
  motion: "system",
  languageAuto: true,
  tabOrder: [],
  hiddenTabs: [],
  pinnedTabs: [],
  shelfKeep: true,
  doubleCtrl: false,
  powerSaver: "auto",
};

/** Phím tắt mặc định của các bản cũ (đã bỏ vì trùng Windows/ứng dụng phổ biến). Chỉ chính các giá trị này mới bị xóa ở lần chuyển đổi một lần. */
const normAccel = (v: string) => v.split("+").map((x) => x.trim().toLowerCase().replace(/^(commandorcontrol|cmdorctrl|control)$/, "ctrl")).filter(Boolean).sort().join("+");

const OLD_DEFAULT_HOTKEYS = ["Ctrl+Shift+A", "Alt+Space", "Ctrl+Alt+L"].map(normAccel);

/**
 * Một lần (cờ hotkeysReset1): bỏ các phím tắt mặc định CŨ. Phím người dùng tự đặt (khác bộ cũ) được giữ nguyên (A6-06).
 * Trả về cùng đối tượng (đã sửa).
 */
export function migrateHotkeysReset1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.hotkeysReset1) return j;
  for (const k of ["hotkey", "assistantHotkey", "voiceHotkey", "launcherHotkey", "liveHotkey"]) {
    const v = o[k];
    if (typeof v === "string" && OLD_DEFAULT_HOTKEYS.includes(normAccel(v))) o[k] = "";
  }
  o.hotkeysReset1 = true;
  return j;
}

/**
 * Một lần (cờ fullscreenAvoidOff1): "ẩn khi ứng dụng khác toàn màn hình" từng MẶC ĐỊNH BẬT, nên island biến mất khi xem YouTube/video toàn màn hình.
 * Mặc định mới là TẮT. Config cũ ghi giá trị `true` không phân biệt được "mặc định chưa từng chỉnh" với "tự bật": coi là mặc định → chuyển sang tắt.
 * Người dùng tự bật lại sau đó (cờ đã đặt) được giữ nguyên. Trả về cùng đối tượng (đã sửa).
 */
export function migrateFullscreenAvoidOff1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.fullscreenAvoidOff1) return j;
  const f = o.features;
  const peeks = f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, unknown>).peeks : undefined;
  if (peeks && typeof peeks === "object" && !Array.isArray(peeks) && (peeks as Record<string, unknown>).avoidFullscreen === true) {
    (peeks as Record<string, unknown>).avoidFullscreen = false;
  }
  o.fullscreenAvoidOff1 = true;
  return j;
}

/**
 * Một lần (cờ workLimits1): trần mặc định của Chế độ làm việc nâng từ 60 bước/30 phút lên 120/45 (việc thật hay dài hơn). Config cũ lưu đúng giá trị mặc định cũ
 * coi là "chưa từng chỉnh" → nâng lên; giá trị khác (người dùng tự đặt) giữ nguyên. Trần cứng (500 bước/240 phút) không đổi. Trả về cùng đối tượng.
 */
export function migrateWorkLimits1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.workLimits1) return j;
  const f = o.features;
  const w = f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, unknown>).work : undefined;
  if (w && typeof w === "object" && !Array.isArray(w)) {
    const x = w as Record<string, unknown>;
    if (x.maxSteps === 60) x.maxSteps = 120;
    if (x.maxMinutes === 30) x.maxMinutes = 45;
  }
  o.workLimits1 = true;
  return j;
}

/**
 * Một lần (cờ captureOptIn1): "tự ẩn khi phát hiện chụp/quay" từng MẶC ĐỊNH BẬT, nên island vắng khỏi ảnh dù "Ẩn island khỏi ảnh chụp" đang tắt.
 * Giá trị `true` đã lưu không phân biệt được với mặc định → chuyển về tắt. Tự bật lại sau đó được giữ nguyên. Trả về cùng đối tượng.
 */
export function migrateCaptureOptIn1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.captureOptIn1) return j;
  const f = o.features;
  const smart = f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, unknown>).smart : undefined;
  if (smart && typeof smart === "object" && !Array.isArray(smart)) (smart as Record<string, unknown>).hideOnCapture = false;
  o.captureOptIn1 = true;
  return j;
}

/**
 * Một lần (cờ assistantModel1): trợ lý bị ghim ở Haiku (model nhỏ nhất) nên hiểu yêu cầu và giao việc kém, mà đo thật thì không nhanh hơn Sonnet/Opus
 * ở lượt nói (NOTES/assistant-talk.md). Đưa về "" = tự chọn. Người dùng chọn lại Haiku sau đó (cờ đã đặt) thì giữ. Model khác không đổi.
 */
export function migrateAssistantModel1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.assistantModel1) return j;
  const haiku = (v: unknown) => typeof v === "string" && /haiku/i.test(v);
  if (haiku(o.assistantModel)) o.assistantModel = "";
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
  const models = obj(obj(obj(o.features)?.assistant)?.models);
  if (models && haiku(models.claude)) models.claude = "";
  o.assistantModel1 = true;
  return j;
}

/**
 * Một lần (cờ pinnedTabsInit1): người dùng đã chọn nhóm ở onboarding TRƯỚC khi có "ghim tab" có `tabOrder` chứa các tab nhóm (Clipboard, Kệ, Hộp thư…) nhưng
 * `pinnedTabs` rỗng, nên các tab đó không hiện cho tới khi có dữ liệu. Ghim những tab ngữ cảnh đang nằm trong `tabOrder` và không bị ẩn
 * (module phải đang bật mới hiện: xem dock-smart PIN_GATE). Config chưa từng chọn nhóm (tabOrder rỗng) thì không đổi. Trả về cùng đối tượng.
 */
export function migratePinnedTabsInit1<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.pinnedTabsInit1) return j;
  const order = Array.isArray(o.tabOrder) ? (o.tabOrder as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const hidden = Array.isArray(o.hiddenTabs) ? (o.hiddenTabs as unknown[]) : [];
  const pinned = Array.isArray(o.pinnedTabs) ? (o.pinnedTabs as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const add = order.filter((t) => PINNABLE_TABS.includes(t) && !hidden.includes(t) && !pinned.includes(t));
  if (add.length) o.pinnedTabs = [...pinned, ...add];
  o.pinnedTabsInit1 = true;
  return j;
}

/** Trường chỉ nhận một số giá trị: dùng chung phép kiểm với nhập cấu hình (TOP_EXPORT). Giá trị lạ (tay sửa, hỏng một phần) mà giữ lại thì ô chọn trong Cài đặt trống trơn. */
const ENUM_KEYS = ["theme", "accent", "assistantProvider", "voiceLang", "voiceQuality", "voiceEngine", "motion", "powerSaver", "display", "language"] as const;

/**
 * Ép kiểu khi nạp config (A6-05): trường có kiểu khác mặc định (tay sửa/hỏng một phần) bị bỏ để dùng mặc định, thay vì làm app lỗi lan.
 * Kiểm kiểu thô (số hữu hạn / chuỗi / bool / mảng / đối tượng), giá trị liệt kê và phần tử của danh sách chuỗi; khoảng số do sanitize() lúc áp cài đặt lo. Khóa lạ giữ nguyên.
 */
export function sanitizeLoaded(j: Record<string, unknown>, defaults: object = DEFAULTS): Record<string, unknown> {
  const out: Record<string, unknown> = { ...j };
  for (const [k, d] of Object.entries(defaults)) {
    if (k === "modules" || k === "features" || !(k in out)) continue;
    const v = out[k];
    const ok = Array.isArray(d) ? Array.isArray(v)
      : d !== null && typeof d === "object" ? v !== null && typeof v === "object" && !Array.isArray(v)
      : typeof d === "number" ? typeof v === "number" && Number.isFinite(v)
      : typeof v === typeof d;
    // Trường có thể là số hoặc chuỗi tùy ngữ cảnh (display: "primary" | "cursor" | id màn hình) giữ nếu cùng một trong hai kiểu hợp lệ.
    if (!ok && !(k === "display" && typeof v === "number" && Number.isFinite(v))) delete out[k];
  }
  for (const k of ENUM_KEYS) if (typeof out[k] === "string" && !TOP_EXPORT[k]!(out[k])) delete out[k];
  const str = (v: unknown): v is string => typeof v === "string";
  for (const k of ["hiddenProjects", "tabOrder", "hiddenTabs", "pinnedTabs"]) if (Array.isArray(out[k])) out[k] = (out[k] as unknown[]).filter(str);
  if (out.projectNames) out.projectNames = Object.fromEntries(Object.entries(out.projectNames).filter(([, v]) => str(v)));
  return out;
}

/**
 * Chuyển đổi lược đồ config theo `schemaVersion` (A6-05). Config cũ (không có trường/trường rác) = bản 0 → nâng lên bản hiện tại;
 * bản mới hơn (do bản app mới ghi rồi người dùng hạ cấp) giữ nguyên số để không làm hỏng dữ liệu. Bước chuyển đổi tương lai thêm ở đây.
 */
export function migrateConfigSchema<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  const v = o.schemaVersion;
  const ver = typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;
  if (ver > CONFIG_SCHEMA_VERSION) return j;
  // (khi có bản 2: if (ver < 2) {...})
  o.schemaVersion = CONFIG_SCHEMA_VERSION;
  return j;
}

/** Config không đọc được thành JSON/đối tượng: đổi tên thành .corrupt (giữ để người dùng cứu dữ liệu) thay vì để lần lưu sau ghi đè mất. */
function quarantineConfig(): void {
  try { renameSync(CONFIG_FILE, CONFIG_FILE + ".corrupt"); } catch { /* không đổi tên được: bỏ qua */ }
}

export function loadSettings(): Settings {
  // M11: đọc có tự sửa — file chính hỏng/cụt → file tạm hợp lệ → config.json.bak; báo qua safe-fs (onRecovery). Chưa có file = cài mới.
  const r = readJsonSafe<Record<string, unknown>>(CONFIG_FILE, { label: "settings", shape: (v) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined) });
  if (r.value === undefined) return { ...DEFAULTS, features: loadFeatures(undefined) };
  try {
    const j = sanitizeLoaded(r.value) as Record<string, unknown> & { modules?: Record<string, boolean>; features?: unknown };
    migrateConfigSchema(j);
    // Người dùng cũ (đã có cấu hình): giữ nguyên nút Agent như hiện tại; cài mới (không có tệp) mới mặc định ẩn.
    migrateAgentsPref(j);
    // Một lần: bỏ các phím tắt mặc định cũ (không đụng phím người dùng tự đặt).
    migrateHotkeysReset1(j);
    migrateFullscreenAvoidOff1(j);
    migratePinnedTabsInit1(j);
    migrateWorkLimits1(j);
    migrateCaptureOptIn1(j);
    migrateAssistantModel1(j);
    // Cấu hình cũ chưa có languageAuto: người dùng đã có ngôn ngữ tường minh -> giữ nguyên, không ép theo Windows.
    if (typeof j.languageAuto !== "boolean") j.languageAuto = false;
    // Một lần: điền bộ mặc định mới nếu người dùng chưa từng tự đặt phím nào (không ghi đè lựa chọn của họ).
    applyHotkeyDefaults(j);
    const modules = j.modules && typeof j.modules === "object" && !Array.isArray(j.modules) ? Object.fromEntries(Object.entries(j.modules).filter(([, v]) => typeof v === "boolean")) : {};
    return { ...DEFAULTS, ...j, modules: { ...DEFAULTS.modules, ...modules }, features: loadFeatures(j.features) } as Settings;
  } catch {
    quarantineConfig();
    return { ...DEFAULTS, features: loadFeatures(undefined) };
  }
}

/** Module đang tắt TẠM vì chế độ an toàn → giá trị gốc. Đĩa luôn ghi giá trị gốc, chỉ bộ nhớ mang giá trị tắt (danh sách bền nằm ở run-state.json). */
let held: Readonly<Record<string, boolean>> | undefined;
export function holdModules(restore: Readonly<Record<string, boolean>> | undefined): void { held = restore; }
const withoutHold = (s: Settings): Settings => (held ? { ...s, modules: { ...s.modules, ...held } } : s);

export function saveSettings(s: Settings): void {
  // Ghi nguyên tử (tmp → fsync → rename) + xoay config.json.bak: hook.js đọc config.json mỗi lần chạy, không được thấy file dở.
  writeJsonAtomic(CONFIG_FILE, withoutHold(s), { space: 2 });
}

/** Token ngẫu nhiên, chỉ chủ sở hữu đọc được. */
export function ensureToken(): string {
  mkdirSync(DATA_DIR, { recursive: true });
  if (existsSync(TOKEN_FILE)) {
    const t = readFileSync(TOKEN_FILE, "utf8").trim();
    if (t.length >= 32) return t;
  }
  const t = randomBytes(24).toString("hex");
  writeAtomic(TOKEN_FILE, t, { mode: 0o600, backup: false }); // không sao lưu: bản sao thứ hai của bí mật không có lợi, và hook tự đọc lại token
  try { chmodSync(TOKEN_FILE, 0o600); } catch { /* Windows: dùng ACL mặc định của thư mục người dùng */ }
  return t;
}
