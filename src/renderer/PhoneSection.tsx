import type { PairingSettings } from "../core/m7-types";
import { PhoneSectionLive } from "./phone/PhoneSectionLive";
import type { PairApi } from "./phone/client";

/**
 * Mục Cài đặt: ghép đôi điện thoại để Cho phép / Từ chối yêu cầu quyền (Prompt 14.3). Giữ tên và props `{ vi, enabled }` của bản cũ.
 * `enabled` = tính năng "Allow / Deny trên island" đang bật. Props tùy chọn: `settings`/`onSettings` (settings.features.pairing) và `client` (giả trong test).
 * Giao diện thật nằm ở src/renderer/phone/ (mô hình thuần, kho, view, CSS riêng `phs-`).
 */
export function PhoneSection({ vi, enabled, settings, onSettings, client }: {
  vi: boolean; enabled: boolean;
  settings?: Partial<PairingSettings>; onSettings?(patch: Partial<PairingSettings>): void | Promise<unknown>; client?: PairApi;
}) {
  return <PhoneSectionLive lang={vi ? "vi" : "en"} permEnabled={enabled} settings={settings} onSettings={onSettings} client={client} />;
}
