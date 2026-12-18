import { CuIcon } from "../cu/CuIcon";
import { CuSettingsPage, readCfg } from "../cu/SettingsPage";
import { CuSettingsView, CU_DEFAULTS } from "../cu/SettingsView";
import { makeCuT } from "../cu/i18n";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Cài đặt › Trợ lý › Điều khiển máy (gói h-cu): bật tính năng (mặc định tắt, xác nhận 2 nhịp), mức phiên, hạn giờ, phím dừng khẩn cấp,
 * bắt đầu/dừng phiên và nhật ký kiểm toán. Kênh IPC `cu:*`; cài đặt lưu qua setFeature("cu", …) (main kiểm lại bằng fragment `cu`).
 */
export const tab: SettingsTabDef = {
  id: "cu",
  label: "cu.page",
  icon: ({ size }) => <CuIcon size={size} />,
  c1: "var(--ai-accent)", c2: "var(--ai-accent-hover)",
  group: "agent",
  Component: CuSettingsPage,
  // Cây hàng cho tìm kiếm: đúng thứ tự/tiêu đề CuSettingsView khi tính năng bật và có thể bắt đầu phiên.
  index(p: SettingsTabProps) {
    const t = makeCuT(p.lang);
    const cfg = readCfg(p.settings.features.cu);
    return CuSettingsView({
      t, lang: p.lang, cfg: { ...CU_DEFAULTS, ...cfg, enabled: true }, now: 0, confirmingEnable: false, startLevel: cfg.level, startMinutes: cfg.maxMinutes, starting: false, startError: null,
      status: { supported: true, enabled: true, canStart: true, blocker: null, session: null, hotkey: cfg.hotkey, prompt: null, lastStop: null }, audit: [], auditError: false, otherHotkeys: [],
      on: { toggleEnable() {}, confirmEnable() {}, cancelEnable() {}, setCfg() {}, setStartLevel() {}, setStartMinutes() {}, start() {}, stop() {}, extend() {}, reloadAudit() {}, clearAudit() {} },
    });
  },
};
