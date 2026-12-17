/** Kiểu của công cụ nhanh dùng chung main + renderer (M8). Thuần kiểu; hằng số chung nằm ở core/m8-types.ts. */
import type { QuickGroup, QuickSettings, QuickToolId } from "./m8-types";
import type { ClockInfo } from "./quick-clocks";
import type { PickedColor } from "./quick-color";
import type { Region } from "./quick-shot";

/**
 * Cài đặt công cụ nhanh có thêm `shotDir` (thư mục lưu ảnh chụp; rỗng = Pictures\AgentIsland).
 * Mảnh cài đặt `quick` dùng kiểu này; QuickSettings trong m8-types.ts (file chung) là tập con. Người tích hợp có thể gộp trường này vào đó.
 */
export interface QuickSettingsX extends QuickSettings { shotDir: string }
export const QUICK_SHOT_DIR_MAX = 400;

/** Mô tả hành động để người tích hợp nối vào island (kết quả `qt:run`). */
export type QuickAction =
  | { kind: "none" }
  /** Renderer mở phần giao diện riêng của công cụ (thẻ mở rộng). */
  | { kind: "ui"; tool: QuickToolId }
  /** Island mở tab này (id trong dock/tabs-registry). */
  | { kind: "openTab"; tab: string }
  /** Main đã mở Windows Terminal (hoặc cmd/PowerShell) ở thư mục này. */
  | { kind: "spawned"; dir: string; shell: "wt" | "powershell" }
  /** Chọn repo rồi gọi lại run("repo", { dir }). */
  | { kind: "pickRepo"; repos: QuickRepo[] }
  /** Đã chọn thư mục lưu ảnh (người dùng bấm "Chọn thư mục"). */
  | { kind: "dir"; dir: string };

export interface QuickRepo { name: string; dir: string }

export type QuickErrorCode = "bad-id" | "disabled" | "unavailable" | "bad-args" | "no-dir" | "spawn-failed" | "cancelled" | "capture-failed" | "write-failed" | "no-convert";

export interface QuickRunResult { ok: boolean; action: QuickAction; message: string; code?: QuickErrorCode }

export interface QuickConvertResult { ok: boolean; /** Kết quả đã định dạng (vd "5 km = 3,107 mi"). */ text?: string; error?: string }

export interface ColorReply { ok: boolean; color?: PickedColor; recent: string[]; /** Đã chép hex vào clipboard. */ copied?: boolean; code?: QuickErrorCode; message?: string }

export interface ClocksReply { ok: boolean; clocks: ClockInfo[]; invalid: string[]; localZone: string; now: number }

export interface CaptureOpts {
  /** Thư mục lưu (tuyệt đối). Bỏ trống: QuickSettingsX.shotDir, rồi Pictures\AgentIsland. */
  dir?: string;
  /** Màn hình: "cursor" (đang có con trỏ, mặc định) hoặc "primary". */
  display?: "cursor" | "primary";
  /** Cắt vùng (px thiết bị trên ảnh chụp của màn hình đó). Bỏ trống: cả màn hình. */
  region?: Region;
}
export interface CaptureReply { ok: boolean; path?: string; width?: number; height?: number; code?: QuickErrorCode; message: string }

export type { ClockInfo, PickedColor, QuickGroup, Region };
