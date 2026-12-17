import type { DisplayInfo } from "../../core/m7-types";
import type { FeatureContext } from "../ipc-registry";
import { boundPlacement, realScreen } from "../placement";
import { createPlaceService } from "../placement/service";

/**
 * Feature "place" (M7, Prompt 11.5): màn hình, vị trí island, DPI.
 * Kênh (PLACE_CHANNELS): displays → DisplayInfo[] · preview(placement, display?) → bounds tính thử · apply(placement, display?) → áp trực tiếp (chưa lưu).
 * Tham số kiểm chặt (placement/service.ts). Sự kiện main → renderer: `place:displays` (DisplayInfo[]) khi cắm/rút/đổi DPI màn hình.
 * Cần controller đã được `bindPlacement(...)` (index.ts, người tích hợp); chưa gắn thì preview vẫn tính được còn apply trả applied:false.
 */
let sink: ((list: DisplayInfo[]) => void) | null = null;
/** Người tích hợp nối vào `onDisplays` của controller: `onDisplays: publishDisplays`. */
export function publishDisplays(list: DisplayInfo[]): void { try { sink?.(list); } catch { /* không để lỗi gửi làm hỏng đổi màn hình */ } }

export function register(f: FeatureContext): void {
  sink = (list) => f.broadcast("place:displays", list);
  const svc = createPlaceService({ screen: realScreen, controller: boundPlacement, settings: () => f.settings() });
  f.handle("place:displays", () => svc.displays());
  f.handle("place:preview", (_e, placement: unknown, display?: unknown) => svc.preview(placement, display));
  f.handle("place:apply", (_e, placement: unknown, display?: unknown) => svc.apply(placement, display));
  f.onSettings(() => boundPlacement()?.schedule());
}
