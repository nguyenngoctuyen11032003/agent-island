import { app, type BrowserWindow, type Tray } from "electron";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TranscriptReader } from "../../adapters/transcript";
import { UsageTracker } from "../../core/usage";
import { PermissionBroker } from "../permissions";
import { DATA_DIR } from "../paths";
import { loadSettings, type Settings } from "../settings";
import { SessionStore } from "../store";
import { LauncherIndex } from "../launcher-index";
import { ChatStore } from "../chat-store";
import { MemoryStore } from "../memory-store";
import { Shelf } from "../shelf";
import type { FeatureStatus } from "../ipc-registry";
import type { PlacementController } from "../placement";
import type { PointerWatch } from "./pointer-watch";
import type { FullscreenWatch } from "../modules/fullscreen-watch";
import type { ModuleHost } from "../modules/host";
import type { createMedia } from "../modules/media";
import type { createCalls } from "../modules/calls";
import type { createSystem } from "../modules/system";
import type { createPomodoro } from "../modules/pomodoro";
import type { createClipboard } from "../modules/clipboard";
import type { createAssistant } from "../modules/assistant";
import type { createSchedule } from "../modules/schedule";
import type { createVoice } from "../modules/voice";
import type { createTts } from "../modules/tts";
import type { createPowerModule } from "../power";
import type { createDoubleCtrlWatch } from "../key-tap";

export const DEV = !!process.env.AGENT_ISLAND_DEV;

/** Trạng thái dùng chung có thể gán lại (trước đây là các `let` ở đầu index.ts). Đọc/ghi qua `ctx.x`. */
export const ctx = {
  settings: loadSettings(),
  island: null as BrowserWindow | null,
  settingsWin: null as BrowserWindow | null,
  tray: null as Tray | null,
  sendTimer: undefined as NodeJS.Timeout | undefined,
  wakeTimer: undefined as NodeJS.Timeout | undefined,
  manualOpen: false,
  /** Kết quả đăng ký IPC của từng feature (lỗi hiện ⚠ ở Cài đặt › Tính năng). */
  featureStatus: {} as Record<string, FeatureStatus>,
  /** Giá trị Liquid Glass đang kéo thử trong Cài đặt (chưa lưu): island đổi ngay theo thanh trượt. */
  glassPreview: {} as Partial<Pick<Settings, "glassBlur" | "glassTint" | "glassShine">>,
  /** Phím tắt không đăng ký được (đang bị ứng dụng khác chiếm hoặc không hợp lệ): hiện cảnh báo ở Cài đặt. */
  hotkeyFailed: [] as string[],
  /** Tiến trình nền tuỳ chọn: tránh toàn màn hình (Cài đặt › Peeks). Dựng trong boot(). */
  fullscreenWatch: null as FullscreenWatch | null,
  /** Dò con trỏ rời island (chỉ chạy khi chuột trên island hoặc island đang bung). Dựng trong boot(). */
  pointerWatch: null as PointerWatch | null,
  /** Đặt vị trí island theo Cài đặt (màn hình, căn lề, offset, DPI). Dựng trong boot(). */
  placement: null as PlacementController | null,
};

export const modOn = (id: string) => ctx.settings.modules[id] !== false;

export const store = new SessionStore();
export const broker = new PermissionBroker({ firstId: Date.now() }); // mã không trùng giữa hai lần chạy app
export const launcherIndex = new LauncherIndex({ known: (d) => { try { return app.getPath(d === "Desktop" ? "desktop" : d === "Documents" ? "documents" : "downloads"); } catch { return undefined; } } });
// Nạp sau khi khóa dữ liệu (mã hóa nghỉ) đã mở: boot() gọi `chatStore.load()` ngay sau `initDataVault()`.
export const chatStore = new ChatStore(join(DATA_DIR, "conversations.json"), 400, undefined, true);
/** Ghi nhớ của trợ lý (G3): mã hóa nghỉ như lịch sử trò chuyện; nạp sau khi khóa dữ liệu mở (boot() gọi `memoryStore.load()`). */
export const memoryStore = new MemoryStore(join(DATA_DIR, "assistant-memory.json"), undefined, true);
export const shelf = new Shelf(join(DATA_DIR, "shelf.json"));
export const usageTracker = new UsageTracker();
export const contextBySession = new Map<string, number>();
/** Lúc status line báo % ngữ cảnh của phiên (để cảnh báo nói đúng độ trễ). */
export const contextAtBySession = new Map<string, number>();
export const transcripts = new TranscriptReader();
/** Feature nghe thay đổi cài đặt (ctx.onSettings): gọi sau mỗi lần lưu. */
export const settingsListeners = new Set<(next: Settings, prev: Settings) => void>();

/** Các module được dựng bằng initModules() (app/modules.ts), sau các lệnh app.* trước whenReady như trước đây. */
export interface Mods {
  host: ModuleHost;
  mediaMod: ReturnType<typeof createMedia>;
  callsMod: ReturnType<typeof createCalls>;
  systemMod: ReturnType<typeof createSystem>;
  pomodoroMod: ReturnType<typeof createPomodoro>;
  clipboardMod: ReturnType<typeof createClipboard>;
  assistantMod: ReturnType<typeof createAssistant>;
  scheduleMod: ReturnType<typeof createSchedule>;
  powerMod: ReturnType<typeof createPowerModule>;
  voiceMod: ReturnType<typeof createVoice>;
  ttsMod: ReturnType<typeof createTts>;
  doubleCtrl: ReturnType<typeof createDoubleCtrlWatch>;
}
export const mods = {} as Mods;

export const log = (m: string) => { if (DEV) console.log(m); };

export const inTempDir = (p?: string) => { if (!p) return false; const t = tmpdir().toLowerCase().replace(/\//g, "\\"); return p.toLowerCase().replace(/\//g, "\\").startsWith(t + "\\"); };
/** Người dùng tự tạm tắt thông báo (khác với module giữ Không làm phiền). */
export const manualDnd = () => Date.now() < ctx.settings.dndUntil;
export const dnd = () => manualDnd() || mods.host.dndRequested();
