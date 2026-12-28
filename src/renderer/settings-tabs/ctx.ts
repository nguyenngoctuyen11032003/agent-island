import type { ModuleInfo } from "../../core/types";
import type { RuntimeStatus } from "../../core/voice-runtime";
import type { Lang } from "../i18n";
import type { DefaultKey } from "../settings-defaults";
import type { SKey } from "../settings-i18n";

/*
 * Ngữ cảnh chung cho các khối lõi của trang Cài đặt đã tách khỏi Settings.tsx
 * (assistant-core.tsx, voice-core.tsx, hook-claude.tsx). Settings.tsx dựng MỘT object `SettingsCtx` mỗi lần vẽ rồi
 * truyền cho từng khối. Khối là HÀM THUẦN `(c: SettingsCtx) => ReactNode` được GỌI trực tiếp (không viết `<Khối />`)
 * để `collectEntries` (settings-model.ts) vẫn đi vào được từng `Row`/`Group` và tìm kiếm thấy từng hàng.
 * Vì vậy trong khối KHÔNG dùng hook; cần trạng thái riêng thì thêm vào Settings.tsx + SettingsCtx (liên hệ ux-set-frame).
 */

/** Cài đặt lõi (settings:get → settings). */
export interface S {
  port: number; sound: boolean; collapseSec: number; staleSec: number; storePrompt: boolean; hiddenProjects: string[];
  projectNames: Record<string, string>; hotkey: string; autostart: boolean; display: "primary" | "cursor" | number;
  approveFromIsland: boolean; notchOffset: number; language: Lang; accent: string; modules: Record<string, boolean>;
  privacyMode: boolean; hideFromCapture: boolean; cpuThreshold: number; ramThreshold: number; notesDir: string;
  focusMinutes: number; breakMinutes: number; assistantModel: string; assistantHotkey: string; liveHotkey: string; assistantWithAgents: boolean; assistantDailyTokens: number;
  launcherHotkey: string; onboarded: boolean; theme: string; assistantProvider: "cli" | "api"; voiceLang: "vi" | "en"; voiceHotkey: string; speak: boolean; bargeIn?: boolean; assistantWeb: boolean;
  voiceQuality: "auto" | "fast" | "accurate"; voiceEngine: "auto" | "windows" | "whisper"; voiceMic: string; voiceNoise: boolean; voiceGpu: boolean;
  glass: boolean; glassBlur: number; glassTint: number; glassShine: number; artTint: boolean;
  features: Record<string, Record<string, unknown>>;
  openOnHover: boolean; passThrough: boolean; motion: "system" | "reduced" | "full"; languageAuto: boolean; doubleCtrl?: boolean;
  tabOrder: string[]; hiddenTabs: string[]; pinnedTabs: string[]; shelfKeep: boolean;
}

/** Toàn bộ dữ liệu trang (settings:get). */
export interface Data {
  featureErrors?: Record<string, string>; settings: S; displays: Array<{ id: number; label: string }>;
  hooks: { installed: boolean; error?: string; powershell?: boolean; needsNode?: boolean; codex: "on" | "off" | "missing" | "unreadable" };
  projects: string[]; moduleInfo: Record<string, ModuleInfo>; hasApiKey: boolean; hotkeyFailed?: string[];
}

export interface DlItem { name: string; size: string; from: string }
export interface CliStatus { found: boolean; version?: string; path?: string }
/** voice:status. */
export interface VoiceStatus {
  ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string;
  /** Bộ nhận dạng có chạy được không (core/voice-runtime.ts). */
  runtime?: RuntimeStatus;
  gpu?: { nvidia: boolean; installed: boolean; failed: boolean }; active?: { model: string; gpu: boolean } | null;
  info?: { items: DlItem[]; dir: string; total?: string };
}
/** tts:status. */
export interface TtsStatus {
  ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string;
  info?: { items: DlItem[]; dir: string };
}
/** Model liệt kê từ API key (assistant:models). */
export interface ApiModel { id: string; name: string }

export interface SettingsCtx {
  /** Cài đặt lõi và toàn bộ dữ liệu trang. */
  s: S;
  d: Data;
  /** Ngôn ngữ hiện tại và cờ tiếng Việt (`vi = L === "vi"`). */
  L: Lang;
  vi: boolean;
  /** Lưu một phần cài đặt lõi (tự nạp lại trang; lỗi hiện ở đầu trang). */
  set(patch: Partial<S>): Promise<void>;
  /** Nạp lại dữ liệu trang. */
  load(): void;
  /** Chạy một việc lâu: khóa nút (busy = id) trong lúc chạy, lỗi hiện ở đầu trang. */
  run(id: string, fn: () => Promise<unknown>): Promise<void>;
  busy: string;
  /** Thông báo ở đầu trang. */
  setMsg(m: string): void;
  failText(e: unknown): string;
  /** Chuỗi i18n của khung Cài đặt (settings-i18n.ts). */
  ts(k: SKey, v?: Record<string, string | number>): string;
  /** Dòng "Mặc định: …" cho hàng có khóa trong CORE_DEFAULTS. */
  dv(k: DefaultKey, unit?: string, labels?: Record<string, string>): string;
  dh(k: DefaultKey): string;
  /** "Đang chạy…" / "Working…". */
  working: string;
  /** Phần trăm nguyên của tiến trình tải. */
  pctOf(p?: { step: string; pct: number }): number;
  /** Claude CLI (assistant:cli-status); null = đang kiểm tra. */
  cli: CliStatus | null;
  /** Nhận dạng giọng nói (voice:status); null = đang kiểm tra. */
  voice: VoiceStatus | null;
  refreshVoice(): Promise<unknown>;
  /** Giọng đọc Piper (tts:status); null = đang kiểm tra. */
  tts: TtsStatus | null;
  setTts(v: TtsStatus | null): void;
  /** Lỗi của lần "Nghe thử" giọng đọc. */
  ttsTest: string;
  setTtsTest(m: string): void;
  /** Chế độ API: danh sách model đã tải + ô nhập API key. */
  models: ApiModel[];
  setModels(m: ApiModel[]): void;
  key: string;
  setKey(k: string): void;
  saveKey(): Promise<void>;
  /** Cài / gỡ hook Claude Code (kèm cờ approveFromIsland hiện tại). */
  hook(fn: "install" | "uninstall"): Promise<void>;
}
