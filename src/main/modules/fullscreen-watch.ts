import { isMediaApp } from "../../core/profile-detect";
import { parseForeground, type ForegroundProbe, type ForegroundSample } from "../profiles/foreground";
import { sharedForegroundProbe } from "../profiles/foreground-shared";

/**
 * Tránh toàn màn hình (Agent F): app đang toàn màn hình (game, video, F11, trình chiếu) trên màn hình của island
 * → island nhường chỗ. Quyết định là hàm thuần trên vài "sự kiện" Win32 (test được bằng adapter giả);
 * adapter thật đọc từ probe tiền cảnh dùng chung (profiles/foreground-shared.ts, 2 lần/giây).
 * Không import electron: người tích hợp nối vào window.ts/index.ts (xem NOTES/peeks-media.md).
 * Ý tưởng tham khảo: quiera-island src-tauri/src/platform/windows/fullscreen.rs (GPL-3.0), viết lại.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface FgFacts {
  /** Khung cửa sổ phủ kín màn hình chứa nó. */
  covers: boolean;
  /** Đang phóng to (cửa sổ thường, kể cả khi taskbar tự ẩn). */
  zoomed: boolean;
  /** Desktop, taskbar, cửa sổ tool (Alt+Tab, flyout) hoặc chính Agent Island. */
  ignored: boolean;
  /** Windows báo app Direct3D độc quyền / chế độ trình chiếu (SHQueryUserNotificationState). */
  exclusive: boolean;
  /** Tên tiến trình (không .exe), để so danh sách ngoại lệ. */
  exe: string;
  /** Khung màn hình (pixel vật lý) chứa cửa sổ. */
  monitor?: Rect;
}
export interface FsConfig {
  enabled: boolean;
  exceptions: readonly string[];
  /**
   * true = trình duyệt và trình phát video toàn màn hình (YouTube F11, VLC…) cũng làm island nhường chỗ.
   * Mặc định false: xem video là lúc island cần còn thấy được, không bao giờ coi trình duyệt/trình phát là "game".
   */
  includeMedia?: boolean;
}

const exeName = (s: string) => s.trim().toLowerCase().replace(/\.exe$/, "");
/** Màn hình phóng 125%, 150%: đổi qua lại giữa điểm ảnh và đơn vị thường lệch 1–2 px, vẫn là cùng một màn hình. */
const sameRect = (a: Rect, b: Rect) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)) <= 3;

/** `island`: khung màn hình của island (pixel vật lý, cùng hệ tọa độ với monitor). Không có → mọi màn hình đều tính. */
export function decideFullscreen(f: FgFacts | undefined | null, cfg: FsConfig, island?: Rect): boolean {
  if (!cfg.enabled || !f) return false;
  if (f.exe && cfg.exceptions.some((e) => exeName(e) === exeName(f.exe))) return false;
  if (!cfg.includeMedia && isMediaApp(f.exe)) return false; // video/trình duyệt toàn màn hình: island vẫn hiện
  if (island && f.monitor && !sameRect(island, f.monitor)) return false;
  if (f.exclusive) return true;
  return f.covers && !f.zoomed && !f.ignored;
}

/** Một dòng JSON từ tiến trình dò. null = không có cửa sổ trước mặt; undefined = dòng hỏng. */
export function parseFacts(line: string): FgFacts | null | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  if (r.none === true) return null;
  const b = (v: unknown) => v === true;
  const f: FgFacts = { covers: b(r.covers), zoomed: b(r.zoomed), ignored: b(r.ignored), exclusive: b(r.exclusive), exe: typeof r.exe === "string" ? r.exe.slice(0, 64) : "" };
  const m = r.mon;
  if (Array.isArray(m) && m.length === 4 && m.every((n) => typeof n === "number" && Number.isFinite(n))) {
    const [l, t, rr, bb] = m as number[];
    f.monitor = { x: l!, y: t!, w: rr! - l!, h: bb! - t! };
  }
  return f;
}

export interface FullscreenProbe {
  /** Bắt đầu đọc; trả hàm dừng. onExit: tiến trình dò chết ngoài ý muốn. */
  start(onFacts: (f: FgFacts | null) => void, onExit: (err: Error) => void): () => void;
}

/** Mẫu từ probe tiền cảnh dùng chung → sự kiện cho decideFullscreen. SHQueryUserNotificationState 3/4 = Direct3D độc quyền / trình chiếu. */
export function factsFromSample(s: ForegroundSample): FgFacts | null {
  if (!s.facts) return null;
  const f: FgFacts = { covers: s.facts.covers, zoomed: s.facts.zoomed, ignored: s.facts.ignored, exclusive: s.qns === 3 || s.qns === 4, exe: s.facts.exe.slice(0, 64) };
  if (s.monitor) f.monitor = s.monitor;
  return f;
}

/** Adapter dựa trên probe tiền cảnh dùng chung (một tiến trình PowerShell cho cả hồ sơ lẫn tránh toàn màn hình), nhịp 500 ms. */
export function foregroundBackedProbe(fg: ForegroundProbe, intervalMs = 500): FullscreenProbe {
  return {
    start(onFacts, onExit) {
      return fg.start({ intervalMs }, (line) => {
        const s = parseForeground(line);
        if (s) onFacts(factsFromSample(s));
      }, onExit);
    },
  };
}

export interface FullscreenWatchOptions {
  /** Mặc định: probe tiền cảnh dùng chung trên Windows; nền tảng khác không làm gì. */
  probe?: FullscreenProbe;
  config(): FsConfig;
  /** Khung màn hình của island, pixel vật lý (Electron: screen.dipToScreenRect(null, display.bounds)). */
  islandMonitor?(): Rect | undefined;
  /** Gọi khi trạng thái đổi: true = island nên nhường chỗ (ẩn), false = hiện lại. */
  onChange(fullscreen: boolean, facts?: FgFacts | null): void;
  log?(msg: string): void;
}

export interface FullscreenWatch { start(): void; stop(): void; refresh(): void; isFullscreen(): boolean }

/** Theo dõi toàn màn hình. Gọi refresh() khi cài đặt / màn hình đổi để tính lại ngay với sự kiện cuối. */
export function createFullscreenWatch(o: FullscreenWatchOptions): FullscreenWatch {
  let facts: FgFacts | null | undefined;
  let fs = false;
  let stopProbe: (() => void) | undefined;
  /** Probe chết: dò lại, lùi dần 2 s → 60 s; có dữ liệu thì đặt lại bộ đếm. */
  let retry: NodeJS.Timeout | undefined;
  let attempt = 0;
  const set = (v: boolean) => { if (v === fs) return; fs = v; try { o.onChange(v, facts); } catch (e) { o.log?.(`onChange lỗi: ${(e as Error).message}`); } };
  const evaluate = () => set(decideFullscreen(facts, o.config(), o.islandMonitor?.()));
  const watch: FullscreenWatch = {
    start() {
      if (stopProbe) return;
      clearTimeout(retry); retry = undefined;
      const probe = o.probe ?? (process.platform === "win32" ? foregroundBackedProbe(sharedForegroundProbe()) : undefined);
      if (!probe) return;
      stopProbe = probe.start((f) => { attempt = 0; facts = f; evaluate(); }, (err) => {
        stopProbe = undefined; facts = undefined;
        o.log?.(`tránh toàn màn hình tạm ngừng: ${err.message}`);
        set(false);
        retry = setTimeout(() => { retry = undefined; watch.start(); }, Math.min(60_000, 2000 * 2 ** attempt++));
        retry.unref?.();
      });
    },
    stop() { clearTimeout(retry); retry = undefined; attempt = 0; const s = stopProbe; stopProbe = undefined; s?.(); facts = undefined; set(false); },
    refresh: evaluate,
    isFullscreen: () => fs,
  };
  return watch;
}
