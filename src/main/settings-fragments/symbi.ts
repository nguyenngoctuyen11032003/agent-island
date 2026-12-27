import { DEFAULT_SYMBI, normalizeSymbi, type SymbiSettings } from "../../core/symbi/types";
import { defineFragment } from "./types";

/** Thú cưng theo chuột (Umbra, mèo đen hoặc chó con), có thể thu nhỏ con trỏ Windows còn một phần ba. Mặc định tắt. */
const symbi = defineFragment<SymbiSettings>({
  ns: "symbi",
  defaults: { ...DEFAULT_SYMBI },
  validate: (raw, fb) => normalizeSymbi(raw, fb),
  dataNotice: {
    vi: "Thú cưng theo chuột: khi bật, app đọc vị trí chuột, nút và con lăn chuột, hình con trỏ và mức âm lượng trên máy này để thú cưng phản ứng. Không ghi lại, không gửi đi đâu. Không đọc bàn phím. Bật Thu nhỏ con trỏ chuột thì app đọc bộ con trỏ bạn đang chọn và tạm thay bằng bản nhỏ còn một phần ba, tắt là trả lại.",
    en: "Pointer pet: while on, the app reads the pointer position, mouse buttons and wheel, pointer shape and volume level on this machine so the pet can react. Nothing is recorded or sent. The keyboard is not read. With Shrink the pointer on, the app reads your current pointer set and temporarily replaces it with a copy a third of the size, restored when turned off.",
  },
});
export default symbi;
