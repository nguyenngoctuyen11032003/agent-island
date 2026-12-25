import type { DisplayInfo } from "../../core/m7-types";
import {
  DEFAULT_HOT_ZONE, DEFAULT_WINDOW, computePlacement, normalizePrefs, resolveDisplay, sameRect,
  type DisplayChoice, type HotZoneSize, type PlaceDisplay, type PlacementPrefs, type PlaceRect, type PlaceResult, type WindowSize,
} from "../../core/placement";

/**
 * Điều khiển vị trí island (M7, Prompt 11.5). KHÔNG import electron lúc chạy: nhận `screen`/cửa sổ qua giao diện nhỏ để test bằng mock.
 * Quy tắc: tính bằng lõi thuần `core/placement.ts`, rồi đúng MỘT lần `setBounds` (bỏ qua nếu bounds không đổi). Không bao giờ chạy theo khung hình.
 */

export interface PlaceConfig { choice: DisplayChoice; prefs: PlacementPrefs; hotZone: HotZoneSize }

/** Phần của electron.Display mà module dùng. */
export interface DisplayLike {
  id: number;
  label?: string;
  bounds: PlaceRect;
  workArea: PlaceRect;
  scaleFactor: number;
  internal?: boolean;
}
export interface ScreenLike {
  getAllDisplays(): DisplayLike[];
  getPrimaryDisplay(): { id: number };
  getCursorScreenPoint(): { x: number; y: number };
  on(event: string, cb: (...a: unknown[]) => void): unknown;
  removeListener(event: string, cb: (...a: unknown[]) => void): unknown;
}
export interface WindowLike {
  isDestroyed(): boolean;
  getBounds(): PlaceRect;
  setBounds(b: PlaceRect): void;
}

/** Cỡ cửa sổ island: khớp WIN_TALL_W/WIN_TALL_H/WIN_H trong window.ts (có test tĩnh canh lệch). */
export const ISLAND_WINDOW: WindowSize = DEFAULT_WINDOW;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Đọc cấu hình từ Settings: `display` (lõi) + `features.ui.placement/hotzone` (mảnh `ui` do người tích hợp đăng ký). Thiếu → mặc định. */
export function configFromSettings(s: { display?: unknown; features?: unknown }): PlaceConfig {
  const ui = rec(rec(s.features).ui);
  const hz = rec(ui.hotzone);
  const w = typeof hz.widthPx === "number" && Number.isFinite(hz.widthPx) ? hz.widthPx : DEFAULT_HOT_ZONE.widthPx;
  const h = typeof hz.heightPx === "number" && Number.isFinite(hz.heightPx) ? hz.heightPx : DEFAULT_HOT_ZONE.heightPx;
  return { choice: parseChoice(s.display) ?? "primary", prefs: normalizePrefs(ui.placement), hotZone: { widthPx: w, heightPx: h } };
}

export function parseChoice(v: unknown): DisplayChoice | null {
  if (v === "primary" || v === "cursor") return v;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0) return v;
  return null;
}

export function toPlaceDisplays(screen: ScreenLike): PlaceDisplay[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({ id: d.id, bounds: { ...d.bounds }, workArea: { ...d.workArea }, scaleFactor: d.scaleFactor, internal: !!d.internal, primary: d.id === primary }));
}

export function listDisplays(screen: ScreenLike): DisplayInfo[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    label: typeof d.label === "string" && d.label.trim() ? d.label.trim().slice(0, 80) : `#${d.id}`,
    primary: d.id === primary,
    scaleFactor: d.scaleFactor,
    bounds: { ...d.bounds },
    internal: !!d.internal,
  }));
}

/** Tính thử, không đụng cửa sổ. */
export function previewPlacement(screen: ScreenLike, cfg: PlaceConfig, size: WindowSize = ISLAND_WINDOW): PlaceResult | null {
  return computePlacement({ displays: toPlaceDisplays(screen), choice: cfg.choice, cursor: screen.getCursorScreenPoint(), prefs: cfg.prefs, hotZone: cfg.hotZone, window: size, respectWorkAreaTop: process.platform !== "darwin" });
}

/**
 * Áp vị trí: MỘT lần setBounds (bỏ qua khi bounds không đổi). Windows có thể co giãn cửa sổ khi nó chuyển sang màn khác tỷ lệ DPI;
 * nếu sau đó cỡ lệch >1 DIP thì sửa đúng thêm một lần (không vòng lặp).
 */
export function applyPlacement(win: WindowLike, screen: ScreenLike, cfg: PlaceConfig, size: WindowSize = ISLAND_WINDOW): PlaceResult | null {
  if (win.isDestroyed()) return null;
  const r = previewPlacement(screen, cfg, size);
  if (!r) return null;
  if (!sameRect(win.getBounds(), r.bounds)) {
    win.setBounds(r.bounds);
    const now = win.getBounds();
    if (Math.abs(now.width - r.bounds.width) > 1 || Math.abs(now.height - r.bounds.height) > 1) win.setBounds(r.bounds);
  }
  return r;
}

export interface ControllerDeps {
  screen: ScreenLike;
  getWindow(): WindowLike | null | undefined;
  getConfig(): PlaceConfig;
  /** Sau mỗi lần áp (kể cả không đổi bounds): ví dụ làm mới theo dõi toàn màn hình, cập nhật vùng nóng. */
  onPlaced?(r: PlaceResult): void;
  /** Danh sách màn hình đổi (cắm/rút/đổi DPI), sau debounce. */
  onDisplays?(list: DisplayInfo[]): void;
  debounceMs?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(h: unknown): void;
  size?: WindowSize;
  /** Orb (ux-smart-ui): trả true khi cửa sổ đang ở chế độ orb — KHÔNG đặt lại cỡ/vị trí island (sẽ làm bung orb ra cả cửa sổ lớn). */
  hold?(): boolean;
  /** Khi `hold()` đang chặn mà màn hình/cài đặt đổi: để orb tự đặt lại theo neo của nó. */
  onHeld?(): void;
  /** Chọn "màn hình có chuột": false = đừng dời lúc này (island đang bung). */
  canFollow?(): boolean;
}

export interface PlacementController {
  /** Áp ngay theo cấu hình lưu. */
  refresh(): PlaceResult | null;
  /** Lên lịch áp (debounce): gọi từ sự kiện màn hình / lưu cài đặt. */
  schedule(): void;
  /** Màn hình đổi / máy dậy / mở khóa: áp sớm, rồi áp thêm một lượt sau khi Windows xếp xong cửa sổ. */
  wake(): void;
  /** Khóa máy / ngủ: dừng dò chuột. */
  pause(on: boolean): void;
  /** Áp một cấu hình tạm (xem trực tiếp khi người dùng chỉnh, chưa lưu). Lần làm mới sau trở về cấu hình lưu. */
  applyOverride(cfg: PlaceConfig): PlaceResult | null;
  preview(cfg: PlaceConfig): PlaceResult | null;
  displays(): DisplayInfo[];
  last(): PlaceResult | null;
  start(): void;
  stop(): void;
}

/** Nhịp dò "con trỏ sang màn khác chưa" (chỉ chạy khi chọn "màn hình có chuột"). */
const FOLLOW_MS = 400;
/** Lượt áp thứ hai sau sự kiện màn hình / máy dậy. */
const SECOND_PASS_MS = 1500;

export interface PowerEvents { on(ev: string, cb: () => void): unknown; removeListener(ev: string, cb: () => void): unknown }

/** Ngủ/khóa: dừng dò chuột. Dậy/mở khóa: đặt lại chỗ. Trả hàm gỡ. */
export function wirePlacementPower(power: PowerEvents, c: Pick<PlacementController, "wake" | "pause">): () => void {
  const sleep = () => c.pause(true);
  const awake = () => { c.pause(false); c.wake(); };
  const list: Array<[string, () => void]> = [["suspend", sleep], ["lock-screen", sleep], ["resume", awake], ["unlock-screen", awake]];
  for (const [e, f] of list) power.on(e, f);
  return () => { for (const [e, f] of list) power.removeListener(e, f); };
}

const EVENTS = ["display-added", "display-removed", "display-metrics-changed"] as const;

export function createPlacementController(deps: ControllerDeps): PlacementController {
  const ms = deps.debounceMs ?? 150;
  const set = deps.setTimer ?? ((fn, t) => setTimeout(fn, t));
  const clear = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const size = deps.size ?? ISLAND_WINDOW;
  let timer: unknown = null;
  let started = false;
  let lastResult: PlaceResult | null = null;
  let late: unknown = null;
  let poll: unknown = null;
  let following = false;
  let paused = false;

  /** Chỉ có hẹn giờ dò chuột khi đang chọn "màn hình có chuột"; lựa chọn khác thì không tốn gì. */
  const syncFollow = () => {
    const want = started && !paused && following;
    if (want && poll === null) poll = set(follow, FOLLOW_MS);
    else if (!want && poll !== null) { clear(poll); poll = null; }
  };
  function follow() {
    poll = null;
    try {
      const cfg = deps.getConfig();
      if (cfg.choice === "cursor" && lastResult && !deps.hold?.() && deps.canFollow?.() !== false) {
        const now = resolveDisplay(toPlaceDisplays(deps.screen), "cursor", deps.screen.getCursorScreenPoint());
        if (now && now.display.id !== lastResult.displayId) run(cfg);
      }
    } catch { /* màn hình đang đổi: nhịp sau dò lại */ }
    syncFollow();
  }

  const run = (cfg: PlaceConfig): PlaceResult | null => {
    following = cfg.choice === "cursor";
    syncFollow();
    const win = deps.getWindow();
    if (!win) return null;
    if (deps.hold?.()) { try { deps.onHeld?.(); } catch { /* orb lỗi không được làm hỏng vị trí */ } return null; }
    let r: PlaceResult | null = null;
    try { r = applyPlacement(win, deps.screen, cfg, size); } catch { r = null; }
    if (r) { lastResult = r; try { deps.onPlaced?.(r); } catch { /* người nghe lỗi không được làm hỏng vị trí */ } }
    return r;
  };
  const fire = () => {
    timer = null;
    run(deps.getConfig());
    try { deps.onDisplays?.(listDisplays(deps.screen)); } catch { /* bỏ qua */ }
  };
  const wake = () => {
    schedule();
    if (late !== null) clear(late);
    late = set(() => { late = null; run(deps.getConfig()); }, SECOND_PASS_MS);
  };
  const onEvent = () => wake();
  function schedule() {
    if (timer !== null) clear(timer);
    timer = set(fire, ms);
  }

  return {
    refresh: () => { if (timer !== null) { clear(timer); timer = null; } return run(deps.getConfig()); },
    schedule,
    wake,
    pause: (on) => { paused = on; syncFollow(); },
    applyOverride: (cfg) => run(cfg),
    preview: (cfg) => previewPlacement(deps.screen, cfg, size),
    displays: () => listDisplays(deps.screen),
    last: () => lastResult,
    start() {
      if (started) return;
      started = true;
      for (const e of EVENTS) deps.screen.on(e, onEvent);
      following = deps.getConfig().choice === "cursor";
      syncFollow();
    },
    stop() {
      if (!started) return;
      started = false;
      for (const e of EVENTS) deps.screen.removeListener(e, onEvent);
      if (timer !== null) { clear(timer); timer = null; }
      if (late !== null) { clear(late); late = null; }
      syncFollow();
    },
  };
}
