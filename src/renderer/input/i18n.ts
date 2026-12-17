// Namespace i18n "input" (vùng ui-input: cử chỉ, vùng nóng, điều hướng bàn phím, chế độ tập trung vào island). Dùng: t("input.<khóa>").
// Người tích hợp đăng ký: import input from "./input/i18n" rồi thêm `input` vào NAMESPACES trong src/renderer/i18n.ts.
// Không import React/i18n.ts ở đây (tránh vòng phụ thuộc): hook tra chuỗi nằm ở ./use-input-t.ts, hàm thuần `makeTi` ở dưới.
import { defineNs } from "../i18n/define";

const dict = defineNs({
  vi: {
    title: "Cử chỉ và bàn phím",
    gestures: "Cử chỉ",
    gesturesNote: "Chỉ hoạt động khi con trỏ đang ở trên island, để không xung đột với cử chỉ của Windows.",
    touchpad: "Vuốt hai ngón trên touchpad",
    touchpadDesc: "Vuốt ngang để đổi tab, vuốt xuống để mở rộng, vuốt lên để thu lại.",
    wheelVolume: "Cuộn chuột để đổi âm lượng",
    wheelVolumeDesc: "Rê lên khối nhạc rồi cuộn: mỗi nấc đổi 5%.",
    touch: "Màn hình cảm ứng",
    touchDesc: "Nhấn giữ để xem nhanh, kéo xuống hoặc lên để mở và thu.",
    hotzone: "Vùng nóng ở mép trên",
    hotzoneNote: "Rê chuột vào vùng này ở mép trên màn hình để mở island.",
    hotzoneWidth: "Độ rộng",
    hotzoneHeight: "Độ cao",
    hotzoneDelay: "Độ trễ trước khi mở",
    hotzoneDelayDesc: "Tăng lên nếu island hay mở nhầm khi bạn lướt chuột qua mép trên.",
    keyboard: "Điều khiển bằng bàn phím",
    focusHotkey: "Phím tắt tập trung vào island",
    focusHotkeyDesc: "Nhấn để chuyển bàn phím vào island rồi dùng mũi tên, Enter và Esc. Esc (hoặc nhấn lại phím này) sẽ trả bàn phím về ứng dụng bạn đang dùng. Để trống để tắt.",
    focusUnsupported: "Tính năng này chỉ có trên Windows.",
    focusFailed: "Phím tắt này đang bị ứng dụng khác chiếm. Hãy chọn tổ hợp khác.",
    focusOn: "Đang tập trung vào island. Nhấn Esc để trả bàn phím.",
    saveFail: "Không lưu được thay đổi. Hãy thử lại.",
    px: "{n} px",
    ms: "{n} ms",
    hkToggle: "Mở hoặc đóng island",
    hkAssistant: "Trợ lý",
    hkLive: "Nói chuyện trực tiếp",
    hkVoice: "Giọng nói",
    hkLauncher: "Trình khởi chạy",
    hintsLabel: "Phím điều khiển island",
    hintMove: "Chuyển nút",
    hintEnds: "Nút đầu hoặc cuối",
    hintOpen: "Mở",
    hintBack: "Thu lại và trả bàn phím",
    keyEsc: "Esc",
    keyEnter: "Enter",
    keyArrows: "Mũi tên",
    keyHomeEnd: "Home / End",
    dockLabel: "Chuyển màn hình",
    keyConflict: "Phím {key} đã dùng cho “{action}”.",
  },
  en: {
    title: "Gestures and keyboard",
    gestures: "Gestures",
    gesturesNote: "They only work while the pointer is over the island, so they never clash with Windows gestures.",
    touchpad: "Two-finger touchpad swipes",
    touchpadDesc: "Swipe sideways to change tab, down to expand, up to collapse.",
    wheelVolume: "Scroll wheel changes volume",
    wheelVolumeDesc: "Point at the music block and scroll: each notch changes 5%.",
    touch: "Touch screen",
    touchDesc: "Press and hold for a quick peek, drag down or up to expand and collapse.",
    hotzone: "Hot zone on the top edge",
    hotzoneNote: "Move the pointer into this area at the top of the screen to open the island.",
    hotzoneWidth: "Width",
    hotzoneHeight: "Height",
    hotzoneDelay: "Delay before opening",
    hotzoneDelayDesc: "Raise it if the island opens by accident when you sweep the mouse past the top edge.",
    keyboard: "Keyboard control",
    focusHotkey: "Shortcut to focus the island",
    focusHotkeyDesc: "Press it to move the keyboard into the island, then use the arrow keys, Enter and Esc. Esc (or pressing it again) gives the keyboard back to the app you were using. Leave empty to turn it off.",
    focusUnsupported: "This feature is only available on Windows.",
    focusFailed: "Another app already uses this shortcut. Pick a different combination.",
    focusOn: "Focused on the island. Press Esc to give the keyboard back.",
    saveFail: "Could not save the change. Try again.",
    px: "{n} px",
    ms: "{n} ms",
    hkToggle: "Open or close the island",
    hkAssistant: "Assistant",
    hkLive: "Live conversation",
    hkVoice: "Voice",
    hkLauncher: "Launcher",
    hintsLabel: "Island keyboard shortcuts",
    hintMove: "Move between buttons",
    hintEnds: "First or last button",
    hintOpen: "Open",
    hintBack: "Collapse and give the keyboard back",
    keyEsc: "Esc",
    keyEnter: "Enter",
    keyArrows: "Arrow keys",
    keyHomeEnd: "Home / End",
    dockLabel: "Switch screen",
    keyConflict: "Key {key} is already used for “{action}”.",
  },
});
export default dict;

export type InputKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "input". */
export type Ti = (k: InputKey, vars?: Vars) => string;
export type InputLang = "vi" | "en";

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi namespace được đăng ký vào i18n.ts. */
export function makeTi(lang: InputLang): Ti {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
