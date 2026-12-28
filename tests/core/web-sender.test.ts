// Trang web gửi thông báo: sender ID riêng theo trang của Edge, dòng attribution / liên kết mở của trình duyệt, bảng trang và ô hình tự vẽ.
import { describe, expect, it } from "vitest";
import { validAumid } from "../../src/core/app-identity";
import { isBrowserSender, launchAumid, needsSenderRow, originHost, parseWebSender, resolveWebSender } from "../../src/core/web-sender";
import { siteName, siteOfHost, siteTileUrl } from "../../src/core/web-sites";

const EDGE = "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe";
const PER_SITE = `${EDGE}!https://www.facebook.com/`;
const PER_SITE_PROFILE = `${EDGE}!CgdEZWZhdWx0EAAY877nigc https://www.facebook.com/`;

describe("parseWebSender", () => {
  it("hai dạng sender ID theo trang của Edge → host và AUMID Edge mở được", () => {
    for (const id of [PER_SITE, PER_SITE_PROFILE, "MSEdge!https://www.facebook.com/"]) expect(parseWebSender(id)).toEqual({ host: "www.facebook.com", hostAumid: "MSEdge" });
    expect(parseWebSender(`${EDGE}!http://intranet.example.test:8080/`)?.host).toBe("intranet.example.test");
  });
  it("địa chỉ khởi động của ứng dụng web có đuôi ?…/#… vẫn là trang đó", () => {
    expect(parseWebSender(`${EDGE}!https://www.facebook.com/?ref=homescreenpwa`)).toEqual({ host: "www.facebook.com", hostAumid: "MSEdge" });
    expect(parseWebSender("MSEdge!https://chat.zalo.me/#home")?.host).toBe("chat.zalo.me");
  });
  it("chuỗi lạ, đường dẫn, traversal, app khác: không nhận", () => {
    for (const bad of [
      "https://evil", "https://www.facebook.com/", `${EDGE}!App`, `${EDGE}!https://evil/`, `${EDGE}!https://www.facebook.com/x`,
      `${EDGE}!https://a@evil.test/`, `${EDGE}!file://c/`, `${EDGE}!..\\..\\cmd.exe`, `..!https://www.facebook.com/`, "Other.App!https://www.facebook.com/",
      `${EDGE}!a b https://www.facebook.com/`, "", 5, undefined,
    ]) expect(parseWebSender(bad)).toBeUndefined();
  });
  it("validAumid vẫn chặt: ID theo trang không bao giờ được đem đi mở", () => {
    expect(validAumid(PER_SITE)).toBe(false);
    expect(validAumid(PER_SITE_PROFILE)).toBe(false);
  });
});

describe("launchAumid", () => {
  it("mục ẩn '!App' của gói Edge (icon trang trắng) đổi sang MSEdge; app khác giữ nguyên", () => {
    expect(launchAumid(`${EDGE}!App`)).toBe("MSEdge");
    expect(launchAumid("Microsoft.MicrosoftEdge.Beta_8wekyb3d8bbwe!App")).toBe("MSEdge");
    expect(launchAumid("microsoft.microsoftedge.stable_8wekyb3d8bbwe!app")).toBe("MSEdge");
    for (const keep of ["MSEdge", "Browser", "OpenAI.Codex_2p2nqsd0c76g0!App", "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe!Other"]) expect(launchAumid(keep)).toBe(keep);
  });
});

describe("isBrowserSender", () => {
  it("Cốc Cốc ('Browser'), Edge gói, Firefox (mã băm) và các trình duyệt quen đều là trình duyệt", () => {
    for (const a of ["Browser", "Browser.UserData.Profile1", "Chrome", "MSEdge", `${EDGE}!App`, "308046B0AF4A39CB", "Brave", "Chrome._crx_abc"]) expect(isBrowserSender(a, "x")).toBe(true);
    expect(isBrowserSender("6F193CCC56814779", "Firefox")).toBe(true);
    for (const a of ["com.vng.zalo", "BrowserStack.App", "longpk.unikey.win8", "", undefined]) expect(isBrowserSender(a, "Zalo")).toBe(false);
  });
});

describe("originHost", () => {
  it("attribution là đúng một miền (kể cả 'via'/'qua' của Firefox)", () => {
    expect(originHost({ attribution: "www.facebook.com" })).toBe("www.facebook.com");
    expect(originHost({ attribution: "via mail.google.com" })).toBe("mail.google.com");
    expect(originHost({ attribution: "qua chat.zalo.me" })).toBe("chat.zalo.me");
    expect(originHost({ attribution: "xem tại facebook.com" })).toBeUndefined();
    expect(originHost({ attribution: "Tiện ích ABC" })).toBeUndefined();
  });
  it("liên kết mở của Chromium: phần là http(s) → host", () => {
    expect(originHost({ launch: "0|0|Default|MSEdge|0|https://www.messenger.com/|p#https://www.messenger.com/#1" })).toBe("www.messenger.com");
    expect(originHost({ launch: "program\nfirefox\nlaunchUrl\nhttps://web.telegram.org/a/\n" })).toBe("web.telegram.org");
    expect(originHost({ launch: "action=open&id=5" })).toBeUndefined();
    expect(originHost({ launch: "0|0|Default|0|chrome-extension://abcdef/|x" })).toBeUndefined();
  });
  it("dòng cuối chỉ nhận miền ĐÃ BIẾT; chữ thường trong tin nhắn bị bỏ qua", () => {
    expect(originHost({ tail: "chat.zalo.me" })).toBe("chat.zalo.me");
    expect(originHost({ tail: "bao-cao.pdf" })).toBeUndefined();
    expect(originHost({ tail: "xem facebook.com nhé" })).toBeUndefined();
    expect(originHost({ tail: "facebook.com.evil.test" })).toBeUndefined();
  });
});

describe("bảng trang", () => {
  it("khớp miền con, không khớp miền nhái", () => {
    const id = (h: string) => siteOfHost(h)?.id;
    expect([id("www.facebook.com"), id("m.facebook.com"), id("facebook.com")]).toEqual(["facebook", "facebook", "facebook"]);
    for (const h of ["facebook.com.evil.com", "notfacebook.com", "google.com", "cloud.microsoft", "evil.test"]) expect(id(h)).toBeUndefined();
    const got = ["www.messenger.com", "chat.zalo.me", "mail.google.com", "chat.google.com", "calendar.google.com", "meet.google.com", "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft",
      "www.youtube.com", "web.telegram.org", "web.whatsapp.com", "www.instagram.com", "www.tiktok.com", "app.slack.com", "discord.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com",
      "outlook.cloud.microsoft", "www.linkedin.com", "github.com", "x.com", "www.reddit.com", "chatgpt.com", "claude.ai", "shopee.vn"].map(id);
    expect(got).toEqual(["messenger", "zalo", "gmail", "google-chat", "google-calendar", "google-meet", "teams", "teams", "teams",
      "youtube", "telegram", "whatsapp", "instagram", "tiktok", "slack", "discord", "outlook", "outlook", "outlook",
      "outlook", "linkedin", "github", "x", "reddit", "chatgpt", "claude", "shopee"]);
  });
  it("tên hiển thị: trang quen theo bảng, trang lạ giữ nguyên miền (bỏ www.)", () => {
    expect(siteName("www.facebook.com")).toBe("Facebook");
    expect(siteName("www.vnexpress.net")).toBe("vnexpress.net");
  });
  it("ô hình tự vẽ: SVG tại chỗ, trang quen có màu riêng, trang lạ lấy chữ đầu của miền", () => {
    const svg = (h: string) => Buffer.from(siteTileUrl(h).replace(/^data:image\/svg\+xml;base64,/, ""), "base64").toString("utf8");
    expect(siteTileUrl("www.facebook.com")).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/);
    expect(svg("www.facebook.com")).toContain("#0866FF");
    expect(svg("www.vnexpress.net")).toContain(">V</text>");
    expect(svg("www.vnexpress.net")).not.toContain("vnexpress");
    // Không tải gì từ mạng, không script.
    for (const h of ["mail.google.com", "youtube.com", "a.test"]) expect(svg(h)).not.toMatch(/href|<script|<image|url\(/i);
    expect(new Set(["facebook.com", "mail.google.com", "chat.zalo.me", "youtube.com"].map(siteTileUrl)).size).toBe(4);
  });
});

describe("resolveWebSender", () => {
  const row = (o: object) => ({ sender: "Browser", arrivalMs: 1000, ...o });
  const at = 1000;
  it("chỉ tra cơ sở dữ liệu khi thiếu AUMID, là trình duyệt hoặc đã là ID theo trang; PWA giữ danh tính riêng", () => {
    expect(needsSenderRow({ app: "x", aumid: "Browser" })).toBe(true);
    expect(needsSenderRow({ app: "x" })).toBe(true);
    expect(needsSenderRow({ app: "x", aumid: "MSEdge", site: "www.facebook.com" })).toBe(true);
    expect(needsSenderRow({ app: "Zalo", aumid: "com.vng.zalo" })).toBe(false);
    expect(needsSenderRow({ app: "Google Chat", aumid: "Chrome._crx_abc" })).toBe(false);
  });
  it("trình duyệt: lấy trang từ attribution rồi liên kết mở của đúng bản ghi", () => {
    expect(resolveWebSender({ app: "Cốc Cốc", aumid: "Browser", at }, row({ attribution: "www.facebook.com" }))).toMatchObject({ aumid: "Browser", site: "www.facebook.com" });
    expect(resolveWebSender({ app: "Cốc Cốc", aumid: "Browser", at }, row({ launch: "0|0|Default|0|https://chat.zalo.me/|x" })).site).toBe("chat.zalo.me");
  });
  it("bản ghi của app khác (Id bị dùng lại) thì bỏ", () => {
    expect(resolveWebSender({ app: "Cốc Cốc", aumid: "Browser", at }, row({ sender: "Chrome", attribution: "facebook.com" })).site).toBeUndefined();
    expect(resolveWebSender({ app: "", at: 10_000_000 }, row({ sender: PER_SITE }))).toEqual({});
  });
  it("Edge báo AUMID gói hoặc không báo gì: bản ghi theo trang cho host, AUMID MSEdge và icon Edge đã lưu", () => {
    const r = { sender: PER_SITE, arrivalMs: at, iconUri: "ms-appdata:///local/ToastCollectionIcons/a.png" };
    for (const aumid of ["MSEdge", undefined]) expect(resolveWebSender({ app: "", aumid, at }, r)).toEqual({ aumid: "MSEdge", site: "www.facebook.com", icon: { sender: PER_SITE, uri: r.iconUri } });
    expect(resolveWebSender({ app: "", aumid: "MSEdge", site: "www.messenger.com", at }, r)).toEqual({ aumid: "MSEdge", site: "www.messenger.com" });
  });
  it("không AUMID, bản ghi app thường: nhận lại AUMID", () => {
    expect(resolveWebSender({ app: "Zalo", at }, row({ sender: "com.vng.zalo" }))).toEqual({ aumid: "com.vng.zalo" });
  });
  it("không có bản ghi: chỉ dùng dòng cuối của trình duyệt", () => {
    expect(resolveWebSender({ app: "Google Chrome", aumid: "Chrome", tail: "mail.google.com", at }).site).toBe("mail.google.com");
    expect(resolveWebSender({ app: "Zalo", aumid: "com.vng.zalo", tail: "mail.google.com", at }).site).toBeUndefined();
  });
});

describe("logo Facebook / Messenger", () => {
  const svg = (host: string) => Buffer.from(siteTileUrl(host).split(",")[1]!, "base64").toString("utf8");

  it("Facebook: vòng tròn xanh #0866FF, chữ f trắng bằng đường vẽ (không phải chữ của phông máy)", () => {
    const s = svg("www.facebook.com");
    expect(s).toContain('fill="#0866FF"');
    expect(s).toContain('<circle cx="12" cy="12" r="11.9" fill="#fff"/>');
    expect(s).not.toContain("<text");
    expect(s).not.toContain("<rect");
  });
  it("Messenger: bong bóng có tia chớp, nền chuyển màu", () => {
    const s = svg("messenger.com");
    expect(s).toContain("<linearGradient");
    expect(s).not.toContain("<rect");
  });
});
