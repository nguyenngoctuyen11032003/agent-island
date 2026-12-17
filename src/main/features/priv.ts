import { PRIV_CHANNELS } from "../../core/m10-types";
import type { FeatureContext } from "../ipc-registry";

/**
 * Feature "priv" (M10, Prompt 14.5: riêng tư). TIỀN TỐ IPC `priv:`, nhóm kênh PRIV_CHANNELS trong core/m10-types.ts.
 * KHUNG TRỐNG do hợp đồng M10 tạo: agent sec-privacy điền vào đây (f.handle("priv:<tên>", …), kiểm chặt tham số unknown).
 */
export const CHANNELS = PRIV_CHANNELS;

export function register(_f: FeatureContext): void {
  // TODO(M10 sec-privacy): đăng ký kênh.
}
