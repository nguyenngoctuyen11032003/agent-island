import type { LaHaSettings, LaSettings } from "../../../core/m9-types";

/** Áp một thay đổi lên mảnh ha, GIỮ NGUYÊN mọi trường còn lại của cả nhóm `la` (cài đặt gộp nông nên phải lưu đủ cả nhóm). */
export function withHa(settings: LaSettings, patch: Partial<LaHaSettings>): LaSettings {
  return { ...settings, integrations: { ...settings.integrations, ha: { ...settings.integrations.ha, ...patch } } };
}
