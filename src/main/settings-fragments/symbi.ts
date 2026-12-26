import { DEFAULT_SYMBI, normalizeSymbi, type SymbiSettings } from "../../core/symbi/types";
import { defineFragment } from "./types";

/** Thú cưng theo chuột (Umbra, mèo đen hoặc chó con), có thể giấu con trỏ Windows để chỉ còn thú cưng. Mặc định tắt. */
const symbi = defineFragment<SymbiSettings>({
  ns: "symbi",
  defaults: { ...DEFAULT_SYMBI },
  validate: (raw, fb) => normalizeSymbi(raw, fb),
  dataNotice: {
    vi: "Thú cưng theo chuột: khi bật, app đọc vị trí chuột, nút và con lăn chuột, hình con trỏ và mức âm lượng trên máy này để thú cưng phản ứng. Không ghi lại, không gửi đi đâu. Không đọc bàn phím. Bật Ẩn con trỏ chuột thì con trỏ Windows tạm được thay bằng một chấm mờ, tắt là trả lại.",
    en: "Pointer pet: while on, the app reads the pointer position, mouse buttons and wheel, pointer shape and volume level on this machine so the pet can react. Nothing is recorded or sent. The keyboard is not read. With Hide the pointer on, the Windows pointer is temporarily replaced by a faint dot and restored when turned off.",
  },
});
export default symbi;
