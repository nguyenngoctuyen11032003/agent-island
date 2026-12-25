import { describe, expect, it } from "vitest";
import { bubbleDismiss, bubbleNow, bubbleSay } from "../../src/renderer/bubbleBus";

describe("câu trả lời đã tắt thì không hiện lại", () => {
  it("tin đã tắt không được đăng lại dù chữ còn chảy tới; tin mới vẫn hiện", () => {
    bubbleSay("m1", "Xin chào");
    bubbleDismiss();
    expect(bubbleNow().say).toBeNull();
    bubbleSay("m1", "Xin chào bạn");
    expect(bubbleNow().say).toBeNull();
    bubbleSay("m2", "Xin chào");
    expect(bubbleNow().say?.id).toBe("m2");
  });
});
