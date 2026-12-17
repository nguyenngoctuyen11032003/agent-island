import { defineNs } from "../i18n/define";

/** Chuỗi của trang Cài đặt › Giao diện (settings-tabs/appearance.tsx): đọc trực tiếp dict[lang].khóa. */
const dict = defineNs({
  vi: {
    group: "Màu sắc & chữ", scheme: "Màu giao diện", schemeD: "Áp cho trang Cài đặt và hộp tìm kiếm. Island luôn tối để dễ nhìn trên mọi nền.",
    system: "Theo Windows", dark: "Tối", light: "Sáng", textScale: "Cỡ chữ", textScaleD: "Phóng chữ trong app (100–200%). Dùng khi bạn đọc chữ nhỏ khó.",
    motionGroup: "Island", bubbles: "Hai bong bóng", bubblesD: "Khi có đúng hai hoạt động cùng lúc và đủ chỗ, hiện thành hai bong bóng thay vì một viên thuốc. Mặc định tắt.",
    sound: "Âm thanh cho việc khẩn", soundD: "Chỉ phát tiếng rất nhẹ cho yêu cầu cần bạn quyết (quyền, câu hỏi). Mặc định tắt.",
    haptics: "Rung nhẹ", hapticsD: "Chỉ có trên thiết bị hỗ trợ (màn cảm ứng). Mặc định tắt.",
    placeGroup: "Vị trí island", saveFail: "Không lưu được cài đặt giao diện.",
  },
  en: {
    group: "Colour & text", scheme: "Colour scheme", schemeD: "Applies to Settings and the launcher. The island stays dark so it reads on any background.",
    system: "Follow Windows", dark: "Dark", light: "Light", textScale: "Text size", textScaleD: "Scales text across the app (100–200%). Use it if small text is hard to read.",
    motionGroup: "Island", bubbles: "Two bubbles", bubblesD: "When exactly two activities run at once and there is room, show two bubbles instead of one pill. Off by default.",
    sound: "Sound for urgent items", soundD: "Plays a very soft sound only for requests that need you (permissions, questions). Off by default.",
    haptics: "Gentle haptics", hapticsD: "Only on devices that support it (touch screens). Off by default.",
    placeGroup: "Island position", saveFail: "Could not save the appearance settings.",
  },
});
export default dict;
