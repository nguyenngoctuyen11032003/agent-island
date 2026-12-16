import { describe, expect, it } from "vitest";
import { findMeetingLink, isAllowedMeetingUrl } from "../../src/core/meeting-link";

describe("isAllowedMeetingUrl", () => {
  it.each([
    ["https://meet.google.com/abc-defg-hij", "meet"],
    ["https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%7d", "teams"],
    ["https://teams.live.com/meet/123456", "teams"],
    ["https://us02web.zoom.us/j/123456789?pwd=abc", "zoom"],
    ["https://zoom.us/my/someone", "zoom"],
    ["https://acme.zoomgov.com/j/1600000000", "zoom"],
    ["https://acme.webex.com/meet/jo", "webex"],
    ["https://MEET.GOOGLE.COM/abc-defg-hij", "meet"],
  ])("cho phép %s", (url, svc) => {
    expect(isAllowedMeetingUrl(url)).toBe(svc);
  });

  it.each([
    "http://meet.google.com/abc-defg-hij", // không phải https
    "https://meet.google.com.evil.io/abc", // đuôi giả
    "https://evilmeet.google.com.co/abc",
    "https://notmeet.google.com/abc", // không phải subdomain hợp lệ của meet.google.com
    "https://evil.com/meet.google.com/abc", // domain nằm trong đường dẫn
    "https://meet.google.com@evil.com/abc", // userinfo
    "https://user:pass@meet.google.com/abc",
    "https://meet.google.com:8443/abc", // cổng lạ
    "https://zoom.us/pricing", // zoom nhưng không phải link họp
    "https://xn--meet-google-xyz.com/abc", // punycode
    "file:///C:/Windows/System32/calc.exe",
    "javascript:alert(1)",
    "ms-teams://teams.microsoft.com/l/meetup-join/x",
    "https://teams.microsoft.com.evil.com/l/meetup-join/x",
    "https://meet.google.com/abc\\@evil.com",
    "",
  ])("từ chối %s", (url) => {
    expect(isAllowedMeetingUrl(url)).toBeUndefined();
  });

  it("từ chối chuỗi quá dài", () => {
    expect(isAllowedMeetingUrl("https://meet.google.com/" + "a".repeat(5000))).toBeUndefined();
  });
});

describe("findMeetingLink", () => {
  it("ưu tiên trường đứng trước, bỏ dấu câu cuối và ngoặc nhọn", () => {
    expect(findMeetingLink(["Zoom: https://us02web.zoom.us/j/123456789?pwd=abc."])).toEqual({ url: "https://us02web.zoom.us/j/123456789?pwd=abc", service: "zoom" });
    expect(findMeetingLink(["<https://acme.webex.com/meet/jo>"])?.service).toBe("webex");
    expect(findMeetingLink([undefined, "", "https://meet.google.com/aaa-bbbb-ccc", "https://us02web.zoom.us/j/1"])?.service).toBe("meet");
  });

  it("bỏ qua link không hợp lệ rồi lấy link hợp lệ kế tiếp trong cùng văn bản", () => {
    expect(findMeetingLink(["xem https://zoom.us/pricing và https://example.com/meet.google.com rồi https://meet.google.com/abc-defg-hij"]))
      .toEqual({ url: "https://meet.google.com/abc-defg-hij", service: "meet" });
  });

  it("đọc link Teams trong mô tả Outlook (bọc trong <>)", () => {
    const d = "Click here to join the meeting<https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%22Tid%22%3a%22t%22%7d>\n";
    expect(findMeetingLink([d])?.url).toBe("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%22Tid%22%3a%22t%22%7d");
  });

  it("không có link → undefined", () => {
    expect(findMeetingLink(["Phòng họp tầng 2", "http://meet.google.com/abc"])).toBeUndefined();
  });
});
