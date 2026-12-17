// M10 / 14.6: nguồn IPC. Hàm thuần isTrustedSender / checkIpcEvent với URL tấn công.
import { describe, expect, it } from "vitest";
import { checkIpcEvent, describeOrigin, isTrustedSender, type TrustContext } from "../../src/main/security/sender-trust";

const ROOT = "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/";
const packaged: TrustContext = { appRootUrl: ROOT, dev: false, devOrigin: "http://localhost:5173", caseInsensitivePaths: true };
const dev: TrustContext = { ...packaged, dev: true };
const APP = (p: string) => ROOT + p;

describe("isTrustedSender: trang của app", () => {
  it("tin trang trong thư mục renderer (hash, query, tài nguyên con, mã hóa %20/tiếng Việt)", () => {
    for (const u of [APP("index.html"), APP("settings.html#welcome"), APP("launcher.html?x=1"), APP("assets/a-123.js"), APP("index.html#/a%20b")]) expect(isTrustedSender(u, packaged), u).toBe(true);
    // Windows: hoa/thường ổ đĩa không phân biệt; file://localhost/ tương đương file:///
    expect(isTrustedSender("file:///c:/program%20files/agent%20island/resources/app.asar/dist/renderer/index.html", packaged)).toBe(true);
    expect(isTrustedSender("file://localhost/C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/index.html", packaged)).toBe(true);
    // Đường dẫn có ký tự Unicode (tên người dùng có dấu): Chromium và pathToFileURL cùng mã hóa UTF-8.
    const vn: TrustContext = { ...packaged, appRootUrl: "file:///C:/Users/Nguy%E1%BB%85n/AppData/Local/Programs/Agent%20Island/resources/app.asar/dist/renderer/" };
    expect(isTrustedSender("file:///C:/Users/Nguy%E1%BB%85n/AppData/Local/Programs/Agent%20Island/resources/app.asar/dist/renderer/index.html", vn)).toBe(true);
  });

  it("phân biệt hoa thường khi hệ tệp có phân biệt (Linux)", () => {
    const linux: TrustContext = { ...packaged, caseInsensitivePaths: false, appRootUrl: "file:///opt/Agent/renderer/" };
    expect(isTrustedSender("file:///opt/Agent/renderer/index.html", linux)).toBe(true);
    expect(isTrustedSender("file:///opt/agent/renderer/index.html", linux)).toBe(false);
  });

  it("TỪ CHỐI file:// ngoài app, file:// giả asar, vượt thư mục, UNC", () => {
    const bad = [
      "file:///C:/evil.html",
      "file:///C:/Users/x/Downloads/evil.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer-evil/index.html", // trùng tiền tố nhưng khác thư mục
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar.evil/dist/renderer/index.html",
      "file:///C:/evil/app.asar/dist/renderer/index.html", // giả đường dẫn asar ở nơi khác
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/../../../evil.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/%2e%2e/%2e%2e/evil.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/..%2f..%2fevil.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/..%5c..%5cevil.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/x\\..\\..\\evil.html",
      "file://evil/share/index.html",
      "file://evil.example/C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/index.html",
      "file:////evil/share/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/index.html",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer/",
      "file:///C:/Program%20Files/Agent%20Island/resources/app.asar/dist/renderer",
      "file:///",
      "file://",
    ];
    for (const u of bad) expect(isTrustedSender(u, packaged), u).toBe(false);
  });

  it("TỪ CHỐI mọi lược đồ khác: about:blank, data:, blob:, javascript:, https, devtools, extension", () => {
    for (const u of ["about:blank", "about:srcdoc", "data:text/html,<script>alert(1)</script>", "blob:file:///C:/x", `blob:${ROOT}x`, "javascript:alert(1)", "https://evil", "https://example.com/index.html", "http://evil.example/", "ws://localhost:5173", "devtools://devtools/bundled/inspector.html", "chrome-extension://abc/index.html", "island://open/x", "ftp://x/y", "", "not a url", "//evil/x"]) {
      expect(isTrustedSender(u, packaged), u).toBe(false);
    }
  });

  it("không bao giờ tin localhost khi đóng gói; dev chỉ tin ĐÚNG origin vite", () => {
    expect(isTrustedSender("http://localhost:5173/index.html", packaged)).toBe(false);
    expect(isTrustedSender("http://localhost:5173/index.html", dev)).toBe(true);
    for (const u of ["http://localhost:5174/", "http://localhost/", "https://localhost:5173/", "http://127.0.0.1:5173/", "http://localhost:5173.evil.com/", "http://localhost:5173@evil.com/", "http://user:pw@localhost:5173/", "http://evil.com/#http://localhost:5173/", "http://evil.localhost:5173/", "http://localhost.evil.com:5173/"]) {
      expect(isTrustedSender(u, dev), u).toBe(false);
    }
    // file:// vẫn đúng quy tắc khi dev
    expect(isTrustedSender("file:///C:/evil.html", dev)).toBe(false);
  });

  it("đầu vào không phải chuỗi / quá dài / null byte", () => {
    for (const v of [undefined, null, 5, {}, [], "x".repeat(5000)]) expect(isTrustedSender(v, dev)).toBe(false);
    expect(isTrustedSender(APP("index.html") + "%00", packaged)).toBe(false); // byte NUL sau khi giải mã: từ chối
  });
});

describe("checkIpcEvent: khung chính + cửa sổ của app", () => {
  const win = new Set([7]);
  const isApp = (id: number) => win.has(id);
  const ev = (over: Record<string, unknown> = {}) => ({ senderFrame: { url: APP("index.html"), parent: null }, sender: { id: 7, isDestroyed: () => false }, ...over });

  it("hợp lệ: khung chính, trang của app, cửa sổ của app", () => {
    expect(checkIpcEvent(ev(), packaged, isApp)).toEqual({ ok: true });
  });
  it("từ chối khung CON dù cùng URL của app (iframe)", () => {
    expect(checkIpcEvent(ev({ senderFrame: { url: APP("index.html"), parent: { url: APP("index.html") } } }), packaged, isApp)).toEqual({ ok: false, reason: "subframe" });
    expect(checkIpcEvent(ev({ senderFrame: { url: APP("index.html") } }), packaged, isApp)).toEqual({ ok: false, reason: "subframe" }); // parent không xác định
  });
  it("từ chối khung đã hủy/không có", () => {
    expect(checkIpcEvent(ev({ senderFrame: null }), packaged, isApp)).toEqual({ ok: false, reason: "no-frame" });
    expect(checkIpcEvent({}, packaged, isApp)).toEqual({ ok: false, reason: "no-frame" });
    expect(checkIpcEvent(undefined, packaged, isApp)).toEqual({ ok: false, reason: "no-frame" });
  });
  it("từ chối URL lạ (khung chính nhưng đã điều hướng đi nơi khác)", () => {
    for (const url of ["file:///C:/evil.html", "https://evil", "about:blank", "data:text/html,x", "file://evil/share/x.html"]) {
      expect(checkIpcEvent(ev({ senderFrame: { url, parent: null } }), packaged, isApp), url).toEqual({ ok: false, reason: "untrusted-url" });
    }
  });
  it("từ chối cửa sổ không thuộc danh sách của app, sender đã hủy, thiếu id", () => {
    expect(checkIpcEvent(ev({ sender: { id: 99, isDestroyed: () => false } }), packaged, isApp)).toEqual({ ok: false, reason: "foreign-window" });
    expect(checkIpcEvent(ev({ sender: { id: 7, isDestroyed: () => true } }), packaged, isApp)).toEqual({ ok: false, reason: "foreign-window" });
    expect(checkIpcEvent(ev({ sender: {} }), packaged, isApp)).toEqual({ ok: false, reason: "foreign-window" });
    expect(checkIpcEvent(ev({ sender: null }), packaged, isApp)).toEqual({ ok: false, reason: "foreign-window" });
  });
});

describe("describeOrigin: nhật ký đã che", () => {
  it("chỉ lược đồ/máy chủ; không đường dẫn, không tham số, không tên người dùng", () => {
    expect(describeOrigin("file:///C:/Users/NguyenVanA/secret/index.html?token=abc")).toBe("file");
    expect(describeOrigin("https://evil.example/path?token=abc#x")).toBe("https://evil.example");
    expect(describeOrigin("data:text/html,<b>x</b>")).toBe("data:");
    expect(describeOrigin("rác rác")).toBe("(URL hỏng)");
    expect(describeOrigin(undefined)).toBe("(không có)");
    expect(describeOrigin("file://evil/share/x")).toBe("file://evil");
  });
});
