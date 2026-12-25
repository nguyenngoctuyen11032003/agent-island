import { describe, expect, it } from "vitest";
import { DEFAULT_ORB_CHAT, parseOrbChatSettings } from "../../src/core/orb-chat";
import { setDoneSilence, silenceFor } from "../../src/core/stt-turn";

describe("cài đặt tốc độ giọng và kết thúc câu", () => {
  it("mặc định, giữ lựa chọn, giá trị rác về mặc định", () => {
    expect(DEFAULT_ORB_CHAT).toMatchObject({ quickEnd: true, rate: 115 });
    expect(parseOrbChatSettings({ quickEnd: false, rate: 130 })).toMatchObject({ quickEnd: false, rate: 130 });
    expect(parseOrbChatSettings({ rate: 9 })).toMatchObject({ rate: 115 });
  });
  it("cấu hình cũ còn khóa persist vẫn đọc được, khóa đó bị bỏ", () => {
    expect(parseOrbChatSettings({ persist: false, listen: false })).toEqual({ ...DEFAULT_ORB_CHAT, listen: false });
  });
});

describe("kết thúc câu nhanh", () => {
  it("câu trọn vẹn chờ 0,9 giây khi bật; câu dở dang vẫn chờ lâu; tắt thì về 1,1 giây", () => {
    setDoneSilence(true);
    expect(silenceFor("Mở trình duyệt giúp tôi.")).toBe(900);
    expect(silenceFor("Tôi muốn bạn mở và")).toBe(2300);
    setDoneSilence(false);
    expect(silenceFor("Mở trình duyệt giúp tôi.")).toBe(1100);
  });
});
