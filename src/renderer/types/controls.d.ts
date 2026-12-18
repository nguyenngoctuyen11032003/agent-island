// Kiểu IPC renderer cho "controls" — thuộc Agent E (xem OWNERSHIP.md).
import type { CaptureMode, CommandResult, ControlsCommand, ControlsState } from "../../main/modules/controls-win/types";
import type { ControlsSettings } from "../../main/settings-fragments/controls";

export {};
declare global {
  interface IslandApi {
    controls: {
      methods: {
        state(): Promise<ControlsState>;
        /** Gia hạn lease poll (true) / dừng (false). Trả false nếu module đang tắt. */
        watch(on: boolean): Promise<boolean>;
        cmd(c: ControlsCommand): Promise<CommandResult>;
        config(): Promise<ControlsSettings>;
        /** Mở Snipping Tool chụp vùng ("shot") hoặc quay ("record"); main giữ island ẩn khỏi ảnh suốt phiên rồi thu gọn island. */
        capture(mode: CaptureMode): Promise<CommandResult>;
        "open-settings"(page: "wifi" | "bluetooth" | "sound"): Promise<boolean>;
      };
      events: { state: ControlsState };
    };
    /** Mirror chạy hoàn toàn trong renderer (getUserMedia), không có kênh. */
    mirror: { methods: {}; events: {} };
  }
}
