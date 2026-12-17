import type { FeatureContext } from "../ipc-registry";

/**
 * Feature "note" (M8, Prompt mục 12: Ghi chú và ghi nhanh). TIỀN TỐ IPC `note:`, nhóm kênh NOTE_CHANNELS trong core/m8-types.ts.
 * KHUNG TRỐNG do hợp đồng M8 tạo: agent sở hữu vùng điền vào đây (đăng ký kênh bằng f.handle("note:<tên>", …), kiểm chặt tham số unknown).
 * Đã đăng ký sẵn trong features/index.ts, preload NAMESPACES và global.d.ts (đừng sửa các file chung đó).
 */
export function register(_f: FeatureContext): void {
  // TODO(M8 note): đăng ký kênh.
}
