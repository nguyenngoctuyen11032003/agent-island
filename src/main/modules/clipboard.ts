import { join } from "node:path";
import { BrowserWindow } from "electron";
import { INPUT_METHOD_APPS } from "../../core/clip-decide";
import type { ClipItem, ClipSettings } from "../../core/m8-types";
import { DEFAULT_CLIP_SETTINGS } from "../../core/m8-types";
import { DATA_DIR } from "../paths";
import { ecoMs } from "../power";
import { fragmentOf } from "../settings-fragments";
import clipFragment from "../settings-fragments/clip";
import { createClipController, type ClipController } from "../clip/controller";
import { describeImage, electronClip } from "../clip/electron-clip";
import { nodeClipFs, type ClipFs } from "../clip/persist";
import type { ClipForeground, ClipImageInfo, ClipStatusEx, SecretBox } from "../clip/types";
import { createClipWatcher, type ClipboardLike } from "../clip/watcher";
import type { MainModule, ModuleContext, ModuleHost } from "./host";

/** Mục hiển thị cho tab cũ (snapshot data.clipboard.items): chỉ id/text/ts (+ thêm pinned/app); chữ cắt bớt để snapshot không phình. */
export interface ClipEntry { id: number; text: string; ts: number; pinned?: boolean; app?: string }

/** Chữ island tự chép mà không được vào lịch sử (vd mã OTP từ nút "Chép mã" của Thông báo). */
const transient = new Set<string>();
export function skipClipHistory(text: string): void {
  if (transient.size > 20) transient.clear();
  transient.add(text);
}

/** Số mục và độ dài chữ đưa vào snapshot (đầy đủ lấy qua kênh clip:list). */
const SNAPSHOT_ITEMS = 20;
const SNAPSHOT_CHARS = 400;

type ClipIo = ClipboardLike & { writeText(t: string): void | Promise<void>; writeImage?(png: Uint8Array): Promise<void> };

export interface ClipboardDeps {
  /** Mã hóa cục bộ (safeStorage). Không có/không khả dụng → không bao giờ ghi lịch sử ra đĩa. */
  secretBox?: SecretBox;
  /** Ứng dụng ở tiền cảnh (chỉ tên tiến trình): createClipForegroundApp({ dir }) hoặc bộ khác. Không có → nguồn không rõ. */
  foreground?: ClipForeground;
  // ── chỉ để test/ghi đè ──
  file?: string;
  fs?: ClipFs;
  clip?: ClipIo;
  describeImage?: (png: Uint8Array) => ClipImageInfo | undefined;
  now?: () => number;
}

export type ClipboardModule = MainModule & {
  /** Xóa tất cả (kể cả mục ghim) và file đã lưu. */
  clear(): void;
  /** Chép mục vào clipboard (văn bản thuần, hoặc ảnh). false nếu không có mục. Việc ghi là bất đồng bộ: chờ `written()` trước khi dán. */
  copy(id: number): boolean;
  /** Xong khi lần chép gần nhất đã nằm trong clipboard; false nếu ghi lỗi. */
  written(): Promise<boolean>;
  list(): ClipItem[];
  search(q: string): ClipItem[];
  pin(id: number, on: boolean): boolean;
  remove(id: number): boolean;
  status(): ClipStatusEx;
  /** Đọc lại cài đặt (bật/tắt, giới hạn, lưu đĩa) và bật/tắt bộ theo dõi tương ứng. Gọi mỗi khi cài đặt `clip` đổi. */
  refresh(): void;
  onChange(cb: () => void): () => void;
};

let current: ClipboardModule | undefined;
/** Dịch vụ clipboard đang dùng (cho feature `clip`). undefined nếu module chưa được dựng. */
export function getClipService(): ClipboardModule | undefined { return current; }

/**
 * Lịch sử clipboard (M8 12.4): tắt mặc định, chỉ RAM (hoặc đĩa MÃ HÓA nếu bật + có SecretBox). CHỈ chạy khi `features.clip.enabled`:
 * tắt = không timer, không đọc clipboard. Bỏ qua định dạng riêng tư của trình quản lý mật khẩu, ứng dụng loại trừ, chuỗi giống mật khẩu/OTP/khóa.
 * Lõi: core/clip-*.ts (quyết định, kho), main/clip/** (điều khiển, lưu đĩa, theo dõi). Đã kiểm Electron 38/Win 11: xem NOTES/tools-clip.md.
 */
export function createClipboard(host: ModuleHost, deps: ClipboardDeps = {}): ClipboardModule {
  let ctx: ModuleContext | undefined;
  let started = false;
  let off: (() => void) | undefined;
  const clip: ClipIo = deps.clip ?? electronClip;
  let writing: Promise<boolean> = Promise.resolve(true);
  const cfg = (): ClipSettings => { try { return ctx ? fragmentOf(ctx.settings(), clipFragment) : DEFAULT_CLIP_SETTINGS; } catch { return DEFAULT_CLIP_SETTINGS; } };
  const controller: ClipController = createClipController({
    now: deps.now ?? Date.now,
    settings: cfg,
    ...(deps.secretBox ? { box: deps.secretBox } : {}),
    fs: deps.fs ?? nodeClipFs,
    file: deps.file ?? join(DATA_DIR, "clip.bin"),
    log: (m) => ctx?.log(m),
    describeImage: deps.describeImage ?? describeImage,
  });
  const watcher = createClipWatcher({
    clip,
    controller,
    // Watcher chỉ dùng danh sách này để chọn THỜI GIAN CHỜ tên ứng dụng nguồn, không để loại trừ. Thêm bộ gõ tiếng Việt để luôn chờ đủ lâu
    // (kể cả khi người dùng xóa hết danh sách) cho tiến trình hỏi tên khởi động nguội; đây không phải loại trừ người dùng thấy được.
    excludedApps: () => [...cfg().excludedApps, ...INPUT_METHOD_APPS],
    busy: () => !!BrowserWindow?.getFocusedWindow?.(),
    ...(deps.foreground ? { foreground: deps.foreground } : {}),
    // Tiết kiệm pin: ecoMs nhân chu kỳ khi chạy pin; thêm hệ số thưa dần khi rảnh nằm trong watcher.
    baseMs: () => ecoMs(1500),
    setTimer: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    consumeTransient: (t) => transient.delete(t),
    guard: (fn) => host.guard("clipboard", fn),
  });

  const publish = () => {
    if (!ctx) return;
    const items: ClipEntry[] = controller.list().slice(0, SNAPSHOT_ITEMS).map((i) => ({ id: i.id, text: i.text.slice(0, SNAPSHOT_CHARS), ts: i.ts, pinned: i.pinned, ...(i.app ? { app: i.app } : {}) }));
    ctx.setData({ items, ...status() });
  };
  const status = (): ClipStatusEx => controller.status(watcher.running());

  function refresh(): void {
    if (!started) return;
    controller.applySettings();
    const want = cfg().enabled;
    if (want && !watcher.running()) watcher.start();
    else if (!want && watcher.running()) watcher.stop();
    publish();
  }

  const mod: ClipboardModule = {
    id: "clipboard",
    requiredPermissions: ["Đọc nội dung clipboard (chỉ khi bạn bật; mặc định trong bộ nhớ, tùy chọn lưu đĩa đã mã hóa)"],
    start(c) {
      ctx = c;
      started = true;
      controller.start();
      off = controller.onChange(publish);
      if (cfg().enabled) watcher.start();
      publish();
    },
    stop() {
      started = false;
      watcher.stop();
      off?.(); off = undefined;
      controller.stop();
      ctx = undefined;
    },
    clear() { controller.clear(); publish(); },
    copy(id) {
      const text = controller.textOf(id);
      if (text === undefined) return false;
      const png = controller.imageOf(id);
      if (png && !clip.writeImage) return false;
      const write = async () => { await (png ? clip.writeImage!(png) : clip.writeText(text)); };
      // Ghi xong mới ghi nhớ mốc: island tự ghi, không nhận lại như bản copy mới.
      writing = write().then(async () => { await watcher.noteSelfWrite(); return true; }, () => false);
      return true;
    },
    written: () => writing,
    list: () => controller.list(),
    search: (q) => controller.search(q),
    pin: (id, on) => controller.pin(id, on),
    remove: (id) => controller.remove(id),
    status,
    refresh,
    onChange: (cb) => controller.onChange(cb),
  };
  current = mod;
  return mod;
}
