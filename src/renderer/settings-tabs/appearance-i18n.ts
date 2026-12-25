import { defineNs } from "../i18n/define";

/** Chuỗi của trang Cài đặt › Giao diện (settings-tabs/appearance.tsx): đọc trực tiếp dict[lang].khóa. */
const dict = defineNs({
  vi: {
    group: "Màu sắc & chữ", scheme: "Màu giao diện", schemeD: "Áp cho trang Cài đặt và hộp tìm kiếm. Island luôn tối để dễ nhìn trên mọi nền.",
    system: "Theo Windows", dark: "Tối", light: "Sáng", textScale: "Cỡ chữ", textScaleD: "Phóng chữ trong app (100–200%). Dùng khi bạn đọc chữ nhỏ khó.",
    motionGroup: "Island", venom: "Hiệu ứng Venom", venomD: "Sợi nhớt vươn theo con trỏ khi chuột lại gần đảo thu nhỏ. Tạm ẩn khi pin dưới 30%, khi tiết kiệm pin để “Luôn bật” hoặc khi giảm chuyển động. Mặc định tắt.", bubbles: "Hai bong bóng", bubblesD: "Khi còn việc thứ hai (nhạc, đồng hồ, dấu agent, việc khác) và đủ chỗ, tách thành hai bong bóng thay vì kéo dài một viên thuốc. Mặc định tắt.",
    saveFail: "Không lưu được cài đặt giao diện.",
  },
  en: {
    group: "Colour & text", scheme: "Colour scheme", schemeD: "Applies to Settings and the launcher. The island stays dark so it reads on any background.",
    system: "Follow Windows", dark: "Dark", light: "Light", textScale: "Text size", textScaleD: "Scales text across the app (100–200%). Use it if small text is hard to read.",
    motionGroup: "Island", venom: "Venom effect", venomD: "Gooey strands reach for the pointer when it comes near the collapsed island. Paused below 30% battery, with battery saver set to always on, or with reduced motion. Off by default.", bubbles: "Two bubbles", bubblesD: "When there is a second item (music, timer, agent mark, another activity) and there is room, split into two bubbles instead of one long pill. Off by default.",
    saveFail: "Could not save the appearance settings.",
  },
});
export default dict;
