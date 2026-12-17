import { LA_CHANNELS } from "../../core/m9-types";
import type { FeatureContext } from "../ipc-registry";

/**
 * Feature "la" (M9, Prompt mục 13: Live Activity API và plugin). TIỀN TỐ IPC `la:`, nhóm kênh LA_CHANNELS trong core/m9-types.ts.
 * KHUNG TRỐNG do hợp đồng M9 tạo: agent la-server điền vào đây (f.handle("la:<tên>", …), kiểm chặt tham số unknown).
 * Đã đăng ký sẵn trong features/index.ts, preload NAMESPACES và global.d.ts (đừng sửa các file chung đó).
 */
export const CHANNELS = LA_CHANNELS;

export function register(_f: FeatureContext): void {
  // TODO(M9 la-server): đăng ký kênh.
}
