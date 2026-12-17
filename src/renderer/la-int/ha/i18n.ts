import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của cài đặt tích hợp Home Assistant (vi + en), tự chứa. Biến {n}… chèn bằng fmt. */
export const dict = defineNs({
  vi: {
    title: "Home Assistant",
    intro: "Hiện trạng thái các thiết bị bạn chọn và cảnh báo (báo động, khói, khí gas, rò nước) lên island. Mặc định tắt.",
    enabled: "Bật tích hợp Home Assistant",
    enabledDesc: "Chỉ hoạt động khi Live Activity API đang bật.",
    needLa: "Live Activity API đang tắt nên tích hợp này chưa chạy. Bật ở mục Live Activity.",
    url: "Địa chỉ WebSocket",
    urlDesc: "Ví dụ ws://homeassistant.local:8123/api/websocket hoặc wss://…",
    urlInvalid: "Địa chỉ phải bắt đầu bằng ws:// hoặc wss://, có tên máy và không chứa tài khoản.",
    urlPlain: "ws:// không mã hóa đường truyền. Chỉ dùng trong mạng nhà tin cậy, hoặc chọn wss://.",
    token: "Token truy cập dài hạn",
    tokenHint: "Tạo ở Home Assistant: hồ sơ › Bảo mật › Token truy cập dài hạn. Token được mã hóa bằng Windows và không bao giờ hiển thị lại.",
    save: "Lưu token",
    clear: "Xóa token",
    saved: "Đã lưu token",
    notSaved: "Chưa lưu token",
    failed: "Không lưu được. Thử lại.",
    entities: "Thiết bị theo dõi",
    entitiesDesc: "Mỗi dòng một entity_id, ví dụ light.phong_khach. Tối đa {max}.",
    entitiesPlaceholder: "light.phong_khach\nsensor.nhiet_do\nalarm_control_panel.nha",
    entitiesCount: "{n} trên {max} thiết bị",
    entitiesEmpty: "Chưa chọn thiết bị: chưa theo dõi gì và không kết nối.",
    entitiesInvalid: "Dòng không đúng dạng domain.object_id (chữ thường, số, gạch dưới): {list}",
    entitiesTooMany: "Chỉ giữ {max} thiết bị đầu tiên.",
    safety: "Chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc trạng thái. Island không bao giờ điều khiển thiết bị hay gọi dịch vụ của Home Assistant.",
    privacy: "Tên thiết bị và trạng thái là dữ liệu nhà bạn: luôn được đánh dấu riêng tư và không gửi đi đâu khác.",
  },
  en: {
    title: "Home Assistant",
    intro: "Shows the state of the devices you pick and alerts (alarm, smoke, gas, water leak) on the island. Off by default.",
    enabled: "Turn on the Home Assistant integration",
    enabledDesc: "Only works while the Live Activity API is on.",
    needLa: "The Live Activity API is off, so this integration is not running. Turn it on in the Live Activity section.",
    url: "WebSocket address",
    urlDesc: "For example ws://homeassistant.local:8123/api/websocket or wss://…",
    urlInvalid: "The address must start with ws:// or wss://, include a host name and contain no credentials.",
    urlPlain: "ws:// is not encrypted. Use it only on a trusted home network, or choose wss://.",
    token: "Long-lived access token",
    tokenHint: "Create it in Home Assistant: profile > Security > Long-lived access tokens. The token is encrypted with Windows and is never shown again.",
    save: "Save token",
    clear: "Remove token",
    saved: "Token saved",
    notSaved: "No token saved",
    failed: "Could not save. Try again.",
    entities: "Devices to watch",
    entitiesDesc: "One entity_id per line, for example light.living_room. Up to {max}.",
    entitiesPlaceholder: "light.living_room\nsensor.temperature\nalarm_control_panel.home",
    entitiesCount: "{n} of {max} devices",
    entitiesEmpty: "No device selected: nothing is watched and no connection is made.",
    entitiesInvalid: "Lines not in domain.object_id form (lowercase letters, digits, underscores): {list}",
    entitiesTooMany: "Only the first {max} devices are kept.",
    safety: "Connects only to the address you enter and only reads state. The island never controls devices or calls Home Assistant services.",
    privacy: "Device names and states are your home data: always marked private and never sent anywhere else.",
  },
});

export type HtKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: HtKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useHt(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}
