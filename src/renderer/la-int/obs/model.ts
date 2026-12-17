import type { LaObsSettings, LaSettings } from "../../../core/m9-types";

/** Áp một thay đổi lên mảnh obs, GIỮ NGUYÊN mọi trường còn lại của cả nhóm `la` (cài đặt gộp nông nên phải lưu đủ cả nhóm). */
export function withObs(settings: LaSettings, patch: Partial<LaObsSettings>): LaSettings {
  return { ...settings, integrations: { ...settings.integrations, obs: { ...settings.integrations.obs, ...patch } } };
}
