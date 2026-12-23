import { app, globalShortcut, shell, type BrowserWindow } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { ctx, mods } from "../app/context";
import { defaultNotesDir, notesDirOf } from "../modules/notes";
import { createForegroundTracker } from "../input/foreground-win";
import { createAppNameReader } from "../notes/foreground-app";
import { createNoteService, type NoteReply, type NoteService } from "../notes/service";
import { createNoteStore } from "../notes/store";
import { fragmentOf } from "../settings-fragments";
import notesFragment from "../settings-fragments/notes";
import type { NoteMeta } from "../../core/m8-types";
import { HOTKEY_KEYS } from "../../core/hotkey";

/**
 * Feature "note" (M8, Prompt 12.3: Ghi chú và ghi nhanh). Tiền tố IPC `note:`, nhóm kênh NOTE_CHANNELS (core/m8-types.ts).
 * Kênh: list · get · save · remove · export · quick · voiceStart · voiceStop · open · checkHotkey.
 * Sự kiện main → renderer: `note:recording` {on, startedAt} (vẽ chấm đỏ trên island), `note:changed` {} (làm mới danh sách).
 * Logic nằm ở notes/service.ts + notes/store.ts + core/note-*.ts (không import electron); file này chỉ nối cổng thật.
 * Xem NOTES/tools-notes.md (mục YÊU CẦU CHO NGƯỜI TÍCH HỢP).
 */

export interface NoteIntegration {
  /** Mở ô nhập nhỏ: cửa sổ Launcher ở chế độ ghi chú (tiền tố "n "). Chưa nối thì phím tắt/kênh `note:quick` báo "unavailable". */
  openQuickCapture?: () => void | Promise<void>;
  /** Dùng chung bộ dò cửa sổ foreground (nếu có); mặc định feature tự dựng một bộ (chỉ chạy khi cần). */
  foreground?: { current(): Promise<number | null> };
  /** Cửa sổ khác (vd. Launcher) được phép gọi `note:*`. Island và Cài đặt luôn được phép. */
  extraTrustedWindows?: () => Array<BrowserWindow | null | undefined>;
}
const integration: NoteIntegration = {};
let service: NoteService | null = null;

/** Người tích hợp nối các phần phụ thuộc cửa sổ. Gọi được trước hoặc sau register(). */
export function configureNote(o: NoteIntegration): void { Object.assign(integration, o); }
/** Đăng ký lại phím tắt ghi nhanh theo cài đặt (idempotent). Gọi cuối registerHotkeys(), vì unregisterAll() đã gỡ nó. */
export function applyNoteHotkey(): void { service?.applyHotkey(); }
/** Dịch vụ ghi chú đang chạy (cho Launcher). */
export const noteService = (): NoteService | null => service;
/** Lưu một ghi nhanh từ nơi khác (Launcher tiền tố "n "): gắn thẻ ứng dụng đã lấy lúc bấm phím tắt, không cần đặt tên. */
export function saveQuickNote(text: string): Promise<NoteReply<{ note: NoteMeta }>> {
  return service ? service.saveQuick(text) : Promise.resolve({ ok: false, code: "unavailable", message: "Ghi chú chưa sẵn sàng." });
}

export function register(f: FeatureContext): void {
  const effective = (s: ReturnType<typeof f.settings>) => { const c = fragmentOf(s, notesFragment); return { ...c, enabled: c.enabled && s.modules.notes !== false }; };
  const cfg = () => effective(f.settings());
  const tracker = createForegroundTracker({ dir: DATA_DIR });
  const readName = createAppNameReader({ selfPid: process.pid });

  const store = createNoteStore({
    // Thư mục: cài đặt mới trước, rồi `settings.notesDir` cũ (kênh notes:save cũ) để không "mất" ghi chú đã có, rồi mặc định.
    dir: () => notesDirOf(f.settings()),
    exportDir: () => cfg().exportDir,
    defaultDir: defaultNotesDir,
    now: () => new Date(),
    trashItem: (p) => shell.trashItem(p),
  });

  const trusted = (e: unknown) => {
    const id = (e as { sender?: { id?: number } } | null)?.sender?.id;
    if (typeof id !== "number") return false;
    const wins = [ctx.island, ctx.settingsWin, ...(integration.extraTrustedWindows?.() ?? [])];
    return wins.some((w) => !!w && !w.isDestroyed() && w.webContents.id === id);
  };

  const svc = createNoteService({
    store,
    // Ghi âm chỉ bắt đầu khi người dùng chủ động bấm nút Ghi âm: bấm là đồng ý, không bắt đi bật công tắc trong Cài đặt.
    settings: () => ({ ...cfg(), voice: true }),
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    broadcast: (ch, data) => f.broadcast(ch, data),
    log: (m) => f.log(m),
    trustedSender: trusted,
    foregroundWindow: () => (integration.foreground ?? tracker).current(),
    appName: readName,
    // Getter: chỉ "có" khi người tích hợp đã nối; chưa nối thì kênh note:quick báo "unavailable".
    get openQuickCapture() { const fn = integration.openQuickCapture; return fn ? () => fn() : undefined; },
    transcribe: async (wav) => {
      const vm = mods.voiceMod;
      if (!vm) throw new Error("Giọng nói chưa sẵn sàng.");
      const s = f.settings();
      return vm.transcribe(wav, { lang: s.voiceLang, quality: s.voiceQuality, gpu: s.voiceGpu });
    },
    openPath: (p) => shell.openPath(p),
    showInFolder: (p) => shell.showItemInFolder(p),
    hotkey: {
      register: (acc, cb) => globalShortcut.register(acc, cb),
      unregister: (acc) => globalShortcut.unregister(acc),
      isRegistered: (acc) => globalShortcut.isRegistered(acc),
    },
    otherHotkeys: () => {
      const s = f.settings();
      const labels: Record<string, string> = { hotkey: "Mở island", assistantHotkey: "Trợ lý", liveHotkey: "Nói chuyện trực tiếp", voiceHotkey: "Giọng nói", launcherHotkey: "Launcher" };
      const out = HOTKEY_KEYS.map((k) => ({ label: labels[k] ?? k, accelerator: String((s as unknown as Record<string, unknown>)[k] ?? "") }));
      const ui = s.features?.ui as Record<string, unknown> | undefined;
      if (typeof ui?.focusHotkey === "string") out.push({ label: "Tập trung vào island", accelerator: ui.focusHotkey });
      return out;
    },
    prewarmForeground: () => { if (!integration.foreground) tracker.prewarm(); },
    stopForeground: () => { tracker.stop(); },
    platform: process.platform,
  });
  service = svc;

  for (const name of ["list", "get", "save", "remove", "export", "quick", "voiceChunk", "voiceStop", "open", "checkHotkey"] as const) {
    f.handle(`note:${name}`, (e, ...args) => svc.handlers[name](e, ...args));
  }
  f.handle("note:voiceStart", (e, ...args) => {
    const r = svc.handlers.voiceStart(e, ...args) as { ok: boolean };
    // Cửa sổ đang thu bị đóng giữa chừng: hủy phiên (tắt chấm đỏ), không lưu gì.
    if (r.ok) (e as { sender?: { once?: (ev: string, cb: () => void) => void } }).sender?.once?.("destroyed", () => svc.cancelVoice());
    return r;
  });

  svc.applyHotkey();
  f.onSettings((next, prev) => {
    const a = effective(next), b = effective(prev);
    if (a.quickHotkey !== b.quickHotkey || a.enabled !== b.enabled || a.autoTagApp !== b.autoTagApp) setTimeout(() => svc.applyHotkey(), 150);
    if ((!a.voice || !a.enabled) && (b.voice && b.enabled)) svc.cancelVoice();
  });
  app.once("before-quit", () => { svc.dispose(); });
}
