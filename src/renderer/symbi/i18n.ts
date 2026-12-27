import { defineNs } from "../i18n/define";

/** Chuỗi của nhóm "Thú cưng và con trỏ" trong Cài đặt › Giao diện. */
const dict = defineNs({
  vi: {
    group: "Thú cưng và con trỏ",
    pet: "Thú cưng theo chuột", petD: "Đi theo con trỏ, phản ứng khi bấm, kéo, cuộn, lắc chuột, đổi âm lượng, và ngủ khi bạn nghỉ tay. Không chặn cú bấm.",
    kind: "Nhân vật", venom: "Umbra", cat: "Mèo đen", dog: "Chó con",
    preview: "Khung thử", previewD: "Di chuột, bấm, kéo ngay trong khung. Bấm vào khung rồi lăn chuột để thử cuộn.", stage: "Khung thử thú cưng",
    actions: "Thử hành động", speed: "Tốc độ phát", bones: "Khung xương",
    move: "Di chuyển", left: "Bấm trái", right: "Bấm phải", middle: "Bấm giữa", grip: "Kéo", charge: "Nhấn giữ", scroll: "Cuộn", load: "Chờ máy", roar: "Âm lượng", purr: "Lắc nhẹ", dizzy: "Lắc mạnh", sleep: "Ngủ", play: "Tự chơi",
    size: "Kích cỡ", tendrils: "Số xúc tu", energy: "Màu mắt và điểm nhấn",
    white: "Trắng", gold: "Vàng", green: "Xanh lá", blue: "Xanh dương", violet: "Tím", red: "Đỏ",
    mode: "Vị trí", follow: "Theo chuột", corner: "Góc màn hình",
    sound: "Âm thanh", soundD: "Mỗi nhân vật một giọng riêng; vuốt chuột có tiếng lướt theo tốc độ tay. Đầy đủ có thêm tiếng cuộn, nhấn giữ và thở khi ngủ.", off: "Tắt", subtle: "Nhỏ", full: "Đầy đủ",
    sleepSec: "Ngủ sau", seconds: "{n} giây",
    fullscreen: "Ẩn khi toàn màn hình", fullscreenD: "Khi chơi game, xem phim hoặc trình chiếu.",
    hide: "Dùng thú cưng làm con trỏ", hideD: "Chuột đi tới đâu thú cưng đi sát tới đó. Con trỏ Windows chỉ còn một bóng nhỏ mờ để bạn biết điểm bấm; ở ô chữ và mép cửa sổ thì bóng dài ra. Tắt công tắc, tắt thú cưng hoặc thoát app là con trỏ cũ trở lại.",
    saveFail: "Không lưu được cài đặt thú cưng.",
  },
  en: {
    group: "Pet and pointer",
    pet: "Pointer pet", petD: "Follows the pointer, reacts to clicks, drags, scrolling, shakes and volume changes, and sleeps when you take a break. Clicks pass through.",
    kind: "Character", venom: "Umbra", cat: "Black cat", dog: "Puppy",
    preview: "Try it", previewD: "Move, click and drag inside the frame. Click it first, then use the wheel to try scrolling.", stage: "Pet preview",
    actions: "Try an action", speed: "Playback speed", bones: "Skeleton",
    move: "Move", left: "Left click", right: "Right click", middle: "Middle click", grip: "Drag", charge: "Hold", scroll: "Scroll", load: "Busy", roar: "Volume", purr: "Gentle shake", dizzy: "Hard shake", sleep: "Sleep", play: "Own idea",
    size: "Size", tendrils: "Tendrils", energy: "Eye and accent colour",
    white: "White", gold: "Gold", green: "Green", blue: "Blue", violet: "Violet", red: "Red",
    mode: "Position", follow: "Follow pointer", corner: "Screen corner",
    sound: "Sound", soundD: "Each character has its own voice, and swipes whoosh with the speed of your hand. Full adds scroll, hold and sleeping sounds.", off: "Off", subtle: "Quiet", full: "Full",
    sleepSec: "Sleep after", seconds: "{n} s",
    fullscreen: "Hide in full screen", fullscreenD: "While you play games, watch films or present.",
    hide: "Use the pet as the pointer", hideD: "The pet sticks to the mouse wherever it goes. The Windows pointer becomes a small faint dot that marks the click point, and stretches over text and window edges. Turning this off, turning the pet off or quitting the app restores your pointer.",
    saveFail: "Could not save the pet settings.",
  },
});
export default dict;
