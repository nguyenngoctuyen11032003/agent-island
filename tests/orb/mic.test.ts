import { describe, expect, it } from "vitest";
import { micStep } from "../../src/core/orb-chat";

describe("nút mic trên bong bóng", () => {
  it("tắt mic: chuyển sang gõ và GIỮ bóng mở, dù bóng tự hiện từ layout (chưa mở bằng phím tắt)", () => {
    for (const open of [true, false]) expect(micStep({ open, live: true, mode: "live" }), String(open)).toEqual({ action: "end", patch: { open: true, mode: "text" }, releaseKeyboard: false });
  });
  it("bật mic: bóng đang mở thì về chế độ nghe, trả bàn phím nếu đang gõ", () => {
    expect(micStep({ open: true, live: false, mode: "text" })).toEqual({ action: "start", patch: { mode: "live" }, releaseKeyboard: true });
    expect(micStep({ open: false, live: false, mode: "live" })).toEqual({ action: "start", releaseKeyboard: false });
  });
});
