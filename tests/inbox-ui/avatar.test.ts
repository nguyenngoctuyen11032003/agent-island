import { describe, expect, it } from "vitest";
import { avatarGlyph } from "../../src/renderer/inbox/model";

describe("avatar hộp thư: icon theo loại tin, không dùng chữ cái đầu", () => {
  it("mỗi loại tin có icon riêng đúng nghĩa", () => {
    expect(avatarGlyph("agent")).toBe("agent");
    expect(avatarGlyph("email")).toBe("mail");
    expect(avatarGlyph("invite")).toBe("calendar");
    expect(avatarGlyph("reminder")).toBe("bell");
    expect(avatarGlyph("system")).toBe("system");
    expect(avatarGlyph("missed-call")).toBe("phone");
    expect(avatarGlyph("message")).toBe("chat");
    expect(avatarGlyph("mention")).toBe("chat");
  });
  it("loại lạ vẫn ra icon (chuông), không bao giờ rỗng", () => {
    expect(avatarGlyph("điều-lạ")).toBe("bell");
    expect(avatarGlyph("")).toBe("bell");
  });
});
