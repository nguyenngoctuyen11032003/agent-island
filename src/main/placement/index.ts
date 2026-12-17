import { screen, type BrowserWindow } from "electron";
import type { Settings } from "../settings";
import {
  applyPlacement, configFromSettings, createPlacementController,
  type ControllerDeps, type PlacementController, type ScreenLike,
} from "./controller";
import type { PlaceResult } from "../../core/placement";

export * from "./controller";

/** `screen` thật của Electron dưới dạng ScreenLike (kiểu của Electron gần như khớp; ép kiểu ở đúng một chỗ). */
export const realScreen = (): ScreenLike => screen as unknown as ScreenLike;

/**
 * Thay cho `positionWindow(win, settings)` trong window.ts: tính vị trí theo Cài đặt (màn hình, căn lề, offset, né notch, DPI)
 * rồi setBounds MỘT lần. Trả kết quả để người gọi cập nhật vùng nóng / theo dõi toàn màn hình.
 */
export function placeIsland(win: BrowserWindow, s: Settings): PlaceResult | null {
  return applyPlacement(win, realScreen(), configFromSettings(s));
}

/** Controller dùng `screen` thật; người tích hợp truyền cửa sổ + Cài đặt hiện hành. */
export function createIslandPlacement(opts: Omit<ControllerDeps, "screen" | "getConfig"> & { getSettings(): Settings }): PlacementController {
  const { getSettings, ...rest } = opts;
  return createPlacementController({ ...rest, screen: realScreen(), getConfig: () => configFromSettings(getSettings()) });
}

let bound: PlacementController | null = null;
/** Người tích hợp gắn controller một lần (index.ts) để feature `place` áp/ xem thử được. */
export function bindPlacement(c: PlacementController | null): void { bound = c; }
export function boundPlacement(): PlacementController | null { return bound; }
